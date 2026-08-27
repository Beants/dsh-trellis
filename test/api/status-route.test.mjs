/**
 * Integration-tier tests: status route query semantics + full payload on real
 * tmpdir fixtures. Maps to test-plan-integration.md IT-001…IT-014
 * (IT-008…IT-014 payload-shape guards + handler-dispatch regression suite
 * appended after the mount-prefix 404 fix; see plan S12/S13).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  StatusQueryError,
  computeArtifact,
  computeStatus,
  createStatusRouteHandler,
  parseStatusQuery,
} from "../../lib/status-route.js";

function makeProject({ grade = "complex", withGates = false, prdConfirmed = true } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-api-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "08-24-demo", "baseline"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  writeFileSync(
    path.join(root, ".runtime", "sessions", "S1.json"),
    JSON.stringify({ current_task: "08-24-demo" }),
  );
  writeFileSync(
    path.join(root, ".runtime", "sessions", "S2.json"),
    JSON.stringify({ current_task: "other" }),
  );
  const taskDir = path.join(root, "tasks", "08-24-demo");
  writeFileSync(
    path.join(taskDir, "task.json"),
    JSON.stringify({
      id: "08-24-demo",
      status: "in_progress",
      base_branch: "main",
      meta: { prd_confirmed: prdConfirmed, rollbacks: { phase: "implement", count: 1 } },
    }),
  );
  writeFileSync(path.join(taskDir, "prd.md"), "x");
  if (grade !== "light") writeFileSync(path.join(taskDir, "design.md"), "x");
  writeFileSync(path.join(taskDir, "baseline", "before.json"), "{}");
  writeFileSync(
    path.join(taskDir, "gate-result.jsonl"),
    [
      JSON.stringify({ schema: 1, ts: "2026-08-24T14:28:00Z", phase: "check", gate: "unit", command: "pnpm test", status: "pass", duration_ms: 8200, hard: false, new_failures: 0 }),
      JSON.stringify({ schema: 1, ts: "2026-08-24T14:32:00Z", phase: "check", gate: "typecheck", command: "tsc --noEmit", status: "fail", duration_ms: 3100, hard: true, new_failures: 2 }),
    ].join("\n") + "\n",
  );
  writeFileSync(
    path.join(taskDir, "baseline", "diff.json"),
    JSON.stringify({ passed: 41, known_failures: ["a", "b", "c"], resolved: [], new_failures: ["typecheck"] }),
  );
  if (withGates) {
    writeFileSync(
      path.join(cwd, ".trellis", "gates.json"),
      JSON.stringify({
        nodes: [
          { id: "code-review", label: "代码评审", kind: "review", require: "always" },
          {
            id: "circle-review",
            label: "Circle 审核",
            kind: "external",
            whenPaths: ["svc/**"],
            recordVia: "lifecycle",
          },
        ],
      }),
    );
  }
  return { cwd, taskDir };
}

// --- IT-001…003 query semantics -------------------------------------------------

test("IT-001 缺 cwd 抛 400", () => {
  assert.throws(() => parseStatusQuery(new URLSearchParams("")), (e) => e instanceof StatusQueryError && e.statusCode === 400);
});

test("IT-002 相对路径 cwd 抛 400", () => {
  assert.throws(
    () => parseStatusQuery(new URLSearchParams("cwd=relative/path")),
    (e) => e.statusCode === 400,
  );
});

test("IT-003 非 Trellis 目录返回 trellis:false", () => {
  const empty = mkdtempSync(path.join(tmpdir(), "tsc-empty-"));
  try {
    const payload = computeStatus({ cwd: empty });
    assert.deepEqual(payload, { trellis: false });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

// --- IT-004…005 full payload ------------------------------------------------------

test("IT-004 完整载荷：任务/阶段/收件箱/活动流/验证链", () => {
  const fx = makeProject();
  try {
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.id, "08-24-demo");
    assert.equal(payload.task.source, "session");
    // three-tier phase model (AC15): fixture gates carry phase "check" and
    // there is no after.json / finish signal → execute·checking
    assert.equal(payload.phase.step, "execute");
    assert.equal(payload.phase.subState, "checking");
    assert.equal(payload.phase.subLabel, "质量检查");
    assert.equal(payload.phase.pillLabel, "执行·检查");
    // attention: baseline regression critical present; no all-clear when items exist
    assert.ok(payload.attention.some((a) => a.kind === "baseline-regression"));
    assert.ok(!payload.attention.some((a) => a.severity === "ok"));
    // activity newest first
    const tsList = payload.activity.map((a) => a.ts);
    assert.deepEqual([...tsList].sort().reverse(), tsList);
    // chain derived minimal set
    assert.ok(payload.chain.some((n) => n.nodeId === "code-review"));
    assert.equal(payload.rollbacks.count, 1);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-005 端点只读（夹具零写入）", () => {
  const fx = makeProject();
  const snap = (dir) => {
    const out = {};
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else out[p] = readFileSync(p, "utf-8");
      }
    };
    walk(dir);
    return out;
  };
  try {
    const before = snap(fx.cwd);
    computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.deepEqual(snap(fx.cwd), before);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- IT-006…007 chain routing ------------------------------------------------------

test("IT-006 whenPaths 命中 → required + 待办；未命中 → 灰显", () => {
  const fx = makeProject({ withGates: true });
  try {
    const hit = computeStatus({
      cwd: fx.cwd,
      sessionId: "S1",
      diffFiles: ["svc/a.ts"],
    });
    const circleHit = hit.chain.find((n) => n.nodeId === "circle-review");
    assert.equal(circleHit.required, true);
    assert.equal(circleHit.status, "pending-required");

    const miss = computeStatus({
      cwd: fx.cwd,
      sessionId: "S1",
      diffFiles: ["src/x.ts"],
    });
    const circleMiss = miss.chain.find((n) => n.nodeId === "circle-review");
    assert.equal(circleMiss.required, false);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-007 verdict 转绿；无 verdict 时联动收件箱 critical", () => {
  const fx = makeProject({ withGates: true });
  const lifePath = path.join(fx.taskDir, "lifecycle-events.jsonl");
  try {
    const missing = computeStatus({
      cwd: fx.cwd,
      sessionId: "S1",
      diffFiles: ["svc/a.ts"],
    });
    assert.ok(missing.attention.some((a) => a.kind === "chain-missing" && a.title.includes("Circle")));

    mkdirSync(path.dirname(lifePath), { recursive: true });
    writeFileSync(
      lifePath,
      JSON.stringify({
        kind: "external-verdict",
        ts: "2026-08-24T15:00:00Z",
        summary: "Circle 审核通过",
        data: { node: "circle-review", verdict: "approved" },
      }) + "\n",
    );
    const passed = computeStatus({
      cwd: fx.cwd,
      sessionId: "S1",
      diffFiles: ["svc/a.ts"],
    });
    const circle = passed.chain.find((n) => n.nodeId === "circle-review");
    assert.equal(circle.status, "pass");
    assert.ok(!passed.attention.some((a) => a.kind === "chain-missing" && a.title.includes("Circle")));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- IT-008…009 payload shape guards -----------------------------------------------

test("IT-008 prd_confirmed=false → phase.missing 报 meta.prd_confirmed", () => {
  const fx = makeProject({ prdConfirmed: false });
  try {
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(payload.phase.missing.some((m) => m.artifact === "meta.prd_confirmed"));
    // and the attention inbox still carries the critical PRD item
    assert.ok(payload.attention.some((a) => a.kind === "prd-confirm"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-015 prd_confirmed 为 ISO 时间戳（gate_prd_confirm.py 契约）→ 视为已确认", () => {
  // gate_prd_confirm.py --confirm 落记 ISO 时间戳而非布尔 true；卡片必须
  // 把时间戳当作已确认，否则脚本化确认流程完成后收件箱永远挂着 🔴。
  const fx = makeProject({ prdConfirmed: "2026-08-25T03:17:09+00:00" });
  try {
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(!payload.phase.missing.some((m) => m.artifact === "meta.prd_confirmed"));
    assert.ok(!payload.attention.some((a) => a.kind === "prd-confirm"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-009 chain 截断至 ≤12；活动流含产物落盘行且新→旧", () => {
  const fx = makeProject({ withGates: true });
  try {
    const manyNodes = Array.from({ length: 14 }, (_, i) => ({
      id: `gate-${i}`,
      label: `G${i}`,
      kind: "review",
      require: "always",
    }));
    writeFileSync(
      path.join(fx.cwd, ".trellis", "gates.json"),
      JSON.stringify({ nodes: manyNodes }),
    );
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(payload.chain.length <= 12);
    // prd.md exists on disk with an mtime → one 📄 artifact row in activity
    assert.ok(payload.activity.some((r) => r.icon === "📄"));
    const tsList = payload.activity.map((r) => r.ts);
    assert.deepEqual([...tsList].sort().reverse(), tsList);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- IT-010…014 handler dispatch (regression: dsh webServer passes the FULL
// url incl. the registered prefix — a bare "/api/status" match 404'd forever) --

/** Minimal (req, res) pair capturing status/body for the handler. */
function mockExchange(url) {
  const res = {
    statusCode: 0,
    headers: null,
    body: "",
    writeHead(code, headers) {
      this.statusCode = code;
      this.headers = headers;
    },
    end(chunk) {
      if (chunk !== undefined) this.body += chunk;
    },
  };
  return { req: { url }, res };
}

