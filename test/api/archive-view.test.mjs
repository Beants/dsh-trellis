/**
 * Integration tests: /api/archive (on-demand paginated history listing) and
 * the /api/status payload contract change (archive array removed,
 * archiveTotal dir count added on both branches).
 * Task 08-26-archive-on-demand IT layer.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { computeStatus, createStatusRouteHandler } from "../../lib/status-route.js";

function makeProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-arcapi-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "08-26-live"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "archive", "2026-08", "08-24-done"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "archive", "2026-07", "07-10-older"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  writeFileSync(
    path.join(root, ".runtime", "sessions", "S1.json"),
    JSON.stringify({ current_task: "08-26-live" }),
  );
  writeFileSync(
    path.join(root, "tasks", "08-26-live", "task.json"),
    JSON.stringify({ id: "live-task", status: "in_progress", base_branch: "main",
      meta: { prd_confirmed: true, rollbacks: { phase: "implement", count: 0 } } }),
  );
  writeFileSync(path.join(root, "tasks", "08-26-live", "prd.md"), "x");
  writeFileSync(
    path.join(root, "tasks", "archive", "2026-08", "08-24-done", "task.json"),
    JSON.stringify({ id: "done-task", status: "completed", base_branch: "main",
      meta: { prd_confirmed: true } }),
  );
  writeFileSync(
    path.join(root, "tasks", "archive", "2026-07", "07-10-older", "task.json"),
    JSON.stringify({ id: "older-task", status: "completed", base_branch: "main",
      meta: { prd_confirmed: true } }),
  );
  return cwd;
}

/** 12-task archive fixture spread over two months (see unit UT-001 for shape).
 * Dir mtimes are PINNED (t1 newest, 1h steps) — the at-desc sort would
 * otherwise see creation-order mtime drift and make paging flaky. */
function makePagedProject() {
  const cwd = makeProject();
  const root = path.join(cwd, ".trellis");
  rmSync(path.join(root, "tasks", "archive"), { recursive: true, force: true });
  const base = Date.parse("2026-08-26T12:00:00Z");
  let k = 0;
  const make = (month, name, id) => {
    const dir = path.join(root, "tasks", "archive", month, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "task.json"),
      JSON.stringify({ id, status: "completed" }));
    const d = new Date(base - k * 3600_000);
    k += 1;
    utimesSync(dir, d, d);
  };
  for (let i = 1; i <= 7; i += 1) {
    make("2026-08", `08-${String(31 - (i - 1) * 5).padStart(2, "0")}-t${i}`, `t${String(i).padStart(2, "0")}`);
  }
  for (let i = 8; i <= 12; i += 1) {
    make("2026-07", `07-${String(30 - (i - 8) * 7).padStart(2, "0")}-t${i}`, `t${String(i).padStart(2, "0")}`);
  }
  return cwd;
}

async function call(handler, url) {
  const r = {
    statusCode: 0,
    body: "",
    writeHead(code) {
      this.statusCode = code;
    },
    end(chunk) {
      if (chunk !== undefined) this.body += chunk;
    },
  };
  await handler({ url }, r);
  return r;
}

const flatIds = (groups) => groups.flatMap((g) => g.tasks.map((t) => t.id));

// IT-001
test("/api/archive default params: shape, ordering, live-task isolation", async () => {
  const cwd = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: () => ({}) });
    const res = await call(handler, `/trellis-card/api/archive?cwd=${encodeURIComponent(cwd)}`);
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.limit, 10);
    assert.equal(payload.offset, 0);
    assert.equal(payload.total, 2);
    assert.deepEqual(
      payload.groups.map((g) => g.month),
      ["2026-08", "2026-07"],
    );
    assert.equal(payload.groups[0].tasks[0].id, "done-task");
    assert.equal(payload.groups[0].tasks[0].status, "completed");
    assert.match(payload.groups[0].tasks[0].at, /^\d{4}-\d{2}-\d{2}T/);
    // the live task is NOT in the archive groups
    assert.ok(payload.groups.every((g) => g.tasks.every((t) => t.id !== "live-task")));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// IT-002
