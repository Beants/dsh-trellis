# Design — Flowglass 借鉴五项（实时执行态 / 判活精化 / 详情侧栏 / Markdown 预览 / 草稿注入）

## 1. 架构与模块边界

```
lib/index.js (宿主半 apply)
  └─ ctx.inject(["webServer"])  ← lib/index.js:517 现状
       └─ createStatusRouteHandler({ mountPath, getConfig, liveProvider? })   ← 新增第 3 参
            ├─ computeStatus(...)            既有 .trellis/ 证据读取（不动主路径）
            ├─ liveProvider.read(sessionId)  新增：三级降级读会话日志 + 解析 + 子会话摘要
            └─ payload.live / attention 追加 / stalled 精化

lib/session-log.js (新文件，宿主半)
  ├─ createLiveProvider(rootCtx)   服务适配：lazy per-request 解析 sessions/sessionPersistence/
  │                                 sessionQuery/agents（try/catch，缺什么记什么进 degraded）
  ├─ parseSessionEvents(events)     纯函数：事件流 → { subagentCalls, retries, interrupted,
  │                                 lastAssistantPreview, lastActivityAt }
  └─ summarizeChild(events)         纯函数：子会话事件流 → { steps, currentTool, preview }

src-client/ (浏览器半)
  ├─ index.js     inject 维持 ["slots","settingsScope"]；新增 lazy getSessions() 传给面板
  ├─ live-strip.jsx   新组件：实时执行条（进度轨道下方）
  ├─ detail-rail.jsx  新组件：右侧浮层详情侧栏（拖宽/复制/Markdown 预览宿主）
  ├─ md-renderer.js   guarded require("@deepseek-ai/dsh-client-ui-primitives") → MarkdownText|null
  ├─ draft.js         buildResumeDraft(task, {archived}) 纯函数 → 续作提示词文本
  └─ panel.jsx        接线：verification chip 点击 → rail；live 条目点击 → rail；任务头部「续作草稿」按钮

scripts/build-client.mjs  external 白名单 + "@deepseek-ai/dsh-client-ui-primitives"
package.json              peerDependencies + 同步三处声明（client-bundle 契约）
```

**外部边界（全部命名，均有降级）**：

| 边界 | 消费方 | 形态 | 缺失/失败行为 |
|---|---|---|---|
| `sessions.get(sid)→{events,header}` / `.list()` | host liveProvider | 内存快照，零 IO | 落 sessionPersistence 增量 |
| `sessionPersistence.readFrom(sid,count)→{events,meta}` | host liveProvider | 增量读取 | 落 sessionQuery 全量 |
| `sessionQuery.readSession(sid)→{events,session}` | host liveProvider | 全量快照 | `live.available=false`，degraded 记 `"session-log"` |
| `agents.get(sid)→{status:"running"\|"idle"\|…}` | host liveProvider | 状态查询 | `agentStatus=null`，stall 判定回退纯时间阈值，degraded 记 `"agents"` |
| `sessions.provideInfo(sid).props.inputActions.setDraft(text)` | client US-006 | 宿主内部 React props 通道 | 降级剪贴板复制，再降级 rail 展示全文 |
| `@deepseek-ai/dsh-client-ui-primitives` 的 `MarkdownText` | client US-005 | external + peer（宿主已提供） | `md-renderer.js` 返回 null → rail 纯文本 |
| `navigator.clipboard.writeText` | client US-004/006 | 浏览器 API（安全上下文） | 降级 textarea 选中 + 提示 |
| `localStorage["dsh-trellis.railWidth"]` | client US-004 | 本地存储 | 读失败用默认 420px，写失败静默 |
| `GET /trellis-card/api/artifact` | client US-005 | 既有端点复用 | 既有 404/403/413 行为不变 |

## 2. 数据流（/api/status 单轮，US-001 主链）

