/**
 * Unit tests for lib/status-source.js — pure functions, no IO beyond
 * in-memory strings. Maps to task test-plan-unit.md UT-001…UT-026.
 * (UT-017…019 below need real evidence mtimes and use tmpdir fixtures —
 * same shape as status-source-fs.test.mjs's UT-021.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  parseGateResultJsonl,
  summarizeGates,
  consecutiveFailures,
  readTaskMeta,
  summarizeBaselineDiff,
  parseLifecycleEvents,
  globMatches,
  loadGatesNodes,
  evaluateChain,
  buildActivity,
  derivePhase,
  synthesizeAttention,
} from "../../lib/status-source.js";

const gate = (over = {}) => ({
  schema: 1,
  ts: "2026-08-24T10:00:00Z",
  phase: "check",
  gate: "unit",
  command: "node --test",
  status: "pass",
  duration_ms: 1000,
  hard: false,
  summary: "",
  evidence: [],
  new_failures: 0,
  ...over,
});

// --- S1 gate-result parsing ------------------------------------------------

test("UT-001 坏行容忍", () => {
  const raw = [
    JSON.stringify(gate()),
    "not json",
    JSON.stringify({ schema: "x" }),
    JSON.stringify(gate({ ts: "2026-08-24T11:00:00Z" })),
  ].join("\n");
  const events = parseGateResultJsonl(raw);
  assert.equal(events.length, 2);
});

test("UT-002 字段规范化", () => {
  const [ev] = parseGateResultJsonl(JSON.stringify({ schema: 1, status: "pass" }));
  assert.equal(ev.phase, "check");
  assert.equal(ev.hard, false);
  assert.equal(ev.new_failures, 0);
});

test("UT-003 汇总计数", () => {
  const events = parseGateResultJsonl(
    [
      JSON.stringify(gate()),
      JSON.stringify(gate({ ts: "t2", status: "fail", hard: true })),
      JSON.stringify(gate({ ts: "t3" })),
      JSON.stringify(gate({ ts: "t4" })),
      JSON.stringify(gate({ ts: "t5", status: "warn" })),
    ].join("\n"),
  );
  const s = summarizeGates(events);
  assert.equal(s.pass, 3);
  assert.equal(s.fail, 1);
  assert.equal(s.warn, 1);
  assert.equal(s.hardFailures, 1);
  assert.equal(s.latestAt, "t5");
});

test("UT-004 尾部截取新到旧", () => {
  const events = Array.from({ length: 12 }, (_, i) =>
    gate({ ts: `2026-08-24T10:${String(i).padStart(2, "0")}:00Z` }),
  );
  const s20 = summarizeGates(events, { recentLimit: 20 });
  assert.equal(s20.recentEvents.length, 12);
  const s5 = summarizeGates(events, { recentLimit: 5 });
  assert.equal(s5.recentEvents.length, 5);
  // newest first: last event has the largest index/timestamp
  assert.ok(s5.recentEvents[0].ts > s5.recentEvents[4].ts);
});

// --- S2 rollbacks -----------------------------------------------------------

test("UT-005 正常读取 rollbacks", () => {
  const meta = readTaskMeta(
    JSON.stringify({ meta: { rollbacks: { phase: "implement", count: 2 } } }),
  );
  assert.deepEqual(meta.rollbacks, { phase: "implement", count: 2 });
});

test("UT-006 无 rollbacks 字段返回 null", () => {
  assert.equal(readTaskMeta(JSON.stringify({})).rollbacks, null);
});

test("UT-030 prd_confirmed 三形态：true / ISO 时间戳 / 缺失", () => {
  // gate_prd_confirm.py --confirm 写入的是 ISO 时间戳字符串，不是布尔——
  // 严格 `=== true` 会在脚本化确认后把卡片打回「PRD 待确认」（实测事故）。
  const confirmedAt = readTaskMeta(
    JSON.stringify({ meta: { prd_confirmed: "2026-08-25T03:17:09+00:00" } }),
  );
  assert.equal(confirmedAt.prdConfirmed, true);
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: true } })).prdConfirmed, true);
  assert.equal(readTaskMeta(JSON.stringify({ meta: {} })).prdConfirmed, false);
  assert.equal(
    readTaskMeta(JSON.stringify({ meta: { prd_confirmed: false } })).prdConfirmed,
    false,
  );
});

// --- S3 baseline -------------------------------------------------------------

test("UT-007 四计数（数组与数字两种形态）", () => {
  const fromArrays = summarizeBaselineDiff(
    JSON.stringify({ passed: 41, known_failures: ["a", "b", "c"], resolved: ["d"], new_failures: ["e", "f"] }),
  );
  assert.deepEqual(
    { ...fromArrays, newFailedCommands: undefined },
    { passed: 41, existingFailed: 3, fixed: 1, newFailed: 2, newFailedCommands: undefined },
  );
  const fromNumbers = summarizeBaselineDiff(
    JSON.stringify({ passed: 1, known_failures: 3, resolved: 1, new_failures: 2 }),
  );
  assert.equal(fromNumbers.newFailed, 2);
  // baseline.py 产出的 diff.json 不携带 passed —— 缺失 = unknown（null），
  // 绝不伪造 0（协议：缺失 = unknown，绝不伪造 0）。
  const noPassed = summarizeBaselineDiff(
    JSON.stringify({ known_failures: [], resolved_failures: [], new_failures: [] }),
  );
  assert.equal(noPassed.passed, null);
  assert.equal(noPassed.newFailed, 0);
});

test("UT-008 缺文件 → null", () => {
  assert.equal(summarizeBaselineDiff(null), null);
  assert.equal(summarizeBaselineDiff("not json"), null);
});

test("UT-027 canonical resolved_failures 字段（协议 schema）", () => {
  const s = summarizeBaselineDiff(
    JSON.stringify({ passed: 5, known_failures: ["a"], resolved_failures: ["b", "c"], new_failures: [] }),
  );
  assert.equal(s.fixed, 2);
});

// --- S5 glob ------------------------------------------------------------------

test("globMatches：** 跨目录、* 不跨", () => {
  assert.equal(globMatches("services/circle/**", "services/circle/a/b.ts"), true);
  assert.equal(globMatches("services/*/*.ts", "services/circle/a.ts"), true);
  assert.equal(globMatches("services/*/*.ts", "services/circle/deep/a.ts"), false);
});

