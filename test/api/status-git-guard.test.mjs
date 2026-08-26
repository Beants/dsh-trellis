/**
 * Integration tests: /trellis-status (handleStatus) gains the git guard block
 * without changing its success/error semantics. Maps to
 * test-plan-integration.md IT-001…IT-004.
 *
 * Fixtures are real tmpdirs: a minimal `.trellis/scripts/get_context.py` stub
 * plus, where needed, a real `git init` repository (an empty repo with an
 * untracked file exercises both the dirty list and the log-degradation path —
 * `git log` on a commit-less branch fails, which must leave recent=[]).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleStatus } from "../../lib/index.js";

const PYTHON = process.platform === "win32" ? "python" : "python3";

function invocationWith(cwd) {
  return { agent: { session: { header: { cwd, id: "S-test" } } } };
}

function makeWorkspace({ withGit = true, scriptBody = 'print("== SESSION CONTEXT ==")\nprint("ok")\n' } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "gitguard-"));
  mkdirSync(path.join(cwd, ".trellis", "scripts"), { recursive: true });
  writeFileSync(path.join(cwd, ".trellis", "scripts", "get_context.py"), scriptBody);
  if (withGit) {
    execFileSync("git", ["init", "-q"], { cwd });
    writeFileSync(path.join(cwd, "uncommitted.txt"), "dirty");
  }
  return cwd;
}

function cleanup(cwd) {
  rmSync(cwd, { recursive: true, force: true });
}

test("IT-001 /trellis-status output carries guard block, dirty list, and binding hint", async () => {
  const cwd = makeWorkspace();
  try {
    const res = await handleStatus(invocationWith(cwd), PYTHON);
    assert.equal(res.kind, "success");
    assert.ok(res.text.includes("== SESSION CONTEXT =="));
    assert.ok(res.text.includes("TRELLIS_CONTEXT_ID"), "binding hint kept");
    assert.ok(res.text.includes("git 护栏"), "guard header present");
    // fixture has two untracked files: the get_context.py stub + uncommitted.txt
    assert.ok(res.text.includes("⚠ 2 个未提交变更"), "dirty count surfaced");
    assert.ok(res.text.includes("uncommitted.txt"), "dirty file listed");
    assert.ok(res.text.includes("get_context.py"), "stub script also counted as dirty");
    assert.ok(res.text.includes("Phase 3.4"), "commit guidance present");
    // empty repo: git log fails -> recent degrades to [] without a crash
    assert.ok(!res.text.includes("最近提交"));
  } finally {
    cleanup(cwd);
  }
});

test("IT-002 non-workspace error semantics unchanged", async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "gitguard-empty-"));
  try {
    const res = await handleStatus(invocationWith(cwd), PYTHON);
    assert.equal(res.kind, "error");
    assert.ok(res.text.includes("No .trellis workspace"));
  } finally {
    cleanup(cwd);
  }
});

test("IT-003 non-git directory: guard skips, command still succeeds", async () => {
  const cwd = makeWorkspace({ withGit: false });
  try {
    const res = await handleStatus(invocationWith(cwd), PYTHON);
    assert.equal(res.kind, "success");
    assert.ok(res.text.includes("git 护栏"));
    assert.ok(res.text.includes("非 git 仓库"));
  } finally {
    cleanup(cwd);
  }
});

test("IT-004 get_context.py failure keeps its original error semantics", async () => {
  const cwd = makeWorkspace({
    scriptBody: 'import sys\nsys.stderr.write("boom\\n")\nsys.exit(1)\n',
  });
  try {
    const res = await handleStatus(invocationWith(cwd), PYTHON);
    assert.equal(res.kind, "error");
    assert.ok(res.text.includes("get_context.py failed"));
    // the guard must not swallow or mask the script error
    assert.ok(!res.text.includes("git 护栏"));
  } finally {
    cleanup(cwd);
  }
});
