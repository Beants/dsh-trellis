# Unit Test Plan — Flowglass 借鉴五项

> 级别声明：本文件全部为 Unit 级（纯逻辑，`node --test`，无真实服务/HTTP/浏览器）。
> 覆盖矩阵：每条 AC 至少 1 个用例；对应关系见各用例 `来源` 字段。
> 环境：`local`（仓库根目录直接运行）。

## 涉及范围（Affected Surface）

- 模块：`lib/session-log.js`（新）、`lib/status-source.js`、`src-client/draft.js`（新）、`src-client/detail-rail.jsx`（导出的纯函数）
- 测试文件：`test/unit/session-log.test.mjs`（新）、`test/unit/status-source.test.mjs`（扩）、`test/unit/draft.test.mjs`（新）、`test/unit/rail-helpers.test.mjs`（新）

## 测试场景与用例

### 场景 U1：会话事件流解析（parseSessionEvents）

- **UT-001** callId 配对成功：事件 `[{type:"turn/start",data:{turn:1},seq:1,time:1000},{type:"tool/call",data:{turn:1,step:0,callId:"c1",name:"subagent",arguments:"{\"prompt\":\"跑 trellis-agent-implement\"}"},seq:2,time:1100},{type:"tool/result",data:{message:{content:[{toolCallId:"c1",content:[{type:"text",text:"started subagent 12345678-1234-5678-9abc-def0123456789"}]}]},error:false},seq:3,time:2000}]`
  断言: `subagentCalls[0].status==="done" && durMs===900 && childId==="12345678-1234-5678-9abc-def0123456789" && kind==="trellis"`。（来源 US-001 AC1、US-006 无关仅借字段）
- **UT-002** result 带错误：同上但 `data.error:{message:"x"}` 或首块 `isError:true`
  断言: `subagentCalls[0].status==="error"`。（来源 §3 规则 1）
- **UT-003** 流式卡合并：`assistant/chunk`(turn1:step0, text-delta "你好") ×2 + `assistant/message`(同 turn:step, usage)
  断言: 产出单一草稿落定 `lastAssistantPreview` 含合并文本；无重复条目；chunk 合并不产生 O(n²) 中间拼接（实现以数组收集断言——检查返回结构不含 chunks 数组）。（来源 US-001 AC1/AC2）
- **UT-004** 中断判定：`step/start` + `assistant/chunk`(text-delta "部分内容") + `step/end`（无 assistant/message）
  断言: `interrupted[0].preview` 含 "部分内容"。（来源 US-003 AC3）
- **UT-005** finish error 保留错误码：chunk 流含 `chunk.type==="finish", reason:{kind:"error", failure:{code:"PI_AI_ERROR", message:"boom"}}` 且 step/end 已到
  断言: `interrupted[0].failCode==="PI_AI_ERROR"`。（来源 §3 规则 4）
- **UT-006** 重试链：`llm/retry`(turn:1 step:0, retry:1, maxRetries:3, delayMs:4000, failure:{code:"429"}) + `llm/retry-started`(retryId:"r1") + 无最终 message
  断言: `retries[0].startedAt>0`；`llm-retry` 收件箱条目产出条件函数返回 true；补 `assistant/message` 后返回 false（重试成功不报）。（来源 US-003 AC1/AC2）
- **UT-007** childId 提取边界：resultText `"started subagent 1234567-short"`（不足 27 位）
  断言: `childId===null`。（来源 §3 规则 2）
- **UT-008** trellis 判定：arguments prompt 不含 "trellis"（如 "帮我调研 sqlite"）
  断言: `kind==="other"`；含 "TRELLIS"（大写）→ `kind==="trellis"`（不区分大小写）。（来源 5.1 kind 字段）
- **UT-009** 噪声过滤：`user/message` 带 `source:{kind:"system"}` 且 content 为空
  断言: 不进任何输出结构。（来源 §3 规则 6）
- **UT-010** 缺 seq 事件跳过：混入 `{type:"tool/call",data:{...}}`（无 seq）
  断言: 不抛错、该条不产出。

### 场景 U2：liveProvider（createLiveProvider + stub getService）

