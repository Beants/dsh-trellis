/**
 * Unit tests for the 08-28-test-data-dashboard task — test counts /
 * provenance / probe / testData loader. Maps to that task's
 * test-plan-unit.md UT-001…UT-012 (IDs are task-local; this file is
 * separate from status-source.test.mjs to keep the two UT spaces apart).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  parseGateResultJsonl,
  evaluateChain,
  buildActivity,
  synthesizeAttention,
  isTestLikeKey,
} from "../../lib/status-source.js";
import { loadTestData } from "../../lib/status-route.js";

const gate = (over = {}) => ({
  schema: 1,
  ts: "2026-08-28T10:00:00Z",
  phase: "check",
  gate: "unit",
  command: "node --test test/unit/*.test.mjs",
  status: "pass",
  duration_ms: 700,
  hard: true,
  summary: "",
  evidence: [],
  new_failures: 0,
  ...over,
});

const chainFor = (events) =>
  evaluateChain({
    cwd: "/nonexistent",
    taskDir: "/nonexistent",
    grade: "complex",
    diffFiles: [],
    gateEvents: events,
    lifecycleEvents: [],
  });

// --- S-U1 链计数与来源 (UT-001/002/003) -------------------------------------

test("UT-001 parsed 事件出 counts + provenance=parsed", () => {
  const events = parseGateResultJsonl(
    JSON.stringify(
      gate({
        metrics: { total: 195, passed: 195, failed: 0, skipped: 0 },
        metrics_source: "parsed",
      }),
    ),
  );
  const unit = chainFor(events).find((n) => n.nodeId === "unit");
  assert.deepEqual(unit.output.counts, { passed: 195, total: 195 });
  assert.equal(unit.output.provenance, "parsed");
});

test("UT-002 inline 事件 provenance=inline 且 counts 照出", () => {
  const events = parseGateResultJsonl(
    JSON.stringify(gate({ metrics: { total: 10, passed: 9 }, metrics_source: "inline" })),
  );
  const unit = chainFor(events).find((n) => n.nodeId === "unit");
  assert.deepEqual(unit.output.counts, { passed: 9, total: 10 });
  assert.equal(unit.output.provenance, "inline");
});

test("UT-003 无 metrics 事件不出 counts/provenance（旧任务零变化）", () => {
  const events = parseGateResultJsonl(JSON.stringify(gate()));
  const unit = chainFor(events).find((n) => n.nodeId === "unit");
  assert.equal("counts" in unit.output, false);
  assert.equal("provenance" in unit.output, false);
  // malformed metrics (non-numeric) also stays counts-less — no placeholder 0
  const bad = parseGateResultJsonl(
    JSON.stringify(gate({ metrics: { total: "x", passed: 1 }, metrics_source: "parsed" })),
  );
  const unitBad = chainFor(bad).find((n) => n.nodeId === "unit");
  assert.equal("counts" in unitBad.output, false);
});

// --- S-U2 活动流行 (UT-004/005) ----------------------------------------------

test("UT-004 活动流 test-like 行追加 `· passed/total · source`；无 metrics 行不变", () => {
  const rows = buildActivity({
    gateEvents: [
      gate({
        gate: "api",
        command: "node --test test/api/*.test.mjs",
        metrics: { total: 14, passed: 12 },
        metrics_source: "inline",
      }),
      gate({ gate: "unit" }), // no metrics → legacy text
      gate({ gate: "lint", command: "eslint ." }), // non-test-like guard row
    ],
    lifecycleEvents: [],
    artifacts: [],
  });
  const apiRow = rows.find((r) => r.text.startsWith("api"));
  assert.match(apiRow.text, /· 12\/14 · inline$/);
  const unitRow = rows.find((r) => r.text.startsWith("unit"));
  assert.doesNotMatch(unitRow.text, /12\/14/);
  assert.match(unitRow.text, /unit pass( · [\d.]+s)?$/);
  const lintRow = rows.find((r) => r.text.startsWith("lint"));
  assert.equal(/· \d+\/\d+/.test(lintRow.text), false);
});

test("UT-005 既有活动流断言不变（三类合并 + 新→旧排序回归）", () => {
  const rows = buildActivity({
    gateEvents: [{ ts: "2026-08-24T10:00:00Z", status: "pass", gate: "unit", command: "", new_failures: 0, duration_ms: 500 }],
    lifecycleEvents: [{ kind: "phase-transition", ts: "2026-08-24T09:00:00Z", summary: "", payload: {} }],
    artifacts: [{ ts: "2026-08-24T11:00:00Z", name: "prd.md" }],
    limit: 30,
  });
  assert.deepEqual(
    rows.map((r) => r.ts),
    ["2026-08-24T11:00:00Z", "2026-08-24T10:00:00Z", "2026-08-24T09:00:00Z"],
  );
  assert.match(rows[1].text, /unit pass · 0\.5s/);
});

// --- S-U3 探针规则 (UT-006/007/008/009) --------------------------------------

/** tmp task dir fixture with an evidence-plan; returns {dir, run}. */
function probeFixture({ planCommands, events }) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-probe-"));
  const taskDir = path.join(cwd, ".trellis", "tasks", "t");
  mkdirSync(taskDir, { recursive: true });
  if (planCommands) {
    writeFileSync(
      path.join(taskDir, "evidence-plan.json"),
      JSON.stringify({ schema: 1, mode: "required", commands: planCommands }),
    );
  }
  const run = () =>
    synthesizeAttention({
      taskMeta: { dir: taskDir, status: "in_progress", prdConfirmed: true, rollbacks: null },
      baseline: null,
      gateEvents: events,
      lifecycleEvents: [],
      phase: { step: "execute", subState: "checking", stalled: false, minutesIdle: 0 },
      chain: [],
      circuitBreakerThreshold: 3,
      latestGateTs: null,
    }).filter((a) => a.kind === "test-count-provenance");
  return { dir: cwd, run, cleanup: () => rmSync(cwd, { recursive: true, force: true }) };
}

