/**
 * Unit tests for lib/usage-telemetry.js (+ apply-level UT-008) — maps to
 * test-plan-unit.md UT-001…UT-009 of task 08-27-usage-telemetry.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createUsageTracker,
  toRel,
  normSep,
  agentIdOf,
  emptyUsage,
} from "../../lib/usage-telemetry.js";
import { apply, Config } from "../../lib/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

const WS = "/proj/ws";
const actor = (id) => ({ agent: { id } });

// ---------------------------------------------------------------------------
// UT-001 / UT-002: fs/observed interest filtering
// ---------------------------------------------------------------------------

test("UT-001 fs/observed hitting the three interest dirs records path/rel/at/sessionId", () => {
  const t = createUsageTracker();
  for (const p of [
    "/proj/ws/.trellis/spec/dsh-plugin/webserver-route-contract.md",
    "/proj/ws/.agents/skills/lark-doc/SKILL.md",
    "/proj/ws/.dsh/skills/trellis-start/SKILL.md",
  ]) {
    t.handleFsObserved({ displayPath: p }, {}, actor("S1"));
  }
  const { specReads } = t.usageFor(WS, "S1");
  assert.equal(specReads.length, 3);
  for (const r of specReads) {
    assert.ok(r.path.startsWith("/proj/ws/"));
    assert.match(r.at, ISO_RE);
    assert.equal(r.sessionId, "S1");
    assert.ok(r.rel.startsWith(".trellis/") || r.rel.startsWith(".agents/") || r.rel.startsWith(".dsh/"));
  }
});

test("UT-002 non-interest paths are not recorded", () => {
  const t = createUsageTracker();
  t.handleFsObserved({ displayPath: "/proj/ws/src/foo.js" }, {}, actor("S1"));
  t.handleFsObserved({ displayPath: "/proj/ws/lib/index.js" }, {}, actor("S1"));
  t.handleFsObserved({ displayPath: "/proj/ws/.trellis/tasks/08-27-x/prd.md" }, {}, actor("S1"));
  t.handleFsObserved({}, {}, actor("S1"));
  assert.deepEqual(t.usageFor(WS, "S1").specReads, []);
});

// ---------------------------------------------------------------------------
// UT-003: ring-buffer truncation
// ---------------------------------------------------------------------------

test("UT-003 buffer over 40 drops the oldest (unshift + truncate)", () => {
  const t = createUsageTracker();
  for (let i = 0; i < 45; i++) {
    t.handleFsObserved({ displayPath: `/proj/ws/.trellis/spec/s${i}.md` }, {}, actor("S1"));
  }
  const { specReads } = t.usageFor(WS, "S1");
  assert.equal(specReads.length, 40);
  // newest first, oldest (s0..s4) evicted
  assert.equal(specReads[0].rel, ".trellis/spec/s44.md");
  assert.equal(specReads[39].rel, ".trellis/spec/s5.md");

  const t2 = createUsageTracker({ cap: 2 });
  for (let i = 0; i < 3; i++) {
    t2.handleToolsResult({ name: "skill", arguments: { name: `sk${i}` }, agent: { id: "S1" } });
  }
  assert.deepEqual(
    t2.usageFor(WS, "S1").skillLoads.map((s) => s.skill),
    ["sk2", "sk1"],
  );
});

// ---------------------------------------------------------------------------
// UT-004: tools/result skill extraction
// ---------------------------------------------------------------------------

test("UT-004 tools/result records only name===\"skill\" with arguments.name", () => {
  const t = createUsageTracker();
  t.handleToolsResult({ name: "skill", arguments: { name: "trellis-start" }, agent: { id: "S1" } });
  t.handleToolsResult({ name: "bash", arguments: { name: "trellis-start" }, agent: { id: "S1" } });
  t.handleToolsResult({ name: "skill", arguments: {}, agent: { id: "S1" } });
  t.handleToolsResult({ name: "skill", arguments: { name: "" }, agent: { id: "S1" } });
  const { skillLoads } = t.usageFor(WS, "S1");
  assert.equal(skillLoads.length, 1);
  assert.equal(skillLoads[0].skill, "trellis-start");
  assert.match(skillLoads[0].at, ISO_RE);
});

// ---------------------------------------------------------------------------
// UT-005: malformed actor/exec never crashes
// ---------------------------------------------------------------------------

test("UT-005 missing/malformed actor+exec fields: no crash, no record", () => {
  const t = createUsageTracker();
  const boom = new Proxy({}, { get() { throw new Error("x"); } });
  assert.doesNotThrow(() => t.handleFsObserved(boom, {}, actor("S1")));
  assert.doesNotThrow(() => t.handleFsObserved({ displayPath: "/p/.trellis/spec/a.md" }, {}, undefined));
  assert.doesNotThrow(() => t.handleFsObserved({ displayPath: "/p/.trellis/spec/a.md" }, {}, { agent: null }));
  assert.doesNotThrow(() => t.handleToolsResult(undefined));
  assert.doesNotThrow(() => t.handleToolsResult({ name: "skill", arguments: { name: "x" } }));
  assert.doesNotThrow(() => t.handleToolsResult(boom));
  assert.deepEqual(t.usageFor(WS, "S1"), { specReads: [], skillLoads: [] });
  assert.equal(agentIdOf(null), "");
  assert.equal(agentIdOf({ agent: { sessionId: "declared-but-null" } }), "");
});

// ---------------------------------------------------------------------------
// UT-006: workspace prefix-extension boundary
// ---------------------------------------------------------------------------

test("UT-006 sibling workspace with extended name (ws vs ws-2) never matches", () => {
  const t = createUsageTracker();
  t.handleFsObserved({ displayPath: "/proj/ws/.trellis/spec/a.md" }, {}, actor("S1"));
  // NOT counted for /proj/ws-2 — path-boundary compare, not string prefix
  assert.equal(t.usageFor("/proj/ws-2", "S1").specReads.length, 0);
  assert.equal(t.usageFor("/proj/ws", "S1").specReads.length, 1);
  // backslash display paths compare after separator normalization
  const t2 = createUsageTracker();
  t2.handleFsObserved({ displayPath: "C:\\proj\\ws\\.trellis\\spec\\a.md" }, {}, actor("S1"));
  assert.equal(t2.usageFor("C:/proj/ws", "S1").specReads.length, 1);
  assert.equal(normSep("C:\\a\\b\\"), "C:/a/b");
  assert.equal(toRel("/x/.trellis/spec/a.md"), ".trellis/spec/a.md");
});

// ---------------------------------------------------------------------------
// UT-007: empty buffer → explicit empty arrays
// ---------------------------------------------------------------------------

test("UT-007 empty buffer yields an explicit empty usage section, fields present", () => {
  const t = createUsageTracker();
  const usage = t.usageFor(WS, "S1");
  assert.deepEqual(usage, { specReads: [], skillLoads: [] });
  assert.deepEqual(emptyUsage(), { specReads: [], skillLoads: [] });
});

// ---------------------------------------------------------------------------
// UT-008: usageTelemetry=false → apply registers no subscriptions
// ---------------------------------------------------------------------------

/** Fake plugin ctx whose ctx.on collects (event, cb) pairs. */
function fakePluginCtx() {
  const events = [];
  return {
    events,
    skills: { registerProvider() {} },
    on(event, cb) {
      events.push({ event, cb });
    },
    inject() {},
    commands: { register() {} },
    logger: { warn() {} },
  };
}

