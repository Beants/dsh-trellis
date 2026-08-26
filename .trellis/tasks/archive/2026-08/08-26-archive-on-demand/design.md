# Design — 任务选择器归档按需加载

## 1. 边界与分层

```
┌─ host (node) ──────────────────────────────┐   ┌─ browser ────────────────────────┐
│ lib/status-source.js  纯函数               │   │ src-client/store.js              │
│   countArchiveTotal(cwd)   readdir 计数    │   │   fetchArchivePage({cwd,limit,   │
│   listArchivedTasks(cwd,   分页+total      │   │     offset})  一次性 fetch 助手   │
│     {limit, offset})                      │   │ src-client/panel.jsx TaskPicker  │
│ lib/status-route.js     HTTP 适配          │   │   归档状态机(本地 state)          │
│   computeStatus  archive→archiveTotal      │   │   sentinel option + 月分组渲染    │
│   parseArchiveQuery  新增校验              │   │                                  │
│   handler subPath  + /api/archive          │   │                                  │
└────────────────────────────────────────────┘   └──────────────────────────────────┘
```

不变区：`resolveActiveTask`（含归档扫描第三阶段）、`lib/index.js` 路由注册、
`listActiveTasks`、SAFE_TASK_ID 守卫、5s 轮询机制本身。

## 2. 数据流（时序）

```mermaid
sequenceDiagram
  participant P as TaskPicker(浏览器)
  participant S as store.js
  participant H as /trellis-card handler
  participant F as .trellis/tasks/archive/
  Note over P,H: 既有 5s 轮询（不变）
  H->>F: countArchiveTotal: readdir 计数(0 次文件读)
  H-->>P: status{tasks, archiveTotal}（无 archive）
  P->>S: 选中「加载归档…」(archive:load)
  S->>H: GET /api/archive?cwd&limit=10&offset=0
  H->>F: 月 desc + dirname desc 收集,跳0取10,计数 total
  H-->>S: {total, limit, offset, groups}
  S-->>P: ready{groups, loaded:10, total}
  P->>P: 渲染「归档·yyyy-mm」分组 + 翻页行
  Note over P,S: 「再加载 10 条」→ 同链路 offset=loaded
```

## 3. 契约细节

### 3.1 host 纯函数（lib/status-source.js）

- `countArchiveTotal(cwd)`：`archive/<yyyy-mm>/` 合法月目录下**目录条目**计数求和。
  不读 task.json（与 listArchivedTasks 的验证计数允许小差异——门控语义，损坏目录
  罕见；入口渲染后由 /api/archive 的真实 total 接管披露）。
- `listArchivedTasks(cwd, {limit=10, offset=0})` → `{total, groups}`：
  1. 月目录名 desc（`ARCHIVE_MONTH` 正则不变）；
  2. 每月任务目录名 desc（排序键 = dirname，非 meta.id——既有契约）；
  3. 全量展平收集并逐条读 task.json 验证（容错标准与 listActiveTasks 一致：
     无 id+status 跳过），合法条目计 total。total 必须 = 验证后总数（翻页终态
     「已加载全部 M 条」依赖它），故无惰性停扫；成本上限 = 归档总数次文件读，
     **仅发生在用户显式点击 /api/archive 时**（对比旧实现每 5s 轮询全量读取
     仍是净优化），设计接受；
  4. 窗口 `[offset, offset+limit)` 按月重组为 groups；窗口空 → `groups: []`。
- 删除 `ARCHIVE_MAX_MONTHS` / `ARCHIVE_MAX_PER_MONTH` / `truncatedCount`。

### 3.2 路由（lib/status-route.js）

- `parseArchiveQuery(searchParams)`：cwd 绝对路径校验（同 parseStatusQuery 文案
  `"cwd must be an absolute path"`）；`limit = clampInt(get("limit"), 10, 1, 100)`、
  `offset = clampInt(get("offset"), 0, 0, 5000)`——非数字/缺失取默认，不 400
  （宽进严出：分页参数是优化旋钮，不是安全边界）。
- handler subPath 分发新增 `"/api/archive"`（与 `/api/artifact` 同层），仅 GET 语义、
  只读、JSON 响应；错误走既有 `writeJsonError`。
- `computeStatus`：两分支 `archive: listArchivedTasks(cwd)` →
  `archiveTotal: countArchiveTotal(cwd)`；任务分支与 no-task 分支同规则（冷启动门控）。

