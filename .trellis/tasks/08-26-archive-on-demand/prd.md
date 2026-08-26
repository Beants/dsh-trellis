# 任务选择器归档按需加载 Requirements Specification

## 1. Overview (概述)

trellis workflow tab 的任务选择器不再随 5s 轮询全量下发归档清单（现上限 12 月 × 50 条 = 600 条 task.json 读/次轮询），改为下拉内「加载归档…」入口按需拉取：默认加载**全局最近 10 条**（跨月、仍按月分组展示），底部「再加载 10 条」翻页。归档任务的选中查看（manual-archive 只读姿态）行为不变。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 下拉内按需加载归档历史
**As a** 使用 trellis workflow tab 的开发者, **I want to** 在任务下拉里主动点击「加载归档…」才拉取归档清单（默认最近 10 条）, **So that** 日常轮询与下拉列表不被数百条历史任务拖慢、撑长。

```mermaid
graph TB
  U[用户打开任务下拉] --> C{archiveTotal > 0?}
  C -- "否（无归档）" --> N[无归档入口，下拉仅未归档任务]
  C -- 是 --> L[显示「加载归档…」选项]
  L --> CLICK[用户选中「加载归档…」]
  CLICK --> GET[GET /trellis-card/api/archive?cwd&limit=10&offset=0]
  GET --> S{响应}
  S -- "200 有数据" --> R[按月 optgroup 渲染 ≤10 条 + 翻页入口]
  S -- "200 空 groups" --> E[显示「无归档任务」禁用行]
  S -- "网络/500 失败" --> F[保留原状态，入口改为「加载失败，点击重试」]
  R --> SUCCESS
  E --> SUCCESS
  F -->人工重试
```

**Acceptance Criteria:**
- [ ] **When** `/api/status` payload 中 `archiveTotal === 0`, **Then** TaskPicker 不渲染任何归档入口（下拉仅含未归档任务）。
- [ ] **Given** `archiveTotal > 0` 且归档未加载, **When** 用户选中「加载归档…」选项, **Then** 客户端发起 `GET /trellis-card/api/archive?cwd=<cwd>&limit=10&offset=0`，下拉在请求期间显示禁用的「加载中…」行，且 `<select>` 显示值回落到当前任务 id（不切换任务）。
- [ ] **When** 首页（limit=10）返回成功, **Then** 归档任务以既有「归档 · yyyy-mm」optgroup 形态渲染在未归档任务之后（月份新→旧、月内目录名新→旧，排序契约不变）。
- [ ] **If** 拉取失败（非 2xx / 网络错误 / JSON 解析失败）, **Then** TaskPicker 不崩溃、不切换任务，归档入口回到未加载态并显示「加载失败，点击重试」。
- [ ] **If** `archiveTotal > 0` 但返回 `groups` 为空（归档目录全部损坏）, **Then** 显示禁用行「无归档任务」，不再显示加载入口。
- [ ] **While** 归档未加载, **The system shall** `/api/status` 轮询 payload 不携带 `archive` 数组字段。

### US-002: 归档翻页（再加载 10 条）
**As a** 查看归档历史的开发者, **I want to** 在已加载的归档分组之后点「再加载 10 条」继续向旧翻页, **So that** 能以小步代价查到更早的归档任务，同时始终知道还剩多少。

**Acceptance Criteria:**
- [ ] **Given** 已加载 N 条且 N < total, **When** 用户选中「再加载 10 条（已加载 N/total）」选项, **Then** 客户端发起 `GET /api/archive?cwd=<cwd>&limit=10&offset=N`，返回条目按月合入既有分组（月内追加在旧端），不重复、不重排已渲染条目。
- [ ] **When** 累计加载条数 ≥ total, **Then** 翻页入口消失，显示禁用行「已加载全部 M 条」（M = total）。
- [ ] **If** 翻页请求失败, **Then** 保持既有已加载分组不变，翻页入口回到可重试态。
- [ ] **While** 翻页进行中, **The system shall** 翻页选项呈禁用「加载中…」，且不允许多个翻页请求并发（in-flight 守卫）。

### US-003: 轮询瘦身（payload 契约变更）
**As a** 插件宿主（DSH webServer）, **I want to** `/api/status` 移除 `archive` 数组、改为廉价的 `archiveTotal` 计数, **So that** 5s 轮询不再为归档清单做 O(月数 × 任务数) 的 task.json 读取。

