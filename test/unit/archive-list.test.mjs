/**
 * Unit tests for the on-demand archive listing + manual-archive resolution
 * (08-26-archive-on-demand: listArchivedTasks pagination, countArchiveTotal,
 * parseArchiveQuery; resolveActiveTask phase 3 — unchanged behavior).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  countArchiveTotal,
  listArchivedTasks,
  resolveActiveTask,
} from "../../lib/status-source.js";
import { parseArchiveQuery, StatusQueryError } from "../../lib/status-route.js";

/**
 * Fixture: a Trellis workspace with un-archived tasks and an archive tree.
 * `archived` shape: { "2026-08": { "08-24-foo": {id?, status?}, ... }, ... }
 * A task entry of null creates the dir WITHOUT task.json (corrupt case).
 */
function makeWorkspace({ tasks = {}, archived = {} } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-arc-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf");
  for (const [name, meta] of Object.entries(tasks)) {
    const dir = path.join(root, "tasks", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "task.json"), JSON.stringify(meta));
  }
  for (const [month, entries] of Object.entries(archived)) {
    for (const [name, meta] of Object.entries(entries)) {
      const dir = path.join(root, "tasks", "archive", month, name);
      mkdirSync(dir, { recursive: true });
      if (meta !== null) {
        writeFileSync(path.join(dir, "task.json"), JSON.stringify(meta));
      }
    }
  }
  return {
    cwd,
    cleanup() {
      rmSync(cwd, { recursive: true, force: true });
    },
  };
}

const META = (id, status = "completed") => ({ id, status });

/**
 * Pin dir mtimes so fixtures are deterministic under the at-desc sort —
 * fixture CREATION order would otherwise leak ms-level mtime drift and make
 * order assertions flaky. `names` are given newest-first; each subsequent
 * name is 1h older.
 */
function pinDirMtimes(cwd, month, names, latestMs = Date.parse("2026-08-26T12:00:00Z")) {
  names.forEach((name, i) => {
    const d = new Date(latestMs - i * 3600_000);
    utimesSync(path.join(cwd, ".trellis", "tasks", "archive", month, name), d, d);
  });
}

/** 12-entry fixture: 2026-08 has t1…t7, 2026-07 has t8…t12 (t1 newest). */
function makePagedWorkspace() {
  const aug = [];
  const jul = [];
  for (let i = 1; i <= 7; i += 1) {
    aug.push(`08-${String(31 - (i - 1) * 5).padStart(2, "0")}-t${i}`);
  }
  for (let i = 8; i <= 12; i += 1) {
    jul.push(`07-${String(30 - (i - 8) * 7).padStart(2, "0")}-t${i}`);
  }
  const toEntries = (names, from) =>
    Object.fromEntries(names.map((n, k) => [n, META(`t${String(from + k).padStart(2, "0")}`)]));
  const fx = makeWorkspace({
    archived: { "2026-08": toEntries(aug, 1), "2026-07": toEntries(jul, 8) },
  });
  pinDirMtimes(fx.cwd, "2026-08", aug);
  pinDirMtimes(fx.cwd, "2026-07", jul);
  return fx;
}

const flatten = (groups) => groups.flatMap((g) => g.tasks.map((t) => t.id));

// --- listArchivedTasks: pagination ------------------------------------------

