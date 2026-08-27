/**
 * Unit tests for lib/task-content.js (08-27-task-card-content).
 * Maps to test-plan-unit.md UT-101…UT-109: parseAc / extractGoal /
 * readWorkspaceSessions / reverseSessionLookup pure+fs fixtures on tmpdirs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  extractGoal,
  parseAc,
  readWorkspaceSessions,
  reverseSessionLookup,
} from "../../lib/task-content.js";

function tmpRoot() {
  return mkdtempSync(path.join(tmpdir(), "tsc-content-"));
}

// --- UT-101: three checkbox states + CRLF --------------------------------------

test("UT-101 parseAc 三态 + CRLF 行尾", () => {
  const md = "- [ ] alpha\r\n- [x] beta\r\n- [X] gamma\nplain line\n";
  assert.deepEqual(parseAc(md), [
    { done: false, text: "alpha" },
    { done: true, text: "beta" },
    { done: true, text: "gamma" },
  ]);
});

// --- UT-102: fenced code blocks are skipped -------------------------------------

test("UT-102 parseAc 围栏代码块内的 checkbox 不计入", () => {
  const md = [
    "- [ ] real one",
    "```",
    "- [ ] inside fence",
    "- [x] also inside",
    "```",
    "- [x] after fence",
    "~~~",
    "- [ ] tilde fence",
    "~~~",
  ].join("\n");
  assert.deepEqual(parseAc(md), [
    { done: false, text: "real one" },
    { done: true, text: "after fence" },
  ]);
});

// --- UT-103: Goal section extraction + caps + fallbacks --------------------------

test("UT-103 extractGoal：## Goal 段 ≤400；无 Goal 回退标题 ≤200；再回退首行", () => {
  // Goal section wins; blank lines skipped; section ends at next ## heading
  const withGoal = "# Title\n\n## Goal\nfirst line\n\nsecond line\n\n## Next\n- [ ] x\n";
  assert.equal(extractGoal(withGoal), "first line\nsecond line");

  // 400-char cap on the Goal join
  const long = `## Goal\n${"g".repeat(600)}\n`;
  assert.equal(extractGoal(long).length, 400);

  // no Goal → first heading text, 200-char cap, # markers stripped
  const headingOnly = `# ${"h".repeat(300)}\nbody\n`;
  const viaHeading = extractGoal(headingOnly);
  assert.equal(viaHeading.length, 200);
  assert.ok(!/^#/.test(viaHeading));

  // no heading at all → first non-empty line
  assert.equal(extractGoal("\n\nplain first line\nrest\n"), "plain first line");
});

// --- UT-104: empty / missing inputs never throw ---------------------------------

test("UT-104 无 prd / 无 checkbox → 空值不抛", () => {
  assert.deepEqual(parseAc(""), []);
  assert.deepEqual(parseAc("no checkbox here\nnothing\n"), []);
  assert.equal(extractGoal(""), "");
  // caller contract (computeStatus): missing prd.md becomes "" before parsing
  assert.deepEqual(parseAc(null ?? ""), []);
});

// --- UT-105: index + newest 3 journals with caps --------------------------------

test("UT-105 readWorkspaceSessions：index 1200 + 最新 3 journal 各 1500 + 行数", () => {
  const root = tmpRoot();
  try {
    const dev = path.join(root, "workspace", "alice");
    mkdirSync(dev, { recursive: true });
    writeFileSync(path.join(dev, "index.md"), "I".repeat(2000));
    writeFileSync(path.join(dev, "journal-1.md"), "one\nline\n");
    writeFileSync(path.join(dev, "journal-2.md"), "two");
    writeFileSync(path.join(dev, "journal-10.md"), "J".repeat(2000));
    writeFileSync(path.join(dev, "journal-3.md"), "three\nrows\nhere\n");
    writeFileSync(path.join(dev, "journal-x.md"), "ignored shape\n");
    writeFileSync(path.join(dev, "notes.txt"), "not a journal\n");

    const out = readWorkspaceSessions(root, "alice");
    assert.equal(out.index.length, 1200);
    assert.deepEqual(
      out.journals.map((j) => j.file),
      ["journal-10.md", "journal-3.md", "journal-2.md"], // N desc, take 3
    );
    const j10 = out.journals[0];
    assert.equal(j10.excerpt.length, 1500);
    assert.equal(j10.lineCount, 1); // single (huge) line
    assert.equal(out.journals[1].lineCount, 3);
    assert.equal(out.journals[2].lineCount, 1); // no trailing newline
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// --- UT-106: missing dir → null; empty files keep their fields -------------------

test("UT-106 目录缺失 → null；空文件 → 空串 + 0 行", () => {
  const root = tmpRoot();
  try {
    assert.equal(readWorkspaceSessions(root, "nobody"), null);
    assert.equal(readWorkspaceSessions(root, ""), null);
    assert.equal(readWorkspaceSessions(root, null), null);

    const dev = path.join(root, "workspace", "bob");
    mkdirSync(dev, { recursive: true });
    writeFileSync(path.join(dev, "journal-1.md"), "");
    const out = readWorkspaceSessions(root, "bob");
    // dir exists → object (not null); missing index.md → null field
    assert.deepEqual(out, { index: null, journals: [{ file: "journal-1.md", lineCount: 0, excerpt: "" }] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// --- UT-107: developer name traversal is basename-sanitized ----------------------

test("UT-107 开发者名 ../../etc → basename 净化后仍在 workspace/ 内", () => {
  const root = tmpRoot();
  try {
    const dev = path.join(root, "workspace", "etc");
    mkdirSync(dev, { recursive: true });
    writeFileSync(path.join(dev, "index.md"), "inside workspace");
    // a traversal payload collapses onto workspace/etc — the read lands
    // INSIDE the workspace tree, never on /etc or a parent directory
    const out = readWorkspaceSessions(root, "../../etc");
    assert.equal(out.index, "inside workspace");
    assert.equal(out.journals.length, 0);
    // absolute payload collapses the same way
    assert.equal(readWorkspaceSessions(root, "/etc").index, "inside workspace");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// --- UT-108: multiple pointers to one task → deduped session ids -----------------

test("UT-108 多指针指向同任务 → sessions 去重数组", () => {
  const root = tmpRoot();
  try {
    const sessions = path.join(root, "sessions");
    mkdirSync(sessions, { recursive: true });
    writeFileSync(path.join(sessions, "dsh_alpha.json"), JSON.stringify({ current_task: "task-x" }));
    // path-form reference: tail segment is the dir name (pitfalls §4)
    writeFileSync(
      path.join(sessions, "dsh_beta.json"),
      JSON.stringify({ current_task: ".trellis/tasks/task-x" }),
    );
    writeFileSync(path.join(sessions, "dsh_gamma.json"), JSON.stringify({ current_task: "task-y" }));

    const map = reverseSessionLookup(sessions, ["task-x", "task-y"]);
    assert.deepEqual(map.get("task-x"), ["alpha", "beta"]);
    assert.deepEqual(map.get("task-y"), ["gamma"]);
    // dedup guarantee: every array holds unique ids
    for (const ids of map.values()) assert.equal(new Set(ids).size, ids.length);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// --- UT-109: stale pointers ignored; corrupt JSON skipped -------------------------

test("UT-109 stale 指针忽略；损坏 JSON 跳过且其余正常", () => {
  const root = tmpRoot();
  try {
    const sessions = path.join(root, "sessions");
    mkdirSync(sessions, { recursive: true });
    writeFileSync(path.join(sessions, "dsh_ok.json"), JSON.stringify({ current_task: "known" }));
    writeFileSync(path.join(sessions, "dsh_broken.json"), "{ not json !!!");
    writeFileSync(path.join(sessions, "dsh_stale.json"), JSON.stringify({ current_task: "gone-task" }));
    writeFileSync(path.join(sessions, "dsh_empty.json"), JSON.stringify({}));
    // raw-stem pointers count too (trellis core / the set-current-task write
    // path key pointers by the bare session id — 08-27 check alignment);
    // atomic-write tmp files never do
    writeFileSync(path.join(sessions, "session-9.json"), JSON.stringify({ current_task: "known" }));
    writeFileSync(path.join(sessions, ".tmp-x-123.json"), JSON.stringify({ current_task: "known" }));

    const map = reverseSessionLookup(sessions, ["known"]);
    assert.deepEqual([...map.get("known")].sort(), ["ok", "session-9"]); // broken/stale/empty/tmp dropped
    assert.ok(!map.has("gone-task")); // stale pointer → no orphan entry
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// --- guard: missing sessions dir / null known set never throw --------------------

test("UT-109b 会话目录缺失 → 空 Map 不抛", () => {
  const root = tmpRoot();
  try {
    assert.equal(reverseSessionLookup(path.join(root, "nope"), ["a"]).size, 0);
    assert.equal(reverseSessionLookup(path.join(root, "nope"), null).size, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
