/**
 * Unit tests for lib/session-log.js — session-event parsing + live provider.
 * Maps to test-plan-unit.md UT-001…UT-016 (task 08-26-flowglass-borrow).
 *
 * Event fixtures follow the REAL dsh-session shapes (verified against
 * @deepseek-ai/dsh-session / dsh-llm type declarations): tool/call carries
 * {turn, step, callId, name, arguments(JSON string)}; tool/result carries
 * {message:{content:[{toolCallId, content, isError?}]}, error?};
 * assistant/chunk carries {turn, step, chunk:{type:'text-delta'|…|'finish'}};
 * llm/retry carries {retryId, turn, step, retry, maxRetries, delayMs, failure}.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  SUBAGENT_TOOLS,
  buildLiveAttentionItems,
  capLiveSection,
  createLiveProvider,
  parseSessionEvents,
  summarizeChild,
} from "../../lib/session-log.js";

const ev = (type, data, seq, time) => ({ type, data, seq, time });

const UUID_OK = "12345678-1234-5678-9abc-def0123456789";

function subagentCallEvents({ argumentsJson = "{}", resultOver = {} } = {}) {
  return [
    ev("turn/start", { turn: 1 }, 1, 1000),
    ev(
      "tool/call",
      {
        turn: 1,
        step: 0,
        callId: "c1",
        name: "subagent",
        arguments: argumentsJson,
      },
      2,
      1100,
    ),
    ev(
      "tool/result",
      {
        message: {
          content: [
            {
              toolCallId: "c1",
              content: [{ type: "text", text: `started subagent ${UUID_OK}` }],
            },
          ],
        },
        error: false,
        ...resultOver,
      },
      3,
      2000,
    ),
  ];
}

// --- 场景 U1：parseSessionEvents ------------------------------------------------

test("UT-001 callId 配对成功：done / durMs / childId / kind", () => {
  const parse = parseSessionEvents(
    subagentCallEvents({
      argumentsJson: JSON.stringify({ prompt: "跑 trellis-agent-implement" }),
    }),
  );
  const call = parse.subagentCalls[0];
  assert.equal(call.seq, 2);
  assert.equal(call.name, "subagent");
  assert.equal(call.status, "done");
  assert.equal(call.durMs, 900);
  assert.equal(call.childId, UUID_OK);
  assert.equal(call.kind, "trellis");
  assert.equal(call.startedMs, 1100);
});

test("UT-002 result 带错误（data.error 对象 / 首块 isError）→ status error", () => {
  const withDataError = parseSessionEvents(
    subagentCallEvents({
      resultOver: { error: { name: "ToolError", code: "E_X", message: "x" } },
    }),
  );
  assert.equal(withDataError.subagentCalls[0].status, "error");

  const withBlockError = parseSessionEvents([
    ev("tool/call", { callId: "c1", name: "subagent", arguments: "{}" }, 1, 100),
    ev(
      "tool/result",
      {
        message: {
          content: [
            { toolCallId: "c1", isError: true, content: [{ type: "text", text: "boom" }] },
          ],
        },
        error: false,
      },
      2,
      200,
    ),
  ]);
  assert.equal(withBlockError.subagentCalls[0].status, "error");
});

test("UT-003 流式卡合并：chunk 收集 + assistant/message 原位落定，单一条目", () => {
  const parse = parseSessionEvents([
    ev("assistant/chunk", { turn: 1, step: 0, chunk: { type: "text-delta", index: 0, text: "你好" } }, 1, 100),
    ev("assistant/chunk", { turn: 1, step: 0, chunk: { type: "text-delta", index: 0, text: "，世界" } }, 2, 110),
    ev(
      "assistant/message",
      {
        turn: 1,
        step: 0,
        message: { role: "assistant", content: [{ type: "text", text: "你好，最终消息" }] },
      },
      3,
      200,
    ),
  ]);
  // single settled card: no duplicates, no exposed chunk buffers
  assert.equal(parse.interrupted.length, 0);
  assert.ok(parse.finalized.includes("1:0"));
  assert.ok(!Object.keys(parse).includes("chunks"));
  assert.ok(!Object.keys(parse).some((k) => Array.isArray(parse[k]) && parse[k][0]?.parts));
  // the final message text wins for the preview (contains the merged text)
  assert.ok(parse.lastAssistantPreview.includes("你好"));
  assert.equal(parse.lastActivityAt, 200);
});

test("UT-004 中断判定：step/end 已到且无最终 message → interrupted 保留片段", () => {
  const parse = parseSessionEvents([
    ev("step/start", { turn: 1, step: 0 }, 1, 100),
    ev("assistant/chunk", { turn: 1, step: 0, chunk: { type: "text-delta", index: 0, text: "部分内容，还未写完" } }, 2, 200),
    ev("step/end", { turn: 1, step: 0 }, 3, 300),
  ]);
  assert.equal(parse.interrupted.length, 1);
  assert.ok(parse.interrupted[0].preview.includes("部分内容"));
  assert.equal(parse.interrupted[0].turn, 1);
  assert.equal(parse.interrupted[0].step, 0);
  // turn/end fallback: no step/end but the turn closed → still interrupted
  const viaTurn = parseSessionEvents([
    ev("assistant/chunk", { turn: 2, step: 1, chunk: { type: "text-delta", index: 0, text: "x" } }, 1, 100),
    ev("turn/end", { turn: 2 }, 2, 200),
  ]);
  assert.equal(viaTurn.interrupted.length, 1);
});

test("UT-005 finish error 保留 failCode", () => {
  const parse = parseSessionEvents([
    ev("step/start", { turn: 1, step: 0 }, 1, 100),
    ev("assistant/chunk", { turn: 1, step: 0, chunk: { type: "text-delta", index: 0, text: "写了一半" } }, 2, 150),
    ev(
      "assistant/chunk",
      {
        turn: 1,
        step: 0,
        chunk: {
          type: "finish",
          reason: { kind: "error", failure: { code: "PI_AI_ERROR", message: "boom" } },
        },
      },
      3,
      200,
    ),
    ev("step/end", { turn: 1, step: 0 }, 4, 300),
  ]);
  assert.equal(parse.interrupted[0].failCode, "PI_AI_ERROR");
});

test("UT-006 重试链：retry-started 回填 startedAt；落定后不产出条目", () => {
  const retryEvents = () => [
    ev(
      "llm/retry",
      {
        retryId: "r1",
        turn: 1,
        step: 0,
        provider: "p",
        mode: "normal",
        retry: 1,
        maxRetries: 3,
        delayMs: 4000,
        failure: { code: "429", message: "rate limited" },
      },
      1,
      1000,
    ),
    ev("llm/retry-started", { retryId: "r1", turn: 1, step: 0 }, 2, 1500),
  ];
  const open = parseSessionEvents(retryEvents());
  assert.equal(open.retries.length, 1);
  assert.equal(open.retries[0].retry, 1);
  assert.equal(open.retries[0].maxRetries, 3);
  assert.equal(open.retries[0].code, "429");
  assert.ok(open.retries[0].startedAt > 0, "startedAt backfilled by llm/retry-started");
  // inbox condition: chain exists && step not settled → item
  let items = buildLiveAttentionItems(open);
  assert.ok(items.some((i) => i.kind === "llm-retry"));
  assert.match(items.find((i) => i.kind === "llm-retry").title, /重试 1\/3 · 等待中/);
  assert.match(items.find((i) => i.kind === "llm-retry").title, /429/);

  // retry SUCCEEDED (final assistant message landed) → no item
  const settled = parseSessionEvents([
    ...retryEvents(),
    ev(
      "assistant/message",
      { turn: 1, step: 0, message: { role: "assistant", content: [{ type: "text", text: "ok" }] } },
      3,
      2000,
    ),
  ]);
  items = buildLiveAttentionItems(settled);
  assert.ok(!items.some((i) => i.kind === "llm-retry"), "successful retry is not an intervention event");
});

test("UT-007 childId 提取边界：不足 27 位尾巴 → null", () => {
  const parse = parseSessionEvents([
    ev("tool/call", { callId: "c1", name: "subagent", arguments: "{}" }, 1, 100),
    ev(
      "tool/result",
      {
        message: {
          content: [
            { toolCallId: "c1", content: [{ type: "text", text: "started subagent 1234567-short" }] },
          ],
        },
        error: false,
      },
      2,
      200,
    ),
  ]);
  assert.equal(parse.subagentCalls[0].childId, null);
  assert.equal(parse.subagentCalls[0].status, "done");
});

test("UT-008 trellis 判定：prompt 不含/含（大小写不敏感）", () => {
  const other = parseSessionEvents(
    subagentCallEvents({ argumentsJson: JSON.stringify({ prompt: "帮我调研 sqlite" }) }),
  );
  assert.equal(other.subagentCalls[0].kind, "other");
  const trellisUpper = parseSessionEvents(
    subagentCallEvents({ argumentsJson: JSON.stringify({ prompt: "Run the TRELLIS implement agent" }) }),
  );
  assert.equal(trellisUpper.subagentCalls[0].kind, "trellis");
  // description field counts too
  const viaDescription = parseSessionEvents(
    subagentCallEvents({ argumentsJson: JSON.stringify({ description: "trellis check" }) }),
  );
  assert.equal(viaDescription.subagentCalls[0].kind, "trellis");
});

test("UT-009 噪声过滤：非用户源且空内容的 user/message 不参与任何输出", () => {
  const noise = [
    ev("user/message", { role: "user", content: [], source: { kind: "system" } }, 1, 100),
    ev("tool/call", { callId: "c1", name: "subagent", arguments: "{}" }, 2, 200),
  ];
  const parse = parseSessionEvents(noise);
  assert.equal(parse.subagentCalls.length, 1);
  assert.equal(parse.lastAssistantPreview, null);
  // same rule in the child summarizer: the placeholder does not count as a step
  const child = summarizeChild(noise);
  assert.equal(child.steps, 1);
});

test("UT-010 缺 seq 事件跳过：不抛错、不产出", () => {
  const parse = parseSessionEvents([
    { type: "tool/call", data: { callId: "c9", name: "subagent", arguments: "{}" } }, // no seq
    ev("tool/call", { callId: "c1", name: "subagent", arguments: "{}" }, 1, 100),
  ]);
  assert.equal(parse.subagentCalls.length, 1);
  assert.equal(parse.subagentCalls[0].seq, 1);
  assert.doesNotThrow(() => parseSessionEvents([{}, null, { type: "x" }]));
});

test("UT-003b 子代理工具白名单：非派发类 tool/call 不进 subagentCalls", () => {
  assert.deepEqual([...SUBAGENT_TOOLS].sort(), ["ralph", "subagent", "subagent_fork", "workflow"]);
  const parse = parseSessionEvents([
    ev("tool/call", { callId: "c1", name: "bash", arguments: "{}" }, 1, 100),
    ev("tool/call", { callId: "c2", name: "workflow", arguments: "{}" }, 2, 200),
  ]);
  assert.equal(parse.subagentCalls.length, 1);
  assert.equal(parse.subagentCalls[0].name, "workflow");
});

// --- 场景 U2：createLiveProvider（stub getService） -------------------------------

/** Fake service map: getService(name) returns map[name] ?? null. */
const stubServices = (map) => (name) => (name in map ? map[name] : null);

