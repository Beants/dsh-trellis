# 读侧接入 findings 与 sqlReviews 投影 Requirements Specification

## 1. Overview (概述)

把 marketplace 6bad6b3（质量指标机器承接，commit 2026-08-31 11:00:51 +0800）写侧落地的两块数据投影接入 DSH 插件读侧：`report.json` 的 `findings` 视图与 `lifecycle.sqlReviews` 聚合，经 `/api/status` payload 流到 Web 面板（findings 卡、SQL 双证据行、任务卡摘要行），并补 attention 联动探针。纯插件域（`lib/` + `src-client/` + `test/` + 一份 spec 回写），模板域与 Python 零改动。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: findings 投影装载与卡片展示
**As a** 任务负责人（SE/开发）, **I want to** 在 DSH 面板看到本任务 P0/P1 findings 未闭环数与修复率, **So that** 不用跑脚本就能确认评审问题修复率（公司指标 3/5）达标、交付不被 findings 门禁阻断

**Acceptance Criteria:**
- [x] **Given** 任务目录 `report.json` 含 findings 投影 `{total, bySeverity:{P0:{total:1,fixed:0,wont_fix:0,open:1},P1:{total:1,fixed:1,wont_fix:0,open:0},P2:{total:1,fixed:0,wont_fix:1,open:0}},openP0P1:1,p0p1FixRate:0.5}`, **When** 调用 `loadTestData(taskDir)`, **Then** 返回 `.findings` 与该对象 `deepStrictEqual` 逐字段一致（AC-1）
- [x] **Given** payload 含上述 `.testData.findings`, **When** 面板渲染当前任务, **Then** findings 卡显示 bySeverity 三行（P0 open 1 / P1 fixed 1 / P2 wont_fix 1）、openP0P1 徽标 `1`、修复率徽标 `50%`（AC-1/R4）
- [x] **If** `p0p1FixRate` 为 `null`（P0+P1 分母 ≤0）, **Then** 修复率徽标显示 `unknown`，不得显示 `0%`（AC-1/D3）
- [x] **Given** report.json 缺失、或无 `findings` 键、或 JSON 畸形, **When** 调用 `loadTestData(taskDir)`, **Then** 不抛错且返回值无 `findings` 键（AC-4）
- [x] **Given** 任务无 findings 数据, **When** 面板渲染, **Then** findings 卡与摘要行整体不渲染（no empty shells，AC-4）

### US-002: SQL 审核双证据行
**As a** 任务负责人, **I want to** 在面板看到 SQL 审核 AI/人工双证据计数与 sign-off 人, **So that** 一眼确认 SQL 审核覆盖率（指标 7）的 ai+human 双证据齐备、归责到人

**Acceptance Criteria:**
- [x] **Given** report.json `lifecycle.sqlReviews = {total:2,byMode:{ai:1,human:1},actors:["maxu8"]}`, **When** 调用 `loadTestData(taskDir)`, **Then** `.sqlReviews` 深度相等挂载（AC-2）
- [x] **Given** payload 含 `.testData.sqlReviews`, **When** 面板渲染, **Then** SQL 审核行显示 `ai 1 / human 1` 与 actor `maxu8`（AC-2/R5）
- [x] **If** `byMode.human` 缺席或为 0, **Then** SQL 行呈现提示态（双证据未齐），不伪装为已覆盖（AC-2/D3）
- [x] **If** report_store 未写 `actors` 键（无带 actor 的 sign-off）, **Then** `.sqlReviews` 挂载且无 `actors` 键，面板不伪造空名单（AC-2）

### US-003: 时间线归责字段（actor）提升
**As a** 流程审计者, **I want to** sql-review / human-gate 生命周期事件的时间线行携带 actor, **So that** 归责审计链（指标 1）在面板可查

