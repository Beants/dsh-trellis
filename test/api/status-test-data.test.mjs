/**
 * Integration tests for 08-28-test-data-dashboard — real route payload over
 * the repo's ARCHIVED task data (IT-001) + rebuilt client bundle markers
 * (IT-002, same pattern as usage-telemetry IT-003). Maps to that task's
 * test-plan-integration.md.
 *
 * IT-001 note: the test plan cited archived 08-28-test-counts-artifact-first
 * for every datum, but the real archive holds unit/api (284) there — the
 * pyunit=225/total=509 report lives in 08-28-pyunit-test-like and the
 * attribution posterior in 08-28-metrics-provenance. Assertions below use
 * each REAL file's actual contents (read-only).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeStatus } from "../../lib/status-route.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ARCHIVE = path.join(root, ".trellis", "tasks", "archive", "2026-08");

// ---------------------------------------------------------------------------
// IT-001: real archived task data through computeStatus (route core)
// ---------------------------------------------------------------------------

test("IT-001a 真实归档任务 test-counts-artifact-first：testData 可达 + 探针沉默", () => {
  const payload = computeStatus({
    cwd: root,
    taskId: "08-28-test-counts-artifact-first",
    diffFiles: null,
  });
  assert.equal(payload.trellis, true);
  assert.equal(payload.task.source, "manual-archive");
  // report.json (real data): unit 195 / api 89, no attribution file here
  assert.equal(payload.testData.testStats.totalCases, 284);
  assert.equal(payload.testData.testStats.bySuite.unit, 195);
  assert.ok(
    payload.testData.testStats.runs.some((r) => r.metrics_source === "parsed"),
    "runs 含 parsed",
  );
  assert.equal("attribution" in payload.testData, false);
  // US-001: chain node output carries structured counts + provenance
  const unitNode = payload.chain.find((n) => n.nodeId === "unit");
  assert.deepEqual(unitNode.output.counts, { passed: 195, total: 195 });
  assert.equal(unitNode.output.provenance, "parsed");
  // US-005: unit/api/pyunit all parsed → no probe WARN
  assert.equal(
    payload.attention.some((a) => a.kind === "test-count-provenance"),
    false,
  );
  // US-002: activity test rows carry the counts suffix
  const unitRow = payload.activity.find((r) => /^unit pass/.test(r.text));
  assert.match(unitRow.text, /· 195\/195 · parsed$/);
});

test("IT-001b 真实归档任务 pyunit-test-like：pyunit 225 / totalCases 509", () => {
  const payload = computeStatus({
    cwd: root,
    taskId: "08-28-pyunit-test-like",
    diffFiles: null,
  });
  assert.equal(payload.testData.testStats.totalCases, 509);
  assert.equal(payload.testData.testStats.bySuite.pyunit, 225);
  assert.ok(payload.testData.testStats.runs.some((r) => r.metrics_source === "parsed"));
});

test("IT-001c 真实归档任务 metrics-provenance：attribution.byGate 五门禁", () => {
  const payload = computeStatus({
    cwd: root,
    taskId: "08-28-metrics-provenance",
    diffFiles: null,
  });
  const gates = Object.keys(payload.testData.attribution.byGate);
  for (const g of ["unit", "api", "pyunit", "baseline", "readiness"]) {
    assert.ok(gates.includes(g), `byGate 含 ${g}`);
  }
});

test("IT-001d 对照组：tmp 任务 inline-only → WARN 项含命令 id", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-it1d-"));
  try {
    const taskDir = path.join(cwd, ".trellis", "tasks", "08-28-demo");
    mkdirSync(taskDir, { recursive: true });
    writeFileSync(
      path.join(cwd, ".trellis", "workflow.md"),
      "# wf [workflow-state:x] y [/workflow-state:x]",
    );
    writeFileSync(
      path.join(taskDir, "task.json"),
      JSON.stringify({ id: "08-28-demo", status: "in_progress", base_branch: "main" }),
    );
    writeFileSync(path.join(taskDir, "prd.md"), "x");
    writeFileSync(
      path.join(taskDir, "evidence-plan.json"),
      JSON.stringify({ schema: 1, commands: [{ id: "unit", command: "node --test" }] }),
    );
    writeFileSync(
      path.join(taskDir, "gate-result.jsonl"),
      JSON.stringify({
        schema: 1,
        ts: "2026-08-28T10:00:00Z",
        phase: "check",
        gate: "unit",
        command: "node --test",
        status: "pass",
        metrics: { total: 3, passed: 3 },
        metrics_source: "inline",
      }),
    );
    const payload = computeStatus({ cwd, taskId: "08-28-demo", diffFiles: null });
    const warn = payload.attention.find((a) => a.kind === "test-count-provenance");
    assert.ok(warn, "WARN 项存在");
    assert.equal(warn.severity, "warning");
    assert.match(warn.title, /unit/);
    // no report.json / attribution.json in the tmp task → testData null
    // (outer key total on the task branch, inner keys omitted)
    assert.equal(payload.testData, null);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// IT-001e: route invocation must be read-only on the real archive — snapshot
// BOTH content (hash via buffer equality) and mtimes (mtimeMs, which read
// roundings don't disturb) of report/attribution/gate-result across a fresh
// computeStatus call on each archive used by IT-001a/b/c.
test("IT-001e 只读契约：真实归档任务目录零写入（快照内容 + mtime）", () => {
  const files = [
    path.join(ARCHIVE, "08-28-test-counts-artifact-first", "report.json"),
    path.join(ARCHIVE, "08-28-test-counts-artifact-first", "gate-result.jsonl"),
    path.join(ARCHIVE, "08-28-pyunit-test-like", "report.json"),
    path.join(ARCHIVE, "08-28-pyunit-test-like", "gate-result.jsonl"),
    path.join(ARCHIVE, "08-28-metrics-provenance", "attribution.json"),
    path.join(ARCHIVE, "08-28-metrics-provenance", "gate-result.jsonl"),
  ];
  const snap = (f) => ({ content: readFileSync(f), mtimeMs: statSync(f).mtimeMs });
  const before = new Map(files.map((f) => [f, snap(f)]));
  for (const id of ["08-28-test-counts-artifact-first", "08-28-pyunit-test-like", "08-28-metrics-provenance"]) {
    computeStatus({ cwd: root, taskId: id, diffFiles: null });
  }
  for (const f of files) {
    const b = before.get(f);
    const a = snap(f);
    assert.deepEqual(a.content, b.content, `${f} content unchanged`);
    assert.equal(a.mtimeMs, b.mtimeMs, `${f} mtime unchanged`);
  }
});

// ---------------------------------------------------------------------------
// IT-002: rebuilt client bundle carries the new display markers
// (usage-telemetry IT-003 pattern: assert against lib/client.js — rebuilt by
// `npm run build:client`, which IT-002's CLI half runs in verification)
// ---------------------------------------------------------------------------

test("IT-002 lib/client.js (rebuilt) contains the test-data display markers", () => {
  const bundle = readFileSync(path.join(root, "lib", "client.js"), "utf8");
  assert.ok(bundle.includes("测试统计"), "stats card title marker");
  assert.ok(bundle.includes("归因后验"), "attribution table title marker");
  assert.ok(bundle.includes(" passed"), "chip count text marker");
  assert.ok(bundle.includes("parsed"), "provenance badge: parsed");
  assert.ok(bundle.includes("inline"), "provenance badge: inline");
  assert.ok(bundle.includes("净增"), "US-004 summary line 净增");
  assert.ok(bundle.includes("test-count-provenance"), "attention kind tag map marker");
});

// ---------------------------------------------------------------------------
// 08-31-findings-sqlreviews-readside — IT-001…IT-003 (task-local IDs):
// new projections end-to-end through computeStatus over mkdtemp task trees
// (same invocation shape as IT-001d above; the route handler is a thin
// adapter around computeStatus).
// ---------------------------------------------------------------------------

/** mkdtemp workspace with one task dir; returns {cwd, taskDir, cleanup}. */
function readSideFixture({ reportJson, lifecycleJsonl, attribution } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-0831-"));
  const taskDir = path.join(cwd, ".trellis", "tasks", "0831-demo");
  mkdirSync(taskDir, { recursive: true });
  writeFileSync(
    path.join(cwd, ".trellis", "workflow.md"),
    "# wf [workflow-state:x] y [/workflow-state:x]",
  );
  writeFileSync(
    path.join(taskDir, "task.json"),
    JSON.stringify({ id: "0831-demo", status: "in_progress", base_branch: "main" }),
  );
  if (reportJson != null) {
    writeFileSync(path.join(taskDir, "report.json"), reportJson);
  }
  if (lifecycleJsonl != null) {
    writeFileSync(path.join(taskDir, "lifecycle-events.jsonl"), lifecycleJsonl);
  }
  if (attribution != null) {
    writeFileSync(path.join(taskDir, "attribution.json"), attribution);
  }
  return { cwd, taskDir, cleanup: () => rmSync(cwd, { recursive: true, force: true }) };
}

