/**
 * Unit tests with tmpdir fs fixtures — resolver, grading, phase derivation,
 * attention rules. Maps to test-plan-unit.md UT-009…UT-012, UT-019…UT-026.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUILTIN_PHASE_MAP,
  buildActivity,
  buildPhases,
  parseLifecycleEvents,
  resolveActiveTask,
  listActiveTasks,
  deriveGrade,
  derivePhase,
  derivePhaseSegments,
  deriveSteps,
  loadPhaseMap,
  parseWorkflowSteps,
  readTaskMeta,
  synthesizeAttention,
} from "../../lib/status-source.js";

function makeTrellis({ pointers = {}, currentTask = null, tasks = {} } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks"), { recursive: true });
  for (const [key, ref] of Object.entries(pointers)) {
    writeFileSync(
      path.join(root, ".runtime", "sessions", `${key}.json`),
      JSON.stringify({ current_task: ref }),
    );
  }
  if (currentTask) {
    writeFileSync(path.join(root, ".current-task"), currentTask);
  }
  for (const [ref, meta] of Object.entries(tasks)) {
    const dir =
      ref.includes("/") ? path.join(cwd, ref) : path.join(root, "tasks", ref);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "task.json"), JSON.stringify(meta));
  }
  return {
    cwd,
    cleanup() {
      rmSync(cwd, { recursive: true, force: true });
    },
  };
}

// --- S4 resolution chain ------------------------------------------------------

test("UT-009 精确会话指针优先", () => {
  const fx = makeTrellis({
    pointers: { A: "task-a", B: "task-b" },
    tasks: { "task-a": { id: "task-a", status: "in_progress" }, "task-b": { id: "task-b", status: "planning" } },
  });
  try {
    const hit = resolveActiveTask(fx.cwd, "A");
    assert.equal(hit.id, "task-a");
    assert.equal(hit.source, "session");
  } finally {
    fx.cleanup();
  }
});

test("UT-010 双指针且无身份 refuse-to-guess", () => {
  const fx = makeTrellis({
    pointers: { A: "task-a", B: "task-b" },
    tasks: { "task-a": { id: "task-a", status: "in_progress" }, "task-b": { id: "task-b", status: "planning" } },
  });
  try {
    assert.equal(resolveActiveTask(fx.cwd, undefined), null);
  } finally {
    fx.cleanup();
  }
});

test("UT-011 单文件兜底", () => {
  const fx = makeTrellis({
    pointers: { X: "task-c" },
    tasks: { "task-c": { id: "task-c", status: "planning" } },
  });
  try {
    const hit = resolveActiveTask(fx.cwd, undefined);
    assert.equal(hit.id, "task-c");
    assert.equal(hit.source, "session-fallback");
  } finally {
    fx.cleanup();
  }
});

test("UT-012 legacy 兜底与空态", () => {
  const legacy = makeTrellis({
    currentTask: "task-d",
    tasks: { "task-d": { id: "task-d", status: "completed" } },
  });
  try {
    const hit = resolveActiveTask(legacy.cwd, "nope");
    assert.equal(hit.id, "task-d");
    assert.equal(hit.source, "legacy");
  } finally {
    legacy.cleanup();
  }
  const empty = makeTrellis();
  try {
    assert.equal(resolveActiveTask(empty.cwd, "S1"), null);
  } finally {
    empty.cleanup();
  }
});

// --- S7 grading + phase ---------------------------------------------------------

test("UT-019 分级推导", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    assert.equal(deriveGrade(taskDir), "light");
    writeFileSync(path.join(taskDir, "design.md"), "x");
    assert.equal(deriveGrade(taskDir), "complex");
    writeFileSync(path.join(taskDir, "verification-contract.json"), "{}");
    assert.equal(deriveGrade(taskDir), "high");
  } finally {
    fx.cleanup();
  }
});

test("UT-020 阶段缺失检测", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    // reach execute: before.json exists; grade high
    mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
    writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
    writeFileSync(path.join(taskDir, "prd.md"), "x");
    writeFileSync(
      path.join(taskDir, "verification-contract.json"),
      "{}",
    );
    const phase = derivePhase({
      cwd: fx.cwd,
      task: { id: "t", dir: taskDir, status: "in_progress" },
      grade: "high",
      gateEvents: [],
      lifecycleEvents: [],
    });
    // three-tier model: no gates / no after.json → execute·implementing
    assert.equal(phase.step, "execute");
    assert.equal(phase.subState, "implementing");
    // high-grade plan requirements not yet met are reported for REACHED phases
    assert.ok(phase.missing.some((m) => m.step === "plan" && m.artifact === "design.md"));
    // acceptance-matrix is a PLANNING artifact now (workflow.md 规划产物) —
    // plan is reached, so its absence IS reported on the plan segment
    assert.ok(phase.missing.some((m) => m.step === "plan" && m.artifact === "acceptance-matrix.md"));
    // execute requirements reported on the execute segment
    assert.ok(phase.missing.some((m) => m.step === "execute" && m.artifact === "test-report-unit.md"));
    // light grade: plan requires only prd/before → no acceptance-matrix missing
    const lightPhase = derivePhase({
      cwd: fx.cwd,
      task: { id: "t", dir: taskDir, status: "in_progress" },
      grade: "light",
      gateEvents: [],
      lifecycleEvents: [],
    });
    assert.ok(!lightPhase.missing.some((m) => m.artifact === "acceptance-matrix.md"));
  } finally {
    fx.cleanup();
  }
});

test("UT-021 卡住判定", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "check" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
    const stale = new Date(Date.now() - 20 * 60000);
    writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
    utimesSync(path.join(taskDir, "baseline", "before.json"), stale, stale);
    const base = {
      cwd: fx.cwd,
      task: { id: "t", dir: taskDir, status: "check" },
      grade: "light",
      lifecycleEvents: [],
    };
    const failEvents = [
      { ts: "2026-08-24T10:00:00Z", phase: "check", status: "fail", gate: "unit", command: "", hard: false, summary: "", evidence: [], new_failures: 1, duration_ms: 0, schema: 1, task: "" },
    ];
    assert.equal(derivePhase({ ...base, gateEvents: failEvents, stallMinutes: 15 }).stalled, true);
    const fresh = new Date();
    writeFileSync(path.join(taskDir, "gate-result.jsonl"), "\n");
    utimesSync(path.join(taskDir, "gate-result.jsonl"), fresh, fresh);
    assert.equal(derivePhase({ ...base, gateEvents: [], stallMinutes: 15 }).stalled, false);
  } finally {
    fx.cleanup();
  }
});

// --- S8 attention -----------------------------------------------------------------

function attentionFixture({ taskMeta: tmOver = {}, ...rest } = {}) {
  const taskMeta = {
    id: "t",
    dir: "/nonexistent",
    status: "in_progress",
    prdConfirmed: true,
    rollbacks: null,
    ...tmOver,
  };
  return synthesizeAttention({
    taskMeta,
    baseline: null,
    gateEvents: [],
    phase: { step: "execute", subState: "implementing", minutesIdle: 2, stalled: false, missing: [] },
    chain: [],
    circuitBreakerThreshold: 3,
    ...rest,
  });
}

test("UT-022 PRD 待确认 critical", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-prd-"));
  const taskDir = path.join(cwd, ".trellis", "tasks", "t");
  mkdirSync(taskDir, { recursive: true });
  writeFileSync(path.join(taskDir, "prd.md"), "x");
  try {
    const items = attentionFixture({
      taskMeta: { dir: taskDir, prdConfirmed: false },
    });
    assert.equal(items.find((i) => i.kind === "prd-confirm").severity, "critical");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("UT-023 熔断阈值触发", () => {
  const atThreshold = attentionFixture({
    taskMeta: { rollbacks: { phase: "implement", count: 3 } },
  });
  assert.ok(atThreshold.some((i) => i.kind === "circuit-breaker"));
  const below = attentionFixture({
    taskMeta: { rollbacks: { phase: "implement", count: 2 } },
  });
  assert.ok(!below.some((i) => i.kind === "circuit-breaker"));
});

test("UT-024 新增失败未解决", () => {
  const items = attentionFixture({
    baseline: { passed: 41, existingFailed: 3, fixed: 2, newFailed: 2, newFailedCommands: ["typecheck"] },
    gateEvents: [{ status: "fail", hard: true }],
  });
  const item = items.find((i) => i.kind === "baseline-regression");
  assert.equal(item.severity, "critical");
});

test("UT-025 连败与卡住 warning", () => {
  const events = [0, 1, 2].map((i) => ({ ts: `t${i}`, status: "fail" }));
  const items = attentionFixture({ gateEvents: events });
  assert.ok(items.some((i) => i.kind === "consecutive-failures"));
  const stalled = attentionFixture({
    phase: { step: "execute", subState: "checking", minutesIdle: 20, stalled: true, missing: [] },
  });
  assert.ok(stalled.some((i) => i.kind === "stalled"));
});

test("UT-026 安心态", () => {
  const items = attentionFixture({});
  assert.equal(items.length, 1);
  assert.equal(items[0].severity, "ok");
  assert.match(items[0].title, /无需介入/);
});

// --- R8 listActiveTasks + manual taskId + valid-pointer fallback ---------------

test("UT-031 listActiveTasks：排除 archive/、跳过损坏 task.json、in_progress 优先", () => {
  const fx = makeTrellis({
    tasks: {
      "alpha": { id: "alpha", status: "planning" },
      "beta": { id: "beta", status: "in_progress" },
      "gamma": { id: "gamma", status: "completed" },
    },
  });
  try {
    // archive/ subdir — must not appear
    const archiveDir = path.join(fx.cwd, ".trellis", "tasks", "archive", "old-task");
    mkdirSync(archiveDir, { recursive: true });
    writeFileSync(path.join(archiveDir, "task.json"), JSON.stringify({ id: "old-task", status: "completed" }));
    // corrupt task.json — silently skipped
    const corruptDir = path.join(fx.cwd, ".trellis", "tasks", "corrupt-task");
    mkdirSync(corruptDir, { recursive: true });
    writeFileSync(path.join(corruptDir, "task.json"), "{not valid json");
    const list = listActiveTasks(fx.cwd);
    assert.equal(list.length, 3);
    // in_progress first
    assert.equal(list[0].id, "beta");
    assert.equal(list[0].status, "in_progress");
    // rest by name descending
    assert.equal(list[1].id, "gamma");
    assert.equal(list[2].id, "alpha");
  } finally {
    fx.cleanup();
  }
});

test("UT-032 listActiveTasks：空目录 → []", () => {
  const fx = makeTrellis();
  try {
    assert.deepEqual(listActiveTasks(fx.cwd), []);
  } finally {
    fx.cleanup();
  }
});

test("UT-033 resolveActiveTask：手动 taskId 命中 → source:manual", () => {
  const fx = makeTrellis({
    pointers: { S1: "task-a" },
    tasks: {
      "task-a": { id: "task-a", status: "in_progress" },
      "task-b": { id: "task-b", status: "planning" },
    },
  });
  try {
    // even though S1 points at task-a, manual override picks task-b
    const hit = resolveActiveTask(fx.cwd, "S1", "task-b");
    assert.equal(hit.id, "task-b");
    assert.equal(hit.source, "manual");
  } finally {
    fx.cleanup();
  }
});

test("UT-034 resolveActiveTask：路径遍历 → 静默回退常规链", () => {
  const fx = makeTrellis({
    pointers: { S1: "task-a" },
    tasks: { "task-a": { id: "task-a", status: "in_progress" } },
  });
  try {
    for (const bad of ["../x", "a/b", "..\\x", "a\\b", "foo bar", ""]) {
      const hit = resolveActiveTask(fx.cwd, "S1", bad);
      // falls back to session pointer
      assert.equal(hit.id, "task-a", `bad id "${bad}" should fall back`);
      assert.equal(hit.source, "session");
    }
  } finally {
    fx.cleanup();
  }
});

test("UT-035 resolveActiveTask：未知 taskId → 静默回退常规链", () => {
  const fx = makeTrellis({
    pointers: { S1: "task-a" },
    tasks: { "task-a": { id: "task-a", status: "in_progress" } },
  });
  try {
    const hit = resolveActiveTask(fx.cwd, "S1", "nonexistent-task");
    assert.equal(hit.id, "task-a");
    assert.equal(hit.source, "session");
  } finally {
    fx.cleanup();
  }
});

test("UT-036 resolveActiveTask：有效指针兜底（两指针其一已归档）", () => {
  const fx = makeTrellis({
    pointers: { S1: "task-a", S2: "task-archived" },
    tasks: {
      "task-a": { id: "task-a", status: "in_progress" },
      // task-archived is NOT created → its pointer is dangling
    },
  });
  try {
    // S2 points at a nonexistent (archived) task, S1 points at a valid one.
    // Without a sessionId, tier ② sees only one *valid* pointer → fallback.
    const hit = resolveActiveTask(fx.cwd, undefined);
    assert.equal(hit.id, "task-a");
    assert.equal(hit.source, "session-fallback");
  } finally {
    fx.cleanup();
  }
});

test("UT-037 resolveActiveTask：两有效指针 → 不兜底", () => {
  const fx = makeTrellis({
    pointers: { S1: "task-a", S2: "task-b" },
    tasks: {
      "task-a": { id: "task-a", status: "in_progress" },
      "task-b": { id: "task-b", status: "planning" },
    },
  });
  try {
    // two valid pointers, no sessionId → no fallback
    assert.equal(resolveActiveTask(fx.cwd, undefined), null);
  } finally {
    fx.cleanup();
  }
});

// --- R8 id-space consistency: dir name ≠ task.json id -------------------------

test("UT-038 listActiveTasks：id 用 meta.id 而非目录名", () => {
  const fx = makeTrellis({
    tasks: {
      "08-24-foo": { id: "foo", status: "in_progress" },
      "08-23-bar": { id: "bar", status: "planning" },
    },
  });
  try {
    const list = listActiveTasks(fx.cwd);
    assert.equal(list.length, 2);
    // ids are task.json ids, not dir names
    assert.ok(list.some((t) => t.id === "foo"), "should list meta.id 'foo'");
    assert.ok(list.some((t) => t.id === "bar"), "should list meta.id 'bar'");
    assert.ok(!list.some((t) => t.id === "08-24-foo"), "should NOT list dir name");
    // in_progress still first
    assert.equal(list[0].id, "foo");
  } finally {
    fx.cleanup();
  }
});

test("UT-039 resolveActiveTask：手动 taskId 按 meta.id 命中（目录名不同时）", () => {
  const fx = makeTrellis({
    tasks: {
      "08-24-foo": { id: "foo", status: "in_progress" },
      "08-23-bar": { id: "bar", status: "planning" },
    },
  });
  try {
    // manual by meta.id — fast path fails (no dir "foo"), fallback scan finds it
    const hit = resolveActiveTask(fx.cwd, undefined, "foo");
    assert.equal(hit.id, "foo");
    assert.equal(hit.source, "manual");
    assert.equal(hit.dir, path.join(fx.cwd, ".trellis", "tasks", "08-24-foo"));
  } finally {
    fx.cleanup();
  }
});

test("UT-040 resolveActiveTask：手动 taskId 按目录名仍命中（fast path）", () => {
  const fx = makeTrellis({
    tasks: {
      "08-24-foo": { id: "foo", status: "in_progress" },
    },
  });
  try {
    // manual by dir name — fast path reads .trellis/tasks/08-24-foo/task.json
    const hit = resolveActiveTask(fx.cwd, undefined, "08-24-foo");
    assert.equal(hit.id, "foo"); // returns meta.id, not dir name
    assert.equal(hit.source, "manual");
  } finally {
    fx.cleanup();
  }
});

// --- R4② evidence-staleness attention rule (AC12) -------------------------------
// Phase keys follow the three-tier model (R4① realign): the rule fires on
// execute·checking (quality gates started) or finish; NOT on execute·implementing.

function staleFixture({ phaseStep = "execute", phaseSubState = "checking", lastActivityAt, latestGateTs, ...rest } = {}) {
  return synthesizeAttention({
    taskMeta: {
      id: "t",
      dir: "/nonexistent",
      status: "in_progress",
      prdConfirmed: true,
      rollbacks: null,
    },
    baseline: null,
    gateEvents: [],
    phase: {
      step: phaseStep,
      subState: phaseSubState,
      minutesIdle: 2,
      stalled: false,
      missing: [],
      lastActivityAt,
    },
    chain: [],
    circuitBreakerThreshold: 3,
    latestGateTs,
    ...rest,
  });
}

test("UT-042 证据滞后告警：门禁晚于证据 >1 分钟（execute·checking）", () => {
  const items = staleFixture({
    phaseStep: "execute",
    phaseSubState: "checking",
    lastActivityAt: "2026-08-25T15:39:00Z",
    latestGateTs: "2026-08-25T14:13:00Z",
  });
  assert.ok(items.some((i) => i.kind === "evidence-stale" && i.severity === "warning"));
  // title renders local HH:MM (timezone-dependent) — just assert the pattern
  assert.match(items.find((i) => i.kind === "evidence-stale").title, /最近门禁 \d{2}:\d{2}/);
});

test("UT-042b 证据滞后告警：finish 段同样触发", () => {
  const items = staleFixture({
    phaseStep: "finish",
    phaseSubState: "finishing",
    lastActivityAt: "2026-08-25T15:39:00Z",
    latestGateTs: "2026-08-25T14:13:00Z",
  });
  assert.ok(items.some((i) => i.kind === "evidence-stale"));
});

test("UT-043 证据滞后不触发：门禁新于证据", () => {
  const items = staleFixture({
    phaseStep: "execute",
    phaseSubState: "checking",
    lastActivityAt: "2026-08-25T14:00:00Z",
    latestGateTs: "2026-08-25T15:00:00Z",
  });
  assert.ok(!items.some((i) => i.kind === "evidence-stale"));
});

test("UT-044 证据滞后不触发：skew <60 秒", () => {
  const items = staleFixture({
    phaseStep: "execute",
    phaseSubState: "checking",
    lastActivityAt: "2026-08-25T14:00:45Z",
    latestGateTs: "2026-08-25T14:00:00Z",
  });
  assert.ok(!items.some((i) => i.kind === "evidence-stale"));
});

test("UT-045 证据滞后不触发：execute·implementing（质量检查未开始）", () => {
  const items = staleFixture({
    phaseStep: "execute",
    phaseSubState: "implementing",
    lastActivityAt: "2026-08-25T15:39:00Z",
    latestGateTs: "2026-08-25T14:13:00Z",
  });
  assert.ok(!items.some((i) => i.kind === "evidence-stale"));
});

// --- AC15 three-tier phase model (R4① realign) -----------------------------------

/**
 * Compact derivePhase fixture: task dir with prd.md + baseline/before.json
 * (plan requirements met for light grade), grade-overridable.
 */