### 3.3 浏览器（src-client）

- `store.js` 新增 `fetchArchivePage({cwd, limit, offset})`：一次性
  `fetch("/trellis-card/api/archive?…")`，失败抛错；不进共享 store（无订阅语义，
  TaskPicker 用组件本地 state 消费）。
- `TaskPicker` 状态机：
  - `idle`：`archiveTotal > 0` → 渲染可选项「加载归档…」（value `archive:load`）；
    `archiveTotal === 0` → 无任何归档行。history-only 项目（无活动任务）照旧渲染选择器。
  - `loading`：入口位置变禁用「加载中…」。
  - `ready{groups, loaded, total}`：月分组（复用既有 optgroup 渲染与「归档 · yyyy-mm」
    标签）+ `loaded < total` 时禁用前缀行/可选项「再加载 10 条（已加载 N/M）」
    （value `archive:more`）；`loaded ≥ total` → 禁用行「已加载全部 M 条」。
  - `error`：回到 idle 入口，标签「加载失败，点击重试」；已加载分组保留。
  - 空结果（total=0 且 groups 空）：禁用行「无归档任务」。
  - in-flight 守卫：loading 态忽略再次触发。
  - onChange：value 命中 sentinel → 触发对应动作且**不** setTaskId；React 受控
    select（value=currentTaskId）在重渲染后显示值自动回落。
- 冷启动归档占位：`task.source === "manual-archive"` 且 id 不在任何清单 → 渲染可选中
  选项 `<id> · 归档`（取代该场景「已不在清单」占位；其余 stale 场景占位不变）。
- 两个 TaskPicker 调用点（panel.jsx 主渲染 + 降级渲染）同步改传
  `archiveTotal`/`taskSource`。

### 3.4 Sentinel 碰撞分析

`archive:load` / `archive:more` 含 `:`。任务 id 来源：目录名必匹配
`SAFE_TASK_ID [A-Za-z0-9._-]+`（无 `:`）；meta.id 理论上是任意字符串，但生态内
是目录名同域的 slug（本插件所有产出路径均如此）。选中值含 `:` 时不可能来自真实
option 渲染（真实归档/活动任务 option 的 value 都是 host 下发 id），风险接受；
design 上再加一道：onChange 处理 sentinel 前 `value === SENTINEL` 全等比较（非前缀）。

## 4. 兼容与迁移

- 宿主/浏览器同包发布：`npm run build:client` 重建 bundle，无旧 payload 消费者
  （浏览器半侧同次发布）。payload 移除 `archive` 是**破坏性变更但无外部消费者**
  （README 声明的消费方只有本插件 UI）。
- spec 同步：`status-data-contract.md` 场景「归档任务按月折叠」整段重写为按需
  契约（endpoint、分页、archiveTotal 语义、sentinel、冷启动占位、测试索引）；
  README status-card 段落的「折叠历史」描述同步改。
- sessionStorage 键 `trellis-card:taskId:<sessionId>` 不动（选中态跨刷新保持，
  归档加载态不持久化——刷新回 idle 属预期产品行为）。

## 5. 权衡记录

- **offset 翻页 vs 键集翻页**：翻页期间新归档会平移窗口（可能重复/跳过一条）。
  历史查看场景低频写、可接受；键集方案需要稳定游标（dirname 复合键），复杂度
  不成比例。契约中披露。
- **archiveTotal 目录计数 vs 验证计数**：选目录计数（0 文件读）。代价：损坏目录
  计入 → 入口显示但点开为空（US-001-AC5 兜底）。验证计数每 5s 读全部 task.json
  = 背离本任务目标，否决。
- **保留 payload archive 但加开关 vs 移除**：开关仍需每次判定 + 契约双形态，
  且「不加载时也构造清单」浪费；移除 + 独立端点语义最干净。
- **入口放 select 内 vs 独立按钮**：select 原生交互零新增布局、与既有 title-style
  选择器视觉一致；代价是 sentinel 值回落依赖受控 select 重渲染（已验证可行）。

## 6. 回滚

单 commit 交付（host + client + bundle + spec + tests）；`git revert` 即整体回滚。
无持久化迁移（文件系统布局不变、sessionStorage 键不变、无新配置）。
