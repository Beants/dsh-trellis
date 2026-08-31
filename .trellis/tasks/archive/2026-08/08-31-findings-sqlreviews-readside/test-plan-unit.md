# 单元测试方案 (Unit Test Plan) — 读侧接入 findings 与 sqlReviews 投影

> Generated from: prd.md（R1-R7/AC1-AC8）、design.md（数据契约与改动点表）、implement.md（步骤 1-4）
> Date: 2026-08-31
> Scope: 纯逻辑、普通单测、无容器 / DB / HTTP（node:test，`test/unit/*.test.mjs`）

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | findings/sqlReviews 装载容错 | loadTestData 对新键的非空挂载与缺失/畸形省略，legacy 零变化 | UT-001, UT-002, UT-003, UT-004 |
| S-U2 | 时间线归责字段提升 | lifecycle 解析把 sql-review 事件顶层 actor 提进 payload | UT-005, UT-006 |
| S-U3 | attention 联动探针 | openP0P1>0 与覆盖率 unknown 两探针的正反路径 | UT-007, UT-008, UT-009, UT-010 |
| S-U4 | 展示纯逻辑 | 修复率徽标文案与任务卡摘要行的格式化函数 | UT-011, UT-012 |

## 涉及范围 (Affected Surface)

- **被测方法**: `loadTestData`（lib/status-route.js:155）— report.json 新键装载；`parseLifecycleEvents`（lib/status-source.js:272）— actor 提升；`synthesizeAttention`（lib/status-source.js:1716）— 两新探针；panel 抽出的纯格式化函数（fix-rate 徽标文案、findings 摘要行）。
- **Mock 依赖**: 无需 mock —— 输入为临时目录内字面 fixture 文件（`fs` 真实读写临时目录，属单测惯例：现有 `status-source-fs.test.mjs` 同款）。
- **不涉及**: 容器 / 真实 DB / HTTP 调用 / 真实 .trellis 目录（fixture 全部建在 os.tmpdir）。

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-1: findings 投影逐字段一致 | UT-001 |
| AC-2: sqlReviews 投影挂载 | UT-002 |
| AC-4: legacy 任务装载零变化 | UT-003, UT-004 |
| AC-3: actor 字段进 payload | UT-005, UT-006 |
| AC-5: 探针正反路径 | UT-007 ~ UT-010 |
| R4: 修复率 unknown 不伪装 / 摘要行 | UT-011, UT-012 |

## Test Cases

### UT-001: loadTestData 读取 report.findings 并逐字段一致

- **Scenario**: S-U1
- **Source**: prd.md R1 / AC-1
- **Type**: UNIT
- **自动化方式**: node:test（单测框架，由项目声明）
- **被测方法**: `loadTestData`
- **测试类建议**: `test/unit/status-test-data.test.mjs`（扩展既有文件）
- **Precondition**: 临时任务目录含 report.json：`{"findings": {"total":3,"bySeverity":{"P0":{"total":1,"fixed":0,"wont_fix":0,"open":1},"P1":{"total":1,"fixed":1,"wont_fix":0,"open":0},"P2":{"total":1,"fixed":0,"wont_fix":1,"open":0}},"openP0P1":1,"p0p1FixRate":0.5}}`
- **测试步骤 (Steps)**:
  1. 构造输入: 在 `fs.mkdtempSync` 目录写入上述 report.json（字面 JSON，`JSON.stringify` 全文写入）
  2. 调用 `loadTestData(dir)`
  3. 断言: 返回值 `.findings` 与 fixture 对象 `assert.deepStrictEqual` 逐字段相等（含 `p0p1FixRate === 0.5`、`openP0P1 === 1`）
- **Expected Result**: `.findings` 深度相等
- **Pass Criteria**: 全部断言为真

### UT-002: loadTestData 读取 report.lifecycle.sqlReviews

- **Scenario**: S-U1
- **Source**: prd.md R2 / AC-2
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `loadTestData`
- **测试类建议**: `test/unit/status-test-data.test.mjs`
- **Precondition**: report.json：`{"lifecycle": {"sqlReviews": {"total":2,"byMode":{"ai":1,"human":1},"actors":["maxu8"]}}}`
- **测试步骤 (Steps)**:
  1. 写入上述 report.json
  2. 调用 `loadTestData(dir)`
  3. 断言: `.sqlReviews` deepStrictEqual `{"total":2,"byMode":{"ai":1,"human":1},"actors":["maxu8"]}`
  4. 构造变体: `{"lifecycle":{"sqlReviews":{"total":1,"byMode":{"ai":1}}}}`（无 actors 键）
  5. 断言: `.sqlReviews` 挂载且无 `actors` 键（不伪造空数组）
