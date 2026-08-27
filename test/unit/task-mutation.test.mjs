/**
 * Unit tests for lib/task-mutation.js — the plugin's single gated write
 * (08-27-set-current-task-endpoint). Maps to test-plan-unit.md UT-201…UT-204,
 * UT-207, UT-208, UT-209 (UT-205/206/210 are route-level → test/api/).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  setCurrentTaskPointer,
  validateSetCurrentTask,
  TaskMutationError,
} from "../../lib/task-mutation.js";
import { resolveActiveTask } from "../../lib/status-source.js";
import { computeStatus } from "../../lib/status-route.js";

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/** Trellis workspace with two un-archived tasks (dir name == json id). */
function makeWorkspace() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tmut-"));
  const trellis = path.join(cwd, ".trellis");
  mkdirSync(path.join(trellis, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(trellis, "tasks", "08-24-demo"), { recursive: true });
  mkdirSync(path.join(trellis, "tasks", "08-25-other"), { recursive: true });
  writeFileSync(path.join(trellis, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  for (const dir of ["08-24-demo", "08-25-other"]) {
    writeFileSync(
      path.join(trellis, "tasks", dir, "task.json"),
      JSON.stringify({ id: dir, status: "in_progress", base_branch: "main" }),
    );
  }
  return cwd;
}

const pointerOf = (cwd, sessionId) =>
  path.join(cwd, ".trellis", ".runtime", "sessions", `${sessionId}.json`);

const FIXED_NOW = () => new Date("2026-08-27T12:00:00.000Z");

// ---------------------------------------------------------------------------
// UT-201 legal write → pointer shape + return value
// ---------------------------------------------------------------------------

test("UT-201 legal write produces the canonical pointer shape and echoes the task id", () => {
  const cwd = makeWorkspace();
  try {
    const result = setCurrentTaskPointer({
      workspacePath: cwd,
      sessionId: "S1",
      taskId: "08-24-demo",
      now: FIXED_NOW,
    });
    assert.deepEqual(result, { pointerPath: pointerOf(cwd, "S1"), currentTaskId: "08-24-demo" });
    const data = JSON.parse(readFileSync(pointerOf(cwd, "S1"), "utf-8"));
    assert.equal(data.platform, "dsh");
    assert.equal(data.last_seen_at, "2026-08-27T12:00:00.000Z");
    assert.equal(data.current_task, ".trellis/tasks/08-24-demo");
    assert.equal(data.current_run, null);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-202 unknown fields (and live current_run) preserved
// ---------------------------------------------------------------------------

test("UT-202 existing pointer unknown fields are preserved on rewrite", () => {
  const cwd = makeWorkspace();
  try {
    writeFileSync(
      pointerOf(cwd, "S1"),
      JSON.stringify({
        platform: "other",
        custom_x: 42,
        keep_me: { nested: true },
        current_run: { pid: 7 },
        current_task: ".trellis/tasks/08-25-other",
      }),
    );
    setCurrentTaskPointer({ workspacePath: cwd, sessionId: "S1", taskId: "08-24-demo", now: FIXED_NOW });
    const data = JSON.parse(readFileSync(pointerOf(cwd, "S1"), "utf-8"));
    assert.equal(data.custom_x, 42, "unknown top-level field preserved");
    assert.deepEqual(data.keep_me, { nested: true }, "unknown object field preserved");
    assert.deepEqual(data.current_run, { pid: 7 }, "existing current_run NOT clobbered with null");
    assert.equal(data.platform, "dsh", "platform forced to dsh");
    assert.equal(data.current_task, ".trellis/tasks/08-24-demo");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-203 corrupt JSON → minimal-shape reset, no throw
// ---------------------------------------------------------------------------

test("UT-203 corrupt pointer JSON is reset to the minimal legal shape without throwing", () => {
  const cwd = makeWorkspace();
  try {
    writeFileSync(pointerOf(cwd, "S1"), "{ not json !!!");
    setCurrentTaskPointer({ workspacePath: cwd, sessionId: "S1", taskId: "08-24-demo", now: FIXED_NOW });
    const data = JSON.parse(readFileSync(pointerOf(cwd, "S1"), "utf-8"));
    assert.equal(data.platform, "dsh");
    assert.equal(data.current_run, null);
    assert.equal(data.current_task, ".trellis/tasks/08-24-demo");
    assert.equal(data.last_seen_at, "2026-08-27T12:00:00.000Z");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-204 validation failures → 400-marked error, zero writes
// ---------------------------------------------------------------------------

test("UT-204 invalid args fail with TaskMutationError(400) and leave the pointer untouched", () => {
  const cwd = makeWorkspace();
  try {
    const original = JSON.stringify({ platform: "x", current_task: ".trellis/tasks/08-25-other" });
    writeFileSync(pointerOf(cwd, "S1"), original);

    // missing args
    for (const bad of [
      {},
      { workspacePath: cwd },
      { workspacePath: cwd, sessionId: "S1" },
      { workspacePath: "", sessionId: "S1", taskId: "08-24-demo" },
    ]) {
      assert.throws(
        () => setCurrentTaskPointer(bad),
        (e) => e instanceof TaskMutationError && e.statusCode === 400 && e.message === "missing args",
      );
    }
    // relative workspace path
    assert.throws(
      () => setCurrentTaskPointer({ workspacePath: "relative", sessionId: "S1", taskId: "08-24-demo" }),
      (e) => e instanceof TaskMutationError && e.statusCode === 400,
    );
    // unsafe charsets (path traversal guard)
    for (const [sessionId, taskId] of [["../x", "08-24-demo"], ["S1", "a/b"], ["S1", "../etc"], ["S 1", "08-24-demo"]]) {
      assert.throws(
        () => validateSetCurrentTask({ workspacePath: cwd, sessionId, taskId }),
        (e) => e instanceof TaskMutationError && e.statusCode === 400,
        `sessionId=${sessionId} taskId=${taskId} must be rejected`,
      );
    }
    // well-formed id but no such task dir
    assert.throws(
      () => validateSetCurrentTask({ workspacePath: cwd, sessionId: "S1", taskId: "nope" }),
      (e) => e instanceof TaskMutationError && e.statusCode === 400 && e.message === "task not found",
    );
    // dot-segment guard: "." / ".." PASS the charset regex yet are the
    // classic traversal tokens — a write path must reject them explicitly
    // (check-agent hardening: ".." as taskId resolves to the tasks root)
    for (const [sessionId, taskId] of [["..", "08-24-demo"], ["S1", ".."], ["S1", "."]]) {
      assert.throws(
        () => validateSetCurrentTask({ workspacePath: cwd, sessionId, taskId }),
        (e) => e instanceof TaskMutationError && e.statusCode === 400,
        `sessionId=${sessionId} taskId=${taskId} must be rejected`,
      );
    }
    // zero writes: pointer bytes identical
    assert.equal(readFileSync(pointerOf(cwd, "S1"), "utf-8"), original);
    // and no pointer at all appears for other sessions
    assert.equal(readdirSync(path.join(cwd, ".trellis", ".runtime", "sessions")).length, 1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("UT-204b picker meta.id resolves to its directory name (two-channel id space)", () => {
  const cwd = makeWorkspace();
  try {
    // real-world shape: dir "08-24-foo" carries task.json id "foo"
    mkdirSync(path.join(cwd, ".trellis", "tasks", "08-24-foo"));
    writeFileSync(
      path.join(cwd, ".trellis", "tasks", "08-24-foo", "task.json"),
      JSON.stringify({ id: "foo", status: "planning" }),
    );
    const result = setCurrentTaskPointer({
      workspacePath: cwd,
      sessionId: "S1",
      taskId: "foo",
      now: FIXED_NOW,
    });
    assert.equal(result.currentTaskId, "foo");
    const data = JSON.parse(readFileSync(pointerOf(cwd, "S1"), "utf-8"));
    // pitfalls §4: the pointer references the DIRECTORY name, never the json id
    assert.equal(data.current_task, ".trellis/tasks/08-24-foo");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-207 decision-chain closure after the write
// ---------------------------------------------------------------------------

test("UT-207 after the write the current-task resolution chain picks the new task", () => {
  const cwd = makeWorkspace();
  try {
    // REAL-WORLD FORM (check-agent regression, 08-27 gate): trellis core has
    // ALREADY created this session's pointer, keyed by the raw DSH session id
    // ("session-<uuid>" — live evidence in this repo). The button click must
    // SUPERSEDE it: the write targets the same stem-keyed file, so the
    // chain's exact-match priority ① flips on the very next poll.
    const SID = "session-49f180d3-9179-4271-a3ad-dc5c23a61ad8";
    writeFileSync(
      pointerOf(cwd, SID),
      JSON.stringify({
        platform: "session",
        last_seen_at: "2026-08-27T08:03:21Z",
        current_task: ".trellis/tasks/08-25-other",
        current_run: null,
      }),
    );
    const before = resolveActiveTask(cwd, SID);
    assert.equal(path.basename(before.dir), "08-25-other", "pre-click state follows the existing pointer");

    setCurrentTaskPointer({ workspacePath: cwd, sessionId: SID, taskId: "08-24-demo", now: FIXED_NOW });

    const after = resolveActiveTask(cwd, SID);
    assert.ok(after, "session resolves after the write");
    assert.equal(after.source, "session", "closure via exact-match priority ①, not the fallback");
    assert.equal(path.basename(after.dir), "08-24-demo");
    // unknown fields of the pre-existing pointer survive the switch
    const data = JSON.parse(readFileSync(pointerOf(cwd, SID), "utf-8"));
    assert.equal(data.platform, "dsh");
    assert.equal(data.last_seen_at, "2026-08-27T12:00:00.000Z");

    // payload level: computeStatus (the /api/status core) projects the new task
    const payload = computeStatus({ cwd, sessionId: SID });
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.dirName, "08-24-demo");

    // only ONE pointer file exists for the session — the write superseded the
    // trellis-created pointer instead of spawning an unreadable sibling
    assert.deepEqual(readdirSync(path.join(cwd, ".trellis", ".runtime", "sessions")), [`${SID}.json`]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-208 session isolation — other sessions' pointers byte-identical
// ---------------------------------------------------------------------------

test("UT-208 writing session A's pointer leaves session B's pointer byte-identical", () => {
  const cwd = makeWorkspace();
  try {
    const bPath = pointerOf(cwd, "B");
    const bOriginal = JSON.stringify(
      { platform: "session", last_seen_at: "2026-08-01T00:00:00Z", current_task: ".trellis/tasks/08-25-other", current_run: { pid: 3 } },
    );
    writeFileSync(bPath, bOriginal);
    setCurrentTaskPointer({ workspacePath: cwd, sessionId: "A", taskId: "08-24-demo", now: FIXED_NOW });
    assert.equal(readFileSync(bPath, "utf-8"), bOriginal, "session B pointer untouched");
    assert.ok(existsFile(pointerOf(cwd, "A")), "session A pointer written");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-209 atomicity — tmp+rename in source, tmp cleaned on failure
// ---------------------------------------------------------------------------

test("UT-209 write is tmp+rename (source contract) and failure leaves no tmp residue", () => {
  // source-level contract: the atomic replace primitives are used
  const src = readFileSync(new URL("../../lib/task-mutation.js", import.meta.url), "utf-8");
  assert.match(src, /renameSync/, "renameSync present (atomic replace)");
  assert.match(src, /writeFileSync/, "tmp write via writeFileSync");
  assert.ok(src.includes("// Pointer write pattern borrowed from QianziTech/dsh-trellis-dashboard (MIT)"));

  // behavioral: when the rename target cannot be replaced (pointer path is a
  // DIRECTORY), the write throws AND the same-dir tmp file is cleaned up.
  const cwd = makeWorkspace();
  try {
    const sessionsDir = path.join(cwd, ".trellis", ".runtime", "sessions");
    mkdirSync(pointerOf(cwd, "S1")); // target occupied by a dir → rename fails
    assert.throws(() =>
      setCurrentTaskPointer({ workspacePath: cwd, sessionId: "S1", taskId: "08-24-demo", now: FIXED_NOW }),
    );
    const left = readdirSync(sessionsDir);
    assert.deepEqual(left, ["S1.json"], "no .tmp-* residue after a failed write");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------

function existsFile(p) {
  try {
    readFileSync(p, "utf-8");
    return true;
  } catch {
    return false;
  }
}