test("08-31 IT-001 新投影端到端：payload 携带 findings/sqlReviews/actor 时间线行", () => {
  const fx = readSideFixture({
    reportJson: JSON.stringify({
      findings: {
        total: 3,
        bySeverity: {
          P0: { total: 1, fixed: 0, wont_fix: 0, open: 1 },
          P1: { total: 1, fixed: 1, wont_fix: 0, open: 0 },
          P2: { total: 1, fixed: 0, wont_fix: 1, open: 0 },
        },
        openP0P1: 1,
        p0p1FixRate: 0.5,
      },
      lifecycle: { sqlReviews: { total: 2, byMode: { ai: 1, human: 1 }, actors: ["maxu8"] } },
    }),
    lifecycleJsonl: [
      JSON.stringify({
        schema: 1,
        kind: "sql-review",
        ts: "2026-08-31T10:00:00+08:00",
        mode: "human",
        actor: "maxu8",
        summary: "SQL sign-off",
      }),
      JSON.stringify({
        schema: 1,
        kind: "sql-review",
        ts: "2026-08-31T09:00:00+08:00",
        mode: "ai",
        summary: "AI 审核",
      }),
    ].join("\n"),
  });
  try {
    const payload = computeStatus({ cwd: fx.cwd, taskId: "0831-demo", diffFiles: null });
    assert.equal(payload.trellis, true);
    assert.deepEqual(payload.testData.findings, {
      total: 3,
      bySeverity: {
        P0: { total: 1, fixed: 0, wont_fix: 0, open: 1 },
        P1: { total: 1, fixed: 1, wont_fix: 0, open: 0 },
        P2: { total: 1, fixed: 0, wont_fix: 1, open: 0 },
      },
      openP0P1: 1,
      p0p1FixRate: 0.5,
    });
    assert.deepEqual(payload.testData.sqlReviews, {
      total: 2,
      byMode: { ai: 1, human: 1 },
      actors: ["maxu8"],
    });
    // US-003 timeline row: sql-review events carry mode + actor (the parsed
    // events surface via the activity timeline, newest-first)
    const sqlRow = payload.activity.find((r) => /SQL sign-off/.test(r.text));
    assert.ok(sqlRow, "sql-review timeline row present");
    assert.equal(sqlRow.ts, "2026-08-31T10:00:00+08:00");
    // US-004 probe rides the same payload: openP0P1=1 → WARN item
    const probe = payload.attention.find((a) => a.kind === "findings-open-p0p1");
    assert.ok(probe, "findings-open-p0p1 probe present");
    assert.equal(probe.severity, "warning");
  } finally {
    fx.cleanup();
  }
});