- **Expected Result**: 两变体均按字面挂载
- **Pass Criteria**: 全部断言为真

### UT-003: 无 report.json / 无新键 → testData 不含新键

- **Scenario**: S-U1
- **Source**: prd.md R1/R2 容错 / AC-4
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `loadTestData`
- **测试类建议**: `test/unit/status-test-data.test.mjs`
- **Precondition**: 目录仅含 `attribution.json`（`{}`）；再构造仅含 `{"testStats":{"totalCases":5}}` 的 report.json 两变体
- **测试步骤 (Steps)**:
  1. 变体 A（无 report.json）：调用 `loadTestData(dir)`
  2. 断言: 返回值无 `findings`/`sqlReviews` 键
  3. 变体 B（report.json 仅 testStats）：调用 `loadTestData(dir)`
  4. 断言: `.testStats` 在、`findings`/`sqlReviews` 键不存在（`=== undefined`）
- **Expected Result**: legacy 形态零变化
- **Pass Criteria**: 全部断言为真

### UT-004: report.json 畸形 JSON → 不抛错且新键缺省

- **Scenario**: S-U1
- **Source**: prd.md R1 容错（"缺失/畸形省略键不抛错"）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `loadTestData`
- **测试类建议**: `test/unit/status-test-data.test.mjs`
- **Precondition**: report.json 内容为字面 `"{broken json"`；同目录放 attribution.json 保证返回非 null
- **测试步骤 (Steps)**:
  1. 写入畸形 report.json
  2. 调用 `loadTestData(dir)`
  3. 断言: 不抛异常；返回对象仅含 `attribution` 键
- **Expected Result**: 容错省略
- **Pass Criteria**: 全部断言为真

### UT-005: sql-review 事件顶层 actor 提升进 payload

- **Scenario**: S-U2
- **Source**: prd.md R3 / AC-3
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `parseLifecycleEvents`
- **测试类建议**: `test/unit/status-source.test.mjs`（扩展既有文件）
- **Precondition**: 输入字面 jsonl 两行：`{"kind":"sql-review","ts":"2026-08-31T10:00:00+08:00","mode":"human","actor":"maxu8","summary":"SQL sign-off"}` 与 `{"kind":"sql-review","ts":"2026-08-31T09:00:00+08:00","mode":"ai","summary":"AI 审核"}`
- **测试步骤 (Steps)**:
  1. 调用 `parseLifecycleEvents(上述两行文本)`
  2. 断言: `result[0].payload.actor === "maxu8"` 且 `result[0].payload.mode === "human"`
  3. 断言: `result[1].payload.mode === "ai"` 且 `result[1].payload.actor === undefined`（源事件无 actor 不伪造）
- **Expected Result**: actor 随白名单提升
- **Pass Criteria**: 全部断言为真

### UT-006: human-gate 事件带 actor 时同样提升（通用归责字段）

- **Scenario**: S-U2
- **Source**: design.md「actor 是 human-gate / sql-review 两类事件的通用归责字段」
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `parseLifecycleEvents`
- **测试类建议**: `test/unit/status-source.test.mjs`
- **Precondition**: 输入一行 `{"kind":"human-gate","ts":"2026-08-31T11:00:00+08:00","anchor":"activation-approval","actor":"xu","verdict":"approved"}`
- **测试步骤 (Steps)**:
  1. 调用 `parseLifecycleEvents(文本)`
  2. 断言: `payload.actor === "xu"`、`payload.anchor === "activation-approval"`、`payload.verdict === "approved"` 三键共存
- **Expected Result**: 既有键不受 actor 追加影响
- **Pass Criteria**: 全部断言为真

### UT-007: openP0P1 > 0 → attention 出现 WARN 项