- **UT-011** 三级降级链：stub `getService` 第一次只给 `sessionQuery`（`readSession` 返回 3 事件）→ 命中；第二次 `sessions.get` 返回 `{events:[...5条]}` → 活会话路径零 IO 命中；第三次 `sessionPersistence.readFrom` 增量 2 条 → 拼接正确。
  断言: 三次 read 的 events 数组与 count 逐次符合；`degraded` 为空。（来源 US-001 AC1、NFR Reliability）
- **UT-012** 全部服务缺失：`getService` 一律返回 null
  断言: `{available:false, degraded:["session-log"]}` 且不抛。（来源 US-001 AC3）
- **UT-013** count 缓存：同一 sid 连续两次 read 且事件数不变（stub 返回同一数组引用计数 +0）
  断言: 第二次 parse 调用计数为 0（缓存命中）；事件数 +2 时恰好重解析一次。（来源 US-001 AC4）
- **UT-014** agents 不可用：`getService("agents")` 返回 null
  断言: `agentStatus===null` 且 `degraded` 含 `"agents"`。（来源 US-002 AC3）
- **UT-015** 子会话摘要：child 事件流（2 个 tool/call + 1 个 assistant/message）
  断言: `summarizeChild` 返回 `{steps:3, currentTool:最后一个工具名, preview:助手消息首行}`；子会话读取失败 → `steps/currentTool/preview` 为 undefined 不抛。（来源 US-001 AC2、AC 边界）
- **UT-016** 序列化 cap：构造 30 个子代理条目各带 200 字 preview
  断言: 序列化后 ≤4096 字节且 `degraded` 含 `"live-truncated"`、条目 ≤ 最近 5 条。（来源 NFR Performance）

### 场景 U3：stalled 精化（status-source）

- **UT-017** running 抑制：构造 unresolvedFailure + minutesIdle≥stallMinutes 任务态，`agentStatus:"running"`
  断言: `phase.stalled===false` 且 attention 含 `kind:"agent-running"` info 条目。（来源 US-002 AC1）
- **UT-018** idle 维持：同上但 `agentStatus:"idle"`
  断言: `stalled===true` 且无 agent-running 条目。（来源 US-002 AC2）
- **UT-019** 缺省兼容：`agentStatus` 不传（undefined）
  断言: 行为与改动前快照完全一致（stalled===true，无新条目）——回归保护。（来源 US-002 AC3）

### 场景 U4：草稿文本（draft.js）

- **UT-020** 活动任务草稿：`buildResumeDraft({id:"08-26-x",title:"T",status:"in_progress",archived:false})`
  断言: 文本含 `"继续 Trellis 任务 08-26-x"`、`"trellis-continue"`、`"task.py current"` 字面。（来源 US-006 AC1）
- **UT-021** 归档任务草稿：`archived:true`
  断言: 文本含 `"归档任务"`、`"创建 Trellis 任务前先征求我同意"`；不含 `"trellis-continue"`。（来源 US-006 AC2）

### 场景 U5：rail 纯辅助（detail-rail.jsx 导出）

- **UT-022** clampWidth：输入 100/420/999/NaN
  断言: 输出 280/420/720/420。（来源 US-004 AC3）
- **UT-023** copyText 降级序：stub `navigator.clipboard.writeText` 成功 → resolve "clipboard"；clipboard 抛错且 `document` 可用 → 走 textarea 选中分支返回 "selected"；两者皆无 → 返回 "failed"。
  断言: 三分支返回值与调用序。（来源 US-004 AC4/AC5）

## 覆盖矩阵（AC → 用例）

| AC | 用例 |
|---|---|
| US-001 AC1/AC2 | UT-001、UT-003、UT-011、UT-015 |
| US-001 AC3 | UT-012 |
| US-001 AC4 | UT-013 |
| US-001 AC5/AC7 | route 级 IT 覆盖（见 integration 计划 IT-001）+ UT-012 |
| US-002 AC1/AC2/AC3 | UT-017、UT-018、UT-019、UT-014 |
| US-003 AC1/AC2/AC3 | UT-006、UT-004、UT-005 |
| US-004 AC3/AC4/AC5 | UT-022、UT-023（渲染行为 Manual：见 integration） |
| US-006 AC1/AC2 | UT-020、UT-021（降级路径 Manual + IT-004） |