// --- S6 chain evaluation -------------------------------------------------------

test("UT-014+UT-015 whenGrade 与 whenPaths 路由", () => {
  const nodes = [
    { id: "api", label: "API 测试", kind: "gate-command", commandId: "api", whenGrade: ["complex", "high"] },
    { id: "circle-review", label: "Circle 审核", kind: "external", whenPaths: ["services/circle/**"] },
  ];
  const base = { taskDir: "/nonexistent", gateEvents: [], lifecycleEvents: [] };
  const hit = evaluateChain({ cwd: "/x", grade: "complex", diffFiles: ["src/a.ts"], nodes, ...base });
  assert.equal(hit.find((n) => n.nodeId === "api").required, true);
  const miss = evaluateChain({ cwd: "/x", grade: "light", diffFiles: ["src/a.ts"], nodes, ...base });
  assert.equal(miss.find((n) => n.nodeId === "api").required, false);
  const circleHit = evaluateChain({
    cwd: "/x",
    grade: "light",
    diffFiles: ["services/circle/x.ts"],
    nodes,
    ...base,
  });
  const circle = circleHit.find((n) => n.nodeId === "circle-review");
  assert.equal(circle.required, true);
  assert.equal(circle.status, "pending-required");
  assert.equal(circle.trigger, "services/circle/**");
});

test("UT-016 gates.json 缺失推导最小集：evidence-plan 命令均为 required", () => {
  const nodes = loadGatesNodes("/nonexistent", "complex", ["unit", "api"]);
  assert.equal(nodes[0].require, "always"); // code-review
  assert.equal(nodes.find((n) => n.id === "unit").require, "always");
  assert.equal(nodes.find((n) => n.id === "api").require, "always");
  // whenGrade hack removed — every evidence-plan command is required for
  // THIS task regardless of grade (plan was grade-scaled at generation time)
  assert.equal(nodes.find((n) => n.id === "unit").whenGrade, undefined);
  assert.equal(nodes.find((n) => n.id === "api").whenGrade, undefined);
  // R9 friendly labels on the derived path (gates.json labels untouched)
  assert.equal(nodes.find((n) => n.id === "unit").label, "单元测试");
  assert.equal(nodes.find((n) => n.id === "api").label, "API 测试");
});

