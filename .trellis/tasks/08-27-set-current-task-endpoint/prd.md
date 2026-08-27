# set-current-task 写入口（默认关闭）Requirements Specification

## 1. Overview (概述)

为状态卡增加唯一的受控写操作：`POST /trellis-card/set-current-task` 写 per-session 当前任务指针（复刻 `task.py set_active_task` 语义），三层配置开关 `allowTaskMutation` **默认 false**，关闭时端点不存在。这是本插件第一个写入口，只读投影不变量升级为「默认零写入 + 显式开关单点写入」。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 写入端点
**As a** 多任务用户, **I want to** 在状态卡任务列表一键切换当前会话绑定的任务, **So that** 不用切到终端跑 task.py

```mermaid
graph TB
    A[POST set-current-task<br/>workspacePath sessionId taskId] --> B{allowTaskMutation?}
    B -->|false| C[404 路由未注册]
    B -->|true| D{参数校验<br/>taskId 目录存在 + id 格式}
    D -->|非法| E[400 error]
    D -->|合法| F[读既有指针 JSON<br/>保留未知字段]
    F --> G[写回 platform=dsh<br/>last_seen_at=now<br/>current_task=.trellis/tasks/&lt;dir&gt;]
    G --> H[200 ok + currentTaskId]
    F -->|损坏 JSON| I[重置为最小形状再写]
```

**Acceptance Criteria:**
- [ ] **Given** `allowTaskMutation=true`, **When** POST `{workspacePath, sessionId, taskId}` 且 taskId 为存在的任务目录名, **Then** 写 `.trellis/.runtime/sessions/dsh_<sessionId>.json`，形状 `{platform:"dsh", last_seen_at:<ISO>, current_task:".trellis/tasks/<dir>", current_run:<保留或null>}`，返回 `{ok:true, currentTaskId}`；**既有指针的未知字段全部保留**
- [ ] **When** 指针文件已存在且 JSON 损坏, **Then** 以最小合法形状重写（`current_run:null`），不 500
- [ ] **If** taskId 不匹配 `^[A-Za-z0-9._-]+$` 或目录不存在, **Then** 400 + error，零写入
- [ ] **If** 任一参数缺失, **Then** 400 `{ok:false, error:"missing args"}`
- [ ] **Given** `allowTaskMutation=false`（默认）, **When** 插件 apply, **Then** POST 路由不注册（行为=404），与 statusCard 开关同生命周期（cfg.watch 热挂载/卸载）

### US-002: 判定链互通
**As a** 本插件自身, **I want to** 写入后的指针被当前任务判定链立即认可, **So that** UI 点击后下一次轮询即切换

**Acceptance Criteria:**
- [ ] **When** 写入成功后 GET /trellis-card, **Then** currentTask 解析为新 taskId（判定链第一优先=精确会话指针，天然成立；测试断言闭环）
- [ ] **Given** 多会话指针并存, **When** 会话 A 写指针, **Then** 会话 B 的指针文件与判定不受影响

### US-003: UI 触发
**As a** 状态卡用户, **I want to** 任务行上的「设为当前」按钮, **So that** 一键绑定

**Acceptance Criteria:**
- [ ] **When** `allowTaskMutation` 开启, **Then** 任务列表行显示「设为当前任务」按钮；点击 POST 成功后显示成功反馈并触发一次立即刷新
- [ ] **Given** 开关关闭, **When** 状态卡渲染, **Then** 按钮不出现（前端可从配置描述或专用响应字段获知开关态，禁止盲点按钮 404）
- [ ] **If** POST 失败, **Then** 行内错误提示，不静默

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 指针写 ≤ 2KB 单文件；端到端点击→轮询切换 ≤ 6s（一轮轮询周期内）
- **Reliability**: 写入采用临时文件+rename 原子替换；失败返回 500 + error 不留半写文件
- **Security**: 仅本机同源；taskId/sessionId 白名单字符校验防路径穿越；开关默认关（攻击面=0）
- **Observability**: 响应含 ok/error；写入不产生额外持久日志（指针文件即审计痕迹）

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 除会话指针外不得新增任何写入点（不变量升级：写点计数恰 1，测试断言）
- ❌ 不经 `ctx.fs` 写入（本仓库 host 半 IO 统一 node:fs 模式；pitfalls 第 2 条仅约束 ctx.fs 路径）
- ❌ 不得在开关关闭时注册路由（404 语义，非 403）
- ✅ `allowTaskMutation` 默认 false，三层配置（schema 默认 ← profile config ← settings 热更新），生效时机=路由挂载级（与 statusCard 同款 cfg.watch 模式）
- ✅ 指针形状复刻 `task.py set_active_task`：保留 `platform`/`current_run` 及未知字段，补 `last_seen_at`
- ✅ 写入手法借自 dsh-trellis-dashboard（MIT）setCurrentTask，函数级署名注释

## 5. Data Model (数据模型摘要)

本次无新建表；写目标为 Trellis 既有会话指针文件。

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| dsh_&lt;sessionId&gt;.json | platform, current_task, current_run, last_seen_at | 原子替换写；未知字段保留 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| mutation.enabled（响应字段） | cfg.get().allowTaskMutation | boolean | 前端决定是否渲染按钮 | /trellis-card 响应 | 默认 false |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| ok/currentTaskId | POST /trellis-card/set-current-task | 出站 | 写入成功即回显 taskId | 合法请求 | 新增接口 |
| current_task | 同上（文件字段） | 写入 | `".trellis/tasks/" + taskId`（taskId=目录名，pitfalls 第 4 条） | 合法请求 | 新增；判定链消费见 status-source 判定段 |
| last_seen_at | 同上（文件字段） | 写入 | `new Date().toISOString()` | 每次写入 | 新增 |
| error | 同上 | 出站 | 校验失败/IO 失败的 message | 异常路径 | 新增 |

## 6. Open Questions (开放问题)

无——开关语义、指针形状、判定链互通均有既定契约依据。