async function dispatch(handler, url) {
  const { req, res } = mockExchange(url);
  await handler(req, res);
  return res;
}

test("IT-010 带 mount 前缀的完整 URL 命中（dsh webServer 实际形态）", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.id, "08-24-demo");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-011 裸 /api/status 也命中（兼容已剥前缀的调用方）", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    const res = await dispatch(handler, `/api/status?cwd=${encodeURIComponent(fx.cwd)}`);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).trellis, true);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-012 前缀下未知子路径 → 404 JSON", async () => {
  const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
  for (const url of ["/trellis-card/", "/trellis-card", "/trellis-card/api/other"]) {
    const res = await dispatch(handler, url);
    assert.equal(res.statusCode, 404, url);
    assert.equal(JSON.parse(res.body).error, "not found");
  }
});

test("IT-013 非法 query（相对 cwd）→ 400", async () => {
  const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
  const res = await dispatch(handler, "/trellis-card/api/status?cwd=relative/path");
  assert.equal(res.statusCode, 400);
  assert.ok(JSON.parse(res.body).error.includes("absolute"));
});

test("IT-014 非 Trellis cwd → 200 + {trellis:false}", async () => {
  const empty = mkdtempSync(path.join(tmpdir(), "tsc-handler-"));
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    const res = await dispatch(handler, `/trellis-card/api/status?cwd=${encodeURIComponent(empty)}`);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { trellis: false });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

// --- R8 / AC11 task picker + resolver fault tolerance -------------------------

test("IT-016 computeStatus 含 tasks 清单（有任务 + 无任务两种分支）", () => {
  const fx = makeProject();
  try {
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(Array.isArray(payload.tasks));
    assert.ok(payload.tasks.some((t) => t.id === "08-24-demo"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
  // no-task branch: tasks still ships for picker cold-start
  const empty = makeProject();
  try {
    // remove all session pointers → no task resolved
    rmSync(path.join(empty.cwd, ".trellis", ".runtime", "sessions"), { recursive: true, force: true });
    const payload = computeStatus({ cwd: empty.cwd, sessionId: "nonexistent" });
    assert.equal(payload.task, null);
    assert.ok(Array.isArray(payload.tasks));
    assert.ok(payload.tasks.some((t) => t.id === "08-24-demo"));
  } finally {
    rmSync(empty.cwd, { recursive: true, force: true });
  }
});

test("IT-017 tasks 清单排除 archive/ 子目录", () => {
  const fx = makeProject();
  try {
    // create an archived task under archive/
    const archiveDir = path.join(fx.cwd, ".trellis", "tasks", "archive", "old-task");
    mkdirSync(archiveDir, { recursive: true });
    writeFileSync(path.join(archiveDir, "task.json"), JSON.stringify({ id: "old-task", status: "completed" }));
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(!payload.tasks.some((t) => t.id === "old-task"));
    assert.ok(payload.tasks.some((t) => t.id === "08-24-demo"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-018 taskId 参数 → source:manual + 该任务数据", () => {
  const fx = makeProject();
  try {
    // create a second task to pick
    const otherDir = path.join(fx.cwd, ".trellis", "tasks", "08-25-other");
    mkdirSync(otherDir, { recursive: true });
    writeFileSync(
      path.join(otherDir, "task.json"),
      JSON.stringify({ id: "08-25-other", status: "planning", base_branch: "develop" }),
    );
    writeFileSync(path.join(otherDir, "prd.md"), "x");
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "08-25-other" });
    assert.equal(payload.task.id, "08-25-other");
    assert.equal(payload.task.source, "manual");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-019 非法/不存在 taskId → 静默回退常规链", () => {
  const fx = makeProject();
  try {
    // path traversal attempt
    const a = computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "../etc" });
    assert.equal(a.task.id, "08-24-demo");
    assert.equal(a.task.source, "session");
    // unknown task id
    const b = computeStatus({ cwd: fx.cwd, sessionId: "S1", taskId: "no-such-task" });
    assert.equal(b.task.id, "08-24-demo");
    assert.equal(b.task.source, "session");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-020 parseStatusQuery 接受 taskId 参数", () => {
  const q = parseStatusQuery(new URLSearchParams("cwd=/tmp/foo&sessionId=S1&taskId=my-task"));
  assert.equal(q.taskId, "my-task");
  // taskId optional: absent → empty string
  const q2 = parseStatusQuery(new URLSearchParams("cwd=/tmp/foo"));
  assert.equal(q2.taskId, "");
});

test("IT-021 handler 传 taskId → 响应含手动任务", async () => {
  const fx = makeProject();
  try {
    // create a second task
    const otherDir = path.join(fx.cwd, ".trellis", "tasks", "08-25-other");
    mkdirSync(otherDir, { recursive: true });
    writeFileSync(
      path.join(otherDir, "task.json"),
      JSON.stringify({ id: "08-25-other", status: "planning" }),
    );
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1&taskId=08-25-other`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.task.id, "08-25-other");
    assert.equal(payload.task.source, "manual");
    assert.ok(Array.isArray(payload.tasks));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-022 两指针其一失效（归档）→ 兜底仍命中有效指针", () => {
  const fx = makeProject();
  try {
    // S1 points at 08-24-demo (valid), S2 points at "other" (nonexistent)
    // already set up by makeProject (S2 → "other" which has no task dir).
    // Without sessionId, tier ② sees one valid pointer → fallback wins.
    const payload = computeStatus({ cwd: fx.cwd });
    assert.equal(payload.task.id, "08-24-demo");
    assert.equal(payload.task.source, "session-fallback");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- R8 id-space consistency: dir name ≠ task.json id -------------------------

test("IT-023 tasks 清单与 task.id 同 id 空间（dir≠meta.id 回归）", () => {
  const fx = makeProject();
  try {
    // Override task.json id to differ from the dir name "08-24-demo"
    writeFileSync(
      path.join(fx.taskDir, "task.json"),
      JSON.stringify({
        id: "demo-short",
        status: "in_progress",
        base_branch: "main",
        meta: { prd_confirmed: true },
      }),
    );
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    // task.id uses meta.id
    assert.equal(payload.task.id, "demo-short");
    // tasks list also uses meta.id — the regression that bit us:
    // payload.tasks listed dir names while task.id was meta.id, so the
    // picker's value never matched any option.
    assert.ok(
      payload.tasks.some((t) => t.id === payload.task.id),
      `tasks list must contain the resolved task id "${payload.task.id}" (got: ${payload.tasks.map((t) => t.id).join(", ")})`,
    );
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-024 手动 taskId 按 meta.id 命中（dir≠meta.id）", () => {
  const fx = makeProject();
  try {
    // dir "08-24-demo" / meta.id "demo-short"
    writeFileSync(
      path.join(fx.taskDir, "task.json"),
      JSON.stringify({
        id: "demo-short",
        status: "in_progress",
        base_branch: "main",
        meta: { prd_confirmed: true },
      }),
    );
    // pick by meta.id — fast path (dir "demo-short") misses, fallback scan hits
    const payload = computeStatus({ cwd: fx.cwd, taskId: "demo-short" });
    assert.equal(payload.task.id, "demo-short");
    assert.equal(payload.task.source, "manual");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- AC12 evidence-staleness at computeStatus level ----------------------------

test("IT-025 证据滞后告警：computeStatus 在 check 段证据晚于门禁时出 🟡 evidence-stale", () => {
  const fx = makeProject();
  try {
    // makeProject writes gate-result.jsonl with ts 2026-08-24T14:32:00Z.
    // Touch an evidence file to a later mtime so lastActivityAt > latestGateTs.
    const fresh = new Date("2026-08-25T15:39:00Z");
    utimesSync(path.join(fx.taskDir, "prd.md"), fresh, fresh);
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(
      payload.attention.some((a) => a.kind === "evidence-stale" && a.severity === "warning"),
      "evidence-stale warning should fire when evidence mtime > latest gate ts",
    );
    // title renders local HH:MM (timezone-dependent) — just assert the pattern
    assert.match(
      payload.attention.find((a) => a.kind === "evidence-stale").title,
      /最近门禁 \d{2}:\d{2}/,
    );
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-026 证据滞后不触发：门禁重跑后 ts 超前", () => {
  const fx = makeProject();
  try {
    // Append a fresh gate event so latestGateTs ≈ now (same moment as
    // evidence file mtimes). A gate run bumps gate-result.jsonl mtime too,
    // so lastActivityAt tracks it — skew < 60 s, no warning.
    const freshTs = new Date().toISOString();
    const existing = readFileSync(path.join(fx.taskDir, "gate-result.jsonl"), "utf-8");
    writeFileSync(
      path.join(fx.taskDir, "gate-result.jsonl"),
      existing +
        JSON.stringify({ schema: 1, ts: freshTs, phase: "check", gate: "unit", command: "pnpm test", status: "pass", duration_ms: 1000, hard: false, new_failures: 0 }) + "\n",
    );
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(!payload.attention.some((a) => a.kind === "evidence-stale"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- AC16 declarative phase model + drift ----------------------------------------

test("IT-027 phase-map 漂移：workflow.md 出现第四段 → info 告警；三段一致 → 无", () => {
  const fx = makeProject();
  try {
    // fixture workflow.md is a single-line stub — give it real Phase H2s
    // first, matching the builtin 3-phase map → no drift
    writeFileSync(
      path.join(fx.cwd, ".trellis", "workflow.md"),
      "## Phase 1: Plan\nx\n\n## Phase 2: Execute\nx\n\n## Phase 3: Finish\nx\n",
    );
    const clean = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.ok(!clean.attention.some((a) => a.kind === "phase-map-drift"));
    assert.equal(clean.phase.step, "execute");
    assert.equal(clean.phase.subState, "checking");

    // add a 4th Phase heading → builtin 3 segments drift
    writeFileSync(
      path.join(fx.cwd, ".trellis", "workflow.md"),
      "## Phase 1: Plan\nx\n\n## Phase 2: Execute\nx\n\n## Phase 3: Finish\nx\n\n## Phase 4: Deploy\nx\n",
    );
    const drifted = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    const item = drifted.attention.find((a) => a.kind === "phase-map-drift");
    assert.ok(item, "phase-map-drift info item should appear");
    assert.equal(item.severity, "info");
    // phase payload itself is unaffected by drift
    assert.equal(drifted.phase.step, "execute");
    assert.equal(drifted.phase.pillLabel, "执行·检查");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-028 phase-map.json 覆盖：execute 标签换实施且 payload 段位不变", () => {
  const fx = makeProject();
  try {
    writeFileSync(
      path.join(fx.cwd, ".trellis", "workflow.md"),
      "## Phase 1: Plan\nx\n\n## Phase 2: Execute\nx\n\n## Phase 3: Finish\nx\n",
    );
    writeFileSync(
      path.join(fx.cwd, ".trellis", "phase-map.json"),
      JSON.stringify({
        segments: [
          {
            id: "plan", label: "规划", order: 1, status: ["planning"],
            subStates: { "awaiting-prd": "待确认 PRD", "prd-confirmed": "PRD 已确认" },
            artifacts: {
              base: ["prd.md", "baseline/before.json"],
              complex: ["design.md"],
              high: [],
            },
          },
          {
            id: "execute", label: "实施", order: 2, status: ["in_progress"],
            subStates: { implementing: "实现中", checking: "质量检查" },
            artifacts: { base: [], complex: [], high: [] },
          },
          {
            id: "finish", label: "收尾", order: 3, status: ["completed"],
            subStates: { finishing: "收尾中", done: "已完成" },
            artifacts: {},
          },
        ],
      }),
    );
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    // semantics unchanged; label follows the map; empty execute artifacts →
    // execute-tier missing list collapses
    assert.equal(payload.phase.step, "execute");
    assert.equal(payload.phase.subState, "checking");
    assert.equal(payload.phase.label, "实施");
    assert.equal(payload.phase.pillLabel, "实施·检查");
    assert.ok(!payload.phase.missing.some((m) => m.step === "execute"));
    // map segment ids match workflow.md 3 phases → no drift
    assert.ok(!payload.attention.some((a) => a.kind === "phase-map-drift"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- AC17 PRD revised-after-confirmation (computeStatus level) --------------------

test("IT-029 PRD 确认后修订：旧确认时间戳 + 新 prd.md mtime → warning", () => {
  const oldConfirm = "2026-08-25T03:17:09Z";
  const fx = makeProject({ prdConfirmed: oldConfirm });
  try {
    // touch prd.md ~6.7h AFTER the confirm stamp (the live-task shape)
    const revised = new Date(Date.parse(oldConfirm) + 6.7 * 3600_000);
    utimesSync(path.join(fx.taskDir, "prd.md"), revised, revised);
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    const item = payload.attention.find((a) => a.kind === "prd-revised");
    assert.ok(item, "prd-revised warning should fire");
    assert.equal(item.severity, "warning");
    assert.match(item.title, /PRD 确认后有修订（\d{2}:\d{2} 落盘）/);
    // read-only: task.json untouched
    const onDisk = JSON.parse(readFileSync(path.join(fx.taskDir, "task.json"), "utf-8"));
    assert.equal(onDisk.meta.prd_confirmed, oldConfirm);
    // the unconfirmed critical does NOT co-fire (confirmed = truthy)
    assert.ok(!payload.attention.some((a) => a.kind === "prd-confirm"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-030 PRD 修订告警负路径：确认晚于 mtime / 布尔 true / 未确认", () => {
  // (1) confirm AFTER the last revision → absent
  const lateConfirm = "2026-08-25T23:00:00Z";
  const fx1 = makeProject({ prdConfirmed: lateConfirm });
  try {
    utimesSync(path.join(fx1.taskDir, "prd.md"), new Date(Date.parse(lateConfirm) - 3600_000), new Date(Date.parse(lateConfirm) - 3600_000));
    const p1 = computeStatus({ cwd: fx1.cwd, sessionId: "S1" });
    assert.ok(!p1.attention.some((a) => a.kind === "prd-revised"));
  } finally {
    rmSync(fx1.cwd, { recursive: true, force: true });
  }
  // (2) legacy boolean true (no timestamp) → absent, no throw
  const fx2 = makeProject({ prdConfirmed: true });
  try {
    utimesSync(path.join(fx2.taskDir, "prd.md"), new Date(), new Date());
    const p2 = computeStatus({ cwd: fx2.cwd, sessionId: "S1" });
    assert.ok(!p2.attention.some((a) => a.kind === "prd-revised"));
  } finally {
    rmSync(fx2.cwd, { recursive: true, force: true });
  }
  // (3) unconfirmed → prd-confirm critical fires, prd-revised does not
  const fx3 = makeProject({ prdConfirmed: false });
  try {
    const p3 = computeStatus({ cwd: fx3.cwd, sessionId: "S1" });
    assert.ok(p3.attention.some((a) => a.kind === "prd-confirm"));
    assert.ok(!p3.attention.some((a) => a.kind === "prd-revised"));
  } finally {
    rmSync(fx3.cwd, { recursive: true, force: true });
  }
});

// --- AC18 step track at computeStatus level --------------------------------------

const WORKFLOW_STEPS_MD = [
  "## Phase 1: Plan",
  "#### 1.1 需求探索 `[required · repeatable]`",
  "#### 1.4 激活任务 `[required · once]`",
  "## Phase 2: Execute",
  "#### 2.1 实现 `[required · repeatable]`",
  "#### 2.1a 测试基线门禁 `[required · once]`",
  "#### 2.1b 集成验证 `[required · repeatable]`",
  "#### 2.2 质量检查 `[required · repeatable]`",
  "#### 2.2b 独立验收验证 `[conditional · repeatable]`",
  "#### 2.3 回滚 `[on demand]`",
  "## Phase 3: Finish",
  "#### 3.4 提交变更 `[required · once]`",
].join("\n");

// --- AC18 段位卡片（phases[] 全段数组，取代 phase.steps）--------------------------

test("IT-031 段位卡片：execute 活跃段锚点判定 + 全段 state/badge", () => {
  const fx = makeProject();
  try {
    writeFileSync(path.join(fx.cwd, ".trellis", "workflow.md"), WORKFLOW_STEPS_MD);
    writeFileSync(path.join(fx.taskDir, "test-report-unit.md"), "x");
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.equal(payload.phase.step, "execute");
    assert.ok(!("steps" in payload.phase), "phase.steps 已移除（phases[] 取代）");
    assert.equal(payload.phases.length, 3);

    const [plan, execute, finish] = payload.phases;
    // 段级 state：plan 已过 → done；execute 活跃但 complex 级缺
    // test-report-integration.md → missing；finish 未到 → pending
    assert.equal(plan.state, "done");
    assert.equal(plan.badge, "✓ 已完成");
    assert.equal(execute.state, "missing");
    assert.equal(execute.badge, "⚠ 产物缺失");
    assert.equal(finish.state, "pending");
    assert.equal(finish.badge, "未开始");

    // 非当前段照常按锚点判定：plan 卡的 1.1（prd.md）/ 1.4（before.json）done
    const planById = Object.fromEntries(plan.steps.map((s) => [s.id, s]));
    assert.equal(planById["1.1"].state, "done");
    assert.equal(planById["1.4"].state, "done");
    // 当前步推断只落在当前段：plan 全部 tracked done → 无 current
    assert.ok(!plan.steps.some((s) => s.state === "current"));

    // execute 卡：makeProject 无 implement 相 gate，check 相 gate + 产物齐全
    const byId = Object.fromEntries(execute.steps.map((s) => [s.id, s]));
    assert.equal(byId["2.1"].state, "pending");   // no implement-phase gate
    assert.equal(byId["2.1a"].state, "done");     // before.json
    assert.equal(byId["2.1b"].state, "done");     // check gate
    assert.equal(byId["2.2"].state, "done");      // check gate + report
    assert.equal(byId["2.2b"].state, "untracked");
    assert.equal(byId["2.3"].state, "untracked");
    // current = first tracked after highest done (2.2) → none left tracked
    assert.ok(!execute.steps.some((s) => s.state === "current"));
    // subState consistency: check anchors hit → checking (round-2 logic)
    assert.equal(payload.phase.subState, "checking");
    // labels come from workflow.md
    assert.equal(byId["2.1b"].label, "集成验证");

    // finish 卡：3.4 pending + 待 commit 尾注；commit note 走"仓库动作"文案
    const finById = Object.fromEntries(finish.steps.map((s) => [s.id, s]));
    assert.equal(finById["3.4"].state, "pending");
    assert.equal(finById["3.4"].tag, "待 commit");
    assert.equal(finish.note, "3.3 / 3.4 为仓库动作，任务目录无产物");

    // artifacts 物证行：execute 段 diff/report-unit 在场（fixture 无 after.json）；
    // finish 段无产物行
    assert.ok(execute.artifacts.some((a) => a.name === "baseline/diff.json" && a.present));
    assert.ok(execute.artifacts.some((a) => a.name === "test-report-unit.md" && a.present));
    assert.ok(execute.artifacts.some((a) => a.name === "baseline/after.json" && !a.present));
    assert.deepEqual(finish.artifacts, []);
    // 未到达段的缺失产物 present:false（makeProject 无 test-report-integration.md）
    assert.ok(
      execute.artifacts.some((a) => a.name === "test-report-integration.md" && !a.present),
    );
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-032 段位卡片：planning 活跃段 + 非活跃段无当前步推断", () => {
  const fx = makeProject();
  try {
    writeFileSync(path.join(fx.cwd, ".trellis", "workflow.md"), WORKFLOW_STEPS_MD);
    // flip the task to planning (task.json rewrite)
    const taskJson = JSON.parse(readFileSync(path.join(fx.taskDir, "task.json"), "utf-8"));
    taskJson.status = "planning";
    writeFileSync(path.join(fx.taskDir, "task.json"), JSON.stringify(taskJson));
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.equal(payload.phase.step, "plan");
    const [plan, execute, finish] = payload.phases;
    // complex 级规划段缺 implement.md/test-plan×2/acceptance-matrix → missing
    assert.equal(plan.state, "missing");
    assert.equal(plan.badge, "⚠ 产物缺失");
    const planById = Object.fromEntries(plan.steps.map((s) => [s.id, s]));
    assert.equal(planById["1.1"].state, "done"); // prd.md exists in fixture
    assert.equal(planById["1.4"].state, "done"); // before.json exists
    // all tracked done → no current
    assert.ok(!plan.steps.some((s) => s.state === "current"));
    // future segments: pending, steps still anchor-evaluated, no ● cursor
    assert.equal(execute.state, "pending");
    assert.equal(finish.state, "pending");
    const exById = Object.fromEntries(execute.steps.map((s) => [s.id, s]));
    assert.equal(exById["2.1a"].state, "done"); // anchors evaluate for future segments too
    assert.ok(!execute.steps.some((s) => s.state === "current"));
    assert.ok(!finish.steps.some((s) => s.state === "current"));
    // planning + 已确认 → note 无 PRD 待确认
    assert.equal(plan.note, null);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-033 段位卡片：workflow.md 无步骤标题 → phases 仍 3 段、steps 空", () => {
  const fx = makeProject();
  try {
    // default fixture workflow.md is a single stub line (no #### headings)
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
    assert.equal(payload.phases.length, 3);
    for (const p of payload.phases) {
      assert.deepEqual(p.steps, []);
      assert.ok(Array.isArray(p.artifacts));
    }
    // badges/notes still derive (execute active, complex fixture misses the
    // integration report → missing; note is the execute idle line)
    assert.equal(payload.phases[1].state, "missing");
    assert.match(payload.phases[1].note, /最近活动/);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-034 phases 契约：无任务分支 phases 为空数组", () => {
  const fx = makeProject();
  try {
    // two session pointers → resolver refuses to guess → no task
    const payload = computeStatus({ cwd: fx.cwd, sessionId: "" });
    // makeProject has exactly one valid pointer (S1→08-24-demo, S2→other is
    // dangling) → tier-② single-valid-pointer fallback hits, so use a
    // tmpdir with two VALID pointers instead.
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
  // real no-task fixture
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-notask-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf");
  writeFileSync(path.join(root, ".runtime", "sessions", "A.json"), JSON.stringify({ current_task: "t-a" }));
  writeFileSync(path.join(root, ".runtime", "sessions", "B.json"), JSON.stringify({ current_task: "t-b" }));
  mkdirSync(path.join(root, "tasks", "t-a"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "t-b"), { recursive: true });
  writeFileSync(path.join(root, "tasks", "t-a", "task.json"), JSON.stringify({ id: "t-a", status: "planning" }));
  writeFileSync(path.join(root, "tasks", "t-b", "task.json"), JSON.stringify({ id: "t-b", status: "planning" }));
  try {
    const payload = computeStatus({ cwd, sessionId: "" });
    assert.equal(payload.task, null);
    assert.deepEqual(payload.phases, []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// --- AC19 产物直开：/api/artifact 只读文件端点 --------------------------------------

test("IT-035 computeArtifact 直测：根路径与子路径产物 → 200 text/plain 内容一致", () => {
  const fx = makeProject();
  try {
    // happy path: prd.md at the task-dir root
    const ok = computeArtifact({ cwd: fx.cwd, task: "08-24-demo", name: "prd.md" });
    assert.equal(ok.contentType, "text/plain; charset=utf-8");
    assert.equal(ok.body, "x"); // makeProject writes prd.md with "x"
    // sub-path artifact under baseline/
    const sub = computeArtifact({ cwd: fx.cwd, task: "08-24-demo", name: "baseline/before.json" });
    assert.equal(sub.contentType, "text/plain; charset=utf-8");
    assert.equal(sub.body, "{}");
    // task.json is also readable (any existing file inside the task dir)
    const tj = computeArtifact({ cwd: fx.cwd, task: "08-24-demo", name: "task.json" });
    assert.ok(tj.body.includes("08-24-demo"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-036 computeArtifact 拒绝路径：遍历 / 绝对路径 / 未知任务 / 缺失文件 / 目录 / 超限", () => {
  const fx = makeProject();
  try {
    // plant a file OUTSIDE the task dir — a traversal attempt must never
    // leak its content
    writeFileSync(path.join(fx.cwd, ".trellis", "tasks", "secret.txt"), "TOP SECRET");
    const reject = (over, expectCode, expectMsg) => {
      try {
        computeArtifact({ cwd: fx.cwd, task: "08-24-demo", ...over });
        assert.fail(`should have thrown: ${JSON.stringify(over)}`);
      } catch (e) {
        assert.ok(e instanceof StatusQueryError, "StatusQueryError expected");
        assert.equal(e.statusCode, expectCode, JSON.stringify(over));
        if (expectMsg) assert.equal(e.message, expectMsg);
      }
    };
    // traversal forms → 400, no content leak
    for (const name of ["../secret.txt", "a/../../x", "..\\..\\x", "baseline/../../secret.txt"]) {
      reject({ name }, 400, "invalid name");
    }
    // absolute path → 400
    reject({ name: "/etc/passwd" }, 400, "invalid name");
    // NUL byte → 400
    reject({ name: "prd.md\0.txt" }, 400, "invalid name");
    // empty name / empty task / missing task / bad cwd → 400
    reject({ name: "" }, 400, "invalid name");
    reject({ name: "prd.md", task: "" }, 400, "task is required");
    reject({ name: "prd.md", task: undefined }, 400, "task is required");
    // relative cwd → 400
    try {
      computeArtifact({ cwd: "relative/path", task: "08-24-demo", name: "prd.md" });
      assert.fail("should have thrown");
    } catch (e) {
      assert.equal(e.statusCode, 400);
      assert.ok(e.message.includes("absolute"));
    }
    // unknown task — resolveActiveTask would fall back to the session chain
    // (S1 → 08-24-demo), but this endpoint must 404 rather than serve the
    // OTHER task's files under a bogus id
    reject({ name: "prd.md", task: "ghost-task" }, 404, "task not found");
    // missing file → 404
    reject({ name: "no-such-file.md" }, 404, "not found");
    // a directory is not a file → 404 (baseline/ is a dir)
    reject({ name: "baseline" }, 404, "not found");
    // >2MB → 413
    writeFileSync(path.join(fx.taskDir, "big.txt"), "a".repeat(2_000_001));
    reject({ name: "big.txt" }, 413, "file too large");
    // traversal bodies never contain the planted secret
    try {
      computeArtifact({ cwd: fx.cwd, task: "08-24-demo", name: "../secret.txt" });
    } catch (e) {
      assert.ok(!e.message.includes("TOP SECRET"));
    }
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-037 handler 直通：mount 前缀 URL 命中 /api/artifact，错误走 JSON", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    // full dsh-style URL (prefix included) → 200 text/plain
    const res = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=prd.md`,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["content-type"], "text/plain; charset=utf-8");
    assert.equal(res.body, "x");
    // sub-path through the handler too
    const sub = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=${encodeURIComponent("baseline/before.json")}`,
    );
    assert.equal(sub.statusCode, 200);
    assert.equal(sub.body, "{}");
    // traversal through the handler → 400 JSON, no content
    const bad = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=${encodeURIComponent("../package.json")}`,
    );
    assert.equal(bad.statusCode, 400);
    assert.equal(JSON.parse(bad.body).error, "invalid name");
    // round-11 audit: FULLY percent-encoded traversal — the handler decodes
    // searchParams BEFORE computeArtifact, so validation sees ".." and 400s.
    const enc = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=%2E%2E%2Fpackage.json`,
    );
    assert.equal(enc.statusCode, 400);
    assert.equal(JSON.parse(enc.body).error, "invalid name");
    // encoded-backslash traversal (Windows-style separators) → 400
    const bs = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=prd.md%5C..%5C..%5Cpackage.json`,
    );
    assert.equal(bs.statusCode, 400);
    assert.equal(JSON.parse(bs.body).error, "invalid name");
    // NUL byte delivered as %00 → decoded to a real \0 in the string → 400
    const nul = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=prd.md%00.txt`,
    );
    assert.equal(nul.statusCode, 400);
    // leading "./" is a dot segment, not ".." — allowed, resolves inside the
    // task dir, containment holds → 200 (same file as the plain name)
    const dot = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=08-24-demo&name=.%2Fprd.md`,
    );
    assert.equal(dot.statusCode, 200);
    assert.equal(dot.body, "x");
    // unknown task through the handler → 404 JSON
    const nt = await dispatch(
      handler,
      `/trellis-card/api/artifact?cwd=${encodeURIComponent(fx.cwd)}&task=ghost&name=prd.md`,
    );
    assert.equal(nt.statusCode, 404);
    assert.equal(JSON.parse(nt.body).error, "task not found");
    // status endpoint still intact on the same handler (dispatch regression)
    const st = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(st.statusCode, 200);
    assert.equal(JSON.parse(st.body).task.id, "08-24-demo");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- R12 直开升级：task.dirName（编辑器协议 URL 需要真实目录名）---------------------

test("IT-038 task.dirName：目录名 ≠ meta.id 时取目录名", () => {
  // fixture deliberately mirrors the real-world shape: dir "08-24-foo",
  // task.json id "foo" — the artifact file URL needs "08-24-foo".
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-dirname-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "08-24-foo", "baseline"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf");
  writeFileSync(path.join(root, ".runtime", "sessions", "S1.json"), JSON.stringify({ current_task: "08-24-foo" }));
  writeFileSync(
    path.join(root, "tasks", "08-24-foo", "task.json"),
    JSON.stringify({ id: "foo", status: "in_progress", meta: { prd_confirmed: true } }),
  );
  writeFileSync(path.join(root, "tasks", "08-24-foo", "prd.md"), "x");
  try {
    const payload = computeStatus({ cwd, sessionId: "S1", diffFiles: [] });
    assert.equal(payload.task.id, "foo");           // meta.id
    assert.equal(payload.task.dirName, "08-24-foo"); // REAL directory basename
    // manual-id resolution ALSO lands on the same dirName
    const viaMetaId = computeStatus({ cwd, taskId: "foo", diffFiles: [] });
    assert.equal(viaMetaId.task.id, "foo");
    assert.equal(viaMetaId.task.dirName, "08-24-foo");
    // same-dir-name==id shape (makeProject default): dirName === id
    const fx = makeProject();
    try {
      const plain = computeStatus({ cwd: fx.cwd, sessionId: "S1" });
      assert.equal(plain.task.id, "08-24-demo");
      assert.equal(plain.task.dirName, "08-24-demo");
    } finally {
      rmSync(fx.cwd, { recursive: true, force: true });
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// --- 08-26-flowglass-borrow 场景 I1：/api/status live 段（进程内 handler 直调）------
// Stub liveProvider 注入（routeConfig.liveProvider），映射本任务测试方案
// IT-001…IT-004（与上文历史 IT 编号空间区分，标题带 ·live 后缀）。

const LIVE_STUB = {
  available: true,
  degraded: [],
  agentStatus: "running",
  lastActivityAt: 1770000000000,
  subagents: [
    {
      seq: 2,
      name: "subagent",
      kind: "trellis",
      status: "running",
      steps: 7,
      currentTool: "bash",
      preview: "正在跑测试",
      startedMs: 1,
      durMs: null,
    },
  ],
  retries: [],
  interrupted: [],
  finalized: [],
};

const liveConfig = () => ({
  stallMinutes: 15,
  circuitBreakerThreshold: 3,
  liveExecution: true,
});

test("IT-001·live live 正常合并：payload.live 字段齐全且既有键不变", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: liveConfig,
      liveProvider: { read: () => structuredClone(LIVE_STUB) },
    });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.live.available, true);
    assert.equal(payload.live.agentStatus, "running");
    assert.equal(payload.live.subagents[0].steps, 7);
    assert.equal(payload.live.subagents[0].currentTool, "bash");
    // existing keys untouched
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.id, "08-24-demo");
    assert.ok(Array.isArray(payload.phases));
    assert.ok(Array.isArray(payload.attention));
    assert.ok(Array.isArray(payload.chain));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-002·live provider 抛错隔离：available=false + parseError，其余字段照旧", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: liveConfig,
      liveProvider: {
        read() {
          throw new Error("boom");
        },
      },
    });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.live.available, false);
    assert.ok(String(payload.live.parseError).includes("boom"));
    assert.equal(payload.task.id, "08-24-demo");
    assert.ok(Array.isArray(payload.phases));
    assert.ok(payload.attention.length > 0);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-003·live liveExecution=false：响应不含 live 键（回滚开关）", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: () => ({ stallMinutes: 15, circuitBreakerThreshold: 3, liveExecution: false }),
      liveProvider: {
        read() {
          throw new Error("must not be called when liveExecution is false");
        },
      },
    });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(
      Object.prototype.hasOwnProperty.call(payload, "live"),
      false,
      "live key must be entirely absent when liveExecution=false",
    );
    assert.equal(payload.task.id, "08-24-demo");
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("IT-004·live attention 追加与 ⚠N 计数：llm-retry/generation-interrupted 计入 +2", async () => {
  const fx = makeProject();
  try {
    const baseHandler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: liveConfig,
    });
    const withLiveHandler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: liveConfig,
      liveProvider: {
        read: () => ({
          ...structuredClone(LIVE_STUB),
          // settle the running subagent so ONLY the retry/interrupt items
          // count (+2); its stall item is AW-IT-001's own contract.
          subagents: [{ ...structuredClone(LIVE_STUB).subagents[0], status: "done" }],
          retries: [
            { turn: 1, step: 0, retry: 1, maxRetries: 3, code: "429", atMs: 1, startedAt: 1 },
            { turn: 1, step: 0, retry: 2, maxRetries: 3, code: "429", atMs: 2, startedAt: 2 },
          ],
          interrupted: [{ turn: 2, step: 1, preview: "部分" }],
          finalized: [],
        }),
      },
    });
    const url = `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`;
    const base = JSON.parse((await dispatch(baseHandler, url)).body);
    const withLive = JSON.parse((await dispatch(withLiveHandler, url)).body);
    // the pill's ⚠N source: attention items that need intervention
    const count = (p) =>
      p.attention.filter((a) => a.severity === "critical" || a.severity === "warning").length;
    assert.equal(count(withLive), count(base) + 2, "+1 llm-retry +1 generation-interrupted");
    // retry CHAIN collapses to one item (latest retry count), dedupe key kind+turn:step
    const retries = withLive.attention.filter((a) => a.kind === "llm-retry");
    assert.equal(retries.length, 1);
    assert.match(retries[0].title, /重试 2\/3 · 等待中/);
    assert.equal(retries[0].severity, "warning");
    const interrupted = withLive.attention.find((a) => a.kind === "generation-interrupted");
    assert.ok(interrupted);
    assert.match(interrupted.title, /生成已中断/);
    assert.match(interrupted.action, /部分/);
    // info-level agent-running (if ever present) is excluded from the count
    // metric by construction — assert none fires in this non-stalled fixture
    assert.ok(!withLive.attention.some((a) => a.kind === "agent-running"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

// --- autowonder US-001/US-002 集成（AW-IT-001…003，本任务编号空间）---------------

const STALL_LIVE_STUB = {
  ...structuredClone(LIVE_STUB),
  subagents: [
    {
      seq: 7,
      name: "subagent",
      kind: "trellis",
      status: "running",
      startedMs: Date.now() - 20 * 60000,
      durMs: null,
      inPreview: "实现滞留检测",
      childId: null,
    },
  ],
};

test("AW-IT-001 /api/status 端到端产出 subagent-stall：字段精确 + 同数据不重复", async () => {
  const fx = makeProject();
  try {
    let calls = 0;
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: liveConfig,
      liveProvider: {
        read: () => {
          calls += 1;
          return structuredClone(STALL_LIVE_STUB);
        },
      },
    });
    const url = `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`;
    const payload = JSON.parse((await dispatch(handler, url)).body);
    assert.equal(payload.live.available, true);
    const stalls = payload.attention.filter((a) => a.kind === "subagent-stall");
    assert.equal(stalls.length, 1);
    const stall = stalls[0];
    assert.equal(stall.severity, "warning");
    assert.equal(stall.turn, null);
    assert.equal(stall.step, 7);
    assert.match(stall.title, /^子代理运行超 \d+ 分钟：实现滞留检测$/);
    assert.equal(stall.action, "确认子代理是否仍在推进；无响应则介入或中断");
    assert.equal(stall.evidence, "会话日志 tool/call startedMs");
    // second poll over identical data → still exactly one item (dedupe key kind+step)
    await dispatch(handler, url);
    assert.equal(calls, 2);
    const payload2 = JSON.parse((await dispatch(handler, url)).body);
    assert.equal(payload2.attention.filter((a) => a.kind === "subagent-stall").length, 1);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("AW-IT-002 liveExecution=false → 响应无 live 键，自然零 subagent-stall", async () => {
  const fx = makeProject();
  try {
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: () => ({ stallMinutes: 15, circuitBreakerThreshold: 3, liveExecution: false }),
      liveProvider: { read: () => structuredClone(STALL_LIVE_STUB) },
    });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    const payload = JSON.parse(res.body);
    assert.equal(Object.prototype.hasOwnProperty.call(payload, "live"), false);
    assert.ok(!payload.attention.some((a) => a.kind === "subagent-stall"));
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});

test("AW-IT-003 lifecycle-events.jsonl dispatch 打环 → rework-loop 与既有条目共存", async () => {
  const fx = makeProject();
  try {
    // 9 events = 4 full implement↔check round-trips — the default
    // dispatchLoopThreshold (4). liveConfig sets no dispatchLoopThreshold,
    // so the route default applies end-to-end.
    const lines = ["implement", "check", "implement", "check", "implement", "check", "implement", "check", "implement"].map(
      (role, i) =>
        JSON.stringify({
          schema: 1,
          ts: new Date(Date.parse("2026-08-27T00:00:00Z") + i * 60000).toISOString(),
          task: "08-24-demo",
          kind: "dispatch",
          data: { role, status: role === "check" ? "DONE" : "DONE" },
        }),
    );
    writeFileSync(path.join(fx.taskDir, "lifecycle-events.jsonl"), lines.join("\n") + "\n");
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card", getConfig: liveConfig });
    const res = await dispatch(
      handler,
      `/trellis-card/api/status?cwd=${encodeURIComponent(fx.cwd)}&sessionId=S1`,
    );
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    const loop = payload.attention.find((a) => a.kind === "rework-loop");
    assert.ok(loop, "rework-loop attention item expected");
    assert.equal(loop.severity, "warning");
    assert.match(loop.title, /implement/);
    assert.match(loop.title, /往返 4 次/);
    assert.match(loop.action, /trellis-break-loop/);
    // coexistence: pre-existing rules (e.g. no-task / ok-severity items) not crowded out
    assert.ok(payload.attention.length >= 2);
  } finally {
    rmSync(fx.cwd, { recursive: true, force: true });
  }
});
