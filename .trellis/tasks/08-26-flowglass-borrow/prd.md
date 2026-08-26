# Flowglass 借鉴：状态卡实时执行态 + 判活精化 + 详情侧栏 + Markdown 预览 + 草稿注入 Requirements Specification

## 1. Overview (概述)

把 dsh-flowglass（MIT）已验证的五项宿主/客户端技术移植进 dsh-trellis 状态卡：会话日志实时执行态、agents 服务判活精化、详情侧栏（浮层/拖宽/复制）、官方 MarkdownText 产物预览、任务上下文草稿注入。范围限定在既有 `/trellis-card` 面板与 `/api/status` 端点的增量能力；不改变插件的整体架构路线（只读端点 + React bundle）。

调研结论（已逐文件读源码验证，见 `research/flowglass-notes.md` 待落盘）：flowglass 的宿主拼 HTML 架构、localStorage 桥、导航区 DOM 注入三项不借鉴。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 会话实时执行态（trellis workflow 标签页看到 agent 此刻在干什么）
**As a** 在 Web 面板观察任务进度的开发者, **I want to** 在 trellis workflow 标签页看到当前会话的子代理实时执行状态（谁在跑、跑到第几步、正在调什么工具）, **So that** 不用切回对话标签页就能判断「AI 是在推进还是空转」。

```mermaid
graph TB
    P[面板 5s 轮询 /api/status] --> H[status-route handler]
    H --> R{sessions.get sid<br/>活会话?}
    R -- 是 --> M[内存快照 events]
    R -- 否 --> PS{sessionPersistence<br/>可用?}
    PS -- 是 --> INC[readFrom 增量]
    PS -- 否 --> SQ[sessionQuery.readSession 全量]
    M --> PA[parseSessionEvents<br/>callId 配对/子代理提取]
    INC --> PA
    SQ --> PA
    PA --> CH{子代理调用?}
    CH -- 是 --> SUB[读子会话日志<br/>提取步骤流] --> PY[payload.live]
    CH -- 否 --> PY
    PY --> D[面板渲染实时执行条]
    R -- 服务缺失 --> DG[payload.live=null + degraded 标记] --> D
```

**Acceptance Criteria:**
- [ ] **When** 面板轮询 `/api/status?cwd=&sessionId=` 且宿主 `sessions` 服务里该会话存在, **Then** 响应含 `live` 段：`{available:true, agentStatus, subagents[], lastActivityAt}`，`subagents` 为最近 N=20 条子代理调用（工具名 ∈ subagent/subagent_fork/workflow/ralph）的摘要（name/status/steps/currentTool/startedMs/durMs/preview）
- [ ] **Given** 会话中存在运行中的子代理调用, **When** 其子会话日志可读, **Then** 该条目含 `steps`（已解析事件条数）、`currentTool`（最近一次 tool/call 的工具名）与 `preview`（其最新助手消息首行摘要，≤110 字符）
- [ ] **If** `sessions`/`sessionPersistence`/`sessionQuery` 服务均不可用或读取抛错, **Then** `live.available=false` 且 `live.degraded` 列出缺失服务名，响应仍为 200、其余字段不变
- [ ] **While** 会话日志条数不变（无新事件）, **The system shall** 复用上次解析结果（count 缓存），单轮请求新增解析 CPU 开销 ≤ 5ms
- [ ] **Given** 非 Trellis 工作区（`.trellis/` 不存在）, **When** 面板轮询, **Then** 行为与现状一致（不渲染任何内容），`live` 段不改变这一判定
- [ ] **When** 面板收到 `live.available=true` 且存在 `agentStatus==="running"` 或任一运行中子代理, **Then** 进度轨道下方渲染「实时执行」条：agent 状态 + 各子代理条目（名称/类别/步数/当前工具/耗时），运行中条目带视觉活跃态
- [ ] **If** `live` 段为 null 或 `available=false`, **Then** 面板不渲染实时执行条且不报错

### US-002: agents 判活精化「疑似卡住」
**As a** 开发者, **I want to** 「疑似卡住」判定考虑 agent 进程状态——agent 还在跑只是没写文件时不误报, **So that** 介入收件箱只出现真需要我处理的事。