function phaseFixture({ status = "in_progress", grade = "light", prdConfirmed = true } = {}) {
  const fx = makeTrellis({ tasks: { t: { id: "t", status } } });
  const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
  mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
  writeFileSync(path.join(taskDir, "prd.md"), "x");
  writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
  return {
    fx,
    run: (over = {}) =>
      derivePhase({
        cwd: fx.cwd,
        task: { id: "t", dir: taskDir, status },
        grade,
        prdConfirmed,
        gateEvents: [],
        lifecycleEvents: [],
        ...over,
      }),
  };
}

test("UT-047 planning + prdConfirmed → plan/prd-confirmed，pillLabel 规划", () => {
  const { fx, run } = phaseFixture({ status: "planning", prdConfirmed: true });
  try {
    const phase = run();
    assert.equal(phase.step, "plan");
    assert.equal(phase.subState, "prd-confirmed");
    assert.equal(phase.subLabel, "PRD 已确认");
    assert.equal(phase.pillLabel, "规划");
    assert.equal(phase.label, "规划");
  } finally {
    fx.cleanup();
  }
});

test("UT-048 planning + 未确认 → awaiting-prd，pillLabel 规划·待确认", () => {
  const { fx, run } = phaseFixture({ status: "planning", prdConfirmed: false });
  try {
    const phase = run();
    assert.equal(phase.step, "plan");
    assert.equal(phase.subState, "awaiting-prd");
    assert.equal(phase.subLabel, "待确认 PRD");
    assert.equal(phase.pillLabel, "规划·待确认");
  } finally {
    fx.cleanup();
  }
});

