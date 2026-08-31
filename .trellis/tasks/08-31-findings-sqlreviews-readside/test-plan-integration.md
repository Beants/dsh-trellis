# 集成测试方案 (Integration Test Plan) — 读侧接入 findings 与 sqlReviews 投影

> Generated from: prd.md（R1-R5/AC1-AC4/AC7）、design.md（数据流与契约）、implement.md（步骤 5-8）
> Date: 2026-08-31
> Scope: 真实文件树 + 真实路由处理器（node:test `test/api/*.test.mjs`，进程内调用 handler——本仓 api 级集成惯例）+ 一项 DSH GUI 人工冒烟

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 新投影端到端可见 | 任务产出 report.json/findings + lifecycle sql-review → /api/status payload 携带三新面 | IT-001 |
| S-I2 | legacy 任务零回归 | 无 report.json 的既有任务 → payload 与面板与改动前等价 | IT-002 |
| S-I3 | 畸形输入优雅降级 | report.json 损坏/半缺 → 请求成功、新键缺省 | IT-003 |
| S-I4 | 面板视觉冒烟 | DSH Web GUI 中 findings 卡/SQL 行/摘要行真实渲染 | IT-004（Manual） |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| GET | `{BASE_URL}/api/status?session=<id>` | 无鉴权（本地插件路由） | 入站 | 状态聚合（testData 就在其 payload） |

> 测试通道：本仓 api 级用 node:test 进程内直接调用 status 路由 handler（先例 `test/api/status-route.test.mjs`、`test/api/status-test-data.test.mjs`），非起真实 HTTP 监听；`{BASE_URL}` 仅在 DSH GUI 冒烟（IT-004）时为 `http://127.0.0.1:<dsh-port>`。

**数据表 / Tables**：无 DB——数据面为临时目录文件树（report.json / lifecycle-events.jsonl / task.json）。

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local（node --test，进程内） |
| BASE_URL | IT-001~003 不适用；IT-004 为本机 DSH Web GUI 地址 |
| 数据库 | 无 |
| 登录账号来源 | 不适用 |
| Seed 数据归属 | 每用例 `fs.mkdtempSync` 自造 + 随目录回收，无需清理 |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-1+AC-2+AC-3: payload 三新面 | IT-001 | API | API-Script |
| AC-4: legacy 零回归 | IT-002 | API | API-Script |
| R1 容错 | IT-003 | API | API-Script |
| AC-7: 面板真实渲染 | IT-004 | E2E | Manual（见用例内理由） |

## Test Cases

### IT-001: 新投影端到端 —— payload 携带 findings/sqlReviews/actor

- **Scenario**: S-I1
- **Source**: prd.md R1/R2/R3 / AC-1 AC-2 AC-3
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /api/status`
- **前置数据**（自造，mkdtemp 任务树，非 SQL）:
  - `task.json`：`{"id":"0831-demo","status":"in_progress"}`（按 handler 期望的最小形态）
  - `report.json`：
    ```json
    {"findings":{"total":3,"bySeverity":{"P0":{"total":1,"fixed":0,"wont_fix":0,"open":1},"P1":{"total":1,"fixed":1,"wont_fix":0,"open":0},"P2":{"total":1,"fixed":0,"wont_fix":1,"open":0}},"openP0P1":1,"p0p1FixRate":0.5},
     "lifecycle":{"sqlReviews":{"total":2,"byMode":{"ai":1,"human":1},"actors":["maxu8"]}}}
    ```
  - `lifecycle-events.jsonl` 两行：
    ```json
    {"kind":"sql-review","ts":"2026-08-31T10:00:00+08:00","mode":"human","actor":"maxu8","summary":"SQL sign-off"}
    {"kind":"sql-review","ts":"2026-08-31T09:00:00+08:00","mode":"ai","summary":"AI 审核"}
    ```
- **测试步骤 (Steps)**:
  1. 以临时树为 cwd 上下文调用 status 路由 handler（同 `test/api/status-test-data.test.mjs` 的既有调用形态，字面参数 sessionId="s-it1"）
  2. 断言: 响应 `$.testData.findings` deepStrictEqual fixture 的 findings 对象（`p0p1FixRate == 0.5`）
  3. 断言: `$.testData.sqlReviews` = `{"total":2,"byMode":{"ai":1,"human":1},"actors":["maxu8"]}`
  4. 断言: timeline/activity 数据中存在 `kind=="sql-review"` 且 `payload.actor=="maxu8"` 的事件行（按 handler 实际输出路径 `$.timeline` 或等价键断言，以现有 api 测试的字段名为准）
- **数据还原 (Restore)**: 无需清理 —— mkdtemp 目录由测试框架回收
- **Expected Result**: 三新面全部在场且字面一致
- **Pass Criteria**: 全部断言为真

### IT-002: legacy 任务零回归

- **Scenario**: S-I2
- **Source**: prd.md AC-4
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /api/status`
- **前置数据**: 任务树仅 `task.json` + `attribution.json`（无 report.json）——与存量回归用例的 legacy 形态一致
- **测试步骤 (Steps)**:
  1. 调用 status 路由 handler（sessionId="s-it2"）
  2. 断言: `$.testData` 存在且键集合 = `["attribution"]`（`Object.keys` 深比对，findings/sqlReviews 不在场）
  3. 断言: `$.phase`、`$.chain` 等既有顶层键与改动前基线一致（沿用存量快照断言方式）
