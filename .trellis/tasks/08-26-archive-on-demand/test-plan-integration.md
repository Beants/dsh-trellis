# 集成测试方案 (Integration Test Plan) — 任务选择器归档按需加载

> Generated from: prd.md (US-001/002/003/004), design.md §2/§3, 既有 test/api/archive-view.test.mjs（重写基线）
> Date: 2026-08-26
> Scope: handler 级真实 HTTP 语义（createStatusRouteHandler + 假 res，本仓库既有集成形态）+ GUI 人工首验

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | /api/archive 端点契约 | 入口选中 → 分页拉取 → 分组返回 | IT-001, IT-002, IT-006 |
| S-I2 | /api/status payload 契约变更 | 5s 轮询瘦身（archive 移除 / archiveTotal 新增，两分支） | IT-003 |
| S-I3 | /api/archive 入参负面 | 非法 cwd 拒绝 | IT-004 |
| S-I4 | 归档任务选中端到端（保持） | taskId=归档 id → manual-archive 只读渲染 | IT-005 |
| S-I5 | 浏览器半侧状态机首验 | 下拉各形态 + bundle/AC14 机械门禁 | IT-007 |

## 涉及范围 (Affected Surface)

**页面 / Pages**（仅 GUI 人工用例适用）

| 菜单路径 | pageId | 用途 |
|---------|--------|------|
| DSH Web GUI 会话视图 → 「trellis workflow」视图标签 | 无 DOM id（客户端插件注册的 conversation.view tab） | 人工验证下拉状态机 |

**按钮 / Buttons**（GUI 人工用例）

| 按钮名称 | button id | 所在页面 | 触发动作 |
|---------|-----------|---------|---------|
| 任务下拉（title-style select，`.tc-titleselect`） | 无（原生 select） | trellis workflow tab 头部 | 选中任务 / 触发归档加载与翻页 |

**控件 / Form Controls**（GUI 人工用例）

| 控件 id | 显示名称 | 控件类型 | 取值来源 | 备注 |
|--------|---------|---------|---------|------|
| `.tc-titleselect` | 当前任务 id | select | host tasks/归档 groups | sentinel 值 `archive:load`/`archive:more` 不切换任务 |

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| GET | `/trellis-card/api/archive?cwd=&limit=&offset=` | `accept: application/json` | 入站 | 归档分页清单（新增） |
| GET | `/trellis-card/api/status?cwd=&sessionId=&taskId=` | `accept: application/json` | 入站 | 轮询 payload（形状变更：无 archive、含 archiveTotal） |

**数据表 / Tables**: 无 DB；文件系统 fixture（.trellis/tasks/archive/<yyyy-mm>/<task>/task.json）

**异步任务 / Async**: 不适用（同步只读端点）

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local（node:test 直跑，无容器） |
| BASE_URL | 不适用（直接调用 `createStatusRouteHandler` 返回的 handler，假 res 捕获，沿用既有测试形态） |
| 数据库 | 无 |
| 登录账号来源 | 不适用（localhost 插件路由） |
| Seed 数据归属 | 每用例自造 tmpdir fixture（`mkdtempSync`），`rmSync` 清理 |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| US-001-AC1/AC2/AC3（拉取链路与数据形状） | IT-001, IT-002 | API | API-Script |
| US-001-AC6（payload 不含 archive） | IT-003 | API | API-Script |
| US-003-AC1（两分支 archiveTotal） | IT-003 | API | API-Script |
| design §3.2（cwd 400、limit 钳制回显） | IT-004, IT-006 | API | API-Script |
| US-004-AC2（选中归档链路不变） | IT-005 | API | API-Script |
| US-001-AC2/AC4/AC5、US-002-AC1/2/3/4、US-004-AC1/AC3（浏览器状态机） | IT-007 | E2E | Manual（仓库无浏览器自动化 harness，沿用 spec 既有「浏览器半侧人工验收」约定） |

## Test Cases

### IT-001: /api/archive 默认参数响应形状