**Acceptance Criteria:**
- [x] **Given** lifecycle-events.jsonl 行 `{"kind":"sql-review","mode":"human","actor":"maxu8",...}`, **When** `parseLifecycleEvents` 解析, **Then** `payload.actor === "maxu8"` 且 `payload.mode === "human"` 共存（AC-3）
- [x] **Given** human-gate 事件带 `actor:"xu"` 与 `anchor:"activation-approval"`, **When** 解析, **Then** 三键共存于 payload，既有键不受影响（AC-3）
- [x] **If** 源事件无 actor, **Then** payload 无 `actor` 键（不伪造空串）（AC-3）

### US-004: attention 联动探针
**As a** 任务负责人, **I want to** P0/P1 未闭环或覆盖率未知时面板 attention 区出现 WARN, **So that** 在交付检查前主动清障而不是被 delivery 门禁 exit 2 打断

**Acceptance Criteria:**
- [x] **Given** `findings.openP0P1 > 0`, **When** `synthesizeAttention` 计算, **Then** items 含 `kind:"findings-open-p0p1"` 且 `severity:"warn"`（AC-5）
- [x] **Given** `findings.openP0P1 === 0` 或 findings 缺失, **Then** 无该探针项（AC-5）
- [x] **Given** gate 事件/chain 无 `coverage.branches` 记录, **When** 计算, **Then** items 含 `kind:"coverage-unknown"` 且 `severity:"warn"`（AC-5）
- [x] **Given** 覆盖率有记录（如 `branches = 91`）, **Then** 无 `coverage-unknown` 项（AC-5）

### US-005: 契约回写与构建（工程化收口）
**As a** 后续维护者（AI 或人）, **I want to** status 数据契约 spec 与构建产物随代码同步更新, **So that** 消费方字段假设不再漂移（该契约 2026-08-25 因字段假设事故而生）

**Acceptance Criteria:**
- [x] **When** 代码合入, **Then** `.trellis/spec/dsh-plugin/status-data-contract.md` 补记 `testData.findings`/`testData.sqlReviews`/lifecycle payload `actor` 三组字段契约（AC-6 前置）
- [x] **When** `npm test` 运行, **Then** 全绿（存量 303 + 新增 ≥6）（AC-6）
- [x] **When** `npm run build:client` 运行, **Then** bundle 重建且含新面标识（AC-7）
- [x] **If** 交付检查运行, **Then** `.trellis/workflows|contracts|agents|workflow.md` 与 `*.py` 零改动（spec/dsh-plugin 例外）（AC-8）

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: `loadTestData` 新增两个 JSON 键读取，`/api/status` 单请求增量 < 1ms @ report.json ≤ 64KB（既有 testStats 同款开销量级；不新增文件读盘次数——同一 report.json 解析复用）。
- **Reliability**: report.json 缺失/畸形 JSON/键类型不符 → 键缺省不抛错（try/catch 家族惯例，`status-route.js:155-180`）；面板按缺键整体隐藏，无半渲染态。
- **Security**: 无新增端点；文件读取仍限任务目录且经既有 `SAFE_TASK_ID` 守卫（`status-source.js:307`）；不引入新外部输入解析面。
- **Observability**: attention 探针即观测面（US-004 两 kind）；不新增日志通道——面板状态行是本插件既定观测媒介。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 禁止触模板域：`.trellis/workflows/`、`.trellis/contracts/`、`.trellis/agents/`、`.trellis/workflow.md` 及任何 `*.py` 零改动（唯一例外：US-005 的 `.trellis/spec/dsh-plugin/status-data-contract.md`，git 跟踪的自有 spec）
- ❌ 禁止直读 `findings.jsonl` 复刻 `summarize()`（Python/JS 双实现口径漂移——`status-source.js:255` 注释明言的 producer/consumer 契约风险）
- ❌ 禁止 unknown 伪装：`p0p1FixRate=null`/覆盖率无记录/actors 缺席一律显示 unknown/缺省，不得显示 0%/空名单
- ❌ 禁止空壳渲染：数据缺键时卡片/行整体不渲染（`panel.jsx:1446` 注释惯例）
- ✅ 数据源 = report.json 投影（6bad6b3 点名读侧契约；新鲜度取舍同 testStats：record-check/finish 时幂等全量重建）
- ✅ 测试走 node:test 既有目录（`test/unit/`、`test/api/`），fixture 用 `fs.mkdtempSync` 自造
- ✅ bundle 经 `scripts/build-client.mjs` 重建（client-bundle-contract.md）
- ✅ 面板版式对齐测试统计卡先例（`panel.jsx` 符号 `TestStatsCard`（:1484 定义，:2721 使用）与 `TestSummaryLine`（:1465 定义，:2638 使用））