test("UT-008 usageTelemetry=false: no fs/observed or tools/result subscription at apply", () => {
  const ctx = fakePluginCtx();
  apply(ctx, { usageTelemetry: false, injectWorkflowState: false }, Config);
  assert.equal(ctx.events.filter((e) => e.event === "fs/observed").length, 0);
  assert.equal(ctx.events.filter((e) => e.event === "tools/result").length, 0);

  const ctx2 = fakePluginCtx();
  apply(ctx2, { injectWorkflowState: false }, Config); // schema default true
  assert.equal(ctx2.events.filter((e) => e.event === "fs/observed").length, 1);
  assert.equal(ctx2.events.filter((e) => e.event === "tools/result").length, 1);
});

// ---------------------------------------------------------------------------
// UT-009: pitfalls §1 verification status stays machine-checkable
// ---------------------------------------------------------------------------

test("UT-009 dsh-runtime-pitfalls.md §1 carries a parseable verification-status marker", () => {
  const doc = readFileSync(
    path.join(root, ".trellis", "spec", "dsh-plugin", "dsh-runtime-pitfalls.md"),
    "utf-8",
  );
  const section1 = doc.slice(doc.indexOf("## 1."), doc.indexOf("## 2."));
  assert.ok(section1.length > 0, "pitfalls §1 exists");
  // the rule itself must keep naming exec.agent.id
  assert.match(section1, /exec\.agent\.id/);
  // the verification status must remain a grep-able labeled line (either
  // 外部验证 — real-machine re-verification still pending (main session
  // owns US-001 AC4) — or 本仓库已复验 once backfilled with evidence)
  assert.match(section1, /验证状态(\*\*)?[:：]/);
});