test("UT-046 推导节点友好 label：已知 id 中文、未知 id 原样保留", () => {
  const nodes = loadGatesNodes(
    "/nonexistent",
    "light",
    ["unit", "api", "e2e", "lint", "typecheck", "integration", "readiness", "mystery-gate"],
  );
  const labelOf = (id) => nodes.find((n) => n.id === id).label;
  assert.equal(labelOf("unit"), "单元测试");
  assert.equal(labelOf("api"), "API 测试");
  assert.equal(labelOf("e2e"), "E2E 测试");
  assert.equal(labelOf("lint"), "Lint");
  assert.equal(labelOf("typecheck"), "类型检查");
  // 08-27: integration 是 VALID_GATES 成员，本任务 evidence-plan 即用它作
  // 命令 id——面板 chip 不该露英文裸 id；readiness 同理（现在是合法 gate）。
  assert.equal(labelOf("integration"), "集成测试");
  assert.equal(labelOf("readiness"), "就绪检查");
  assert.equal(labelOf("mystery-gate"), "mystery-gate"); // unknown → keep id
  assert.equal(nodes[0].label, "代码评审"); // review anchor unchanged
});

test("UT-041 evidence-plan 命令在所有分级均为 required", () => {
  for (const grade of ["light", "complex", "high"]) {
    const nodes = loadGatesNodes("/nonexistent", grade, ["unit", "api"]);
    for (const n of nodes) {
      assert.equal(n.require, "always", `${n.id} should be always at grade ${grade}`);
    }
  }
});

test("UT-017 gate-command 状态映射", () => {
  const events = parseGateResultJsonl(
    JSON.stringify(gate({ gate: "unit", command: "pnpm test", duration_ms: 8200 })),
  );
  const chain = evaluateChain({
    cwd: "/nonexistent",
    taskDir: "/nonexistent",
    grade: "complex",
    diffFiles: [],
    gateEvents: events,
    lifecycleEvents: [],
  });
  const unit = chain.find((n) => n.nodeId === "unit");
  assert.equal(unit.status, "pass");
  assert.match(unit.output.summary, /pnpm test/);
});

test("UT-018 review/external verdict 映射", () => {
  const lifecycle = parseLifecycleEvents(
    JSON.stringify({
      kind: "external-verdict",
      ts: "2026-08-24T12:00:00Z",
      summary: "Circle 通过",
      data: { node: "circle-review", verdict: "approved" },
    }),
  );
  const chain = evaluateChain({
    cwd: "/nonexistent",
    taskDir: "/nonexistent",
    grade: "light",
    diffFiles: [],
    gateEvents: [],
    lifecycleEvents: lifecycle,
    nodes: [{ id: "circle-review", label: "Circle 审核", kind: "external", require: "always" }],
  });
  const circle = chain[0];
  assert.equal(circle.status, "pass");
  assert.match(circle.output.summary, /Circle 通过/);
});

test("UT-028 verdict 协议枚举大小写与 not_applicable", () => {
  const node = { id: "code-review", label: "代码评审", kind: "review", require: "always" };
  const run = (verdict, kind = "review-verdict") =>
    evaluateChain({
      cwd: "/nonexistent",
      taskDir: "/nonexistent",
      grade: "light",
      diffFiles: [],
      gateEvents: [],
      lifecycleEvents: parseLifecycleEvents(
        JSON.stringify({ kind, ts: "t", data: { verdict } }),
      ),
      nodes: [node],
    })[0].status;
  // protocol enum is APPROVED|CONDITIONAL|REJECTED (uppercase)
  assert.equal(run("APPROVED"), "pass");
  assert.equal(run("CONDITIONAL"), "warn");
  assert.equal(run("REJECTED"), "fail");
  // explicit not applicable renders ⊘, never ✗
  assert.equal(run("not_applicable"), "skipped");
});