const USER_MSG = (seq, time) =>
  ev("user/message", { role: "user", content: [{ type: "text", text: "go" }], source: { kind: "user" } }, seq, time);

test("UT-011 三级降级链：query 全量 / sessions 内存 / persistence 增量", async () => {
  // tier 3 only: sessionQuery.readSession
  const AGENTS = { agents: { get: () => ({ status: "running" }) } };
  const q1 = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessionQuery: { readSession: () => ({ events: [USER_MSG(1, 1000), USER_MSG(2, 1100), USER_MSG(3, 1200)] }) },
    }),
  });
  const r1 = await q1.read("s-q");
  assert.equal(r1.available, true);
  assert.deepEqual(r1.degraded, []);
  assert.equal(r1.lastActivityAt, 1200);

  // tier 1: sessions.get memory snapshot (zero IO)
  const events5 = [
    USER_MSG(1, 1000),
    ev("tool/call", { callId: "c1", name: "subagent", arguments: '{"prompt":"trellis x"}' }, 2, 1100),
    USER_MSG(3, 1200),
    USER_MSG(4, 1300),
    USER_MSG(5, 1400),
  ];
  const q2 = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: { get: (sid) => (sid === "s-live" ? { events: events5, header: {} } : null) },
    }),
  });
  const r2 = await q2.read("s-live");
  assert.equal(r2.available, true);
  assert.deepEqual(r2.degraded, []);
  assert.equal(r2.subagents.length, 1);
  assert.equal(r2.subagents[0].kind, "trellis");

  // tier 2: sessionPersistence.readFrom — fromSeq=0 (read from the start;
  // the window cap is applied downstream by tail()). dsh-session-persistence
  // contract (0.1.1-rc.2 & 0.1.2-rc.1 alike): readFrom(id, fromSeq, signal).
  const q3 = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessionPersistence: {
        readFrom: (sid, fromSeq) => {
          assert.equal(fromSeq, 0, "readFrom receives fromSeq=0 (start offset), not a window count");
          return { events: [USER_MSG(1, 2100), USER_MSG(2, 2200)], meta: {} };
        },
      },
    }),
  });
  const r3 = await q3.read("s-inc");
  assert.equal(r3.available, true);
  assert.deepEqual(r3.degraded, []);
  assert.equal(r3.lastActivityAt, 2200);
});