**Acceptance Criteria:**
- [ ] **Given** 任务有 unresolvedFailure 且 `.trellis/` 无活动时长 ≥ stallMinutes, **When** `agents.get(sessionId).status === "running"`, **Then** 不产生 `stalled` 介入条目，改为信息态条目「agent 运行中 · N 分钟无文件产出」
- [ ] **Given** 同前置条件, **When** agent status 为 `"idle"`（或非 running）, **Then** 保持现状：产生 `stalled` 条目
- [ ] **If** `agents` 服务不可用或 `get()` 抛错, **Then** 判定回退现状（纯时间阈值），`live.degraded` 含 `"agents"`
- [ ] **When** 面板渲染信息态「agent 运行中」条目, **Then** 该条目样式区别于需介入条目（沿用收件箱 info 级样式）

### US-003: LLM 重试链与生成中断进介入收件箱
**As a** 开发者, **I want to** 重试等待中/重试失败/生成中断这三类静默失败出现在介入收件箱, **So that** 面板显示「正在推进」而实际在退避重试时我能发现。

**Acceptance Criteria:**
- [ ] **When** 会话日志含 `llm/retry` 事件且对应 step 尚未落定（无最终 assistant/message）, **Then** 收件箱新增条目：kind=`llm-retry`，标题含「重试 N/max · 等待中」与错误码
- [ ] **Given** 重试链存在且步骤已终结, **When** 最终助手消息出现, **Then** 不产生条目（重试成功不是介入事件）
- [ ] **Given** step/end 或 turn/end 已发生但该 step 无最终 assistant/message, **When** 解析该会话, **Then** 收件箱新增条目：kind=`generation-interrupted`，标题含「生成已中断」，preview 保留已生成片段首行
- [ ] **If** 会话日志不可读（US-001 的降级条件）, **Then** 不产生这两类条目，收件箱其余逻辑不变

### US-004: 详情侧栏（浮层 + 拖拽调宽 + 一键复制）
**As a** 开发者, **I want to** 验证链节点输出、实时执行条目、活动流详情在右侧浮层侧栏打开（拖左缘调宽自动记忆、内容一键复制）, **So that** 阅读长输出不撑高页面、滚动位置不跳、复制不用手选。

**Acceptance Criteria:**
- [ ] **When** 点击验证链 chip, **Then** 节点输出在右侧浮层 rail 打开（替代现状的内联展开），rail 头部含标题与 ✕ 关闭
- [ ] **When** 点击实时执行条中的子代理条目, **Then** rail 展示该子代理详情：任务传入摘要、步骤流（每步工具名+参数摘要+状态+耗时）、结果摘要
- [ ] **When** 拖拽 rail 左缘, **Then** 宽度跟随且松手后持久化（localStorage，键名 `dsh-trellis.railWidth`），下次打开恢复
- [ ] **When** 点击 rail 内任一内容框标题行的「复制」按钮, **Then** 该框完整原始文本写入系统剪贴板
- [ ] **If** 剪贴板 API 不可用（非安全上下文/权限拒绝）, **Then** 复制按钮降级为选中文本并提示，不抛错
- [ ] **While** rail 打开且底层 5s 轮询刷新面板, **The system shall** 保持 rail 打开状态与滚动位置，不重播滑入动画

