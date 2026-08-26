/**
 * Unit tests for lib/git-guard.js. Maps to test-plan-unit.md UT-001…UT-010.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  GUARD_IGNORED_FRAGMENTS,
  collectGitGuard,
  filterGuardIgnored,
  parsePorcelain,
  renderGitGuard,
} from "../../lib/git-guard.js";

// ---------------------------------------------------------------------------
// parsePorcelain
// ---------------------------------------------------------------------------

test("UT-001 parsePorcelain parses plain entries", () => {
  const out = parsePorcelain(" M lib/index.js\n?? test/\n");
  assert.deepEqual(out, [
    { code: " M", path: "lib/index.js" },
    { code: "??", path: "test/" },
  ]);
});

test("UT-002 parsePorcelain keeps the destination of renames", () => {
  const out = parsePorcelain("R  old/name.js -> new/name.js");
  assert.deepEqual(out, [{ code: "R ", path: "new/name.js" }]);
});

test("UT-003 parsePorcelain unquotes paths and survives CRLF", () => {
  const out = parsePorcelain('?? "path with space/\u6587\u4ef6\u540d.md"\r\n');
  assert.deepEqual(out, [{ code: "??", path: "path with space/文件名.md" }]);
});

test("UT-004 parsePorcelain tolerates empty and malformed input", () => {
  assert.deepEqual(parsePorcelain(""), []);
  assert.deepEqual(parsePorcelain(null), []);
  assert.deepEqual(parsePorcelain(undefined), []);
  assert.deepEqual(parsePorcelain("x\nab\n"), []);
});

// ---------------------------------------------------------------------------
// filterGuardIgnored
// ---------------------------------------------------------------------------

test("UT-005 filterGuardIgnored drops Trellis runtime and bytecode, keeps real files", () => {
  const entries = [
    { code: "??", path: ".trellis/.runtime/sessions/a.json" },
    { code: "??", path: "lib/__pycache__/x.pyc" },
    { code: " M", path: "lib/x.pyc" },
    { code: " M", path: "lib/real.js" },
  ];
  assert.deepEqual(filterGuardIgnored(entries), [{ code: " M", path: "lib/real.js" }]);
  // documented fragments stay in sync with the filter
  assert.ok(GUARD_IGNORED_FRAGMENTS.includes(".trellis/.runtime/"));
  assert.ok(GUARD_IGNORED_FRAGMENTS.includes("__pycache__/"));
});

// ---------------------------------------------------------------------------
// collectGitGuard with an injectable exec
// ---------------------------------------------------------------------------

/** Build a stub exec keyed by the subcommand in args. */
function stubExec(bySub) {
  return (cmd, args) => {
    const sub = args.find((a) => a === "status" || a === "log");
    const impl = bySub[sub];
    if (!impl) return Promise.reject(new Error(`unexpected subcommand ${sub}`));
    return impl();
  };
}

test("UT-006 collectGitGuard returns ok with dirty and capped recent", async () => {
  const exec = stubExec({
    status: async () => ({ stdout: " M lib/a.js\n M lib/b.js\n" }),
    log: async () => ({
      stdout: ["c1 m1", "c2 m2", "c3 m3", "c4 m4", "c5 m5", "c6 m6"].join("\n"),
    }),
  });
  const guard = await collectGitGuard("/proj", 2000, exec);
  assert.equal(guard.kind, "ok");
  assert.equal(guard.dirty.length, 2);
  assert.equal(guard.recent.length, 5); // capped at 5
  assert.equal(guard.recent[0], "c1 m1");
});

test("UT-007 collectGitGuard skips on non-repo (exit 128)", async () => {
  const err = Object.assign(new Error("git failed"), { code: 128, stderr: "fatal: not a git repository" });
  const exec = stubExec({ status: () => Promise.reject(err) });
  const guard = await collectGitGuard("/proj", 2000, exec);
  assert.deepEqual(guard, { kind: "skip", reason: "not-a-repo" });
});

test("UT-008 collectGitGuard skips on timeout (killed/SIGTERM)", async () => {
  const err = Object.assign(new Error("spawn killed"), { killed: true, signal: "SIGTERM" });
  const exec = stubExec({ status: () => Promise.reject(err) });
  const guard = await collectGitGuard("/proj", 2000, exec);
  assert.deepEqual(guard, { kind: "skip", reason: "timeout" });
});

test("UT-009 collectGitGuard skips when git binary is missing (ENOENT)", async () => {
  const err = Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" });
  const exec = stubExec({ status: () => Promise.reject(err) });
  const guard = await collectGitGuard("/proj", 2000, exec);
  assert.deepEqual(guard, { kind: "skip", reason: "no-git" });
});

test("collectGitGuard: log failure degrades to empty recent, guard stays ok", async () => {
  const exec = stubExec({
    status: async () => ({ stdout: "" }),
    log: () => Promise.reject(Object.assign(new Error("no commits yet"), { code: 128 })),
  });
  const guard = await collectGitGuard("/proj", 2000, exec);
  assert.equal(guard.kind, "ok");
  assert.deepEqual(guard.dirty, []);
  assert.deepEqual(guard.recent, []);
});

// ---------------------------------------------------------------------------
// renderGitGuard
// ---------------------------------------------------------------------------

test("UT-010 renderGitGuard renders clean / dirty / skip blocks", () => {
  const clean = renderGitGuard({ kind: "ok", dirty: [], recent: ["abc1234 feat: x"] });
  assert.ok(clean.includes("✓ 工作区干净"));
  assert.ok(clean.includes("abc1234 feat: x"));

  const dirty = renderGitGuard({
    kind: "ok",
    dirty: [
      { code: " M", path: "lib/index.js" },
      { code: "??", path: "test/new/" },
    ],
    recent: [],
  });
  assert.ok(dirty.includes("⚠ 2 个未提交变更"));
  assert.ok(dirty.includes("M lib/index.js"));
  assert.ok(dirty.includes("Phase 3.4"));

  const skip = renderGitGuard({ kind: "skip", reason: "not-a-repo" });
  assert.ok(skip.includes("非 git 仓库"));

  const timeout = renderGitGuard({ kind: "skip", reason: "timeout" });
  assert.ok(timeout.includes("超时"));

  const fallback = renderGitGuard(null);
  assert.ok(fallback.includes("git 护栏"));
});