- **数据还原 (Restore)**: 无需清理（mkdtemp 回收）
- **Expected Result**: legacy 形态逐字节等价
- **Pass Criteria**: 全部断言为真

### IT-003: 畸形 report.json 优雅降级

- **Scenario**: S-I3
- **Source**: prd.md R1 容错（负向）
- **Type**: API
- **自动化方式**: API-Script
- **环境**: local
- **涉及接口**: `GET /api/status`
- **前置数据**: report.json 内容 `"{broken"`；同树放合法 attribution.json
- **测试步骤 (Steps)**:
  1. 调用 status 路由 handler（sessionId="s-it3"）
  2. 断言: 请求不抛错（handler 正常返回）
  3. 断言: `$.testData` 仅含 `attribution` 键（或整体缺省，与 testStats 畸形降级先例一致——以先例行为为字面基准）
- **数据还原 (Restore)**: 无需清理
- **Expected Result**: 优雅拒绝/缺省，无 500
- **Pass Criteria**: 全部断言为真

### IT-004: DSH Web GUI 面板视觉冒烟（findings 卡 + SQL 行 + 摘要行）

- **Scenario**: S-I4
- **Source**: prd.md R4/R5 / AC-7
- **Type**: E2E
- **自动化方式**: Manual —— 理由：DSH Web 面板渲染依赖宿主 GUI 注入（`window.__DSH_BOOT__` 运行时与 dsh web 托管），本仓无浏览器自动化绑定与可控页面路由；组件逻辑已由 UT-011/UT-012 纯函数覆盖，bundle 产出由构建断言覆盖，故仅剩人工视觉冒烟。
- **环境**: local DSH Web GUI（本机 `http://127.0.0.1:3080`，工作目录指向含 IT-001 fixture 的任务树）
- **测试步骤 (Steps)**:
  1. 在 DSH Web GUI 打开 Trellis 面板，选定含 IT-001 fixture 的任务
  2. 断言: 出现「findings」卡——P0 行 `open 1`、P1 行 `fixed 1`、P2 行 `wont_fix 1`、修复率徽标 `50%`
  3. 断言: SQL 审核行显示 `ai 1 / human 1` 与 actor `maxu8`
  4. 断言: 任务卡出现 findings 摘要行（`3 findings（P0/P1 未闭环 1）` 口径文案）
  5. 切到无 findings 的 legacy 任务
  6. 断言: 上述三面全部不渲染（无空壳）
- **Expected Result**: 三面按数据在场/缺省
- **Pass Criteria**: 人工核对全部成立（结果记入交付报告）

<!-- scenario-coverage
api: total=3 covered=3
e2e: total=1 covered=1
-->