test("UT-076 协议规范形状：顶层 verdict（无 data）必须被消费——APPROVED 不得落 fail", () => {
  // canonical lifecycle_log.py shape per lifecycle-events-protocol.md:
  // verdict/mode are TOP-LEVEL kind fields; `data` is an optional extension.
  // The pre-fix parser kept only parsed.data → payload.verdict undefined →
  // evaluateChain's terminal else → "fail" (the ⚠「代码评审 未通过」↳
  // Plan review: APPROVED incident, 2026-08-26).
  const lifecycle = parseLifecycleEvents(
    JSON.stringify({
      schema: 1,
      ts: "2026-08-26T03:47:32Z",
      task: "08-26-archive-on-demand",
      kind: "review-verdict",
      verdict: "APPROVED",
      mode: "inline",
      summary: "Plan review: APPROVED",
    }),
  );
  assert.equal(lifecycle[0].payload.verdict, "APPROVED");
  assert.equal(lifecycle[0].payload.mode, "inline");
  const chain = evaluateChain({
    cwd: "/nonexistent",
    taskDir: "/nonexistent",
    grade: "light",
    diffFiles: [],
    gateEvents: [],
    lifecycleEvents: lifecycle,
    nodes: [{ id: "code-review", label: "代码评审", kind: "review", require: "always" }],
  });
  assert.equal(chain[0].status, "pass");
  assert.match(chain[0].output.summary, /Plan review: APPROVED/);
  // phase-transition's top-level fromStatus/toStatus hoist too (derivePhase's
  // finish signal reads payload.toStatus — same parser, same gap)
  const transition = parseLifecycleEvents(
    JSON.stringify({
      schema: 1, ts: "2026-08-26T03:47:32Z", task: "t",
      kind: "phase-transition", fromStatus: "planning", toStatus: "in_progress",
    }),
  );
  assert.equal(transition[0].payload.fromStatus, "planning");
  assert.equal(transition[0].payload.toStatus, "in_progress");
});

test("UT-077 data 覆盖顶层 hoist（更specific 的 data 胜出）", () => {
  const lifecycle = parseLifecycleEvents(
    JSON.stringify({
      kind: "review-verdict",
      ts: "t",
      verdict: "APPROVED", // top-level says approved…
      data: { node: "circle-review", verdict: "REJECTED" }, // …data tags a DIFFERENT node and rejects
    }),
  );
  const chain = evaluateChain({
    cwd: "/nonexistent",
    taskDir: "/nonexistent",
    grade: "light",
    diffFiles: [],
    gateEvents: [],
    lifecycleEvents: lifecycle,
    nodes: [
      { id: "code-review", label: "代码评审", kind: "review", require: "always" },
      { id: "circle-review", label: "Circle 审核", kind: "external", require: "always" },
    ],
  });
  const byId = Object.fromEntries(chain.map((n) => [n.nodeId, n]));
  // the tagged node consumes the data verdict; the untagged one does NOT
  // consume this event at all (payload.node present → tagged matching)
  assert.equal(byId["circle-review"].status, "fail");
  // code-review node: event is tagged for circle-review → not its verdict →
  // stays pending-required (not a false pass from the top-level field)
  assert.equal(byId["code-review"].status, "pending-required");
});

test("UT-029 活动流合并三类事件（gate/lifecycle/产物落盘）新→旧", () => {
  const rows = buildActivity({
    gateEvents: [{ ts: "2026-08-24T10:00:00Z", status: "pass", gate: "unit", command: "", new_failures: 0, duration_ms: 500 }],
    lifecycleEvents: [{ kind: "phase-transition", ts: "2026-08-24T09:00:00Z", summary: "", payload: {} }],
    artifacts: [
      { ts: "2026-08-24T11:00:00Z", name: "prd.md" },
      { ts: "2026-08-24T08:30:00Z", name: "baseline/before.json" },
    ],
    limit: 30,
  });
  assert.deepEqual(rows.map((r) => r.ts), [
    "2026-08-24T11:00:00Z",
    "2026-08-24T10:00:00Z",
    "2026-08-24T09:00:00Z",
    "2026-08-24T08:30:00Z",
  ]);
  assert.match(rows[0].text, /prd\.md/);
});

// --- S9 stalled 判活精化（08-26-flowglass-borrow，UT-017…019）--------------------
// unresolvedFailure + minutesIdle ≥ stallMinutes 的任务态 × agentStatus 三态。