test("UT-049 in_progress + check 相 gate 事件 → execute/checking，pillLabel 执行·检查", () => {
  const { fx, run } = phaseFixture({ status: "in_progress" });
  try {
    const checkGate = {
      ts: "2026-08-25T10:00:00Z", phase: "check", status: "pass", gate: "unit",
      command: "", hard: false, summary: "", evidence: [], new_failures: 0,
      duration_ms: 0, schema: 1, task: "",
    };
    const phase = run({ gateEvents: [checkGate] });
    assert.equal(phase.step, "execute");
    assert.equal(phase.subState, "checking");
    assert.equal(phase.subLabel, "质量检查");
    assert.equal(phase.pillLabel, "执行·检查");
  } finally {
    fx.cleanup();
  }
});

test("UT-050 in_progress 无任何 gate → execute/implementing，pillLabel 执行·实现", () => {
  const { fx, run } = phaseFixture({ status: "in_progress" });
  try {
    const phase = run();
    assert.equal(phase.step, "execute");
    assert.equal(phase.subState, "implementing");
    assert.equal(phase.subLabel, "实现中");
    assert.equal(phase.pillLabel, "执行·实现");
  } finally {
    fx.cleanup();
  }
});

test("UT-051 finish 相信号 → finish/finishing，pillLabel 收尾中", () => {
  const { fx, run } = phaseFixture({ status: "in_progress" });
  try {
    // (e) gate event carrying phase "finish"
    const finishGate = {
      ts: "2026-08-25T12:00:00Z", phase: "finish", status: "pass", gate: "final-review",
      command: "", hard: false, summary: "", evidence: [], new_failures: 0,
      duration_ms: 0, schema: 1, task: "",
    };
    const phase = run({ gateEvents: [finishGate] });
    assert.equal(phase.step, "finish");
    assert.equal(phase.subState, "finishing");
    assert.equal(phase.subLabel, "收尾中");
    assert.equal(phase.pillLabel, "收尾中");
    // lifecycle variant: phase-transition into 收尾/Phase 3
    const viaLifecycle = run({
      gateEvents: [],
      lifecycleEvents: [
        { kind: "phase-transition", ts: "2026-08-25T12:00:00Z", summary: "进入 Phase 3 收尾", payload: {} },
      ],
    });
    assert.equal(viaLifecycle.step, "finish");
    assert.equal(viaLifecycle.subState, "finishing");
  } finally {
    fx.cleanup();
  }
});

test("UT-052 completed → finish/done，pillLabel 已完成，无缺失上报", () => {
  const { fx, run } = phaseFixture({ status: "completed" });
  try {
    const phase = run();
    assert.equal(phase.step, "finish");
    assert.equal(phase.subState, "done");
    assert.equal(phase.subLabel, "已完成");
    assert.equal(phase.pillLabel, "已完成");
    // finish 段无必备产物；已完成不报 meta.prd_confirmed 缺失
    assert.deepEqual(phase.missing.filter((m) => m.step === "finish"), []);
    assert.ok(!phase.missing.some((m) => m.artifact === "meta.prd_confirmed"));
  } finally {
    fx.cleanup();
  }
});

test("UT-053 complex 级 execute 段缺 acceptance-matrix → 报在 plan 段", () => {
  // acceptance-matrix.md 是规划产物（workflow.md 规划产物清单）——
  // 缺失归属 plan 段，不再挂「验证」段。
  const { fx, run } = phaseFixture({ status: "in_progress", grade: "complex" });
  try {
    const phase = run();
    assert.equal(phase.step, "execute");
    assert.ok(
      phase.missing.some((m) => m.step === "plan" && m.artifact === "acceptance-matrix.md"),
      "acceptance-matrix.md 缺失应报在 plan 段",
    );
  } finally {
    fx.cleanup();
  }
});

// --- R10 / AC16 declarative phase model ------------------------------------------

const WORKFLOW_MD_3PHASE = [
  "# Workflow",
  "",
  "## Phase Index",
  "",
  "```",
  "Phase 1: Plan    → 分流、写规划产物",
  "Phase 2: Execute → 实现；对照测试基线验证",
  "Phase 3: Finish  → 验证、更新 spec、commit 并收尾",
  "```",
  "",
  "## Phase 1: Plan",
  "内容",
  "",
  "## Phase 2: Execute",
  "内容",
  "",
  "## Phase 3: Finish",
  "内容",
].join("\n");

test("UT-054 derivePhaseSegments：解析 workflow.md H2 Phase 标题", () => {
  const segs = derivePhaseSegments(WORKFLOW_MD_3PHASE);
  assert.deepEqual(
    segs.map((s) => ({ id: s.id, label: s.label, index: s.index })),
    [
      { id: "plan", label: "Plan", index: 1 },
      { id: "execute", label: "Execute", index: 2 },
      { id: "finish", label: "Finish", index: 3 },
    ],
  );
});

test("UT-055 derivePhaseSegments：仅 Phase Index 块兜底", () => {
  const content = [
    "# wf",
    "## Phase Index",
    "```",
    "Phase 1: Plan    → 分流",
    "Phase 2: Execute → 实现",
    "Phase 3: Finish  → 收尾",
    "```",
  ].join("\n");
  // no H2 headings → fallback to the fenced Phase Index lines
  const segs = derivePhaseSegments(content);
  assert.deepEqual(segs.map((s) => s.id), ["plan", "execute", "finish"]);
  assert.deepEqual(segs.map((s) => s.label), ["Plan", "Execute", "Finish"]);
});

test("UT-056 derivePhaseSegments：空/垃圾/非字符串 → null", () => {
  assert.equal(derivePhaseSegments(""), null);
  assert.equal(derivePhaseSegments("# nothing here\n\njust text"), null);
  assert.equal(derivePhaseSegments(null), null);
  assert.equal(derivePhaseSegments(undefined), null);
});

test("UT-057 derivePhaseSegments：非 ascii 标题 → phase-<n> id", () => {
  const segs = derivePhaseSegments("## Phase 4: 部署\n");
  assert.deepEqual(segs.map((s) => s.id), ["phase-4"]);
  assert.equal(segs[0].label, "部署");
  assert.equal(segs[0].index, 4);
});

test("UT-058 loadPhaseMap：缺失 → null；损坏 JSON → null（不抛）", () => {
  const fx = makeTrellis();
  try {
    assert.equal(loadPhaseMap(fx.cwd), null);
    writeFileSync(path.join(fx.cwd, ".trellis", "phase-map.json"), "{not valid json");
    assert.equal(loadPhaseMap(fx.cwd), null);
    // wrong shape (no segments array) → null too
    writeFileSync(path.join(fx.cwd, ".trellis", "phase-map.json"), JSON.stringify({ foo: 1 }));
    assert.equal(loadPhaseMap(fx.cwd), null);
  } finally {
    fx.cleanup();
  }
});

test("UT-059 loadPhaseMap：合法文件 → 解析结果", () => {
  const fx = makeTrellis();
  try {
    const map = { segments: [{ id: "plan", label: "规划", order: 1, status: ["planning"] }] };
    writeFileSync(path.join(fx.cwd, ".trellis", "phase-map.json"), JSON.stringify(map));
    assert.deepEqual(loadPhaseMap(fx.cwd), map);
  } finally {
    fx.cleanup();
  }
});

test("UT-060 无 phase-map.json → 与 AC15 内置默认逐字段一致（等价条款）", () => {
  // same fixture as UT-049/050 (which stay green untouched); this test pins
  // the whole payload shape against the round-2 hardcoded behavior.
  const { fx, run } = phaseFixture({ status: "in_progress" });
  try {
    const checkGate = {
      ts: "2026-08-25T10:00:00Z", phase: "check", status: "pass", gate: "unit",
      command: "", hard: false, summary: "", evidence: [], new_failures: 0,
      duration_ms: 0, schema: 1, task: "",
    };
    const phase = run({ gateEvents: [checkGate] });
    assert.equal(phase.step, "execute");
    assert.equal(phase.label, "执行");
    assert.equal(phase.subState, "checking");
    assert.equal(phase.subLabel, "质量检查");
    assert.equal(phase.pillLabel, "执行·检查");
    // plan label also from builtin
    const planPhase = phaseFixture({ status: "planning", prdConfirmed: false });
    try {
      const p = planPhase.run();
      assert.equal(p.label, "规划");
      assert.equal(p.subLabel, "待确认 PRD");
      assert.equal(p.pillLabel, "规划·待确认");
    } finally {
      planPhase.fx.cleanup();
    }
  } finally {
    fx.cleanup();
  }
});