test("UT-011b tier-1 双形状兼容：snapshotEvents() 方法（dsh 0.1.2-rc.1）/ .events 属性（0.1.1-rc.2）", async () => {
  const events = [
    USER_MSG(1, 1000),
    ev("tool/call", { callId: "c1", name: "subagent", arguments: '{"prompt":"trellis x"}' }, 2, 1100),
    USER_MSG(3, 1200),
  ];
  const AGENTS = { agents: { get: () => ({ status: "idle" }) } };

  // 0.1.2-rc.1 shape: Session.events getter removed; snapshotEvents() returns
  // a frozen array (dsh-session/lib/index.js:1342). No .events property.
  const qNew = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: {
        get: (sid) => (sid === "s-new" ? { snapshotEvents: () => Object.freeze([...events]), header: {} } : null),
      },
    }),
  });
  const rNew = await qNew.read("s-new");
  assert.equal(rNew.available, true);
  assert.deepEqual(rNew.degraded, []);
  assert.equal(rNew.subagents.length, 1);
  assert.equal(rNew.subagents[0].kind, "trellis");
  assert.equal(rNew.lastActivityAt, 1200);

  // 0.1.1-rc.2 shape: plain .events array keeps working (backward compat,
  // no host-version probing — capability detection only).
  const qOld = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: { get: (sid) => (sid === "s-old" ? { events, header: {} } : null) },
    }),
  });
  const rOld = await qOld.read("s-old");
  assert.equal(rOld.available, true);
  assert.deepEqual(rOld.degraded, []);
  assert.equal(rOld.lastActivityAt, 1200);

  // A snapshot exposing ONLY a non-array .events (broken shape) must fall
  // through to the next tier instead of returning garbage.
  const qFallthrough = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: { get: () => ({ events: null, header: {} }) },
      sessionQuery: { readSession: () => ({ events: [USER_MSG(1, 3300)] }) },
    }),
  });
  const rFall = await qFallthrough.read("s-bad");
  assert.equal(rFall.available, true);
  assert.equal(rFall.lastActivityAt, 3300);

  // snapshotEvents() itself throwing must degrade to the next tier — the
  // module's core invariant (never throws at a caller) holds even when the
  // new-shape accessor is hostile.
  const qThrowing = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: { get: () => ({ snapshotEvents: () => { throw new Error("boom"); }, header: {} }) },
      sessionQuery: { readSession: () => ({ events: [USER_MSG(1, 3400)] }) },
    }),
  });
  const rThrow = await qThrowing.read("s-throw");
  assert.equal(rThrow.available, true);
  assert.equal(rThrow.lastActivityAt, 3400);

  // Both shapes present: the METHOD wins (checked before the property).
  const qBoth = createLiveProvider({
    getService: stubServices({
      ...AGENTS,
      sessions: {
        get: () => ({
          snapshotEvents: () => Object.freeze([USER_MSG(1, 3500)]),
          events: [USER_MSG(1, 9)], // stale shape must be ignored
          header: {},
        }),
      },
    }),
  });
  const rBoth = await qBoth.read("s-both");
  assert.equal(rBoth.available, true);
  assert.equal(rBoth.lastActivityAt, 3500);
});

