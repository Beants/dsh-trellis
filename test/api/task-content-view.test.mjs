/**
 * Integration tests for the task-card content projection
 * (08-27-task-card-content): /api/status task.ac/acDone/acTotal/description
 * + workspaceSessions, task-list sessions annotation (incl. /api/archive),
 * the zero-write invariant, and the rebuilt client bundle markers.
 * Maps to test-plan-integration.md UT-110 / IT-101…IT-104 (IT-105 is the
 * full-suite green run itself). Follows the fake-handler style of
 * test/api/status-route.test.mjs / archive-view.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeStatus, createStatusRouteHandler } from "../../lib/status-route.js";

/**
 * Fixture: task dir name ≠ task.json id (real-world shape — pointer side
 * references DIRECTORY names per pitfalls §4), prd.md with a Goal section
 * and CRLF/mixed checkboxes, developer workspace with index + journals,
 * dsh_* session pointers (valid / path-form / corrupt / stale) plus one
 * repo-style session file the reverse lookup must ignore.
 */
function makeContentProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-cv-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "08-27-demo"), { recursive: true });
  mkdirSync(path.join(root, "workspace", "alice"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  writeFileSync(path.join(root, ".developer"), "name=alice\ninitialized_at=2026-08-27T00:00:00\n");

  const sessions = path.join(root, ".runtime", "sessions");
  writeFileSync(path.join(sessions, "S1.json"), JSON.stringify({ current_task: "08-27-demo" }));
  writeFileSync(path.join(sessions, "dsh_win1.json"), JSON.stringify({ current_task: "08-27-demo" }));
  writeFileSync(
    path.join(sessions, "dsh_win2.json"),
    JSON.stringify({ current_task: ".trellis/tasks/08-27-demo" }),
  );
  writeFileSync(path.join(sessions, "dsh_broken.json"), "{ not json !!!");
  writeFileSync(path.join(sessions, "dsh_stale.json"), JSON.stringify({ current_task: "gone-task" }));

  const taskDir = path.join(root, "tasks", "08-27-demo");
  writeFileSync(
    path.join(taskDir, "task.json"),
    JSON.stringify({
      id: "demo-task", // ≠ dir name — the two-namespace guard shape
      status: "in_progress",
      base_branch: "main",
      meta: { prd_confirmed: true },
    }),
  );
  writeFileSync(
    path.join(taskDir, "prd.md"),
    [
      "# Demo task",
      "",
      "## Goal",
      "Ship the card content projection.",
      "",
      "## Acceptance Criteria",
      "",
      "- [ ] first item\r\n- [x] second item\r\n- [X] third item",
      "",
    ].join("\n"),
  );

  const dev = path.join(root, "workspace", "alice");
  writeFileSync(path.join(dev, "index.md"), `# alice index\n\n${"I".repeat(2000)}`);
  writeFileSync(path.join(dev, "journal-1.md"), "session one\nline two\n");
  writeFileSync(path.join(dev, "journal-2.md"), "session two latest");
  return { cwd, root, taskDir };
}

/** Archive-flavored fixture: one archived task a dsh pointer still names. */
function makeArchiveProject() {
  const { cwd, root } = makeContentProject();
  mkdirSync(path.join(root, "tasks", "archive", "2026-08", "08-20-old"), { recursive: true });
  writeFileSync(
    path.join(root, "tasks", "archive", "2026-08", "08-20-old", "task.json"),
    JSON.stringify({ id: "old-task", status: "completed", meta: { prd_confirmed: true } }),
  );
  writeFileSync(
    path.join(root, ".runtime", "sessions", "dsh_hist.json"),
    JSON.stringify({ current_task: "08-20-old" }),
  );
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

// --- UT-110 / IT-101: /api/status carries the content projection -----------------

test("UT-110/IT-101 /api/status 含 ac/acDone/acTotal/description 与 workspaceSessions", async () => {
  const fx = makeContentProject();
  try {
    const payload = await computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "" });
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.id, "demo-task");
    // US-001 AC1: three checkbox states + CRLF tolerated
    assert.deepEqual(payload.task.ac, [
      { done: false, text: "first item" },
      { done: true, text: "second item" },
      { done: true, text: "third item" },
    ]);
    assert.equal(payload.task.acDone, 2);
    assert.equal(payload.task.acTotal, 3);
    // US-001 AC2: Goal section wins
    assert.equal(payload.task.description, "Ship the card content projection.");

    // US-002 AC1: workspaceSessions with capped index + newest-3 journals
    assert.equal(payload.workspaceSessions.index.length, 1200);
    assert.deepEqual(
      payload.workspaceSessions.journals.map((j) => j.file),
      ["journal-2.md", "journal-1.md"],
    );
    assert.equal(payload.workspaceSessions.journals[1].lineCount, 2);

    // US-003 AC1: task-list rows annotated via the DIRECTORY-name pointer
    // match (raw-stem S1 + dsh_win1 + dsh_win2 path-form all count —
    // 08-27 check alignment: raw stems are the set-current-task write
    // namespace; broken/stale ignored)
    const row = payload.tasks.find((t) => t.id === "demo-task");
    assert.deepEqual(row.sessions, ["S1", "win1", "win2"]);
    // stale pointer produced no orphan list entry
    assert.ok(!payload.tasks.some((t) => t.id === "gone-task"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-101b 无任务分支也携带 workspaceSessions；缺失开发者目录 → null", async () => {
  const fx = makeContentProject();
  try {
    rmSync(path.join(fx.root, "tasks"), { recursive: true, force: true });
    rmSync(path.join(fx.root, ".runtime", "sessions"), { recursive: true, force: true });
    const payload = await computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "" });
    assert.equal(payload.task, null);
    assert.ok(payload.workspaceSessions); // still attempted on the no-task branch
    assert.equal(payload.workspaceSessions.index.length, 1200);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
  const bare = makeContentProject();
  try {
    rmSync(path.join(bare.root, "workspace"), { recursive: true, force: true });
    // no prd.md → the content projection degrades to empty, never fabricated
    rmSync(path.join(bare.taskDir, "prd.md"), { force: true });
    const payload = await computeStatus({ cwd: bare.cwd, sessionId: "S1", taskId: "" });
    assert.equal(payload.workspaceSessions, null);
    // missing prd-side content stays empty, never fabricated (US-001 AC3)
    assert.deepEqual(payload.task.ac, []);
    assert.equal(payload.task.acTotal, 0);
    assert.equal(payload.task.description, "");
  } finally {
    rmSync(bare.cwd, { recursive: true, force: true });
  }
});

// --- IT-102: archive listing rows carry sessions; stale pointers orphan-free -----

test("IT-102 /api/archive 条目带 sessions 且 stale 指针无孤儿条目", async () => {
  const cwd = makeArchiveProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: () => ({}) });
    const res = await call(handler, `/trellis-card/api/archive?cwd=${encodeURIComponent(cwd)}`);
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.total, 1);
    const old = payload.groups[0].tasks[0];
    assert.equal(old.id, "old-task");
    assert.deepEqual(old.sessions, ["hist"]); // dsh_hist → 08-20-old (dir name)
    // the stale "gone-task" pointer never materializes as an entry
    const ids = payload.groups.flatMap((g) => g.tasks.map((t) => t.id));
    assert.deepEqual(ids, ["old-task"]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// --- IT-103: zero-write invariant -------------------------------------------------

test("IT-103 只读不变量：task-content 零 write 调用；请求不落新文件", async () => {
  // grep-level guard: the module never writes (comment-safe pattern — only
  // real mutation-API usages match, prose mentions do not)
  const src = readFileSync(fileURLToPath(new URL("../../lib/task-content.js", import.meta.url)), "utf-8");
  assert.ok(!/\.writeText\s*\(|writeFileSync|appendFileSync|mkdirSync|rmSync\(/.test(src), "task-content.js must be read-only");
  // behavior-level guard: a full content-projected request leaves the tree
  // byte-identical (same walk as IT-005, extended over the new read paths)
  const fx = makeContentProject();
  const snap = (dir) => {
    const out = [];
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else out.push(p);
      }
    };
    walk(dir);
    return out.sort();
  };
  try {
    const before = snap(fx.cwd);
    await computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "" });
    const after = snap(fx.cwd);
    assert.deepEqual(after, before);
    // prd.md content untouched (checkbox states never rewritten)
    assert.match(
      readFileSync(path.join(fx.taskDir, "prd.md"), "utf-8"),
      /- \[ \] first item/,
    );
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- IT-104: rebuilt bundle carries the AC / journal markers ----------------------

test("IT-104 lib/client.js 含 AC 区与 journal 区标识；wrapper 头完好", () => {
  const bundle = readFileSync(fileURLToPath(new URL("../../lib/client.js", import.meta.url)), "utf-8");
  // AC section (self-drawn rows) + journal section markers survive the build
  // (non-ASCII labels are \u-escaped by esbuild's default ascii charset —
  // the class-name markers are the stable grep surface, per IT-104 wording)
  assert.ok(bundle.includes("tc-ac-row"), "AC row class missing from bundle");
  assert.ok(bundle.includes("tc-journal-box"), "journal box class missing from bundle");
  // client-bundle-contract: the lazy-CJS wrapper shape is intact
  assert.match(bundle, /^window\.__ModuleLoader__\.load\(\{\n\tid: "dsh-trellis",/);
  assert.ok(bundle.includes("return module.exports;"));
});