test("UT-061 phase-map.json 覆盖：label 与产物归组跟随 map", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
    writeFileSync(path.join(taskDir, "prd.md"), "x");
    writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
    // override: execute relabeled 实施; test-report-unit.md moved to plan
    writeFileSync(
      path.join(fx.cwd, ".trellis", "phase-map.json"),
      JSON.stringify({
        segments: [
          {
            id: "plan", label: "规划", order: 1, status: ["planning"],
            subStates: { "awaiting-prd": "待确认 PRD", "prd-confirmed": "PRD 已确认" },
            artifacts: { base: ["prd.md", "baseline/before.json", "test-report-unit.md"], complex: [], high: [] },
          },
          {
            id: "execute", label: "实施", order: 2, status: ["in_progress"],
            subStates: { implementing: "实现中", checking: "质量检查" },
            artifacts: { base: ["baseline/after.json", "baseline/diff.json"], complex: [], high: [] },
          },
          {
            id: "finish", label: "收尾", order: 3, status: ["completed"],
            subStates: { finishing: "收尾中", done: "已完成" },
            artifacts: {},
          },
        ],
      }),
    );
    const phase = derivePhase({
      cwd: fx.cwd,
      task: { id: "t", dir: taskDir, status: "in_progress" },
      grade: "light",
      gateEvents: [],
      lifecycleEvents: [],
      prdConfirmed: true,
    });
    // step/subState semantics unchanged by the override
    assert.equal(phase.step, "execute");
    assert.equal(phase.subState, "implementing");
    // label follows the map (执行 → 实施), pill word composes with it
    assert.equal(phase.label, "实施");
    assert.equal(phase.pillLabel, "实施·实现");
    // artifact grouping follows the map: test-report-unit.md now PLAN-tier
    assert.ok(
      phase.missing.some((m) => m.step === "plan" && m.artifact === "test-report-unit.md"),
      "test-report-unit.md 应按 map 归组到 plan 段",
    );
    assert.ok(
      !phase.missing.some((m) => m.step === "execute" && m.artifact === "test-report-unit.md"),
    );
    // execute base per map = after + diff only
    assert.ok(phase.missing.some((m) => m.step === "execute" && m.artifact === "baseline/after.json"));
  } finally {
    fx.cleanup();
  }
});

test("UT-062 漂移检测：workflow.md 第四段标题（无 map 文件）→ phase-map-drift info", () => {
  // synthesizeAttention takes the drift flag; computeStatus-level wiring is
  // covered by IT-027. Here: flag on → info item; flag off → absent.
  const base = {
    taskMeta: { id: "t", dir: "/nonexistent", status: "in_progress", prdConfirmed: true, rollbacks: null },
    baseline: null,
    gateEvents: [],
    phase: { step: "execute", subState: "implementing", minutesIdle: 2, stalled: false, missing: [] },
    chain: [],
    circuitBreakerThreshold: 3,
  };
  const withDrift = synthesizeAttention({ ...base, phaseMapDrift: true });
  const item = withDrift.find((i) => i.kind === "phase-map-drift");
  assert.ok(item, "phase-map-drift item should exist");
  assert.equal(item.severity, "info");
  assert.match(item.title, /workflow\.md 阶段结构与卡片 phase-map 不一致/);
  assert.match(item.action, /phase-map\.json/);
  const withoutDrift = synthesizeAttention({ ...base, phaseMapDrift: false });
  assert.ok(!withoutDrift.some((i) => i.kind === "phase-map-drift"));
});

// --- AC17 PRD revised-after-confirmation warning ---------------------------------

function prdRevisedFixture({ prdConfirmed, prdMtimeMs = null, ...rest } = {}) {
  return synthesizeAttention({
    taskMeta: {
      id: "t",
      dir: "/nonexistent",
      status: "in_progress",
      prdConfirmed: Boolean(prdConfirmed),
      prdConfirmedAt:
        typeof prdConfirmed === "string" && !Number.isNaN(Date.parse(prdConfirmed))
          ? prdConfirmed
          : null,
      rollbacks: null,
    },
    baseline: null,
    gateEvents: [],
    phase: { step: "execute", subState: "implementing", minutesIdle: 2, stalled: false, missing: [] },
    chain: [],
    circuitBreakerThreshold: 3,
    prdMtimeMs,
    ...rest,
  });
}

const CONFIRM_TS = "2026-08-25T03:17:09Z";
const CONFIRM_MS = Date.parse(CONFIRM_TS);

test("UT-063 PRD 确认后修订：mtime 晚于确认时间戳 → prd-revised warning", () => {
  const items = prdRevisedFixture({
    prdConfirmed: CONFIRM_TS,
    prdMtimeMs: CONFIRM_MS + 6.7 * 3600_000, // revised ~6.7h after confirm
  });
  const item = items.find((i) => i.kind === "prd-revised");
  assert.ok(item, "prd-revised warning should fire");
  assert.equal(item.severity, "warning");
  assert.match(item.title, /PRD 确认后有修订（\d{2}:\d{2} 落盘）/);
  assert.match(item.action, /gate_prd_confirm\.py --confirm/);
  assert.equal(item.evidence, "prd.md mtime vs meta.prd_confirmed");
});

test("UT-064 确认晚于最后修改 → 无告警", () => {
  const items = prdRevisedFixture({
    prdConfirmed: "2026-08-25T10:00:00Z",
    prdMtimeMs: CONFIRM_MS, // mtime earlier
  });
  assert.ok(!items.some((i) => i.kind === "prd-revised"));
});

test("UT-065 布尔 true 旧形态 → 无告警（无时间戳可比，静默降级）", () => {
  // legacy convention: prdConfirmed true, prdConfirmedAt null → no comparison
  // possible, rule must stay silent rather than false-fire
  const items = prdRevisedFixture({
    prdConfirmed: true,
    prdMtimeMs: Date.now(),
  });
  assert.ok(!items.some((i) => i.kind === "prd-revised"));
});

test("UT-066 未确认 → 无 prd-revised，prd-confirm critical 照常", () => {
  // fixture dir has no prd.md so prd-confirm itself can't fire here; the
  // interaction is asserted at computeStatus level in IT-029.
  const items = prdRevisedFixture({
    prdConfirmed: false,
    prdMtimeMs: Date.now(),
  });
  assert.ok(!items.some((i) => i.kind === "prd-revised"));
});

test("UT-067 60 秒偏移守卫：mtime 晚确认 30 秒 → 无告警", () => {
  const items = prdRevisedFixture({
    prdConfirmed: CONFIRM_TS,
    prdMtimeMs: CONFIRM_MS + 30_000,
  });
  assert.ok(!items.some((i) => i.kind === "prd-revised"));
  // 61s after → fires (boundary just past the guard)
  const boundary = prdRevisedFixture({
    prdConfirmed: CONFIRM_TS,
    prdMtimeMs: CONFIRM_MS + 61_000,
  });
  assert.ok(boundary.some((i) => i.kind === "prd-revised"));
});

test("UT-068 readTaskMeta：prdConfirmedAt 三形态", () => {
  // ISO timestamp form → passthrough; boolean true → null (legacy degrade);
  // false/garbage/absent → null
  assert.equal(
    readTaskMeta(JSON.stringify({ meta: { prd_confirmed: "2026-08-25T03:17:09+00:00" } })).prdConfirmedAt,
    "2026-08-25T03:17:09+00:00",
  );
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: true } })).prdConfirmedAt, null);
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: "not a date" } })).prdConfirmedAt, null);
  assert.equal(readTaskMeta(JSON.stringify({ meta: {} })).prdConfirmedAt, null);
  // prdConfirmed boolean semantics UNCHANGED (truthy contract is load-bearing)
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: "2026-08-25T03:17:09+00:00" } })).prdConfirmed, true);
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: true } })).prdConfirmed, true);
  assert.equal(readTaskMeta(JSON.stringify({ meta: { prd_confirmed: false } })).prdConfirmed, false);
});

// --- R11 / AC18 per-segment step track -------------------------------------------

const WORKFLOW_MD_STEPS = [
  "## Phase 1: Plan",
  "#### 1.0 创建任务 `[required · once]`",
  "#### 1.1 需求探索 `[required · repeatable]`",
  "#### 1.1b 测试方案设计 `[required · once]`",
  "#### 1.2 调研 `[optional · repeatable]`",
  "#### 1.3 配置 context `[required · once]`",
  "#### 1.4 激活任务 `[required · once]`",
  "#### 1.5 完成条件",
  "## Phase 2: Execute",
  "#### 2.1 实现 `[required · repeatable]`",
  "#### 2.1a 测试基线门禁 `[required · once]`",
  "#### 2.1b 集成验证 `[required · repeatable]`",
  "#### 2.2 质量检查 `[required · repeatable]`",
  "#### 2.2b 独立验收验证 `[conditional · repeatable]`",
  "#### 2.3 回滚 `[on demand]`",
  "## Phase 3: Finish",
  "#### 3.3 Spec 更新 `[required · once]`",
  "#### 3.4 提交变更 `[required · once]`",
].join("\n");