test("UT-012 全部服务缺失：available=false + degraded=[session-log]，不抛", async () => {
  const provider = createLiveProvider({ getService: () => null });
  const result = await provider.read("s-none");
  assert.deepEqual(
    { available: result.available, degraded: result.degraded },
    { available: false, degraded: ["session-log"] },
  );
  // read() is async and must REJECT as little as it throws
  let threw = false;
  try {
    await provider.read("s-none");
  } catch {
    threw = true;
  }
  assert.equal(threw, false);
});

test("UT-013 count 缓存：事件数不变零重解析；+2 恰好重解析一次", async () => {
  let parseCalls = 0;
  const events = [USER_MSG(1, 1000), USER_MSG(2, 1100)];
  const sessions = { get: () => ({ events, header: {} }) };
  const countingParse = (window) => {
    parseCalls += 1;
    return parseSessionEvents(window);
  };
  const provider = createLiveProvider({
    getService: (n) => (n === "sessions" ? sessions : null),
    parse: countingParse,
  });
  await provider.read("s-cache");
  assert.equal(parseCalls, 1);
  await provider.read("s-cache"); // same count → cache hit, no re-parse
  assert.equal(parseCalls, 1);
  events.push(USER_MSG(3, 1200), USER_MSG(4, 1300)); // count +2
  await provider.read("s-cache");
  assert.equal(parseCalls, 2);
  await provider.read("s-cache"); // new count now cached
  assert.equal(parseCalls, 2);
});