test("/api/archive offset paging end-to-end over 12 archived tasks", async () => {
  const cwd = makePagedProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: () => ({}) });
    const q = `cwd=${encodeURIComponent(cwd)}`;
    const p1 = JSON.parse((await call(handler, `/trellis-card/api/archive?${q}`)).body);
    const p2 = JSON.parse(
      (await call(handler, `/trellis-card/api/archive?${q}&limit=10&offset=10`)).body,
    );
    assert.equal(p1.total, 12);
    assert.equal(flatIds(p1.groups).length, 10);
    const second = flatIds(p2.groups);
    assert.deepEqual(second, ["t11", "t12"]);
    const union = new Set([...flatIds(p1.groups), ...second]);
    assert.equal(union.size, 12);
    // clamped values are echoed verbatim
    assert.equal(p2.limit, 10);
    assert.equal(p2.offset, 10);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// IT-003
test("/api/status payload: no archive key, archiveTotal on BOTH branches; 0 when empty", async () => {
  const cwd = makeProject();
  try {
    // task branch
    const bound = await computeStatus({ cwd, sessionId: "S1", taskId: "" });
    assert.equal(bound.trellis, true);
    assert.ok(!("archive" in bound), "archive key must be gone from the payload");
    assert.equal(bound.archiveTotal, 2);
    // no-task branch: two session pointers → the exactly-one fallback refuses
    writeFileSync(
      path.join(cwd, ".trellis", ".runtime", "sessions", "S2.json"),
      JSON.stringify({ current_task: "08-26-live" }),
    );
    const noTask = await computeStatus({ cwd, sessionId: "no-such-session", taskId: "" });
    assert.equal(noTask.task, null);
    assert.ok(!("archive" in noTask));
    assert.equal(noTask.archiveTotal, 2);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  const empty = makeProject();
  try {
    rmSync(path.join(empty, ".trellis", "tasks", "archive"), { recursive: true, force: true });
    const payload = await computeStatus({ cwd: empty, sessionId: "S1", taskId: "" });
    assert.equal(payload.archiveTotal, 0);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

// IT-004
test("/api/archive rejects non-absolute / missing cwd with 400", async () => {
  const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: () => ({}) });
  const rel = await call(handler, "/trellis-card/api/archive?cwd=relative/path");
  assert.equal(rel.statusCode, 400);
  assert.equal(JSON.parse(rel.body).error, "cwd must be an absolute path");
  const missing = await call(handler, "/trellis-card/api/archive");
  assert.equal(missing.statusCode, 400);
  assert.equal(JSON.parse(missing.body).error, "cwd must be an absolute path");
});

// IT-005
test("picker selects an archived task end-to-end: frozen state, manual-archive source", async () => {
  const cwd = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: () => ({}),
    });
    const res = await call(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=S1&taskId=done-task`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.task.id, "done-task");
    assert.equal(payload.task.status, "completed");
    assert.equal(payload.task.source, "manual-archive");
    // the panel still renders: phases/attention are computed for the frozen task
    assert.ok(Array.isArray(payload.phases));
    // selecting an archived task does NOT require the archive listing
    assert.ok(!("archive" in payload));
    assert.equal(payload.archiveTotal, 2);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// IT-006
test("/api/archive echoes clamped limit (500→100, abc→10)", async () => {
  const cwd = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: () => ({}) });
    const q = `cwd=${encodeURIComponent(cwd)}`;
    const high = JSON.parse((await call(handler, `/trellis-card/api/archive?${q}&limit=500`)).body);
    assert.equal(high.limit, 100);
    assert.ok(flatIds(high.groups).length <= high.total);
    const junk = JSON.parse((await call(handler, `/trellis-card/api/archive?${q}&limit=abc`)).body);
    assert.equal(junk.limit, 10);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
