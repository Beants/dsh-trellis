# 任务卡内容增强：AC 清单/journal 摘要/会话反查 Requirements Specification

## 1. Overview (概述)

状态卡的任务视图增加三项只读内容投影：当前任务 `prd.md` 的验收清单解析（勾选进度）与 Goal 摘要、开发者 journal 索引与最新摘录、任务↔会话反向标注（哪些会话绑定了该任务）。全部经既有 `/trellis-card` 供数与 detail rail 渲染，零写入。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: prd.md AC 清单与 Goal 摘要
**As a** 状态卡用户, **I want to** 在任务卡看到 prd.md 的验收项勾选进度与 Goal 段摘要, **So that** 不打开文件就能掌握任务完成度与目标

**Acceptance Criteria:**
- [ ] **When** 当前任务有 `prd.md`, **Then** 响应含 `ac: [{done, text}]`、`acDone`、`acTotal`；解析容忍 CRLF 行尾与 `- [ ]` / `- [x]` / `- [X]` 三态
- [ ] **When** prd.md 含 `## Goal` 段, **Then** `description` 为该段非空行拼接（≤400 字符）；无 Goal 段时回退首个标题行（≤200）
- [ ] **If** prd.md 不存在或无 checkbox, **Then** `ac: []`、`acTotal: 0`，不报错（与 status-data-contract「缺字段=unknown，不伪造」一致）
- [ ] **While** 任务处于任意状态, **The system shall** AC 解析为纯读投影——不改写 prd.md 勾选状态

### US-002: journal 摘要
**As a** 开发者, **I want to** 状态卡看到 workspace journal 索引与最新 journal 摘录, **So that** 会话间上下文连续

**Acceptance Criteria:**
- [ ] **When** `.trellis/workspace/<dev>/` 存在, **Then** 响应 `workspaceSessions` 含 `index`（index.md 前 1200 字符）与最新 3 个 `journal-N.md`（按 N 降序）各前 1500 字符摘录
- [ ] **If** 开发者目录或文件缺失, **Then** `workspaceSessions: null`，不报错
- [ ] **If** journal 文件为空, **Then** 摘录为空字符串、行数为 0，字段不缺失

### US-003: 任务↔会话反查
**As a** 多窗口用户, **I want to** 任务列表标注每个任务被哪些会话绑定, **So that** 一眼看出哪个窗口在做什么任务

**Acceptance Criteria:**
- [ ] **When** `.trellis/.runtime/sessions/` 下有 `dsh_*.json` 指针指向任务 T, **Then** T 的 `sessions` 字段为去重后的会话 id 数组
- [ ] **Given** 指针引用的任务不在任务列表（stale）, **When** 组装响应, **Then** 该指针被忽略（不产生孤儿条目）
- [ ] **If** 指针 JSON 解析失败, **Then** 跳过该文件，其余指针正常处理

### US-004: detail rail 渲染
**As a** 状态卡用户, **I want to** detail rail 显示 AC 进度（done/total + 勾选行）与 journal 摘要入口, **So that** 信息闭环在卡内

**Acceptance Criteria:**
- [ ] **When** 任务详情打开, **Then** AC 区显示 `acDone/acTotal` 与逐项勾选行；勾选行遵守 checkbox `flex-shrink:0` + 文字 `flex:1;min-width:0`（pitfalls 第 6 条）
- [ ] **If** AC 渲染走宿主 MarkdownText 原语, **Then** 不自绘勾选框（pitfalls 第 5/6 条适用性判断落地，二选一并在 check 记录）
- [ ] **When** `src-client/` 变更, **Then** `lib/client.js` 重建并进 VCS

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 新增文件读取 ≤ 5 个/请求（1 个 prd + index + 3 journal）；同步 readFileSync 与 status-source 既有模式一致；响应体积增量 ≤ 8KB
- **Reliability**: 所有新读路径 try/catch 或 existsSync 前置；单文件损坏不拖垮整卡
- **Security**: 摘录仅本机同源路由输出；journal 路径由开发者名拼接须防目录穿越（开发者名取自 `.developer` 文件，仍做 basename 净化）
- **Observability**: 解析失败静默降级为空值，不新增日志面

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 零写入（只读投影；与 08-27-usage-telemetry 的 IT-002 不变量同源）
- ❌ 不改判定链与既有字段语义（status-data-contract）
- ❌ 不自绘 markdown 渲染器（复用宿主 MarkdownText，降级纯文本）
- ✅ 解析纯函数放 `lib/status-source.js` 或新 `lib/task-content.js`（可导出直测）
- ✅ 会话指针解析用目录名语义（pitfalls 第 4 条：`current_task` 尾段 = 任务目录名）
- ✅ checkbox/CRLF/Goal 提取的解析手法借自 dsh-trellis-dashboard（MIT），函数级署名注释

## 5. Data Model (数据模型摘要)

本次无新建表或表结构变更，仅新增只读投影字段。

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| task.ac / acDone / acTotal | prd.md checkbox 行解析 | array<{done,text}> / int | 任务完成度速览（勾了几个 AC） | 任务卡 + detail rail | 空为 []/0 |
| task.description | prd.md `## Goal` 段或首个标题 | string(≤400) | 不开文件知目标 | 任务卡 | 空串容错 |
| workspaceSessions.index | workspace/&lt;dev&gt;/index.md | string(≤1200) | 会话索引速览 | 状态卡 workspace 区 | 缺失为 null |
| workspaceSessions.journals[] | 最新 3 个 journal-N.md | array<{file,lineCount,excerpt≤1500}> | 上下文连续性检查 | 同上 | N 降序 |
| task.sessions[] | .runtime/sessions/dsh_*.json 反查 | array&lt;string&gt; | 多窗口任务归属 | 任务列表行 | 去重 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| ac/acDone/acTotal/description | GET /trellis-card | 出站 | prd.md 存在时解析；否则空值 | 当前任务存在时 | 新增，status-source.js 逐行解析（借 dashboard parseAc/snippet 手法） |
| workspaceSessions | GET /trellis-card | 出站 | 开发者目录存在时读 index+最新3 journal；否则 null | 始终尝试 | 新增 |
| task.sessions | GET /trellis-card | 出站 | 扫描 dsh_*.json 指针，取 current_task 尾段匹配任务目录名 | 任务列表组装时 | 新增（判定链正向解析的逆向补充） |

## 6. Open Questions (开放问题)

无——全部字段有既定来源与回退语义。