test("UT-006 探针 WARN：无 metrics 与 inline 两分支均触发", () => {
  // branch 1: latest pass event has NO metrics → unknown
  const noMetrics = probeFixture({
    planCommands: [{ id: "unit", command: "node --test" }],
    events: [gate({ gate: "unit" })],
  });
  try {
    const items = noMetrics.run();
    assert.equal(items.length, 1);
    assert.equal(items[0].severity, "warning");
    assert.match(items[0].title, /unit/);
    assert.match(items[0].title, /仅自报\/未知/);
    assert.equal(items[0].evidence, "gate-result.jsonl + evidence-plan.json");
  } finally {
    noMetrics.cleanup();
  }
  // branch 2: metrics present but metrics_source=inline → self-reported only
  const inline = probeFixture({
    planCommands: [{ id: "unit", command: "node --test" }],
    events: [gate({ gate: "unit", metrics: { total: 5, passed: 5 }, metrics_source: "inline" })],
  });
  try {
    const items = inline.run();
    assert.equal(items.length, 1);
    assert.match(items[0].title, /unit/);
  } finally {
    inline.cleanup();
  }
});

test("UT-006b 探针 WARN：plan id 无任何 pass 事件也触发", () => {
  const fx = probeFixture({
    planCommands: [{ id: "unit" }, { id: "api" }],
    events: [gate({ gate: "unit", metrics: { total: 1, passed: 1 }, metrics_source: "parsed" })],
  });
  try {
    const items = fx.run();
    assert.equal(items.length, 1);
    assert.match(items[0].title, /api/);
    assert.doesNotMatch(items[0].title, /unit/);
  } finally {
    fx.cleanup();
  }
});

test("UT-007 探针沉默：全部 test-like id 均有 parsed 事件", () => {
  const fx = probeFixture({
    planCommands: [{ id: "unit" }, { id: "api" }, { id: "pyunit" }],
    events: [
      gate({ gate: "unit", metrics: { total: 1, passed: 1 }, metrics_source: "parsed" }),
      gate({ gate: "api", metrics: { total: 1, passed: 1 }, metrics_source: "parsed" }),
      gate({ gate: "pyunit", metrics: { total: 1, passed: 1 }, metrics_source: "parsed" }),
    ],
  });
  try {
    assert.equal(fx.run().length, 0);
  } finally {
    fx.cleanup();
  }
});