test("UT-014 agents 不可用：agentStatus=null 且 degraded 含 agents", async () => {
  const provider = createLiveProvider({
    getService: stubServices({
      sessions: { get: () => ({ events: [USER_MSG(1, 1000)], header: {} }) },
    }),
  });
  const result = await provider.read("s-ag");
  assert.equal(result.available, true);
  assert.equal(result.agentStatus, null);
  assert.ok(result.degraded.includes("agents"));
  // service present → status passes through
  const withAgents = createLiveProvider({
    getService: stubServices({
      sessions: { get: () => ({ events: [USER_MSG(1, 1000)], header: {} }) },
      agents: { get: () => ({ status: "running" }) },
    }),
  });
  assert.equal((await withAgents.read("s-ag2")).agentStatus, "running");
});

test("UT-015 子会话摘要：summarizeChild 计数/当前工具/预览；读不到 → 字段缺省", async () => {
  const childEvents = [
    ev("tool/call", { callId: "a", name: "read", arguments: '{"file_path":"/x"}' }, 1, 100),
    ev("tool/call", { callId: "b", name: "bash", arguments: '{"command":"npm test"}' }, 2, 200),
    ev(
      "assistant/message",
      { turn: 1, step: 0, message: { role: "assistant", content: [{ type: "text", text: "测试全绿，继续下一步" }] } },
      3,
      300,
    ),
  ];
  const summary = summarizeChild(childEvents);
  assert.equal(summary.steps, 3);
  assert.equal(summary.currentTool, "bash");
  assert.ok(summary.preview.includes("测试全绿"));
  assert.ok(Array.isArray(summary.stepsPreview) && summary.stepsPreview.length === 2);
  // durMs pairing: a result's duration is measured from its call's startedMs
  // (regression: rows once omitted startedMs, making durMs = raw timestamp).
  const withResult = summarizeChild([
    ev("tool/call", { callId: "a", name: "read", arguments: "{}" }, 1, 100),
    ev(
      "tool/result",
      {
        message: { content: [{ toolCallId: "a", content: [{ type: "text", text: "ok" }] }] },
        error: false,
      },
      2,
      350,
    ),
  ]);
  assert.equal(withResult.stepsPreview[0].durMs, 250);
  assert.equal(withResult.stepsPreview[0].status, "done");

  // provider path: main session has a DONE subagent call whose child read fails
  // on every tier → steps/currentTool/preview stay undefined, no throw
  const main = [
    ...subagentCallEvents({ argumentsJson: '{"prompt":"trellis"}' }),
  ];
  const provider = createLiveProvider({
    getService: (n) => {
      if (n === "sessions") {
        return { get: (sid) => (sid === "s-main" ? { events: main, header: {} } : null) };
      }
      return null; // child falls through persistence/query → both missing
    },
  });
  const live = await provider.read("s-main");
  assert.equal(live.available, true);
  const entry = live.subagents.find((s) => s.childId === UUID_OK);
  assert.ok(entry, "subagent entry with childId present");
  assert.equal(entry.steps, undefined);
  assert.equal(entry.currentTool, undefined);
  assert.equal(entry.preview, undefined);
});