test("UT-069 parseWorkflowSteps：真实标题形态", () => {
  const steps = parseWorkflowSteps(WORKFLOW_MD_STEPS);
  assert.ok(steps);
  const byId = Object.fromEntries(steps.map((s) => [s.id, s]));
  assert.equal(byId["1.0"].label, "创建任务");
  assert.equal(byId["1.0"].meta, "required · once");
  assert.equal(byId["1.0"].phaseNum, 1);
  assert.equal(byId["1.1b"].phaseNum, 1);
  assert.equal(byId["1.1b"].label, "测试方案设计");
  assert.equal(byId["2.2b"].meta, "conditional · repeatable");
  assert.equal(byId["2.3"].meta, "on demand");
  assert.equal(byId["3.4"].phaseNum, 3);
  // order preserved as-authored (08-27: 1.3/1.5 headings added to fixture)
  assert.deepEqual(
    steps.map((s) => s.id).slice(0, 8),
    ["1.0", "1.1", "1.1b", "1.2", "1.3", "1.4", "1.5", "2.1"],
  );
});

test("UT-070 parseWorkflowSteps：无标题/非字符串 → null", () => {
  assert.equal(parseWorkflowSteps(""), null);
  assert.equal(parseWorkflowSteps("# no steps\n\nplain text"), null);
  assert.equal(parseWorkflowSteps(null), null);
  assert.equal(parseWorkflowSteps("### 1.1 wrong level"), null);
});

// Builtin-map anchor specs (mirrors BUILTIN_PHASE_MAP.steps for the three
// segments) so the tests exercise the real anchor semantics, not a stub.
const STEP_MAP = {
  plan: [
    { id: "1.0", evidence: { taskExists: true } },
    { id: "1.1", evidence: { artifact: "prd.md" } },
    { id: "1.1b", evidence: { artifact: "test-plan-unit.md", artifact2: "test-plan-integration.md" } },
    // 08-27 readiness-anchors: 1.2 research/ anchored (optional stays ⊘);
    // 1.3 real-entries probe (seed _example no longer lies done); 1.5
    // readiness event anchor (structure follows workflow, semantics here).
    { id: "1.2", evidence: { artifact: "research" } },
    { id: "1.3", evidence: { jsonlRealEntries: "implement.jsonl" } },
    { id: "1.4", evidence: { artifact: "baseline/before.json" } },
    {
      id: "1.5",
      evidence: { gatePhase: "plan", gateId: "readiness", gateStatus: "pass" },
    },
  ],
  execute: [
    { id: "2.1", evidence: { gatePhase: "implement" } },
    {
      // 08-27: OR fallback for not_applicable tasks — the skipped baseline
      // gate event is their before-equivalent (1.4 precedent).
      id: "2.1a",
      evidence: [
        { artifact: "baseline/before.json" },
        { gateId: "baseline", gateStatus: "skipped" },
      ],
    },
    { id: "2.1b", evidence: { gatePhase: "check" } },
    { id: "2.2", evidence: { gatePhase: "check", artifact: "test-report-unit.md" } },
    { id: "2.2b", track: false, reason: "conditional，无锚点" },
    { id: "2.3", track: false, reason: "on demand" },
  ],
  finish: [
    { id: "3.3", track: false, reason: "spec 产物在 .trellis/spec/，任务目录无锚点" },
    { id: "3.4", evidence: { taskField: "commit" } },
  ],
};

const STEP_EVIDENCE_BASE = {
  workflowSteps: parseWorkflowSteps(WORKFLOW_MD_STEPS),
  activeSegment: { id: "execute", order: 2 },
  mapSteps: STEP_MAP.execute,
  taskDir: "/nonexistent",
  taskJson: null,
  gateEvents: [],
  grade: "light",
};

test("UT-071 锚点判定：artifact 双文件 / gatePhase / taskField / track:false", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    // both test-plan files present → 1.1b done (plan fixture below);
    // for execute: before.json anchors 2.1a, check gate anchors 2.1b/2.2
    mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
    writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
    writeFileSync(path.join(taskDir, "test-plan-unit.md"), "x");
    writeFileSync(path.join(taskDir, "test-plan-integration.md"), "x");
    const checkGate = { ts: "t", phase: "check", status: "pass", gate: "unit", command: "", hard: false, summary: "", evidence: [], new_failures: 0, duration_ms: 0, schema: 1, task: "" };
    const implementGate = { ...checkGate, phase: "implement", gate: "impl" };

    // plan segment: 1.1b (both artifacts) + 1.4 (before.json) done
    const plan = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      activeSegment: { id: "plan", order: 1 },
      mapSteps: STEP_MAP.plan,
      taskDir,
    });
    const planById = Object.fromEntries(plan.map((s) => [s.id, s]));
    assert.equal(planById["1.1b"].state, "done");
    assert.equal(planById["1.4"].state, "done");
    assert.equal(planById["1.1"].state, "pending"); // prd.md absent here
    // 08-27: 1.2 now anchored on research/ — absent dir reads pending
    // (optional meta keeps the ⊘ rendering); it is no longer untracked.
    assert.equal(planById["1.2"].state, "pending");
    assert.equal(planById["1.2"].optional, true);

    // execute segment: 2.1 (implement gate) + 2.1a (before.json) +
    // 2.1b/2.2 (check gate + report artifact) done; 2.2b/2.3 untracked
    writeFileSync(path.join(taskDir, "test-report-unit.md"), "x");
    const execute = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      gateEvents: [implementGate, checkGate],
    });
    const exById = Object.fromEntries(execute.map((s) => [s.id, s]));
    assert.equal(exById["2.1"].state, "done");
    assert.equal(exById["2.1a"].state, "done");
    assert.equal(exById["2.1b"].state, "done");
    assert.equal(exById["2.2"].state, "done");
    assert.equal(exById["2.2b"].state, "untracked");
    assert.equal(exById["2.3"].state, "untracked");
  } finally {
    fx.cleanup();
  }
});

test("UT-072 锚点判定：单边 artifact2 缺失 → 不 done；taskField null vs 非空", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    // only ONE of the two test-plan files → 1.1b NOT done
    writeFileSync(path.join(taskDir, "test-plan-unit.md"), "x");
    const plan = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      activeSegment: { id: "plan", order: 1 },
      mapSteps: STEP_MAP.plan,
      taskDir,
    });
    assert.equal(plan.find((s) => s.id === "1.1b").state, "pending");

    // finish segment: 3.4 taskField commit — null vs "abc123"
    const finish = (taskJson) =>
      deriveSteps({
        ...STEP_EVIDENCE_BASE,
        activeSegment: { id: "finish", order: 3 },
        mapSteps: STEP_MAP.finish,
        taskDir,
        taskJson,
      });
    // commit null → 3.4 not done; with no done steps it also becomes the
    // inferred current (first tracked after highest-done=-1)
    const noCommit = finish({ id: "t", commit: null });
    assert.ok(noCommit.find((s) => s.id === "3.4").state !== "done");
    assert.equal(noCommit.find((s) => s.id === "3.4").state, "current");
    const withCommit = finish({ id: "t", commit: "abc123" });
    assert.equal(withCommit.find((s) => s.id === "3.4").state, "done");
    // 3.3 untracked even though spec-update happened in the repo — no anchor
    assert.equal(withCommit.find((s) => s.id === "3.3").state, "untracked");
  } finally {
    fx.cleanup();
  }
});

test("UT-078 commit 锚点 completed 豁免：归档任务不得永远「待 commit」", () => {
  // 2026-08-26 audit finding: no producer ever wrote task.json.commit (7/7
  // samples null), so every archived task's 3.4 step stayed pending with a
  // misleading 待commit tag forever. Waiver: archive FOLLOWS commit by
  // workflow definition — a completed task's archive membership is the
  // observable evidence even when the sha went unrecorded.
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "completed" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    const finish = (taskJson) =>
      deriveSteps({
        ...STEP_EVIDENCE_BASE,
        activeSegment: { id: "finish", order: 3 },
        mapSteps: STEP_MAP.finish,
        taskDir,
        taskJson,
      });
    // completed + commit null → waiver applies → done (pre-fix: pending)
    const archived = finish({ id: "t", status: "completed", commit: null });
    assert.equal(archived.find((s) => s.id === "3.4").state, "done");
    // completed + sha recorded → done via the normal anchor path
    const recorded = finish({ id: "t", status: "completed", commit: "abc123" });
    assert.equal(recorded.find((s) => s.id === "3.4").state, "done");
    // in_progress + commit null → waiver OFF → not done (pending family;
    // being the only tracked finish step it reads as the inferred current,
    // same as UT-072's no-status fixture)
    const active = finish({ id: "t", status: "in_progress", commit: null });
    assert.notEqual(active.find((s) => s.id === "3.4").state, "done");

    // finish note honesty via buildPhases: unrecorded sha on a completed
    // task must NOT claim "任务目录无产物"
    const phases = buildPhases({
      workflowSteps: parseWorkflowSteps(WORKFLOW_MD_STEPS),
      map: BUILTIN_PHASE_MAP,
      activeSegmentId: "finish",
      taskDir,
      taskJson: { id: "t", status: "completed", commit: null },
      gateEvents: [],
      grade: "light",
      taskMeta: {},
      phase: { subState: "done", missing: [], minutesIdle: null, stalled: false },
      prdMtimeMs: null,
    });
    const finishCard = phases.find((p) => p.id === "finish");
    assert.equal(finishCard.note, "已提交（归档时未记录 sha）");
    assert.equal(finishCard.steps.find((s) => s.id === "3.4").state, "done");
    assert.equal(finishCard.steps.find((s) => s.id === "3.4").tag, null);
  } finally {
    fx.cleanup();
  }
});

