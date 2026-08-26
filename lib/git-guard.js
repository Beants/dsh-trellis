/**
 * Git guardrails for /trellis-status — a pre-finish cleanliness signal.
 *
 * Renders a short "git 护栏" block into the /trellis-status command output:
 * uncommitted-change list (Trellis runtime state filtered out) plus the last
 * few commits, so the model can reconcile "task claims done" against the
 * repository before finish-work. The guard never blocks the host output —
 * every git failure mode degrades to a one-line skip note (see the matrix in
 * the task's prd.md R2).
 *
 * Design notes (vs the sibling project's lib/git.js):
 * - no `modifiedFiles` cross-check — this plugin has no declared-files data
 *   source (the sibling's task tools take that as a JS parameter); dirty
 *   check + recent-commit display covers the "claimed but uncommitted"
 *   threat here.
 * - `exec` is injectable for unit tests (default: promisified execFile).
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Path fragments treated as Trellis/python runtime state, never "dirty". */
export const GUARD_IGNORED_FRAGMENTS = [
  ".trellis/.runtime/",
  "__pycache__/",
];

/**
 * Parse `git status --porcelain` output into {code, path} entries.
 * Handles renames ("R  old -> new" keeps the new path), quoted paths, CRLF.
 *
 * @param {string | null | undefined} stdout raw porcelain output.
 * @returns {{ code: string, path: string }[]}
 */
export function parsePorcelain(stdout) {
  if (!stdout || typeof stdout !== "string") return [];
  const results = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line.length < 3) continue;
    const code = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (!filePath) continue;

    // Rename entries keep the destination ("R  old -> new").
    if (filePath.includes(" -> ")) {
      const parts = filePath.split(" -> ");
      filePath = parts[parts.length - 1].trim();
    }
    // Strip git's quoting and unescape \" inside it.
    if (filePath.startsWith('"') && filePath.endsWith('"') && filePath.length >= 2) {
      filePath = filePath.slice(1, -1).replace(/\\"/g, '"');
    }
    filePath = filePath.replace(/\\/g, "/");
    if (filePath) results.push({ code, path: filePath });
  }
  return results;
}

/**
 * Drop entries whose path is Trellis/python runtime state (never a real
 * dirty file) or a compiled bytecode file.
 *
 * @param {{ code: string, path: string }[]} entries
 * @returns {{ code: string, path: string }[]}
 */
export function filterGuardIgnored(entries) {
  return entries.filter((e) => {
    if (!e || typeof e.path !== "string") return false;
    if (e.path.endsWith(".pyc") || e.path.endsWith(".pyo")) return false;
    return !GUARD_IGNORED_FRAGMENTS.some((frag) => e.path.includes(frag));
  });
}

/**
 * Classify a rejected execFile error into a skip reason.
 * @param {Error & { code?: unknown, killed?: boolean, signal?: string | undefined, stderr?: string }} err
 * @returns {"no-git" | "not-a-repo" | "timeout" | "error"}
 */
function skipReasonOf(err) {
  if (err && err.code === "ENOENT") return "no-git";
  const text = `${err?.message ?? ""}\n${err?.stderr ?? ""}`;
  if (err?.code === 128 || text.includes("not a git repository")) return "not-a-repo";
  if (err?.killed || err?.signal === "SIGTERM") return "timeout";
  return "error";
}

/**
 * Collect the guard facts for one working directory.
 *
 * @param {string} cwd absolute project dir.
 * @param {number} [timeoutMs] per-command timeout (default 2000).
 * @param {(cmd: string, args: string[], opts: object) => Promise<{stdout: string}>} [exec]
 *        injectable executor for tests; defaults to promisified execFile.
 * @returns {Promise<
 *   | { kind: "ok", dirty: { code: string, path: string }[], recent: string[] }
 *   | { kind: "skip", reason: "no-git" | "not-a-repo" | "timeout" | "error" }
 * >}
 */
export async function collectGitGuard(cwd, timeoutMs = 2000, exec = execFileAsync) {
  let statusOut;
  try {
    ({ stdout: statusOut } = await exec(
      "git",
      ["-c", "core.quotepath=false", "status", "--porcelain", "-uall"],
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
    ));
  } catch (err) {
    return { kind: "skip", reason: skipReasonOf(err) };
  }

  const dirty = filterGuardIgnored(parsePorcelain(statusOut));

  // Recent commits are advisory only: any failure here degrades to an empty
  // list rather than skipping the whole guard.
  let recent = [];
  try {
    const { stdout } = await exec("git", ["log", "--oneline", "-n", "5"], {
      cwd,
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    recent = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 5);
  } catch {
    recent = [];
  }

  return { kind: "ok", dirty, recent };
}

/** Max dirty files listed before folding into a "…and N more" line. */
const MAX_DIRTY_LISTED = 15;

const SKIP_TEXT = {
  "no-git": "非 git 仓库，git 护栏跳过",
  "not-a-repo": "非 git 仓库，git 护栏跳过",
  timeout: "git 护栏超时，已跳过",
  error: "git 护栏不可用，已跳过",
};

/**
 * Render the guard block (without the leading header line) for command output.
 *
 * @param {Awaited<ReturnType<collectGitGuard>>} guard
 * @returns {string}
 */
export function renderGitGuard(guard) {
  if (!guard || guard.kind === "skip") {
    return `git 护栏：${SKIP_TEXT[guard?.reason] ?? SKIP_TEXT.error}`;
  }
  const lines = [];
  if (guard.dirty.length === 0) {
    lines.push("git 护栏：✓ 工作区干净");
  } else {
    lines.push(`git 护栏：⚠ ${guard.dirty.length} 个未提交变更`);
    for (const e of guard.dirty.slice(0, MAX_DIRTY_LISTED)) {
      lines.push(`  ${e.code} ${e.path}`);
    }
    if (guard.dirty.length > MAX_DIRTY_LISTED) {
      lines.push(`  …另有 ${guard.dirty.length - MAX_DIRTY_LISTED} 个`);
    }
    lines.push(
      "收尾前请先完成 workflow Phase 3.4 的 commit（任务产物与代码一起提交），再走 /trellis-finish-work。",
    );
  }
  if (guard.recent.length > 0) {
    lines.push("最近提交：");
    for (const r of guard.recent) lines.push(`  ${r}`);
  }
  return lines.join("\n");
}