/** Stalled-shape tmpdir fixture: stale evidence mtimes + one failing gate. */
function stalledFixture() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-stall-"));
  const taskDir = path.join(cwd, ".trellis", "tasks", "t");
  mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
  const stale = new Date(Date.now() - 20 * 60000);
  writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
  utimesSync(path.join(taskDir, "baseline", "before.json"), stale, stale);
  const failEvents = [
    {
      ts: "2026-08-26T10:00:00Z",
      phase: "check",
      status: "fail",
      gate: "unit",
      command: "",
      hard: false,
      summary: "",
      evidence: [],
      new_failures: 1,
      duration_ms: 0,
      schema: 1,
      task: "",
    },
  ];
  const base = {
    cwd,
    task: { id: "t", dir: taskDir, status: "in_progress" },
    grade: "light",
    gateEvents: failEvents,
    lifecycleEvents: [],
    stallMinutes: 15,
  };
  return { base, cleanup: () => rmSync(cwd, { recursive: true, force: true }) };
}

/** derivePhase + synthesizeAttention for one agentStatus value. */
function stalledRun(base, agentStatus) {
  const phase = derivePhase({ ...base, agentStatus });
  const attention = synthesizeAttention({
    taskMeta: { dir: base.task.dir, status: base.task.status, prdConfirmed: true, rollbacks: null },
    baseline: null,
    gateEvents: base.gateEvents,
    phase,
    chain: [],
    circuitBreakerThreshold: 3,
    latestGateTs: null,
  });
  return { phase, attention };
}

test("UT-017 running 抑制 stalled，产出 info 级 agent-running 条目", () => {
  const fx = stalledFixture();
  try {
    const { phase, attention } = stalledRun(fx.base, "running");
    assert.equal(phase.stalled, false);
    assert.equal(phase.agentRunningIdleMinutes, 20);
    const item = attention.find((a) => a.kind === "agent-running");
    assert.ok(item, "agent-running info item should be present");
    assert.equal(item.severity, "info");
    assert.match(item.title, /agent 运行中 · 20 分钟无文件产出/);
    assert.ok(!attention.some((a) => a.kind === "stalled"), "stalled warning must be suppressed");
  } finally {
    fx.cleanup();
  }
});

test("UT-018 idle 维持 stalled，无 agent-running 条目", () => {
  const fx = stalledFixture();
  try {
    const { phase, attention } = stalledRun(fx.base, "idle");
    assert.equal(phase.stalled, true);
    assert.equal(phase.agentRunningIdleMinutes, null);
    assert.ok(attention.some((a) => a.kind === "stalled"));
    assert.ok(!attention.some((a) => a.kind === "agent-running"));
  } finally {
    fx.cleanup();
  }
});

test("UT-019 缺省（undefined=服务不可用）行为与改动前完全一致", () => {
  const fx = stalledFixture();
  try {
    const { phase, attention } = stalledRun(fx.base, undefined);
    assert.equal(phase.stalled, true); // legacy pure time threshold
    assert.equal(phase.agentRunningIdleMinutes, null);
    assert.ok(attention.some((a) => a.kind === "stalled"));
    assert.ok(!attention.some((a) => a.kind === "agent-running"));
    // agentStatus=null (agents service known-missing) behaves the same
    const nullRun = stalledRun(fx.base, null);
    assert.equal(nullRun.phase.stalled, true);
    assert.ok(!nullRun.attention.some((a) => a.kind === "agent-running"));
  } finally {
    fx.cleanup();
  }
});

// --- autowonder US-002：dispatch 环检测（AW-UT-006…013，本任务编号空间）---------

/** Minimal synthesizeAttention input; taskMeta.dir never needs real files.
 * dispatchLoopThreshold passes through undefined → synthesize default (4). */
function awAttention(lifecycleEvents, circuitBreakerThreshold = 3, dispatchLoopThreshold) {
  return synthesizeAttention({
    taskMeta: { dir: path.join(tmpdir(), "aw-nonexistent"), status: "in_progress", prdConfirmed: true, rollbacks: null },
    baseline: null,
    gateEvents: [],
    lifecycleEvents,
    phase: {},
    chain: [],
    circuitBreakerThreshold,
    dispatchLoopThreshold,
    latestGateTs: null,
  });
}

const d = (role, status = "DONE") => ({ kind: "dispatch", payload: { role, status } });
const alt = (roles) => roles.map((r) => d(r));
const IC = ["implement", "check"];