- **Scenario**: S-I1
- **Source**: prd.md US-001-AC2/AC3、§5.2
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/archive`
- **前置数据**: 自造 fixture（makeProject 扩展）：`.trellis/tasks/archive/2026-08/08-24-done`、`2026-07/07-10-older` 各含合法 task.json（id `done-task`/`older-task`，completed）+ 活动任务 `08-26-live`（in_progress）+ session 指针 S1→`08-26-live`
- **测试步骤 (Steps)** — API 形态:
  1. 以假 res 调用 `handler({url:"/trellis-card/api/archive?cwd=" + encodeURIComponent(cwd)}, res)`
  2. 断言: HTTP `200`
  3. 断言: 响应 JSON `$.limit === 10` 且 `$.offset === 0`
  4. 断言: `$.total === 2`
  5. 断言: `$.groups` 为 `[{month:"2026-08",tasks:[{id:"done-task",…}]},{month:"2026-07",…}]`（月新→旧）
  6. 断言: 活动任务 `live-task` 不出现在任何分组
- **数据还原 (Restore)**: `rmSync(cwd, {recursive:true, force:true})`（tmpdir，无需保留）
- **Expected Result**: 默认分页 + 排序契约 + 活动任务隔离
- **Pass Criteria**: 步骤 2-6 全部成立

### IT-002: 12 条归档两页翻页端到端

- **Scenario**: S-I1
- **Source**: prd.md US-002-AC1/AC2
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/archive?cwd=&limit=10&offset=10`
- **前置数据**: 自造 fixture：`2026-08/` 7 任务（`08-31-t1`…）+ `2026-07/` 5 任务（`07-30-t8`…），全部合法 task.json
- **测试步骤 (Steps)** — API 形态:
  1. 调用 `?cwd=<cwd>`（默认页）
  2. 断言: `$.total === 12`，展平条目数 === 10
  3. 调用 `?cwd=<cwd>&limit=10&offset=10`
  4. 断言: 展平条目 id = 首页未见过的 2 个；两页 id 并集大小 12、交集 0
  5. 断言: `$.limit === 10` 且 `$.offset === 10`（回显钳制后的值）
- **数据还原 (Restore)**: tmpdir rmSync
- **Expected Result**: 翻页精确补齐、参数回显
- **Pass Criteria**: 步骤 2-5 全部成立

### IT-003: /api/status 两分支 payload 契约

- **Scenario**: S-I2
- **Source**: prd.md US-001-AC6、US-003-AC1/AC3
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/status`（经 `computeStatus` 直调 + handler 双形态）
- **前置数据**: IT-001 fixture；另备无归档变体（删除 archive/ 目录）
- **测试步骤 (Steps)** — API 形态:
  1. `computeStatus({cwd, sessionId:"S1", taskId:""})`（任务分支）
  2. 断言: `!("archive" in payload)` 且 `payload.archiveTotal === 2`
  3. 加写第二个 session 指针使解析回落 no-task 分支，再调 `computeStatus`
  4. 断言: 同样 `!("archive" in payload)` 且 `archiveTotal === 2`
  5. 对无归档变体调用
  6. 断言: `archiveTotal === 0`
- **数据还原 (Restore)**: tmpdir rmSync
- **Expected Result**: 字段移除 + 计数新增覆盖两分支与空态
- **Pass Criteria**: 步骤 2/4/6 全部成立（键不存在断言防契约回归）

### IT-004: /api/archive 非法 cwd 400

- **Scenario**: S-I3
- **Source**: prd.md §5.2 cwd 赋值逻辑
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/archive`
- **前置数据**: 无 fixture（校验先于扫描）
- **测试步骤 (Steps)** — API 形态（负面）:
  1. 调用 `?cwd=relative/path`
  2. 断言: HTTP `400`，响应体 `$.error === "cwd must be an absolute path"`
  3. 调用（缺 cwd 参数）
  4. 断言: 同上 400
- **数据还原 (Restore)**: 无需清理（无副作用）
- **Expected Result**: 与 /api/status 同构拒绝，无文件系统访问
- **Pass Criteria**: 两次 400 + 精确文案

### IT-005: 归档任务选中端到端（行为保持）