- **Scenario**: S-U3
- **Source**: prd.md R6 / AC-5（正向）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `synthesizeAttention`（新增 findings 入参）
- **测试类建议**: `test/unit/status-source.test.mjs`
- **Precondition**: `findings = {"openP0P1":1, ...}`；其余输入为空基线（空 gateEvents/lifecycleEvents、phase=null 等既有用例的 neutral 基线）
- **测试步骤 (Steps)**:
  1. 调用 `synthesizeAttention({taskMeta:{dir:"/t"}, baseline:null, gateEvents:[], lifecycleEvents:[], phase:null, chain:null, findings})`
  2. 断言: items 含一项 `kind === "findings-open-p0p1"` 且 `severity === "warn"`
  3. 断言: 该项 title 含 `"1"`
- **Expected Result**: WARN 项在场
- **Pass Criteria**: 全部断言为真

### UT-008: openP0P1 = 0 / findings 缺失 → 无该探针项

- **Scenario**: S-U3
- **Source**: prd.md R6 / AC-5（反向）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `synthesizeAttention`
- **测试类建议**: `test/unit/status-source.test.mjs`
- **Precondition**: 变体 A `findings = {"openP0P1":0}`；变体 B `findings = null`
- **测试步骤 (Steps)**:
  1. 变体 A 调用 synthesizeAttention
  2. 断言: items 中无 `kind === "findings-open-p0p1"`
  3. 变体 B 重复
  4. 断言: 同上无该项（缺参不炸）
- **Expected Result**: 零误报
- **Pass Criteria**: 全部断言为真

### UT-009: 覆盖率无记录 → coverage-unknown WARN

- **Scenario**: S-U3
- **Source**: prd.md R6 / AC-5（正向）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `synthesizeAttention`
- **测试类建议**: `test/unit/status-source.test.mjs`
- **Precondition**: gateEvents 为若干 check 阶段 gate 事件（无 `metrics.coverage.branches`）；chain 按现有用例形态传入含 metrics 归一化的对象（无 coverage 键）
- **测试步骤 (Steps)**:
  1. 调用 synthesizeAttention（findings=null）
  2. 断言: items 含 `kind === "coverage-unknown"` 且 `severity === "warn"`
- **Expected Result**: WARN 在场
- **Pass Criteria**: 断言为真

### UT-010: 覆盖率有 pass 记录 → 无 coverage-unknown 项

- **Scenario**: S-U3
- **Source**: prd.md R6 / AC-5（反向）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `synthesizeAttention`
- **测试类建议**: `test/unit/status-source.test.mjs`
- **Precondition**: 同 UT-009 但 chain/gate 输入含 `coverage.branches = 91`
- **测试步骤 (Steps)**:
  1. 调用 synthesizeAttention
  2. 断言: items 无 `kind === "coverage-unknown"`
- **Expected Result**: 已采集不告警
- **Pass Criteria**: 断言为真

### UT-011: 修复率文案 —— null 显示 unknown 不伪装

- **Scenario**: S-U4
- **Source**: prd.md R4 / D3
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: panel 抽出的纯函数（如 `formatFixRate`，从 panel.jsx 导出或经 lib 层纯函数）
- **测试类建议**: `test/unit/panel-findings-format.test.mjs`（新文件）
- **Precondition**: 三输入：`0.5`、`null`、`1`
- **测试步骤 (Steps)**:
  1. 调用格式化函数于 `0.5`
  2. 断言: 返回 `"50%"`（百分号整数口径）
  3. 输入 `null`
  4. 断言: 返回 `"unknown"`（非 `"0%"`）
  5. 输入 `1`
  6. 断言: 返回 `"100%"`
- **Expected Result**: null 不伪装
- **Pass Criteria**: 全部断言为真

### UT-012: 任务卡 findings 摘要行文案

- **Scenario**: S-U4
- **Source**: prd.md R4（任务卡摘要行，🧪 同款样式）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: 摘要行格式化纯函数（如 `findingsSummaryLine(findings)`）
- **测试类建议**: `test/unit/panel-findings-format.test.mjs`
- **Precondition**: `findings = {"total":3,"openP0P1":1,"p0p1FixRate":0.5}`
- **测试步骤 (Steps)**:
  1. 调用格式化函数
  2. 断言: 返回含 `"3"`、`"1"` 与 P0/P1 语义文案（如 `"🔎 3 findings（P0/P1 未闭环 1）"` 的确切模板，以实现定稿字面为准）
  3. 输入 `null`
  4. 断言: 返回 `null`（调用侧据此不渲染行）
- **Expected Result**: 摘要行可判空
- **Pass Criteria**: 全部断言为真

<!-- scenario-coverage
unit: total=4 covered=4
-->