test("UT-008 探针静默：无 evidence-plan / 无 test-like id 两分支", () => {
  const noPlan = probeFixture({ planCommands: null, events: [gate()] });
  const nonTest = probeFixture({
    planCommands: [{ id: "lint" }, { id: "typecheck" }],
    events: [],
  });
  try {
    assert.equal(noPlan.run().length, 0);
    assert.equal(nonTest.run().length, 0);
  } finally {
    noPlan.cleanup();
    nonTest.cleanup();
  }
});

test("UT-009 test-like 词表真值表（钉 JS/Python 一致，D5）", () => {
  for (const key of ["unit", "api", "e2e", "integration", "pyunit", "test", "test-api", "skill-tests", "E2E-Tests"]) {
    assert.equal(isTestLikeKey(key), true, key);
  }
  for (const key of ["lint", "typecheck", "build", "readiness", "baseline", ""]) {
    assert.equal(isTestLikeKey(key), false, key);
  }
});

// --- S-U4 testData 装载 (UT-010/011/012) -------------------------------------

function tmpTaskDir() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-td-"));
  const taskDir = path.join(cwd, "task");
  mkdirSync(taskDir, { recursive: true });
  return { taskDir, cleanup: () => rmSync(cwd, { recursive: true, force: true }) };
}

test("UT-010 testData 两源齐装", () => {
  const { taskDir, cleanup } = tmpTaskDir();
  try {
    writeFileSync(
      path.join(taskDir, "report.json"),
      JSON.stringify({
        testStats: { totalCases: 509, bySuite: { unit: 195, api: 89, pyunit: 225 } },
      }),
    );
    writeFileSync(
      path.join(taskDir, "attribution.json"),
      JSON.stringify({ schema: 1, byGate: { unit: { n: 1, pass: 1 } } }),
    );
    const testData = loadTestData(taskDir);
    assert.equal(testData.testStats.totalCases, 509);
    assert.ok(testData.attribution.byGate);
  } finally {
    cleanup();
  }
});

test("UT-011 单源缺失省键", () => {
  const onlyReport = tmpTaskDir();
  const onlyAttr = tmpTaskDir();
  try {
    writeFileSync(
      path.join(onlyReport.taskDir, "report.json"),
      JSON.stringify({ testStats: { totalCases: 1 } }),
    );
    const a = loadTestData(onlyReport.taskDir);
    assert.ok(a.testStats);
    assert.equal("attribution" in a, false);

    writeFileSync(
      path.join(onlyAttr.taskDir, "attribution.json"),
      JSON.stringify({ byGate: {} }),
    );
    const b = loadTestData(onlyAttr.taskDir);
    assert.ok(b.attribution);
    assert.equal("testStats" in b, false);
  } finally {
    onlyReport.cleanup();
    onlyAttr.cleanup();
  }
});

test("UT-012 损坏/空/双缺容错：不抛错、省键或 null", () => {
  const corrupt = tmpTaskDir();
  const emptyStats = tmpTaskDir();
  const none = tmpTaskDir();
  try {
    writeFileSync(path.join(corrupt.taskDir, "report.json"), "{oops");
    const c = loadTestData(corrupt.taskDir);
    assert.equal(c, null); // no usable source at all → null

    writeFileSync(
      path.join(emptyStats.taskDir, "report.json"),
      JSON.stringify({ testStats: {} }),
    );
    const e = loadTestData(emptyStats.taskDir);
    assert.equal(e, null); // empty testStats object ≠ non-empty → omitted
  } finally {
    corrupt.cleanup();
    emptyStats.cleanup();
    none.cleanup();
  }
  assert.equal(loadTestData(none.taskDir), null);
});

// --- 08-31 findings/sqlReviews 读侧 (task 08-31-findings-sqlreviews-readside) --
// Maps to that task's test-plan-unit.md UT-001…UT-004 (task-local IDs; the
// 08-28 UT numbering above is a different task's space).

