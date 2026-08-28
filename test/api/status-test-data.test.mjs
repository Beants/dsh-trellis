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