test("AW-UT-006 双角色严格交替 ≥ 2×dispatchLoopThreshold → 一条 rework-loop", () => {
  // 9 events = 4 full round-trips ≥ default 8-event floor
  const attention = awAttention(alt([...IC, ...IC, ...IC, ...IC, "implement"]));
  const loops = attention.filter((a) => a.kind === "rework-loop");
  assert.equal(loops.length, 1);
  assert.match(loops[0].title, /implement/);
  assert.match(loops[0].title, /check/);
  assert.match(loops[0].title, /往返 4 次/);
  assert.match(loops[0].action, /trellis-break-loop/);
  assert.equal(loops[0].severity, "warning");
});

test("AW-UT-007 默认噪声底线：3 轮健康往返（7 事件）不再告警", () => {
  // 2026-08-27 decoupling regression: the old shared knob (3 round-trips)
  // lit a false warning on healthy implement↔check tasks
  const attention = awAttention(alt([...IC, ...IC, ...IC, "implement"]));
  assert.equal(attention.filter((a) => a.kind === "rework-loop").length, 0);
});

test("AW-UT-008 末尾同 role 连续 BLOCKED 3 条 → dispatch-blocked-run（title 含角色与次数）", () => {
  const events = [d("implement", "DONE"), d("check", "BLOCKED"), d("check", "BLOCKED"), d("check", "BLOCKED")];
  const attention = awAttention(events);
  const runs = attention.filter((a) => a.kind === "dispatch-blocked-run");
  assert.equal(runs.length, 1);
  assert.match(runs[0].title, /check/);
  assert.match(runs[0].title, /BLOCKED 3 次/);
  assert.equal(runs[0].severity, "warning");
});

test("AW-UT-009 无 dispatch（空数组与缺省参）→ 输出与不传时逐字节一致", () => {
  const withEmpty = awAttention([]);
  const viaParse = awAttention(parseLifecycleEvents(""));
  assert.equal(JSON.stringify(withEmpty), JSON.stringify(viaParse));
  // and the legacy default-param call stays byte-identical across both rules
  const noDispatchOtherKinds = awAttention([d("research", "NEEDS_CONTEXT"), d("verify", "DONE_WITH_CONCERNS")]);
  assert.ok(!noDispatchOtherKinds.some((a) => a.kind === "rework-loop" || a.kind === "dispatch-blocked-run"));
});

test("AW-UT-010 环被打断消失：尾部追加非交替角色后零条目；规则互不干扰", () => {
  const loop = [...IC, ...IC, ...IC, "implement"];
  const broken = awAttention([...alt(loop), d("research", "DONE")], 3, 3);
  assert.equal(broken.filter((a) => a.kind === "rework-loop").length, 0);
  // one event's DONE (non-BLOCKED) never produces a blocked-run
  const plainLoop = awAttention(alt(loop), 3, 3);
  assert.ok(plainLoop.some((a) => a.kind === "rework-loop"));
  assert.equal(plainLoop.filter((a) => a.kind === "dispatch-blocked-run").length, 0);
});

test("AW-UT-011 dispatchLoopThreshold 显式设 3 → 7 事件（3 轮）恢复告警（旋钮可调）", () => {
  const attention = awAttention(alt([...IC, ...IC, ...IC, "implement"]), 3, 3);
  const loops = attention.filter((a) => a.kind === "rework-loop");
  assert.equal(loops.length, 1);
  assert.match(loops[0].title, /往返 3 次/);
});

test("AW-UT-012 解耦：circuitBreakerThreshold=10 不再抬高打环门槛", () => {
  // cb=10 + dispatch=3: the 7-event loop fires despite the high breaker
  const attention = awAttention(alt([...IC, ...IC, ...IC, "implement"]), 10, 3);
  assert.ok(attention.some((a) => a.kind === "rework-loop"));
});

test("AW-UT-013 解耦：Rule A 仍走 circuitBreakerThreshold，不受 dispatchLoopThreshold 影响", () => {
  const events = [d("check", "BLOCKED"), d("check", "BLOCKED"), d("check", "BLOCKED")];
  // high dispatch threshold must not silence the 3-run blocked suffix
  const attention = awAttention(events, 3, 10);
  assert.ok(attention.some((a) => a.kind === "dispatch-blocked-run"));
  assert.equal(attention.filter((a) => a.kind === "rework-loop").length, 0);
});