```mermaid
sequenceDiagram
    participant P as 面板(5s轮询)
    participant H as status-route handler
    participant L as liveProvider(session-log.js)
    participant S as sessions/persistence/query 服务
    participant A as agents 服务

    P->>H: GET /api/status?cwd&sessionId&taskId
    H->>H: computeStatus(既有证据读取, +agentStatus)
    H->>L: read(sessionId)
    L->>S: sessions.get(sid) [缓存 count 命中→直接返回]
    alt 活会话
        S-->>L: {events,header}
    else 持久会话
        L->>S: readFrom(sid,count) / readSession(sid)
        S-->>L: {events}
    else 全部失败
        L-->>H: {available:false, degraded:[...]}
    end
    L->>L: parseSessionEvents(截最近2000条)
    loop 每个已完结/运行中子代理调用 (≤8个, 并行)
        L->>S: 读子会话日志(截最近200条) → summarizeChild
    end
    L->>A: agents.get(sid).status
    L-->>H: LiveSection{agentStatus,subagents[],retries,interrupted,lastActivityAt}
    H->>H: payload.live = LiveSection(≤4KB截断) ; attention 追加 llm-retry/generation-interrupted
    H-->>P: 200 JSON
```

缓存与性能：
- 读缓存：`Map<sid,{count,events,header,parse}>`，事件 count 不变 → 复用上次 parse 结果（US-001 AC 的 ≤5ms 路径）；Map 上限 16 个 sid（主+子），LRU 淘汰。
- 解析窗口：主会话取事件尾部 2000 条、子会话尾部 200 条再 parse。
- 序列化 cap：`live` 段 JSON.stringify 后 > 4096 字节 → 逐条截短 `preview`（60 字符）直至达标，仍超则砍 `subagents` 至最近 5 条并在 `degraded` 记 `"live-truncated"`。

## 3. 解析器契约（`parseSessionEvents`，对齐 flowglass 已验证口径）

输入：按 `seq` 升序的事件数组（tolerate 缺 seq 的条目：跳过）。输出：

```js
{
  subagentCalls: [{ seq, name, tool /*subagent|subagent_fork|workflow|ralph*/,
                    kind /*"trellis"|"other"*/, status /*running|done|error*/,
                    startedMs, durMs, childId /*从 resultText 提取*/,
                    inPreview /*arguments 最有信息量字段摘要≤72字*/, }],
  retries: [{ turn, step, retry, maxRetries, delayMs, code, message, atMs, startedAt /*0=未起跳*/ }],
  interrupted: [{ turn, step, preview /*已生成片段首行≤100字*/ }],
  lastAssistantPreview, /* 主会话最新助手消息首行 ≤110 字 */
  lastActivityAt,       /* 最后一个事件 time */
}
```

关键规则（逐条对应 flowglass plugins/flow/tool.js 已验证行为）：
1. **callId 配对**：`tool/call` 建 pending 条目，`tool/result` 在 `message.content[]` 中找首个 `toolCallId` 块回填 status/dur/resultText；`error` 或首块 `isError` → status="error"。
2. **子代理识别**：`data.name` ∈ {subagent, subagent_fork, workflow, ralph}；trellis 判定=arguments JSON 的 `prompt`/`description` 字段（不区分大小写包含 "trellis"）；子会话 id 从 resultText 以 `/subagent\s+([0-9a-f]{8}-[0-9a-f-]{27,})/i` 提取。
3. **流式卡合并**：`assistant/chunk` 按 `turn:step` 键建草稿卡（首 chunk 的 seq 为稳定键），最终 `assistant/message` 原位落定；chunk 文本在**扫描结束后合并一次**（避免 O(n²)）。
4. **中断判定**：草稿卡所属 `turn:step` 已有 `step/end`（或该 turn 已有 `turn/end`）却无最终 message → 落定为 interrupted；`finish` 块 `reason.kind==="error"` 时保留真实 `failCode/failMsg`。
5. **重试链**：`llm/retry`（含 retry/maxRetries/delayMs/failure.code）按 `turn:step` 追加；`llm/retry-started` 按 `retryId` 回填 `startedAt`。收件箱条目只在「链存在 && 该 step 未落定」时产出（重试成功不报）。
6. **噪声过滤**：`user/message` 中 `source.kind!=="user"` 且内容为空（上下文注入占位）不参与 preview。