test("UT-073 deriveSteps：当前步推断落在最高 done 之后的第一个 tracked", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
    // only before.json → 2.1a done; 2.1 (no implement gate) pending BEFORE it;
    // inference: highest done = 2.1a → next tracked = 2.1b
    writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
    const execute = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      gateEvents: [],
    });
    const states = execute.map((s) => `${s.id}:${s.state}`);
    assert.deepEqual(states, [
      "2.1:pending", "2.1a:done", "2.1b:current", "2.2:pending",
      "2.2b:untracked", "2.3:untracked",
    ]);
    // ALL tracked done → no current (nothing left to advance to)
    const checkGate = { ts: "t", phase: "check", status: "pass", gate: "unit", command: "", hard: false, summary: "", evidence: [], new_failures: 0, duration_ms: 0, schema: 1, task: "" };
    const implGate = { ...checkGate, phase: "implement", gate: "impl" };
    writeFileSync(path.join(taskDir, "test-report-unit.md"), "x");
    const allDone = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      gateEvents: [implGate, checkGate],
    });
    assert.ok(!allDone.some((s) => s.state === "current"));
    assert.equal(allDone.filter((s) => s.state === "done").length, 4);
    // untracked never holds the cursor: strip 2.1a's anchor (remove before)
  } finally {
    fx.cleanup();
  }
});

test("UT-074 deriveSteps：untracked 排除出当前步推断", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    // nothing done → current must be the FIRST TRACKED step (2.1),
    // never the untracked 2.2b/2.3 rows
    const execute = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      gateEvents: [],
    });
    const current = execute.filter((s) => s.state === "current");
    assert.equal(current.length, 1);
    assert.equal(current[0].id, "2.1");
  } finally {
    fx.cleanup();
  }
});

test("UT-075 deriveSteps：map label 覆盖 + 空结构 → []", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    const execute = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      mapSteps: [
        { id: "2.1", label: "写代码", evidence: { gatePhase: "implement" } },
      ],
    });
    // map label wins for 2.1; others fall back to workflow labels
    assert.equal(execute.find((s) => s.id === "2.1").label, "写代码");
    assert.equal(execute.find((s) => s.id === "2.2").label, "质量检查");
    // segment with neither workflow steps nor map steps → []
    const empty = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      workflowSteps: null,
      mapSteps: [],
      activeSegment: { id: "execute", order: 2 },
    });
    assert.deepEqual(empty, []);
  } finally {
    fx.cleanup();
  }
});

// --- AC18 buildPhases（段位卡片 payload）-------------------------------------------

const PHASES_WF = [
  "## Phase 1: Plan",
  "#### 1.0 创建任务 `[required · once]`",
  "#### 1.1 需求探索 `[required · repeatable]`",
  "#### 1.2 调研 `[optional · repeatable]`",
  "## Phase 2: Execute",
  "#### 2.1 实现 `[required · repeatable]`",
  "#### 2.2 质量检查 `[required · repeatable]`",
  "## Phase 3: Finish",
  "#### 3.4 提交变更 `[required · once]`",
].join("\n");

function phasesFixture({ status = "in_progress", grade = "light", prdConfirmed = "2026-08-25T03:17:09Z", prdMtimeMs = null, commit = null, minutesIdle = 3, stalled = false } = {}) {
  const fx = makeTrellis({ tasks: { t: { id: "t", status } } });
  const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
  mkdirSync(path.join(taskDir, "baseline"), { recursive: true });
  writeFileSync(path.join(taskDir, "prd.md"), "x");
  writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
  if (prdMtimeMs != null) {
    utimesSync(path.join(taskDir, "prd.md"), new Date(prdMtimeMs), new Date(prdMtimeMs));
  }
  return {
    fx,
    run: (over = {}) =>
      buildPhases({
        workflowSteps: parseWorkflowSteps(PHASES_WF),
        map: BUILTIN_PHASE_MAP,
        activeSegmentId: "execute",
        taskDir,
        taskJson: { id: "t", status, ...(commit ? { commit } : {}) },
        gateEvents: [],
        grade,
        taskMeta: {
          prdConfirmed: Boolean(prdConfirmed),
          prdConfirmedAt: typeof prdConfirmed === "string" && !Number.isNaN(Date.parse(prdConfirmed)) ? prdConfirmed : null,
        },
        phase: { step: "execute", subState: "checking", subLabel: "质量检查", minutesIdle, stalled, missing: [] },
        prdMtimeMs,
        ...over,
      }),
  };
}

test("UT-076 buildPhases 状态矩阵：done / missing / current / pending", () => {
  const { fx, run } = phasesFixture({ grade: "light" });
  try {
    // light grade: plan artifacts = prd.md + before.json（都在场）→ 无缺失
    const phases = run();
    assert.deepEqual(phases.map((p) => p.id), ["plan", "execute", "finish"]);
    assert.equal(phases[0].state, "done");     // index < active
    assert.equal(phases[1].state, "current");  // active, no missing artifacts
    assert.equal(phases[2].state, "pending");  // future
    // badges
    assert.equal(phases[0].badge, "✓ 已完成");
    assert.equal(phases[1].badge, "● 进行中 · 质量检查"); // + subLabel
    assert.equal(phases[2].badge, "未开始");
    // missing form: light 段缺 test-report-unit.md（execute base）→ missing
    assert.equal(phases[1].artifacts.find((a) => a.name === "test-report-unit.md").present, false);
    const withReport = phasesFixture({ grade: "light" });
    try {
      writeFileSync(path.join(fx.cwd, ".trellis", "tasks", "t", "test-report-unit.md"), "x");
      const again = run();
      assert.equal(again[1].artifacts.find((a) => a.name === "test-report-unit.md").present, true);
      // still missing after.json → execute still missing-state? after.json in
      // base too — write it as well for a clean current
      writeFileSync(path.join(path.join(fx.cwd, ".trellis", "tasks", "t", "baseline"), "after.json"), "{}");
      writeFileSync(path.join(fx.cwd, ".trellis", "tasks", "t", "baseline", "diff.json"), "{}");
      const clean = run();
      assert.equal(clean[1].state, "current");
    } finally {
      withReport.fx.cleanup();
    }
  } finally {
    fx.cleanup();
  }
});

test("UT-077 buildPhases missing 态：活跃段有缺失产物 → ⚠ 产物缺失", () => {
  // complex grade: plan 需要 design.md 等（fixture 没有）→ 活跃 execute 段
  // 的 missing 判定走 phase.missing 分组。直接构造带 missing 的 phase。
  const { fx, run } = phasesFixture({ grade: "light" });
  try {
    const phases = run({
      phase: {
        step: "execute", subState: "checking", subLabel: "质量检查",
        minutesIdle: 3, stalled: false,
        missing: [{ step: "execute", artifact: "baseline/after.json", hint: "执行段必备产物" }],
      },
    });
    assert.equal(phases[1].state, "missing");
    assert.equal(phases[1].badge, "⚠ 产物缺失");
    // missing 归属其它段时不影响 execute（reached-segment 分组）
    const otherSeg = run({
      phase: {
        step: "execute", subState: "checking", subLabel: "质量检查",
        minutesIdle: 3, stalled: false,
        missing: [{ step: "plan", artifact: "design.md", hint: "规划段必备产物" }],
      },
    });
    // plan 段已有 missing 但 plan 已完成 → done 段不回退为 missing
    assert.equal(otherSeg[0].state, "done");
    assert.equal(otherSeg[1].state, "current");
  } finally {
    fx.cleanup();
  }
});

test("UT-078 buildPhases note 规则：PRD 待确认 / 确认后修订 / 最近活动 / commit", () => {
  // (1) 未确认 → PRD 待确认
  {
    const { fx, run } = phasesFixture({ prdConfirmed: false });
    try {
      const phases = run();
      assert.equal(phases[0].note, "PRD 待确认");
      assert.equal(phases[1].note, "最近活动 3 分钟前");
      assert.equal(phases[2].note, "3.3 / 3.4 为仓库动作，任务目录无产物");
    } finally {
      fx.cleanup();
    }
  }
  // (2) 确认后修订（prd mtime > confirm + 60s）→ 就近挂规划卡
  {
    const confirmMs = Date.parse("2026-08-25T03:17:09Z");
    const { fx, run } = phasesFixture({ prdMtimeMs: confirmMs + 6.7 * 3600_000 });
    try {
      const phases = run();
      assert.match(phases[0].note, /PRD 确认后有修订（\d{2}:\d{2} 落盘）——请复核/);
    } finally {
      fx.cleanup();
    }
  }
  // (3) 60s 偏移守卫内 → note null
  {
    const confirmMs = Date.parse("2026-08-25T03:17:09Z");
    const { fx, run } = phasesFixture({ prdMtimeMs: confirmMs + 30_000 });
    try {
      assert.equal(run()[0].note, null);
    } finally {
      fx.cleanup();
    }
  }
  // (4) stalled → 执行卡 note 附疑似卡住
  {
    const { fx, run } = phasesFixture({ stalled: true, minutesIdle: 20 });
    try {
      assert.match(run()[1].note, /最近活动 20 分钟前 · 疑似卡住/);
    } finally {
      fx.cleanup();
    }
  }
  // (5) commit 已设 → 收尾卡 note 已提交 <sha7>
  {
    const { fx, run } = phasesFixture({ commit: "abc1234567890" });
    try {
      assert.equal(run()[2].note, "已提交 abc1234");
    } finally {
      fx.cleanup();
    }
  }
  // (6) 布尔 true 旧形态（无时间戳）→ 修订判定不触发
  {
    const { fx, run } = phasesFixture({ prdConfirmed: true, prdMtimeMs: Date.now() });
    try {
      assert.equal(run()[0].note, null);
    } finally {
      fx.cleanup();
    }
  }
});

