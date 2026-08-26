/**
 * Integration tests: /api/status ships the archive listing on both payload
 * branches and a picker-selected archived task resolves end-to-end.
 * Task 08-26-archive-fold-view IT layer.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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

test("archive field ships on the bound-task branch, newest month first", async () => {
  const cwd = makeProject();
  try {
    const payload = await computeStatus({ cwd, sessionId: "S1", taskId: "" });
    assert.equal(payload.trellis, true);
    assert.ok(Array.isArray(payload.archive));
    assert.deepEqual(
      payload.archive.map((g) => g.month),
      ["2026-08", "2026-07"],
    );
    assert.deepEqual(
      payload.archive[0].tasks.map((t) => t.id),
      ["done-task"],
    );
    assert.equal(payload.archive[0].tasks[0].status, "completed");
    // the live task is NOT in the archive groups
    assert.ok(payload.archive.every((g) => g.tasks.every((t) => t.id !== "live-task")));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("archive field ships on the no-task branch too (picker cold-start)", async () => {
  const cwd = makeProject();
  try {
    // TWO session files with different tasks → the "exactly one session
    // file" fallback refuses to guess, so an unknown sessionId has no task.
    const root = path.join(cwd, ".trellis");
    writeFileSync(
      path.join(root, ".runtime", "sessions", "S2.json"),
      JSON.stringify({ current_task: "08-26-live" }),
    );
    const payload = await computeStatus({ cwd, sessionId: "no-such-session", taskId: "" });
    assert.equal(payload.task, null);
    assert.ok(Array.isArray(payload.archive));
    assert.equal(payload.archive.length, 2);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("picker selects an archived task end-to-end: frozen state, manual-archive source", async () => {
  const cwd = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: () => ({}),
    });
    const res = await (async () => {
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
      await handler(
        { url: `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=S1&taskId=done-task` },
        r,
      );
      return r;
    })();
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.task.id, "done-task");
    assert.equal(payload.task.status, "completed");
    assert.equal(payload.task.source, "manual-archive");
    // the panel still renders: phases/attention are computed for the frozen task
    assert.ok(Array.isArray(payload.phases));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