// --- 08-31 findings/sqlReviews 读侧 (task 08-31-findings-sqlreviews-readside) --
// Task-local UT-005…UT-010 (actor hoist + two attention probes).

test("08-31 UT-005 sql-review 事件顶层 actor 提升进 payload（无 actor 不伪造）", () => {
  const events = parseLifecycleEvents(
    [
      JSON.stringify({
        kind: "sql-review",
        ts: "2026-08-31T10:00:00+08:00",
        mode: "human",
        actor: "maxu8",
        summary: "SQL sign-off",
      }),
      JSON.stringify({
        kind: "sql-review",
        ts: "2026-08-31T09:00:00+08:00",
        mode: "ai",
        summary: "AI 审核",
      }),
    ].join("\n"),
  );
  assert.equal(events[0].payload.actor, "maxu8");
  assert.equal(events[0].payload.mode, "human");
  assert.equal(events[1].payload.mode, "ai");
  assert.equal("actor" in events[1].payload, false);
});

test("08-31 UT-006 human-gate 事件带 actor 同样提升（通用归责字段，三键共存）", () => {
  const events = parseLifecycleEvents(
    JSON.stringify({
      kind: "human-gate",
      ts: "2026-08-31T11:00:00+08:00",
      anchor: "activation-approval",
      actor: "xu",
      verdict: "approved",
    }),
  );
  assert.equal(events[0].payload.actor, "xu");
  assert.equal(events[0].payload.anchor, "activation-approval");
  assert.equal(events[0].payload.verdict, "approved");
});

/** Neutral-baseline synthesizeAttention runner for the 08-31 probes. */
function readSideAttention({ gateEvents = [], findings } = {}) {
  return synthesizeAttention({
    taskMeta: { dir: "/nonexistent-0831", status: "in_progress", prdConfirmed: true, rollbacks: null },
    baseline: null,
    gateEvents,
    lifecycleEvents: [],
    phase: { step: "execute", subState: "implementing", stalled: false, minutesIdle: 0 },
    chain: [],
    latestGateTs: null,
    findings,
  });
}

test("08-31 UT-007 openP0P1 > 0 → findings-open-p0p1 WARN 项在场", () => {
  const items = readSideAttention({
    findings: { openP0P1: 1, total: 3, p0p1FixRate: 0.5 },
  });
  const item = items.find((a) => a.kind === "findings-open-p0p1");
  assert.ok(item, "probe item present");
  assert.equal(item.severity, "warning");
  assert.match(item.title, /1/);
});

test("08-31 UT-008 openP0P1=0 / findings 缺失 → 无该探针项（缺参不炸）", () => {
  const zero = readSideAttention({ findings: { openP0P1: 0 } });
  assert.equal(zero.some((a) => a.kind === "findings-open-p0p1"), false);
  const missing = readSideAttention({ findings: null });
  assert.equal(missing.some((a) => a.kind === "findings-open-p0p1"), false);
  const absent = readSideAttention({});
  assert.equal(absent.some((a) => a.kind === "findings-open-p0p1"), false);
});

test("08-31 UT-009 test-like 门禁无 coverage.branches 记录 → coverage-unknown WARN", () => {
  const items = readSideAttention({
    gateEvents: [
      gate({ gate: "unit", command: "node --test", metrics: { total: 5, passed: 5 } }),
    ],
  });
  const item = items.find((a) => a.kind === "coverage-unknown");
  assert.ok(item, "probe item present");
  assert.equal(item.severity, "warning");
});

test("08-31 UT-010 覆盖率有记录（branches=91）→ 无 coverage-unknown 项", () => {
  const items = readSideAttention({
    gateEvents: [
      gate({
        gate: "unit",
        command: "node --test",
        metrics: { total: 5, passed: 5, coverage: { branches: 91 } },
      }),
    ],
  });
  assert.equal(items.some((a) => a.kind === "coverage-unknown"), false);
  // 非 test-like 门禁（lint）且无 coverage → 豁免，同 Python 侧口径
  const nonTest = readSideAttention({
    gateEvents: [gate({ gate: "lint", command: "eslint ." })],
  });
  assert.equal(nonTest.some((a) => a.kind === "coverage-unknown"), false);
});