## 4. stalled 精化与 attention 追加（US-002/003）

- `lib/status-source.js:1290` 判定改为：`stalled = unresolvedFailure && minutesIdle >= stallMinutes && agentStatus !== "running"`（`agentStatus==null` = agents 不可用 → 维持旧行为，即 null 不等于 "running" 判定成立——注意语义：null 时照旧可 stalled）。agentStatus==="running" 且原本会 stalled 时，额外产出 info 级 InboxItem `kind:"agent-running"`（标题「agent 运行中 · N 分钟无文件产出」）。`computeStatus` 与下游函数链新增可选参数 `agentStatus`（默认 undefined=不可用），全程纯函数可单测。
- US-003 条目在 route handler 内、既有 `synthesizeAttention`（status-source.js:1494）产出之后追加：`kind:"llm-retry"`（每未落定重试链一条，标题含 retry/max/code）、`kind:"generation-interrupted"`（每中断卡一条）。与既有条目按 `kind` 并存；同轮内去重键 `kind+turn:step`。`attentionCount`/胶囊 ⚠N 计数口径：`llm-retry` 与 `generation-interrupted` 计入需介入数（与 stalled 同级），`agent-running` 是 info 级不计入。

## 5. 客户端设计（US-004/005/006）

**DetailRail（detail-rail.jsx）**：
- 渲染在面板容器内 `position:absolute; right:0; top:0; bottom:0`，宽默认 420（localStorage `dsh-trellis.railWidth`，clamp 280–720）。左缘 8px 拖拽条（pointer capture，拖完写 localStorage）。
- 内容槽三种（`rail.content` state）：`{type:"verify", node}`（节点完整输出）、`{type:"subagent", entry}`（US-001 的 SubagentEntry + 点击时按 childId 现场读子会话步骤流——读法：面板无日志服务，**子代理步骤流的详情展开由 host 侧预取**：SubagentEntry 携带 `stepsPreview[]`（最近 10 步 {tool,argPreview,status,durMs}），rail 直接渲染，不做二次请求）、`{type:"artifact", name}`（fetch `/trellis-card/api/artifact?cwd=&task=&name=` → MarkdownText 或纯文本）。
- 每个内容框标题行「复制」按钮：`navigator.clipboard.writeText`，失败降级选中 `<textarea>`（只读临时节点）+ 行内提示「已选中，按 ⌘C 复制」。
- 动画：首次打开滑入（CSS transition），轮询刷新重渲染不重播（以 `freshKey` state 区分，同 flowglass `freshSeq` 手法）。
- 验证链 chip 点击行为从「内联展开」改为「打开 rail」；原内联展开代码路径删除（chip 展开 DOM 不再需要）。

**md-renderer.js**：工厂内 `require` 守卫——模块体不静态 import 该包，导出 `getMarkdownText()`：首次调用 `require("@deepseek-ai/dsh-client-ui-primitives")`（esbuild external → 运行时由 factory 的 `require` 解析），try/catch 缓存 `null`。渲染组件拿 null → 纯文本。**构建后必须用假 require 冒烟**（factory 注入 throwing require 验证不塌）。

**LiveStrip（live-strip.jsx）**：`payload.live` 存在且 available → 渲染于进度轨道下方。行内：agent 状态徽章（running=呼吸点/idle=静止）+ 子代理条目列表（kind=trellis 带徽章；运行中条目 spinner + 耗时计时（客户端 `Date.now()-startedMs` 每秒走针，轮询间隙也走））。条目点击 → rail（type:"subagent"）。`degraded` 非空时条尾一行小字「实时数据降级：…」。

