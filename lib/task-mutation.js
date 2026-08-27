// Pointer write pattern borrowed from QianziTech/dsh-trellis-dashboard (MIT)
/**
 * dsh-trellis task-mutation — the plugin's SINGLE gated write operation
 * (08-27-set-current-task-endpoint).
 *
 * Writes the per-session current-task pointer
 * `.trellis/.runtime/sessions/<sessionId>.json` with the same semantics
 * as `task.py set_active_task` (platform/current_run/unknown fields
 * preserved, last_seen_at refreshed, current_task referencing the task
 * DIRECTORY name — pitfalls §4). The file is keyed by the BARE session id
 * (stem === sessionId): the resolution chain's first priority is an exact
 * stem === sessionId match (status-source.js resolveActiveTask ①), and
 * trellis core keys the same file by the raw DSH session id
 * (TRELLIS_CONTEXT_ID — live evidence 2026-08-27:
 * `session-<uuid>.json` in this repo). A `dsh_`-prefixed filename would
 * never exact-match and only surface via the fragile single-valid-pointer
 * fallback (check-agent finding, 08-27 gate). The read-only projection invariant is
 * upgraded to "default zero-write + single gated write point": this module
 * is the ONLY place in lib/ allowed to write under `.trellis/` besides the
 * two pre-existing scaffold sites in lib/index.js (mergeGitignore +
 * /trellis-init), enforced by IT-202's write-site counting test.
 *
 * Uses node:fs directly (host-half convention, status-source.js precedent);
 * pitfalls §2's sandboxPolicy rule only constrains a ctx.fs route.
 *
 * Atomicity: same-dir tmp file + renameSync, tmp unlinked on failure — a
 * crashed write never leaves a half-written pointer behind.
 */

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

/** Safe-id whitelist — same charset family as SAFE_TASK_ID (status-data-
 * contract): blocks path traversal ("../x", "a/b") and whitespace ids for
 * BOTH the session key (filename) and the task id (pointer target). */
export const SAFE_MUTATION_ID = /^[A-Za-z0-9._-]+$/;

/** Error carrying the HTTP status the route should answer with. */
export class TaskMutationError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   */
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Resolve a taskId (picker id space: task.json meta.id OR directory name)
 * to its un-archived task directory. Fast path is a direct directory-name
 * hit; otherwise un-archived dirs are scanned by task.json id — the same
 * two-channel lookup resolveActiveTask uses, so a picker value never 400s
 * just because the project uses "08-24-foo/" + "id": "foo" (status-data-
 * contract scenario 2). Returns null when neither channel hits.
 *
 * @returns {string | null} absolute task directory path
 */
function resolveTaskDir(tasksRoot, taskId) {
  const direct = path.join(tasksRoot, taskId);
  if (isDir(direct)) return direct;
  let entries = [];
  try {
    entries = readdirSync(tasksRoot, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === "archive") continue;
    if (entry.name === taskId) return path.join(tasksRoot, entry.name);
    try {
      const raw = readFileSync(path.join(tasksRoot, entry.name, "task.json"), "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed?.id === taskId) return path.join(tasksRoot, entry.name);
    } catch {
      // unreadable/corrupt task.json: keep scanning
    }
  }
  return null;
}

/**
 * Validate a set-current-task request. Throws TaskMutationError(400) on:
 * missing args, non-absolute workspacePath, unsafe sessionId/taskId
 * charset, or a taskId that resolves to no un-archived task directory.
 *
 * @returns {{taskDir: string}} the resolved task directory
 */
export function validateSetCurrentTask({ workspacePath, sessionId, taskId }) {
  if (
    typeof workspacePath !== "string" ||
    workspacePath === "" ||
    typeof sessionId !== "string" ||
    sessionId === "" ||
    typeof taskId !== "string" ||
    taskId === ""
  ) {
    throw new TaskMutationError("missing args", 400);
  }
  if (!path.isAbsolute(workspacePath)) {
    throw new TaskMutationError("workspacePath must be an absolute path", 400);
  }
  if (!SAFE_MUTATION_ID.test(sessionId)) {
    throw new TaskMutationError("invalid sessionId", 400);
  }
  // Dot-segment guard: "." and ".." PASS the charset regex above yet are the
  // classic traversal tokens — for a write path they must 400 explicitly
  // (".." as taskId would resolve to the tasks root itself; as sessionId it
  // would produce a junk "...json" pointer the chain can never hit).
  if (sessionId === "." || sessionId === "..") {
    throw new TaskMutationError("invalid sessionId", 400);
  }
  if (!SAFE_MUTATION_ID.test(taskId)) {
    throw new TaskMutationError("invalid taskId", 400);
  }
  if (taskId === "." || taskId === "..") {
    throw new TaskMutationError("invalid taskId", 400);
  }
  const taskDir = resolveTaskDir(path.join(workspacePath, ".trellis", "tasks"), taskId);
  if (!taskDir) {
    throw new TaskMutationError("task not found", 400);
  }
  return { taskDir };
}

/**
 * Write the per-session current-task pointer (the gated write point).
 *
 * Shape contract (PRD US-001 AC1 + task.py set_active_task parity):
 * - existing pointer parsed; CORRUPT JSON resets to the minimal shape
 *   `{platform:"dsh", current_run:null}` instead of throwing;
 * - ALL unknown fields preserved; `platform` forced to "dsh";
 * - `last_seen_at` = now (ISO); `current_task` = ".trellis/tasks/<dirName>";
 * - `current_run` set to null ONLY when the key is absent (never clobbers
 *   a live run reference).
 *
 * Atomic write: tmp file in the same directory + renameSync; the tmp file
 * is unlinked when either the write or the rename fails.
 *
 * @returns {{pointerPath: string, currentTaskId: string}}
 */
export function setCurrentTaskPointer({ workspacePath, sessionId, taskId, now = () => new Date() }) {
  const { taskDir } = validateSetCurrentTask({ workspacePath, sessionId, taskId });
  const dirName = taskDir.split(path.sep).pop();
  const sessionsDir = path.join(workspacePath, ".trellis", ".runtime", "sessions");
  // stem === sessionId: the chain's exact-match priority ① and trellis core
  // (task.py set_active_task via TRELLIS_CONTEXT_ID) both key this file by
  // the raw session id — no platform prefix on the filename.
  const pointerPath = path.join(sessionsDir, `${sessionId}.json`);

  let existing = null;
  try {
    existing = JSON.parse(readFileSync(pointerPath, "utf-8"));
  } catch {
    // absent OR corrupt JSON → minimal reset shape (US-001 AC2)
    existing = null;
  }
  const data =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...existing }
      : { platform: "dsh", current_run: null };

  data.platform = "dsh";
  data.last_seen_at = now().toISOString();
  data.current_task = `.trellis/tasks/${dirName}`;
  if (!("current_run" in data)) data.current_run = null;

  mkdirSync(sessionsDir, { recursive: true });
  const tmpPath = path.join(sessionsDir, `.tmp-${sessionId}-${process.pid}-${Date.now()}`);
  try {
    writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(tmpPath, pointerPath);
  } catch (error) {
    // never leave a half-written tmp behind (NFR: 失败不留半写文件)
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // best-effort cleanup
    }
    throw error;
  }
  return { pointerPath, currentTaskId: taskId };
}