test("UT-016 序列化 cap：预览截短 + 砍至最近 5 条 + live-truncated 标记", () => {
  const live = {
    available: true,
    degraded: [],
    agentStatus: "running",
    lastActivityAt: 123,
    subagents: Array.from({ length: 30 }, (_, i) => ({
      seq: i + 1,
      name: "subagent",
      kind: "trellis",
      status: "running",
      startedMs: 1000 + i,
      preview: "p".repeat(200),
    })),
    retries: [],
    interrupted: [],
    finalized: [],
  };
  const capped = capLiveSection(live);
  const bytes = Buffer.byteLength(JSON.stringify(capped), "utf8");
  assert.ok(bytes <= 4096, `serialized live must be <=4096 bytes (got ${bytes})`);
  assert.ok(capped.degraded.includes("live-truncated"));
  assert.ok(capped.subagents.length <= 5);
  // latest 5 kept (seq 26..30), never a silent middle slice
  assert.deepEqual(capped.subagents.map((s) => s.seq), [26, 27, 28, 29, 30]);
  // small sections pass through untouched (no degraded marker)
  const small = capLiveSection({ available: true, degraded: [], subagents: [], retries: [] });
  assert.deepEqual(small.degraded, []);
  assert.equal(small.available, true);
});

// --- autowonder US-001：subagent-stall 检测（UT-001…004，本任务编号空间）--------

const stallParse = (calls) => ({
  subagentCalls: calls,
  retries: [],
  interrupted: [],
  finalized: [],
});

test("AW-UT-001 running 超 stallMinutes 产出且仅产出一条 subagent-stall", () => {
  const parse = stallParse([
    { seq: 7, status: "running", startedMs: 1000 * 60 * 20, inPreview: "研究 spec 索引" },
  ]);
  const items = buildLiveAttentionItems(parse, { nowMs: 1000 * 60 * 40, stallMinutes: 15 });
  const stalls = items.filter((i) => i.kind === "subagent-stall");
  assert.equal(stalls.length, 1);
  assert.deepEqual(stalls[0], {
    kind: "subagent-stall",
    turn: null,
    step: 7,
    minutes: 20,
    inPreview: "研究 spec 索引",
    childId: null,
  });
});

test("AW-UT-002 已完成（done/error）派发不产出 subagent-stall", () => {
  const parse = stallParse([
    { seq: 7, status: "done", startedMs: 0 },
    { seq: 8, status: "error", startedMs: 0 },
  ]);
  const items = buildLiveAttentionItems(parse, { nowMs: Number.MAX_SAFE_INTEGER });
  assert.equal(items.filter((i) => i.kind === "subagent-stall").length, 0);
});

test("AW-UT-003 startedMs null 跳过（不抛异常）", () => {
  const parse = stallParse([{ seq: 8, status: "running", startedMs: null }]);
  let items;
  assert.doesNotThrow(() => {
    items = buildLiveAttentionItems(parse, { nowMs: Date.now() });
  });
  assert.equal(items.filter((i) => i.kind === "subagent-stall").length, 0);
});

test("AW-UT-004 不传 opts 向后兼容：无 nowMs 则零 stall 条目，既有行为不变", () => {
  const parse = stallParse([{ seq: 9, status: "running", startedMs: 1 }]);
  let items;
  assert.doesNotThrow(() => {
    items = buildLiveAttentionItems(parse);
  });
  assert.ok(!items.some((i) => i.kind === "subagent-stall"));
});