**草稿注入（draft.js + panel 接线）**：
- `buildResumeDraft({ id, title, status, archived, dir })` 纯函数：
  - 活动任务 → `继续 Trellis 任务 <id>（<title>，<status>）：加载 trellis-continue，按 .trellis/tasks/<id>/ 下 prd.md/design.md/implement.md 与 .trellis/workflow.md 对应阶段继续；先运行 python3 .trellis/scripts/task.py current 确认状态。`
  - 归档任务 → `基于归档任务 <id>（<title>）开新任务：读 <dir>/prd.md 与归档报告，提炼后续需求；创建 Trellis 任务前先征求我同意。`
- 任务头部按钮「续作草稿」：点击 → `getSessions()`（src-client/index.js 里 `() => safeGet(ctx,"sessions")`，每次点击现取）→ `provideInfo(sessionId).props.inputActions.setDraft(text)`；任一环节失败 → `clipboard.writeText(text)` + toast「草稿已复制，粘贴到输入框」；再失败 → rail 打开 `{type:"draft", text}` 展示全文。

## 6. 配置与回滚

- 新增配置 `liveExecution: Schema.boolean().default(true)`（index.js Config + settings-tab 开关 + settings.js 三层解析）：false 时 route handler 跳过 liveProvider 调用，`live` 段整体省略（键都不出现，面板按 available=false 处理）。这是 US-001/002/003 的运维回滚开关，热生效（走既有 cfg.get 每请求读取路径）。
- 回滚形态：全部改动无持久化迁移（唯一新 localStorage 键无害残留）；`liveExecution:false` 关闭新数据面；UI 增量（rail/live strip/按钮）随 `git revert` 整体回退。bundle 契约变更（external+peerDeps）同样随 revert 回退。

## 7. 权衡记录

- **live 搭 /api/status 便车 vs 独立端点/SSE**：选便车——5s 粒度对「观察 agent 推进」足够，零新路由面；SSE 对 localhost 单用户面板过度设计。
- **解析放 host vs client**：host——会话日志不离开 dsh 进程（NFR Security），且 client 无日志服务访问权。
- **agentStatus 线程进 status-source vs handler 后处理**：线程进——stalled 在 status-source.js:1290 深处产出，后处理要同时改 phase 标志和 attention 条目两处，易漏；参数化后纯函数单测覆盖。
- **rail 数据预取 vs 二次请求**：子代理步骤流预取进 payload（≤10 步摘要，受 4KB cap 约束）——面板无 host 通道，且避免「点开 rail 又一个 loading 态」；代价是 payload 略胖，cap 已兜底。
- **静态 import MarkdownText vs guarded require**：guarded——静态 import 在宿主缺包时整个 bundle 崩（external require 在 factory 首跑即抛）， guarded require 把故障面缩到「预览降级纯文本」。

## 8. 测试基建对应

- 事件流解析（§3 全规则）：`test/unit/session-log.test.mjs`，伪造事件数组（移植 flowglass sim-flow 的用例形态：配对/合并/中断/重试/childId/trellis 判定/噪声过滤）。
- stalled 精化：扩 `test/unit/status-source.test.mjs`（agentStatus 三态 × unresolvedFailure 有无）。
- live 段与 attention 追加：扩 `test/api/status-route.test.mjs`（stub liveProvider 注入，断言 payload.live/attention/degraded/cap 截断）。
- draft 文本：`test/unit/draft.test.mjs`（活动/归档两形态字面断言）。
- bundle 冒烟：`node -e` 以 throwing require 跑 lib/client.js factory，断言不抛（md-renderer 降级路径）。
- 浏览器 UI 行为（rail 交互/live strip 渲染/复制降级）：Manual——本项目无浏览器自动化基建（e2e-environment.md 未声明 Web UI 路线），手工清单落在 test-plan-integration.md。