**Acceptance Criteria:**
- [ ] **When** computeStatus 在任务分支与 no-task 分支任一形态下返回 payload, **Then** payload 含 `archiveTotal`（number，无归档目录时为 0）且**不含** `archive` 键。
- [ ] **When** workspace 存在合法月目录（`^\d{4}-(0[1-9]|1[0-2])$`）, **Then** `archiveTotal` = 各合法月目录下任务**目录**计数之和（readdir 计数，不读 task.json；损坏 task.json 的目录也计入——该计数仅作入口显隐门控）。
- [ ] **If** `.trellis/tasks/archive/` 不存在或不可读, **Then** `archiveTotal` 为 0，payload 照常返回。

### US-004: 归档任务冷启动选中（行为保持）
**As a** 刚刷新页面、sessionStorage 里已选中某归档任务的开发者, **I want to** 下拉诚实地显示该任务为归档态（而非「已不在清单」）, **So that** 只读历史查看的姿态不被破坏。

**Acceptance Criteria:**
- [ ] **Given** `payload.task.source === "manual-archive"` 且归档清单未加载（currentTaskId 不在 `tasks` 也不在已加载分组）, **When** TaskPicker 渲染, **Then** 以**可选中**的当前值选项显示 `<id> · 归档`，而非 disabled 的「已不在清单」占位。
- [ ] **When** 用户选中任一归档任务（含冷启动占位行）, **Then** 既有 `setTaskId` + `refreshNow()` 链路触发，`resolveActiveTask` 归档扫描阶段（`source:"manual-archive"`）行为与排序/优先级契约不变。
- [ ] **If** currentTaskId 不在 `tasks`、不在已加载归档分组、且 `task.source !== "manual-archive"`, **Then** 保留既有 disabled「（已不在清单）」占位行为。

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: `/api/status` 轮询中归档相关成本从「最多 600 次 task.json 读 + 全量序列化」降为「≤ 月目录数次 readdir（0 次文件读）+ 1 个 number 字段」；`/api/archive` 单次页读取 ≤ limit(+offset 跳过) 次 task.json 读（limit ≤ 100、offset ≤ 5000，钳制见 §4）。
- **Reliability**: 归档拉取失败不丢弃已加载状态（保留 groups，入口转可重试）；并发请求被 in-flight 守卫合并为单次；响应 JSON 损坏按失败处理，不崩溃。
- **Security**: `/api/archive` 仅经既有 localhost prefix 路由暴露、只读；`cwd` 必须绝对路径否则 400（与 `/api/status` 同规约）；不接受 taskId 入参，无路径遍历新增面；`resolveActiveTask` 的 `SAFE_TASK_ID` 守卫不变。
- **Observability**: 翻页进度对用户可见（「已加载 N/M」+「已加载全部 M 条」终态）；无静默截断——旧的 `truncatedCount` 上限披露语义由显式 `total` + offset 翻页取代。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ `archive` 数组不得回归 `/api/status` payload（两分支都不允许——回归即契约破坏，IT 断言键不存在）。
- ❌ 选择器/面板新增 UI 不得在 `panel.jsx`/`pill.jsx` 引入色值字面量（AC14 机械 grep 必须为空；新状态色一律走 `tc`/`statusTint`）。
- ❌ 不得静默截断归档清单：任何截断必须以 total/已加载数对用户披露。
- ❌ `resolveActiveTask`（含归档扫描第三阶段）语义、优先级、`SAFE_TASK_ID` 守卫不得变更（US-004 只消费其结果）。
- ❌ 旧逐月上限（`ARCHIVE_MAX_MONTHS=12`/`ARCHIVE_MAX_PER_MONTH=50`）与 `truncatedCount` 不得保留——由 offset/limit + total 取代。
- ✅ 新端点挂在既有 prefix handler 的 subPath 分发内（`/trellis-card/api/archive`），不新增路由注册（`lib/index.js:522` 不动）。
- ✅ 分页参数：`limit` 默认 10、钳制 [1,100]；`offset` 默认 0、钳制 [0,5000]；非数字取默认值（不 400）。
- ✅ 排序契约冻结：月目录名新→旧；月内任务目录名（非 meta.id）新→旧；id 命名空间 `meta.id || basename`。
- ✅ 归档 UI 状态（未加载/加载中/已加载/失败/空/全部加载）为组件本地 state，不进共享 store、不进 sessionStorage（刷新即回到未加载，属预期）。
- ✅ 宿主/浏览器同包同版本发布（bundle 重建），无跨版本兼容负担；spec 契约同步重写。

