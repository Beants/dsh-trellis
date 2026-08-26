/**
 * Unit tests for the archive listing + manual-archive resolution
 * (08-26-archive-fold-view: listArchivedTasks, resolveActiveTask phase 3).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  listArchivedTasks,
  resolveActiveTask,
} from "../../lib/status-source.js";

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

// --- listArchivedTasks ------------------------------------------------------

test("archive listing groups by month, newest month and newest task first", () => {
  const fx = makeWorkspace({
    archived: {
      "2026-07": {
        "07-01-old": META("old-task"),
        "07-15-mid": META("mid-task"),
      },
      "2026-08": {
        "08-20-late": META("late-task"),
        "08-01-early": META("early-task"),
      },
    },
  });
  try {
    const out = listArchivedTasks(fx.cwd);
    assert.deepEqual(
      out.map((g) => g.month),
      ["2026-08", "2026-07"],
    );
    assert.deepEqual(
      out[0].tasks.map((t) => t.id),
      ["late-task", "early-task"], // id descending within the month
    );
    assert.deepEqual(
      out[1].tasks.map((t) => t.id),
      ["mid-task", "old-task"],
    );
    assert.equal(out[0].tasks[0].status, "completed");
    assert.equal(out[0].truncatedCount, undefined);
  } finally {
    fx.cleanup();
  }
});

test("archive listing uses the meta.id namespace and tolerates faults", () => {
  const fx = makeWorkspace({
    archived: {
      "2026-08": {
        "08-24-dirname": META("custom-id", "completed"),
        "08-25-corrupt": null, // dir without task.json → skipped
        "08-26-empty": { nope: 1 }, // task.json without id/status → skipped
      },
      "not-a-month": { "xx": META("hidden") }, // non yyyy-mm dir → ignored
      "2026-09": {}, // empty month → no group
    },
  });
  try {
    const out = listArchivedTasks(fx.cwd);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].tasks.map((t) => t.id), ["custom-id"]);
  } finally {
    fx.cleanup();
  }
});

test("archive listing: no archive dir → []", () => {
  const fx = makeWorkspace({ tasks: { "08-24-live": META("live", "in_progress") } });
  try {
    assert.deepEqual(listArchivedTasks(fx.cwd), []);
  } finally {
    fx.cleanup();
  }
});

test("archive listing caps per month and discloses the overflow", () => {
  const entries = {};
  for (let i = 0; i < 53; i += 1) {
    entries[`08-${String(i + 1).padStart(2, "0")}-t${i}`] = META(`t${String(i).padStart(2, "0")}`);
  }
  const fx = makeWorkspace({ archived: { "2026-08": entries } });
  try {
    const out = listArchivedTasks(fx.cwd);
    assert.equal(out.length, 1);
    assert.equal(out[0].tasks.length, 50);
    assert.equal(out[0].truncatedCount, 3);
    // visible slice is the newest 50 (ids t52…t03, descending)
    assert.equal(out[0].tasks[0].id, "t52");
    assert.equal(out[0].tasks[49].id, "t03");
  } finally {
    fx.cleanup();
  }
});

test("archive listing keeps only the newest 12 months", () => {
  const archived = {};
  for (let i = 1; i <= 14; i += 1) {
    const month = `2025-${String(i).padStart(2, "0")}`;
    archived[month] = { [`t-${month}`]: META(`task-${month}`) };
  }
  const fx = makeWorkspace({ archived });
  try {
    const out = listArchivedTasks(fx.cwd);
    assert.equal(out.length, 12);
    assert.equal(out[0].month, "2025-12"); // newest kept
    assert.equal(out[11].month, "2025-01");
    assert.equal(out.find((g) => g.month === "2024-12"), undefined);
  } finally {
    fx.cleanup();
  }
});

// --- resolveActiveTask: archive reachability ---------------------------------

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