test("UT-079 buildPhases：非当前段照常锚点判定，● 推断只在当前段", () => {
  const { fx, run } = phasesFixture({ grade: "light" });
  try {
    const phases = run();
    // plan 卡：1.0（taskJson 存在）/1.1（prd.md）done；1.2 已锚定 research/
    // （08-27）——缺失时 pending（optional 保留 ⊘ 渲染），不再是 untracked
    const planById = Object.fromEntries(phases[0].steps.map((s) => [s.id, s]));
    assert.equal(planById["1.0"].state, "done");
    assert.equal(planById["1.1"].state, "done");
    assert.equal(planById["1.2"].state, "pending");
    assert.equal(planById["1.2"].optional, true);
    // 非当前段无 ●（推断被压制——即使段内最高 done 之后还有 pending）
    assert.ok(!phases[0].steps.some((s) => s.state === "current"));
    // 当前段（execute）：2.1 pending（无 gate 事件）→ 持 ● 推断位
    const exById = Object.fromEntries(phases[1].steps.map((s) => [s.id, s]));
    assert.equal(exById["2.1"].state, "current");
    assert.equal(exById["2.2"].state, "pending");
    // 未来段（finish）：3.4 pending 无 ●，tag 待 commit
    const finById = Object.fromEntries(phases[2].steps.map((s) => [s.id, s]));
    assert.equal(finById["3.4"].state, "pending");
    assert.equal(finById["3.4"].tag, "待 commit");
    assert.ok(!phases[2].steps.some((s) => s.state === "current"));
  } finally {
    fx.cleanup();
  }
});

test("UT-080 buildPhases：分级缩放进 artifacts + 完成任务收尾段 done", () => {
  {
    // complex: plan 卡物证含 design.md/implement.md/两份 test-plan/accept-matrix
    const { fx, run } = phasesFixture({ grade: "complex" });
    try {
      const names = run()[0].artifacts.map((a) => a.name);
      for (const n of ["prd.md", "baseline/before.json", "design.md", "implement.md", "test-plan-unit.md", "test-plan-integration.md", "acceptance-matrix.md"]) {
        assert.ok(names.includes(n), `complex plan artifacts should include ${n}`);
      }
      // high adds verification-contract.json
      const high = run({ grade: "high" });
      assert.ok(high[0].artifacts.some((a) => a.name === "verification-contract.json"));
      // light: no complex/high stacking
      const light = run({ grade: "light" });
      assert.ok(!light[0].artifacts.some((a) => a.name === "design.md"));
    } finally {
      fx.cleanup();
    }
  }
  {
    // completed task: finish 段读 done（subState done），徽章 ✓ 已完成
    const { fx, run } = phasesFixture({ status: "completed", commit: "deadbeef" });
    try {
      const phases = run({
        activeSegmentId: "finish",
        phase: { step: "finish", subState: "done", subLabel: "已完成", minutesIdle: 3, stalled: false, missing: [] },
      });
      assert.equal(phases[2].state, "done");
      assert.equal(phases[2].badge, "✓ 已完成");
      assert.equal(phases[2].note, "已提交 deadbee"); // sha 前 7 位
      // 已完成段无 ● 推断（3.4 已 done）
      const finById = Object.fromEntries(phases[2].steps.map((s) => [s.id, s]));
      assert.equal(finById["3.4"].state, "done");
      assert.ok(!phases[2].steps.some((s) => s.state === "current"));
    } finally {
      fx.cleanup();
    }
  }
});

test("UT-080 lifecycleKind 锚点：事件命中/anchor 过滤/未命中", () => {
  // layer-2 anchor extension (2026-08-26): conversational steps whose
  // evidence is a lifecycle event can now declare it instead of track:false.
  const mapSteps = [
    { id: "9.1", evidence: { lifecycleKind: "human-gate" } },
    { id: "9.2", evidence: { lifecycleKind: "human-gate", anchor: "activation-approval" } },
    { id: "9.3", evidence: { lifecycleKind: "phase-transition" } },
  ];
  const wfSteps = [
    { id: "9.1", label: "gate any", meta: null, phaseNum: 9 },
    { id: "9.2", label: "gate anchor", meta: null, phaseNum: 9 },
    { id: "9.3", label: "transition", meta: null, phaseNum: 9 },
  ];
  const events = parseLifecycleEvents(
    [
      JSON.stringify({ kind: "human-gate", ts: "t1", anchor: "prd-confirm" }),
      JSON.stringify({ kind: "phase-transition", ts: "t2", fromStatus: "planning", toStatus: "in_progress" }),
    ].join("\n"),
  );
  const rows = deriveSteps({
    workflowSteps: wfSteps,
    mapSteps,
    activeSegment: { id: "seg9", order: 9 },
    taskDir: "/nonexistent",
    taskJson: null,
    gateEvents: [],
    lifecycleEvents: events,
    grade: "light",
  });
  const byId = Object.fromEntries(rows.map((s) => [s.id, s]));
  // 9.1: a human-gate exists (prd-confirm) → done
  assert.equal(byId["9.1"].state, "done");
  // 9.2: no activation-approval event → not done (anchor narrows)
  assert.notEqual(byId["9.2"].state, "done");
  // 9.3: phase-transition event → done
  assert.equal(byId["9.3"].state, "done");
  // no lifecycleEvents at all → lifecycleKind steps stay not-done
  const none = deriveSteps({
    workflowSteps: wfSteps,
    mapSteps,
    activeSegment: { id: "seg9", order: 9 },
    taskDir: "/nonexistent",
    taskJson: null,
    gateEvents: [],
    grade: "light",
  });
  assert.notEqual(none.find((s) => s.id === "9.1").state, "done");
});

test("UT-081 时间线渲染 human-gate / dispatch / consult（顶层字段 hoist）", () => {
  // layer-1 timeline coverage (2026-08-26): these kinds landed on disk all
  // along but buildActivity only rendered phase-transition / *-verdict.
  const events = parseLifecycleEvents(
    [
      JSON.stringify({ kind: "human-gate", ts: "2026-08-26T03:47:32Z", anchor: "activation-approval", summary: "用户批准 prd" }),
      JSON.stringify({ kind: "dispatch", ts: "2026-08-26T04:00:00Z", role: "implement", status: "DONE" }),
      JSON.stringify({ kind: "consult", ts: "2026-08-26T05:00:00Z", channel: "teacher", topic: "排序键" }),
    ].join("\n"),
  );
  const rows = buildActivity({ gateEvents: [], lifecycleEvents: events, artifacts: [] });
  const byIcon = Object.fromEntries(rows.map((r) => [r.icon, r]));
  assert.equal(byIcon["👤"].text, "用户批准 prd"); // summary wins
  assert.match(byIcon["🤖"].text, /派发 implement · DONE/); // fallback label
  assert.match(byIcon["💬"].text, /咨询 teacher/);
});

test("UT-082 evidence 数组 = OR 语义：任一子证据命中即 done", () => {
  // 2026-08-26: array evidence lets a step gain a new producer (e.g. the
  // lifecycle hook) without breaking tasks archived before it existed.
  const mapSteps = [
    { id: "9.1", evidence: [{ artifact: "legacy.md" }, { lifecycleKind: "human-gate", anchor: "prd-confirm" }] },
  ];
  const wfSteps = [{ id: "9.1", label: "or", meta: null, phaseNum: 9 }];
  const run = ({ artifacts = [], events = [] } = {}) => {
    const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
    try {
      const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
      for (const a of artifacts) writeFileSync(path.join(taskDir, a), "x");
      const rows = deriveSteps({
        workflowSteps: wfSteps,
        mapSteps,
        activeSegment: { id: "seg9", order: 9 },
        taskDir,
        taskJson: null,
        gateEvents: [],
        lifecycleEvents: parseLifecycleEvents(events.map((e) => JSON.stringify(e)).join("\n")),
        grade: "light",
      });
      return rows[0].state;
    } finally {
      fx.cleanup();
    }
  };
  assert.notEqual(run(), "done"); // neither branch (single tracked step reads current)
  assert.equal(run({ artifacts: ["legacy.md"] }), "done"); // legacy branch
  assert.equal(run({ events: [{ kind: "human-gate", ts: "t", anchor: "prd-confirm" }] }), "done"); // event branch
  assert.notEqual(run({ events: [{ kind: "human-gate", ts: "t", anchor: "other" }] }), "done"); // anchor narrows
});

test("UT-083 toStatus 收窄 + 内置 3.5 挂 archive 事件", () => {
  // activation transition must NOT satisfy toStatus:"completed" — only the
  // archive hook's in_progress→completed does.
  const run = (events) =>
    deriveSteps({
      workflowSteps: [{ id: "3.5", label: "收尾提醒", meta: null, phaseNum: 3 }],
      mapSteps: BUILTIN_PHASE_MAP.segments.find((s) => s.id === "finish").steps,
      activeSegment: { id: "finish", order: 3 },
      taskDir: "/nonexistent",
      taskJson: { id: "t", status: "completed" },
      gateEvents: [],
      lifecycleEvents: parseLifecycleEvents(events.map((e) => JSON.stringify(e)).join("\n")),
      grade: "light",
    }).find((s) => s.id === "3.5").state;
  // no event → not done (hook not fired / not wired; reads current)
  assert.notEqual(run([]), "done");
  // activation transition ≠ archive transition
  assert.notEqual(run([{ kind: "phase-transition", ts: "t1", fromStatus: "planning", toStatus: "in_progress" }]), "done");
  // the archive hook's event → done
  assert.equal(run([{ kind: "phase-transition", ts: "t2", fromStatus: "in_progress", toStatus: "completed" }]), "done");
});