## 5. Data Model (数据模型摘要)

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| `/api/status` payload | `tasks[{id,status}]`, `archiveTotal`(新增, number), ~~`archive`~~(移除) | 两分支（task/no-task）同规则；其余字段不变（`lib/status-route.js:98-317`） |
| `/api/archive` 响应 | `total`(number), `limit`(number), `offset`(number), `groups[{month, tasks[{id,status}]}]` | 只读查询响应；groups 仅含页窗口内有可见任务的月份；无 `truncatedCount` |
| `listArchivedTasks(cwd, {limit, offset})` | 返回 `{total, groups}` | `lib/status-source.js:292` 重构：展平新→旧收集 → 跳 offset 取 limit → 按月重组；total = 合法条目总数（读 task.json 验证） |
| `countArchiveTotal(cwd)` | 返回 number | 新增廉价计数：合法月目录下任务目录 readdir 计数，0 次文件读 |
| `parseArchiveQuery(searchParams)` | 返回 `{cwd, limit, offset}` | 新增入参校验（`lib/status-route.js:44` parseStatusQuery 同构）；cwd 非绝对路径抛 `StatusQueryError(400)` |
| TaskPicker 归档状态机 | `idle → loading → ready{groups,loaded,total}`；`loading → error`（回到 idle 语义 + 重试标签）；`ready → loading`（翻页） | 组件本地 state；入口 sentinel option value：`"archive:load"`/`"archive:more"`（含 `:`，不在任务 id 实际字符域内，见 design.md 碰撞分析） |

本次无新建表或表结构变更，仅涉及上述 API payload/响应形状变更（文件系统实体 `.trellis/tasks/archive/<yyyy-mm>/<task>/task.json` 消费方式不变）。

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| `archiveTotal` | `countArchiveTotal(cwd)`：各合法月目录 readdir 条目计数之和 | number | 决定「加载归档…」入口是否渲染（>0 才显示）；用户据此知道是否存在历史 | `/api/status` payload；TaskPicker 入口显隐逻辑 | 损坏 task.json 的目录也计入（门控语义，非精确清单数）；缺目录=0 |
| 「加载归档…」选项标签 | TaskPicker 组件本地常量 | string(文案) | 用户发起按需拉取的唯一入口 | 任务下拉（未归档任务之后） | sentinel value `archive:load` |
| 「再加载 10 条（已加载 N/M）」标签 | `loadedCount`/`total`（来自 `/api/archive` 响应）拼装 | string(文案) | 用户继续向旧翻页，并始终知道进度 | 任务下拉（归档分组之后） | sentinel value `archive:more` |
| `<id> · 归档` 冷启动选项 | `payload.task.source === "manual-archive"` + currentTaskId | string(文案) | 归档任务未在清单内时诚实标注只读历史姿态 | 任务下拉（当前值位置） | 取代该场景下的「已不在清单」占位 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| `archive`（移除） | `GET /trellis-card/api/status` | 出站 | 删除赋值点；payload 不再含该键 | 始终执行（两分支） | `lib/status-route.js:119,137,283`（现状：`listArchivedTasks(cwd)` 全量） |
| `archiveTotal`（新增） | `GET /trellis-card/api/status` | 出站 | `countArchiveTotal(cwd)`（readdir 计数，默认 0） | 始终执行（两分支） | 新增接口字段，无历史逻辑 |
| `total` | `GET /trellis-card/api/archive` | 出站 | `listArchivedTasks` 收集的全部合法条目数（与页窗口无关） | 始终执行 | 新增接口，无历史逻辑 |
| `limit`/`offset` | `GET /trellis-card/api/archive` | 入站→回显 | `parseArchiveQuery` 钳制后原样回显（默认 10/0；limit∈[1,100]、offset∈[0,5000]；非数字取默认） | 始终执行 | 新增接口，无历史逻辑 |
| `groups` | `GET /trellis-card/api/archive` | 出站 | 展平序列（月 desc、dirname desc）跳 offset 取 limit 后按月重组；空窗口→`[]` | 始终执行 | 重构自 `lib/status-source.js:292-337`（排序与容错保持） |
| `cwd` | `GET /trellis-card/api/archive` | 入站 | `path.isAbsolute` 校验，失败抛 400 `"cwd must be an absolute path"` | 始终执行 | 同构 `lib/status-route.js:44-52` parseStatusQuery |

## 6. Open Questions (开放问题)

无 —— 交互形态（下拉内入口）、十条口径（全局跨月最近 10 条）、翻页（每页 10 条可续载）均已于本 session 由用户拍板；其余为仓库证据可解的技术细节，已落入 §4/§5。这些问题解决前不得开始设计/实现——现已全部解决。