### US-005: 产物 Markdown 预览（官方 MarkdownText）
**As a** 开发者, **I want to** 在详情侧栏预览任务产物（prd.md、research/*.md 等）时用 DSH 官方 Markdown 渲染（表格/代码块/列表）, **So that** 不必切去编辑器就能读结构化内容。

**Acceptance Criteria:**
- [ ] **When** 在 rail 中打开 Markdown 产物（经既有 `/api/artifact` 端点取内容）, **Then** 默认用 `@deepseek-ai/dsh-client-ui-primitives` 的 `MarkdownText` 渲染，头部按钮可切回纯文本
- [ ] **When** 点击「复制」, **Then** 复制的是原始 Markdown 源文本（非渲染后 HTML）
- [ ] **If** MarkdownText 在运行时不可解析（peer 依赖缺失或版本不含该导出）, **Then** 回退纯文本展示，面板其余功能不受影响
- [ ] **Given** 产物内容 > 2MB, **When** 请求预览, **Then** 沿用 `/api/artifact` 现状拒绝并提示（不新增旁路）
- [ ] **When** 构建浏览器 bundle, **Then** `@deepseek-ai/dsh-client-ui-primitives` 进 external 白名单与 package.json `peerDependencies`，产物不内联该包（维持零新运行时依赖契约的既定语义：宿主已提供）

### US-006: 任务上下文草稿注入（已决策：仅草稿注入，不做会话分支）
**As a** 开发者, **I want to** 在面板任务头部一键把当前查看任务（活动或归档）的续作上下文写进会话输入框草稿, **So that** 跨会话续作/重启归档任务不用手工复述任务背景。

```mermaid
graph TB
    B[面板任务头部「续作草稿」按钮] --> AV{sessions 服务可用?}
    AV -- 否 --> CP[降级：草稿文本复制到剪贴板 + 提示]
    AV -- 是 --> PI[provideInfo 当前 sessionId]
    PI --> SD{inputActions.setDraft 可用?}
    SD -- 否 --> CP
    SD -- 是 --> W[setDraft 组装好的续作提示词] --> U[用户审阅输入框] --> SEND[用户自行发送]
    W -.活动任务.-> TXT[含 id/title/status/artifact 路径 + trellis-continue 指引]
    W -.归档任务.-> TXT2[含归档路径 + 创建后续任务前征求同意指引]
```

**Acceptance Criteria:**
- [ ] **When** 点击任务头部「续作草稿」按钮且 `sessions.provideInfo(sessionId).props.inputActions.setDraft` 可用, **Then** 当前会话输入框草稿被写入结构化续作提示词（任务 id、标题、状态、artifact 路径、下一步指引），不自动发送
- [ ] **Given** 查看的是归档任务, **When** 点击按钮, **Then** 草稿指引为「读归档产物 → 创建后续任务前先征求同意」语义（区别于活动任务的 trellis-continue 指引）
- [ ] **If** sessions 服务或 setDraft 通道不可用, **Then** 降级为把草稿文本复制到剪贴板并给出提示，不抛错
- [ ] **If** 剪贴板亦不可用, **Then** 以 rail/浮层展示草稿全文供手动复制
- [ ] **When** 客户端插件声明依赖, **Then** `sessions` 加入 client 侧 inject 清单，缺失时按钮仍渲染但点击走降级路径

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: `/api/status` 单轮新增开销——缓存命中（日志 count 不变）时 host 侧 ≤ 5ms；缓存未命中时全量解析限最近 2000 条事件、子会话步骤流限最近 200 条/个；`live` 段序列化后 ≤ 4KB（超出截断 preview）。轮询周期维持现状约 5s，页面不可见暂停（现状不变）。
- **Reliability**: 三级读取降级链（sessions 内存快照 → sessionPersistence 增量 → sessionQuery 全量）任一失败不抛错；解析器对未知事件类型跳过不崩溃；`live` 段异常时整体置 null 不影响既有字段。
- **Security**: 会话日志内容仅在 dsh 进程内存中处理，不落盘；`live` 段只含当前 `sessionId` 会话树（主会话 + 从其日志解析出的子会话 id），不接受任意 sessionId 枚举；产物预览沿用 `/api/artifact` 既有路径遍历防护（限任务目录内）与 2MB 上限。
- **Observability**: `live.degraded` 数组显式列出缺失/失败的宿主服务名；解析失败在 `live.parseError` 留一行错误摘要（不含日志内容）。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 不借鉴 flowglass 的宿主拼 HTML + 通用壳架构（本项目数据源是 `.trellis/` 文件，React 面板路线不变）
- ❌ 不做 `localStorage['dsh.sessions.current']` Storage.setItem 补丁桥（本项目经 slot props 拿 sessionId，无此痛点）
- ❌ 不做导航区 DOM 注入 + MutationObserver（slot 注入已解决入口）
- ❌ 不新增 HTTP 端点（live 数据搭既有 `/api/status` 便车）；不向会话历史注入消息
- ❌ 会话日志解析不得阻塞既有 `.trellis/` 证据读取路径（异常隔离在 live 段内部）
- ❌ 不把任何插件自有行为写进 `assets/`（prepare-assets.mjs 再生成会整体覆盖——仓库 spec 既定边界）
- ✅ 宿主服务依赖（全部 try/catch + 缺失降级）：`sessions.get(sid)`→`{events,header}`、`sessionPersistence.readFrom(sid,count)`、`sessionQuery.readSession(sid)`、`agents.get(sid)`→`{status}`
- ✅ 解析口径对齐 flowglass 已验证实现：`tool/call`+`tool/result` 按 callId 配对；流式助手卡按 `turn:step` 键去重合并；中断判定用 `step/end`/`turn/end` 兜底；子会话 id 从 subagent 结果文本 `subagent <uuid>` 正则提取
- ✅ 客户端 bundle：新 external `@deepseek-ai/dsh-client-ui-primitives`（peer，宿主已提供）；rail 宽度记忆键 `dsh-trellis.railWidth`（默认 420px，范围 280–720px）
- ✅ 许可证：flowglass 为 MIT，代码级借用与本项目 AGPL-3.0-only 方向兼容

## 5. Data Model (数据模型摘要)

本次无新建表或表结构变更（无数据库实体；payload 为即时计算响应，不持久化）。核心新增实体为 `/api/status` 响应的 `live` 段与收件箱新条目 kind：

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| LiveSection | `available:boolean`, `degraded:string[]`, `parseError:string?`, `agentStatus:"running"\|"idle"\|null`, `lastActivityAt:number?`, `subagents:SubagentEntry[]` | 响应即时计算；agentStatus 来自 `agents.get(sessionId)`；null=服务缺失 |
| SubagentEntry | `seq:number(UK)`, `name:string`, `kind:"trellis"\|"other"`, `status:"running"\|"done"\|"error"`, `steps:number?`, `currentTool:string?`, `preview:string?`, `startedMs:number`, `durMs:number?`, `childId:string?` | seq=主会话 tool/call 事件序号；childId 从结果文本提取 |
| InboxItem（扩展） | `kind` 新增枚举值 `"llm-retry"`、`"generation-interrupted"`、`"agent-running"`（info 级） | 既有 InboxItem 结构不变，仅扩 kind |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| `live.agentStatus` | `agents.get(sessionId).status`（宿主服务） | enum(running/idle)/null | 区分「AI 在跑但无文件产出」与「真卡住」 | 实时执行条头部 + US-002 判定输入 | null=agents 服务缺失，不参与判定 |
| `live.subagents[].name` | 会话日志 `tool/call` 事件 `data.name` | string | 识别派发的是哪类子代理（subagent/workflow/ralph） | 实时执行条目 | — |
| `live.subagents[].kind` | 派发 prompt/description 含 "trellis" → "trellis"，否则 "other" | enum | 区分 trellis 工作流子代理与临时调研子代理 | 实时执行条目徽章 | — |
| `live.subagents[].steps` / `currentTool` | 子会话日志解析（tool/call 计数 + 最近一次调用名） | number/string | 判断子代理推进速度与当前动作 | 实时执行条目 | 子会话不可读时 undefined |
| `live.subagents[].preview` | 子会话最新 assistant 消息 text 首行，截 110 字符 | string | 无需进入会话即可概览子代理在说什么 | 实时执行条目 | 只读摘要，不入库 |
| `live.degraded[]` | 逐服务 try/catch 结果 | string[] | 排查「实时条为何不显示」 | 不直接展示（调试用） | Observability 要求 |
| InboxItem 新 kind | `llm/retry` 事件链 + step/turn 终结事件（US-003 口径） | enum | 重试等待/生成中断的介入提示 | 介入收件箱 | 复用既有渲染 |
| rail 宽度 | 用户拖拽 → localStorage | number(px) | 记忆侧栏宽度偏好 | 详情侧栏 | 默认 420，域 280–720 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

接口：`GET /trellis-card/api/status?cwd=&sessionId=&taskId=`（既有端点，响应新增字段 + 两个字段赋值逻辑变更）：

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| `live` | /api/status | 出站 | 新增段：三级降级读会话日志（sessions→sessionPersistence→sessionQuery）→ 解析 → 组装；任一异常置 `{available:false,degraded:[...]}` | 每次请求（sessionId 非空且 cwd 为 Trellis 工作区） | 新增逻辑；挂载点 lib/index.js:517 `ctx.inject(["webServer"])` 传入 handler 的选项需增读日志能力 |
| `stalled`（赋值逻辑变更） | /api/status | 出站 | 现逻辑 `unresolvedFailure && minutesIdle>=stallMinutes`（lib/status-source.js:1290）前置加一条：`agentStatus==="running"` 时不置 true，改产出 info 级 `agent-running` 条目 | agents 服务可用时 | lib/status-source.js:1290 |
| `attention[]`（赋值逻辑扩展） | /api/status | 出站 | 在既有 synthesizeAttention（lib/status-source.js:1494）之后追加 US-003 两类条目，去重键 = kind+turn:step | live 解析成功时 | lib/status-source.js:1494 |
| `/api/artifact`（无变更声明） | /api/artifact | — | US-005 复用既有内容下发，路径遍历防护/2MB 上限/任务目录限定逻辑不变 | — | 既有逻辑不动 |
| （US-006 无接口变更声明） | — | — | 草稿注入为纯客户端动作（sessions 服务本地调用），不新增/修改任何 HTTP 接口字段 | — | — |

## 6. Open Questions (开放问题)

无。（OQ-1 US-006 形态已决策为「B 仅草稿注入」；OQ-2 非 trellis 子代理按默认「全部显示、trellis 类带徽章」收敛，已在需求中固化为 AC。）