test("UT-084 模板 ≡ 内置（剥 _comment 后 deep-equal）——补上 spec 声称却缺失的守卫", () => {
  const tpl = JSON.parse(readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../../assets/phase-map.default.json"),
    "utf8",
  ));
  delete tpl._comment; // documentation-only field, intentionally file-side
  assert.deepEqual(tpl, JSON.parse(JSON.stringify(BUILTIN_PHASE_MAP)));
});

test("UT-085 evidence-stale 抑制：completed 归档冻结态不再要求重跑门禁", () => {
  // 2026-08-27 audit anomaly ①: a post-archive evidence touch (closing
  // addendum) postdates the last gate forever → the rule demanded a gate
  // re-run on a read-only history view. Suppressed when status==="completed".
  const base = {
    baseline: null,
    gateEvents: [],
    chain: [],
    circuitBreakerThreshold: 3,
    latestGateTs: "2026-08-26T15:46:00Z",
    phaseMapDrift: false,
    prdMtimeMs: null,
  };
  const phase = {
    step: "finish", subState: "done",
    lastActivityAt: "2026-08-27T01:06:00Z", // ~9.3h after the last gate
    minutesIdle: 10, stalled: false, missing: [],
  };
  const stale = (status) =>
    synthesizeAttention({
      ...base,
      taskMeta: { dir: "/x", status, prdConfirmed: true, prdConfirmedAt: null, rollbacks: null },
      phase,
    }).some((a) => a.kind === "evidence-stale");
  assert.equal(stale("completed"), false); // archived frozen view: suppressed
  assert.equal(stale("in_progress"), true); // live task: still warns
  assert.equal(stale(null), true); // unknown status: keep the warning (loud default)
});

// --- 08-27 readiness-anchors: anchor vocabulary v1.1 ----------------------

test("UT-086 gateId 锚点：精确匹配 + latest-wins + gateStatus 过滤", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    const ev = (over = {}) => ({
      ts: "t", phase: "plan", status: "pass", gate: "readiness",
      command: "", hard: false, summary: "", evidence: [],
      new_failures: 0, duration_ms: 0, schema: 1, task: "", ...over,
    });
    const state = (mapSteps, gateEvents) =>
      deriveSteps({
        ...STEP_EVIDENCE_BASE,
        activeSegment: { id: "plan", order: 1 },
        mapSteps,
        taskDir,
        gateEvents,
      }).find((s) => s.id === mapSteps[0].id).state;
    const readinessRow = [
      { id: "1.5", evidence: { gatePhase: "plan", gateId: "readiness", gateStatus: "pass" } },
    ];
    // 命中：readiness pass 事件
    assert.equal(state(readinessRow, [ev()]), "done");
    // gatePhase 过宽缺陷回归锚：同 phase 的其它 gate 不得点亮
    assert.notEqual(state(readinessRow, [ev({ gate: "baseline" })]), "done");
    // latest-wins：pass 之后再来 fail → 不 done；反向 → done
    assert.notEqual(state(readinessRow, [ev(), ev({ status: "fail" })]), "done");
    assert.equal(state(readinessRow, [ev({ status: "fail" }), ev()]), "done");
    // gateStatus 过滤：只认 skipped 的行
    const skippedRow = [
      { id: "1.5", evidence: { gateId: "baseline", gateStatus: "skipped" } },
    ];
    assert.equal(state(skippedRow, [ev({ gate: "baseline", status: "skipped" })]), "done");
    assert.notEqual(state(skippedRow, [ev({ gate: "baseline", status: "pass" })]), "done");
    // 无 gateId 时 gateStatus 不单独生效（从属维度，向后兼容）
    assert.equal(state([{ id: "1.5", evidence: { gateStatus: "pass" } }], [ev()]), "pending");
  } finally {
    fx.cleanup();
  }
});

test("UT-087 jsonlRealEntries 探针：种子不算 / 真实条目算 / 缺文件不算", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    const jsonl = path.join(taskDir, "implement.jsonl");
    const state = () =>
      deriveSteps({
        ...STEP_EVIDENCE_BASE,
        activeSegment: { id: "plan", order: 1 },
        mapSteps: [{ id: "1.3", evidence: { jsonlRealEntries: "implement.jsonl" } }],
        taskDir,
      }).find((s) => s.id === "1.3").state;
    // 仅 task.py create 播种的 _example 行 → 不算（workflow.md L654）
    writeFileSync(jsonl, '{"_example": {"file": "...", "reason": "..."}}\n');
    assert.equal(state(), "pending");
    // 追加一条真实条目 → done
    writeFileSync(jsonl, '{"_example": {"file": "...", "reason": "..."}}\n{"file": "a.md", "reason": "r"}\n');
    assert.equal(state(), "done");
    // 文件缺失 → 不算
    rmSync(jsonl);
    assert.equal(state(), "pending");
  } finally {
    fx.cleanup();
  }
});

test("UT-088 1.5 点亮：readiness 事件 → done；无事件 → pending（不再「？」）", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "planning" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    const readinessPass = {
      ts: "t", phase: "plan", status: "pass", gate: "readiness",
      command: "", hard: false, summary: "1.5 all hard conditions met",
      evidence: [], new_failures: 0, duration_ms: 0, schema: 1, task: "",
    };
    const phases = (gateEvents) =>
      buildPhases({
        workflowSteps: parseWorkflowSteps(WORKFLOW_MD_STEPS),
        map: BUILTIN_PHASE_MAP,
        activeSegmentId: "plan",
        taskDir,
        taskJson: { id: "t", status: "planning" },
        gateEvents,
        grade: "light",
        taskMeta: {},
        phase: { subState: "awaiting-prd", missing: [], minutesIdle: null, stalled: false },
        prdMtimeMs: null,
      });
    const step15 = (gateEvents) =>
      phases(gateEvents).find((p) => p.id === "plan").steps.find((s) => s.id === "1.5");
    assert.equal(step15([readinessPass]).state, "done");
    // 无生产者/未跑 readiness 的项目：pending 而非 untracked —— 「宁可吵」披露
    const bare = step15([]);
    assert.equal(bare.state, "pending");
    assert.notEqual(bare.state, "untracked");
  } finally {
    fx.cleanup();
  }
});

test("UT-089 map 行改锚端到端：1.2 research / 2.1a OR-skipped / 1.3 种子退回", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const taskDir = path.join(fx.cwd, ".trellis", "tasks", "t");
    // 1.2：research/ 目录存在 → done 且 optional 保留；缺失 → pending
    const planState = () =>
      deriveSteps({
        ...STEP_EVIDENCE_BASE,
        activeSegment: { id: "plan", order: 1 },
        mapSteps: STEP_MAP.plan,
        taskDir,
      });
    let plan = planState();
    assert.equal(plan.find((s) => s.id === "1.2").state, "pending");
    assert.equal(plan.find((s) => s.id === "1.2").optional, true);
    mkdirSync(path.join(taskDir, "research"), { recursive: true });
    writeFileSync(path.join(taskDir, "research", "notes.md"), "x");
    plan = planState();
    assert.equal(plan.find((s) => s.id === "1.2").state, "done");
    assert.equal(plan.find((s) => s.id === "1.2").optional, true);

    // 1.3：仅种子 jsonl → 不 done（修复前：create 即 ✓ 的假完成）
    writeFileSync(
      path.join(taskDir, "implement.jsonl"),
      '{"_example": {"file": "...", "reason": "..."}}\n',
    );
    assert.notEqual(planState().find((s) => s.id === "1.3").state, "done");

    // 2.1a：not_applicable 任务无 before.json，但有 baseline skipped 事件 → done
    const skipped = {
      ts: "t", phase: "plan", status: "skipped", gate: "baseline",
      command: "", hard: false, summary: "Docs-only task",
      evidence: [], new_failures: 0, duration_ms: 0, schema: 1, task: "",
    };
    const execute = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      taskDir,
      gateEvents: [skipped],
    });
    assert.equal(execute.find((s) => s.id === "2.1a").state, "done");
    // 对照：无 before.json 且无 skipped 事件 → pending（修复前同样 pending，非回归）
    const bare = deriveSteps({ ...STEP_EVIDENCE_BASE, taskDir, gateEvents: [] });
    assert.equal(bare.find((s) => s.id === "2.1a").state, "pending");
  } finally {
    fx.cleanup();
  }
});

test("UT-090 deriveSteps 输出字段集冻结：{id,label,state,optional,reason}", () => {
  const fx = makeTrellis({ tasks: { t: { id: "t", status: "in_progress" } } });
  try {
    const rows = deriveSteps({
      ...STEP_EVIDENCE_BASE,
      activeSegment: { id: "plan", order: 1 },
      mapSteps: STEP_MAP.plan,
      taskDir: path.join(fx.cwd, ".trellis", "tasks", "t"),
    });
    assert.ok(rows.length >= 6);
    for (const r of rows) {
      assert.deepEqual(Object.keys(r).sort(), ["id", "label", "optional", "reason", "state"]);
    }
  } finally {
    fx.cleanup();
  }
});