## 5. Data Model (数据模型摘要)

本次无新建表或表结构变更（纯读侧消费既有 JSON 投影；数据落点实体如下）。

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| report.json `findings` 视图 | total; bySeverity{total,fixed,wont_fix,open}; openP0P1; p0p1FixRate | producer `findings_log.summarize()`（findings_log.py:231-262）；`p0p1FixRate = round(fixed/(total−wont_fix), 4)`，分母 ≤0 → `null`；写入点 report_store.py:621-623 |
| report.json `lifecycle.sqlReviews` | total; byMode{ai,human}; actors? | producer `report_store.py:453-480`；仅有 sql-review 事件才写；`actors` 仅非空才挂 |
| lifecycle payload（时间线行） | kind; ts; summary; payload{mode,actor,verdict,anchor,...} | 消费方 `parseLifecycleEvents`（status-source.js:272-300）白名单提升 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| testData.findings | report.json findings 投影（producer: report_store.py:621 ← findings_log.summarize） | object（结构见 §5 表 1） | 判断评审/单测问题 P0/P1 是否闭环、修复率是否够交付线（指标 3/5） | DSH 面板当前任务 findings 卡 + 任务卡摘要行 | 可缺（无账本任务）；只读 |
| testData.sqlReviews | report.json lifecycle.sqlReviews 聚合（producer: report_store.py:453-480） | object{total:int, byMode:object, actors?:string[]} | 确认 SQL 变更任务 ai+human 双证据齐备、sign-off 归责到人（指标 7） | DSH 面板 SQL 审核行 | actors 可缺；只读 |
| payload.actor（lifecycle 时间线行） | lifecycle-events.jsonl 顶层 `actor` 字段（lifecycle_log.py --actor 归责，指标 1） | string | 时间线行上看该事件由谁拍板（human-gate sign-off / sql-review 人工审） | 面板 activity/timeline 事件行 detail | 可缺（源事件未带则无键）；只读 |
| 修复率徽标文案 | `formatFixRate(p0p1FixRate)` 计算格式化 | string（`"50%"`/`"100%"`/`"unknown"`） | 一眼区分「有数据算出的 0%」与「无数据 unknown」 | findings 卡 | `null → "unknown"` 硬规则（D3） |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

出站接口 `GET /api/status`（本插件 webserver 路由）新增三个 payload 字段：

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| testData.findings | GET /api/status | 出站 | 直接映射：`report.findings`（非空对象才挂键） | report.json 存在且有 findings 投影 | 新增，挂载模式复用 loadTestData testStats 分支（status-route.js:155-180） |
| testData.sqlReviews | GET /api/status | 出站 | 直接映射：`report.lifecycle.sqlReviews`（非空对象才挂键） | report.json 存在且有该聚合 | 同上 |
| timeline 行 payload.actor | GET /api/status | 出站 | 白名单提升：`PAYLOAD_HOIST_FIELDS` 追加 `"actor"`（源事件顶层有才进） | lifecycle-events.jsonl 事件顶层含 actor | 修改点 status-source.js:257-270（mode 先例 :259） |

## 6. Open Questions (开放问题)

无。（全部决策已收敛：D1 数据源走投影、D2 挂 testData 家族、D3 unknown 不伪装、探针范围含 coverage——用户 2026-08-31 拍板「建任务 + 含 P1 探针」。遗留的前瞻项 chore/checklist-hardening 分支属下一版 marketplace 跟进，不阻塞本任务。）