- **Scenario**: S-I4
- **Source**: prd.md US-004-AC2
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/status?cwd=&sessionId=S1&taskId=done-task`
- **前置数据**: IT-001 fixture
- **测试步骤 (Steps)** — API 形态:
  1. 经 handler 调用 status，带 `taskId=done-task`（归档 id）
  2. 断言: HTTP `200`
  3. 断言: `$.task.id === "done-task"`、`$.task.status === "completed"`、`$.task.source === "manual-archive"`
  4. 断言: `Array.isArray($.phases)`（冻结 completed 态正常渲染）
  5. 断言: payload 依旧无 `archive` 键、有 `archiveTotal`（选中归档不要求清单下发）
- **数据还原 (Restore)**: tmpdir rmSync
- **Expected Result**: 归档选中链路与新 payload 契约正交
- **Pass Criteria**: 步骤 2-5 全部成立

### IT-006: limit 钳制回显端到端

- **Scenario**: S-I1
- **Source**: prd.md §5.2 limit/offset 赋值逻辑（UT-009 的 HTTP 侧镜像）
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /trellis-card/api/archive?cwd=&limit=`
- **前置数据**: IT-001 fixture（2 条即可）
- **测试步骤 (Steps)** — API 形态:
  1. 调用 `?cwd=<cwd>&limit=500`
  2. 断言: HTTP `200` 且 `$.limit === 100`（上界钳制）、条目数 ≤ total
  3. 调用 `?cwd=<cwd>&limit=abc`
  4. 断言: `$.limit === 10`（非数字回默认）
- **数据还原 (Restore)**: tmpdir rmSync
- **Expected Result**: 钳制值在响应中如实回显（不静默）
- **Pass Criteria**: 步骤 2/4 成立

### IT-007: 浏览器半侧状态机人工首验 + 机械门禁

- **Scenario**: S-I5
- **Source**: prd.md US-001-AC1/AC2/AC4/AC5、US-002-AC1/2/3/4、US-004-AC1/AC3
- **Type**: E2E
- **自动化方式**: Manual（仓库无浏览器自动化 harness；spec「卡片视觉令牌」场景既有约定为浏览器半侧人工验收覆盖）
- **环境**: local（DSH Web GUI，运行中的 dsh + 本插件 dev 构建）
- **涉及页面/控件**: trellis workflow tab → 任务下拉 `.tc-titleselect`
- **测试步骤 (Steps)** — 人工清单（本仓库 .trellis/tasks/archive/ 即真实 fixture，含 >10 条归档）:
  1. 打开 trellis workflow tab，展开任务下拉
  2. 断言: 默认无归档分组；底部见「加载归档…」；DevTools network 中 5s 轮询响应体无 `archive` 键、有 `archiveTotal`
  3. 选中「加载归档…」
  4. 断言: 下拉短暂「加载中…」后出现「归档 · yyyy-mm」分组（≤10 条）+「再加载 10 条（已加载 10/N）」；当前任务显示值未变
  5. 选中「再加载 10 条」
  6. 断言: 分组按月扩入、已加载计数增长；连续快速选择不产生并发请求（network 单条）
  7. 加载至全部
  8. 断言: 翻页项消失，出现禁用行「已加载全部 M 条」
  9. 选中任一归档任务
  10. 断言: 面板切只读历史姿态（既有 manual-archive 行为），刷新页面后下拉显示 `<id> · 归档` 而非「已不在清单」
  11. DevTools 断网（offline）后选「再加载 10 条」
  12. 断言: 已加载分组保留、入口变「加载失败，点击重试」；恢复网络重试成功
- **机械门禁（同场景执行）**:
  ```bash
  grep -nE '#[0-9a-fA-F]{3,8}|rgba?\(' src-client/panel.jsx src-client/pill.jsx   # 必须空输出
  npm run build:client && ls -la lib/client.js   # bundle mtime 新于全部 src-client/*.js(x)
  ```
- **Expected Result**: 状态机全形态与契约一致；机械门禁全过
- **Pass Criteria**: 12 步人工断言 + 2 项机械门禁全部成立

## Negative Cases

（IT-004 / IT-006 / IT-007 步骤 11-12 已覆盖负面与降级；无额外独立负面用例。）