// UT-001
test("default limit=10 returns a cross-month window regrouped by month", () => {
  const fx = makePagedWorkspace();
  try {
    const { total, groups } = listArchivedTasks(fx.cwd);
    assert.equal(total, 12);
    assert.deepEqual(
      groups.map((g) => g.month),
      ["2026-08", "2026-07"],
    );
    assert.equal(groups[0].tasks.length, 7); // whole month fits the window
    assert.equal(groups[1].tasks.length, 3); // remainder of the 10-slot page
    assert.deepEqual(groups[1].tasks.map((t) => t.id), ["t08", "t09", "t10"]);
    assert.equal(groups[0].tasks[0].status, "completed");
    // `at` = task-dir mtime as ISO (the display stamp source) — present for
    // every readable dir
    assert.match(groups[0].tasks[0].at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    // the old always-on caps/disclosure are gone
    assert.equal(groups[0].truncatedCount, undefined);
  } finally {
    fx.cleanup();
  }
});

// UT-002
test("offset paging: second page joins the first with no overlap, no gap", () => {
  const fx = makePagedWorkspace();
  try {
    const first = listArchivedTasks(fx.cwd, { limit: 10, offset: 0 });
    const second = listArchivedTasks(fx.cwd, { limit: 10, offset: 10 });
    const ids1 = flatten(first.groups);
    const ids2 = flatten(second.groups);
    assert.deepEqual(ids2, ["t11", "t12"]);
    const union = new Set([...ids1, ...ids2]);
    assert.equal(union.size, 12);
    assert.equal(ids1.filter((id) => ids2.includes(id)).length, 0);
  } finally {
    fx.cleanup();
  }
});

// UT-003
test("total is independent of the page window", () => {
  const fx = makePagedWorkspace();
  try {
    assert.equal(listArchivedTasks(fx.cwd, { limit: 10, offset: 0 }).total, 12);
    assert.equal(listArchivedTasks(fx.cwd, { limit: 10, offset: 10 }).total, 12);
    assert.equal(listArchivedTasks(fx.cwd, { limit: 2, offset: 0 }).total, 12);
  } finally {
    fx.cleanup();
  }
});

// UT-004
test("offset ≥ total yields an empty window but keeps total", () => {
  const fx = makePagedWorkspace();
  try {
    const edge = listArchivedTasks(fx.cwd, { limit: 10, offset: 12 });
    assert.deepEqual(edge.groups, []);
    assert.equal(edge.total, 12);
    const far = listArchivedTasks(fx.cwd, { limit: 10, offset: 100 });
    assert.deepEqual(far.groups, []);
    assert.equal(far.total, 12);
  } finally {
    fx.cleanup();
  }
});

// UT-005
test("within a month the sort key is at(mtime) desc; dirname is the tiebreak, id never", () => {
  const fx = makeWorkspace({
    archived: {
      "2026-08": {
        "08-01-alpha": META("zebra"),
        "08-02-beta": META("alpha"),
        "08-03-gamma": META("mid"),
        "08-10-tie-b": META("tie-b"),
        "08-11-tie-a": META("tie-a"),
      },
    },
  });
  try {
    const base = Date.parse("2026-08-26T12:00:00Z");
    const pin = (name, ms) => {
      const d = new Date(ms);
      utimesSync(path.join(fx.cwd, ".trellis", "tasks", "archive", "2026-08", name), d, d);
    };
    // newest mtime on the OLDEST dirname — mtime must win over dirname AND id
    pin("08-01-alpha", base + 3 * 3600_000);
    pin("08-02-beta", base + 2 * 3600_000);
    pin("08-03-gamma", base + 1 * 3600_000);
    pin("08-10-tie-b", base); // equal mtimes → dirname desc within the tie
    pin("08-11-tie-a", base);
    const { groups } = listArchivedTasks(fx.cwd, { limit: 10, offset: 0 });
    // mtime desc: NOT dirname desc [mid,alpha,zebra,…], NOT id asc [alpha,mid,zebra,…];
    // tie pair lands after the strictly-newer rows, dirname desc inside it
    assert.deepEqual(
      groups[0].tasks.map((t) => t.id),
      ["zebra", "alpha", "mid", "tie-a", "tie-b"],
    );
  } finally {
    fx.cleanup();
  }
});

// UT-006
test("fault tolerance: corrupt dirs skipped, empty months drop, no archive dir → empty", () => {
  const corrupt = makeWorkspace({
    archived: {
      "2026-08": {
        "08-24-good": META("good"),
        "08-25-corrupt": null, // no task.json → skipped
        "08-26-empty": { nope: 1 }, // no id/status → skipped
      },
      "2026-07": { "07-10-only-corrupt": null }, // month empties out → no group
      "not-a-month": { xx: META("hidden") }, // non yyyy-mm dir → ignored
    },
  });
  try {
    const out = listArchivedTasks(corrupt.cwd, { limit: 10, offset: 0 });
    assert.equal(out.total, 1);
    assert.deepEqual(
      out.groups.map((g) => g.month),
      ["2026-08"],
    );
    assert.deepEqual(out.groups[0].tasks.map((t) => t.id), ["good"]);
  } finally {
    corrupt.cleanup();
  }
  const none = makeWorkspace({ tasks: { "08-24-live": META("live", "in_progress") } });
  try {
    assert.deepEqual(listArchivedTasks(none.cwd, { limit: 10, offset: 0 }), {
      total: 0,
      groups: [],
    });
  } finally {
    none.cleanup();
  }
});

// --- countArchiveTotal -------------------------------------------------------

// UT-007
test("countArchiveTotal: dir count over valid months, no task.json validation", () => {
  const fx = makeWorkspace({
    archived: {
      "2026-08": {
        "08-24-good": META("good"),
        "08-25-corrupt": null, // broken, still COUNTED (gating semantics)
      },
      "2026-07": {
        "07-10-a": null, // no task.json, counted
        "07-11-b": null, // counted
      },
      backup: { xx: META("hidden") }, // non-month dir → ignored entirely
    },
  });
  try {
    // 1 + 1 + 2 = 4 — deliberately ≠ listArchivedTasks' verified total of 1
    assert.equal(countArchiveTotal(fx.cwd), 4);
  } finally {
    fx.cleanup();
  }
  const none = makeWorkspace({});
  try {
    assert.equal(countArchiveTotal(none.cwd), 0);
  } finally {
    none.cleanup();
  }
});

// --- parseArchiveQuery -------------------------------------------------------

// UT-008
test("parseArchiveQuery: explicit params pass through, missing default to 10/0", () => {
  const explicit = parseArchiveQuery(new URLSearchParams("cwd=/tmp/x&limit=25&offset=30"));
  assert.deepEqual(explicit, { cwd: "/tmp/x", limit: 25, offset: 30 });
  const defaults = parseArchiveQuery(new URLSearchParams("cwd=/tmp/x"));
  assert.deepEqual(defaults, { cwd: "/tmp/x", limit: 10, offset: 0 });
});

// UT-009
test("parseArchiveQuery: numeric clamping and non-numeric fallback", () => {
  const q = (s) => parseArchiveQuery(new URLSearchParams(`cwd=/tmp/x&${s}`));
  assert.equal(q("limit=0").limit, 1); // lower bound
  assert.equal(q("limit=500").limit, 100); // upper bound
  assert.equal(q("limit=abc").limit, 10); // non-numeric → default
  assert.equal(q("offset=-5").offset, 0);
  assert.equal(q("offset=6000").offset, 5000);
  assert.equal(q("offset=2.9").offset, 2); // fraction floors
});

// UT-010
test("parseArchiveQuery: non-absolute or missing cwd → 400 with exact message", () => {
  assert.throws(
    () => parseArchiveQuery(new URLSearchParams("cwd=relative/path")),
    (err) => err instanceof StatusQueryError && err.statusCode === 400 &&
      err.message === "cwd must be an absolute path",
  );
  assert.throws(
    () => parseArchiveQuery(new URLSearchParams("")),
    (err) => err instanceof StatusQueryError && err.statusCode === 400,
  );
});

// --- resolveActiveTask: archive reachability (UNCHANGED behavior) ------------

test("manual taskId resolves an archived task by meta.id (view-only)", () => {
  const fx = makeWorkspace({
    archived: { "2026-08": { "08-24-foo": META("my-archived", "completed") } },
  });
  try {
    const t = resolveActiveTask(fx.cwd, "S1", "my-archived");
    assert.ok(t);
    assert.equal(t.id, "my-archived");
    assert.equal(t.status, "completed");
    assert.equal(t.source, "manual-archive");
    assert.ok(t.dir.includes(path.join("archive", "2026-08")));
  } finally {
    fx.cleanup();
  }
});

test("manual taskId resolves an archived task by dir basename", () => {
  const fx = makeWorkspace({
    archived: { "2026-08": { "08-24-basename": META("other-id", "completed") } },
  });
  try {
    const t = resolveActiveTask(fx.cwd, "S1", "08-24-basename");
    assert.ok(t);
    assert.equal(t.id, "other-id");
    assert.equal(t.source, "manual-archive");
  } finally {
    fx.cleanup();
  }
});

test("un-archived task wins a same-id race against the archive", () => {
  const fx = makeWorkspace({
    tasks: { "08-26-live": META("shared-id", "in_progress") },
    archived: { "2026-08": { "08-24-old": META("shared-id", "completed") } },
  });
  try {
    const t = resolveActiveTask(fx.cwd, "S1", "shared-id");
    assert.ok(t);
    assert.equal(t.source, "manual"); // phase-2 scan, not the archive phase
    assert.equal(t.status, "in_progress");
  } finally {
    fx.cleanup();
  }
});

test("unknown manual taskId still falls through to the pointer chain", () => {
  const fx = makeWorkspace({
    tasks: { "08-26-live": META("live", "in_progress") },
    archived: { "2026-08": { "08-24-old": META("old", "completed") } },
  });
  try {
    const root = path.join(fx.cwd, ".trellis");
    writeFileSync(
      path.join(root, ".runtime", "sessions", "S1.json"),
      JSON.stringify({ current_task: "08-26-live" }),
    );
    const t = resolveActiveTask(fx.cwd, "S1", "does-not-exist");
    assert.ok(t);
    assert.equal(t.id, "live"); // archive miss → session pointer chain
  } finally {
    fx.cleanup();
  }
});