test("08-31 IT-002 legacy 任务零回归：testData 键集合 = [attribution]", () => {
  const fx = readSideFixture({ attribution: JSON.stringify({ schema: 1 }) });
  try {
    const payload = computeStatus({ cwd: fx.cwd, taskId: "0831-demo", diffFiles: null });
    assert.equal(payload.trellis, true);
    assert.ok(payload.testData, "testData present (attribution branch)");
    assert.deepEqual(Object.keys(payload.testData), ["attribution"]);
    // 顶层既有键仍在（phase/chain/baseline 照常）
    assert.ok(payload.phase);
    assert.ok(Array.isArray(payload.chain));
    assert.equal(payload.baseline, null);
    // 新探针对 legacy（无 findings、无 gate 事件）双沉默
    assert.equal(payload.attention.some((a) => a.kind === "findings-open-p0p1"), false);
    assert.equal(payload.attention.some((a) => a.kind === "coverage-unknown"), false);
  } finally {
    fx.cleanup();
  }
});

test("08-31 IT-003 畸形 report.json 优雅降级：不抛错，新键缺省", () => {
  const fx = readSideFixture({
    reportJson: '"{broken',
    attribution: JSON.stringify({ schema: 1 }),
  });
  try {
    const payload = computeStatus({ cwd: fx.cwd, taskId: "0831-demo", diffFiles: null });
    assert.equal(payload.trellis, true); // no 500-equivalent throw
    // 与 testStats 畸形降级先例一致：report 侧全部缺省，attribution 保留
    assert.deepEqual(Object.keys(payload.testData), ["attribution"]);
  } finally {
    fx.cleanup();
  }
});