// Fixture baseline (implement.md step 1, hand-computed): P0 open×1, P1
// fixed×1, P2 wont-fix×1 → total 3; openP0P1 counts P0+P1 open only = 1;
// p0p1FixRate denominator = (P0+P1 total) − (P0+P1 wont_fix) = 2−0 = 2,
// numerator = fixed = 0+1 = 1 → round(1/2, 4) = 0.5.
const FINDINGS_FIXTURE = {
  total: 3,
  bySeverity: {
    P0: { total: 1, fixed: 0, wont_fix: 0, open: 1 },
    P1: { total: 1, fixed: 1, wont_fix: 0, open: 0 },
    P2: { total: 1, fixed: 0, wont_fix: 1, open: 0 },
  },
  openP0P1: 1,
  p0p1FixRate: 0.5,
};

test("08-31 UT-001 loadTestData 读取 report.findings 并逐字段一致", () => {
  const { taskDir, cleanup } = tmpTaskDir();
  try {
    writeFileSync(
      path.join(taskDir, "report.json"),
      JSON.stringify({ findings: FINDINGS_FIXTURE }),
    );
    const testData = loadTestData(taskDir);
    assert.deepEqual(testData.findings, FINDINGS_FIXTURE);
    assert.equal(testData.findings.p0p1FixRate, 0.5);
    assert.equal(testData.findings.openP0P1, 1);
  } finally {
    cleanup();
  }
});

test("08-31 UT-002 loadTestData 读取 report.lifecycle.sqlReviews（含无 actors 变体）", () => {
  const withActors = tmpTaskDir();
  const noActors = tmpTaskDir();
  try {
    writeFileSync(
      path.join(withActors.taskDir, "report.json"),
      JSON.stringify({
        lifecycle: { sqlReviews: { total: 2, byMode: { ai: 1, human: 1 }, actors: ["maxu8"] } },
      }),
    );
    const a = loadTestData(withActors.taskDir);
    assert.deepEqual(a.sqlReviews, {
      total: 2,
      byMode: { ai: 1, human: 1 },
      actors: ["maxu8"],
    });

    writeFileSync(
      path.join(noActors.taskDir, "report.json"),
      JSON.stringify({ lifecycle: { sqlReviews: { total: 1, byMode: { ai: 1 } } } }),
    );
    const b = loadTestData(noActors.taskDir);
    assert.deepEqual(b.sqlReviews, { total: 1, byMode: { ai: 1 } });
    // 不伪造空名单：producer 未写 actors 键 → consumer 也不挂
    assert.equal("actors" in b.sqlReviews, false);
  } finally {
    withActors.cleanup();
    noActors.cleanup();
  }
});

test("08-31 UT-003 无 report.json / 仅 testStats → 新键不在场（legacy 零变化）", () => {
  const noReport = tmpTaskDir();
  const statsOnly = tmpTaskDir();
  try {
    writeFileSync(path.join(noReport.taskDir, "attribution.json"), JSON.stringify({}));
    const a = loadTestData(noReport.taskDir);
    assert.equal("findings" in a, false);
    assert.equal("sqlReviews" in a, false);

    writeFileSync(
      path.join(statsOnly.taskDir, "report.json"),
      JSON.stringify({ testStats: { totalCases: 5 } }),
    );
    const b = loadTestData(statsOnly.taskDir);
    assert.ok(b.testStats);
    assert.equal(b.findings, undefined);
    assert.equal(b.sqlReviews, undefined);
  } finally {
    noReport.cleanup();
    statsOnly.cleanup();
  }
});

test("08-31 UT-004 report.json 畸形 JSON → 不抛错且新键缺省", () => {
  const { taskDir, cleanup } = tmpTaskDir();
  try {
    writeFileSync(path.join(taskDir, "report.json"), "{broken json");
    writeFileSync(path.join(taskDir, "attribution.json"), JSON.stringify({}));
    const testData = loadTestData(taskDir);
    assert.deepEqual(Object.keys(testData), ["attribution"]);
  } finally {
    cleanup();
  }
});
