# 单元测试方案 (Unit Test Plan) — 测试数据上板

> Generated from: `prd.md`（US-001~006）+ `design.md`
> Date: 2026-08-28
> Scope: JS 纯函数/派生规则单测（node --test，test/unit/）；无容器/DB/HTTP

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | 链计数与来源 | evaluateChain output.counts/provenance 三态 | UT-001, UT-002, UT-003 |
| S-U2 | 活动流行 | metrics 行追加、无 metrics 现状不变 | UT-004, UT-005 |
| S-U3 | 探针规则 | WARN 三态 + test-like 真值表（钉 JS/Python 词表一致） | UT-006, UT-007, UT-008, UT-009 |
| S-U4 | testData 装载 | report/attribution 有/无/损坏 → payload 形状 | UT-010, UT-011, UT-012 |

## 涉及范围 (Affected Surface)

- **被测**: `lib/status-source.js#evaluateChain`（counts/provenance）、`#buildActivity`、`#synthesizeAttention`（探针）、`lib/status-route.js`（testData 装载函数）
- **Mock 依赖**: tmp 任务目录 fixture（既有测试布局）；无容器/DB
- **不涉及**: 真实 HTTP 服务（路由经既有测试模式调用处理函数）

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-US001-1/2/3 | UT-001, UT-002, UT-003 |
| AC-US002 | UT-004, UT-005 |
| AC-US005-1/2/3 | UT-006, UT-007, UT-008 |
| US-005 词表钉住（防 JS/Python 漂移） | UT-009 |
| AC-US-5.2 testData 装载三态 | UT-010, UT-011, UT-012 |

## Test Cases

### UT-001: parsed 事件出 counts + provenance

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-1
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: `status-source.js#evaluateChain`
- **测试类建议**: 既有链评估测试文件追加（fixture 门事件带 `metrics:{total:195,passed:195}` + `metrics_source:"parsed"`）
- **测试步骤 (Steps)**:
  1. 构造 gate 事件 + evidence-plan fixture
  2. 调用 `evaluateChain(...)`
  3. 断言: 对应节点 `output.counts` = `{passed: 195, total: 195}` 且 `output.provenance === "parsed"`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-002: inline 事件 provenance="inline"

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-2
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-001
- **Precondition**: 事件 `metrics_source:"inline"`
- **测试步骤 (Steps)**:
  1. 同 UT-001 流程
  2. 断言: `provenance === "inline"` 且 counts 照出
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-003: 无 metrics 事件不出 counts

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-3/4
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-001
- **Precondition**: 事件无 metrics
- **测试步骤 (Steps)**:
  1. 断言: `output.counts === undefined && output.provenance === undefined`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-004: 活动流 metrics 行追加计数

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: `status-source.js#buildActivity`
- **测试步骤 (Steps)**:
  1. 带 metrics 事件 → 断言: 行文本含 `· 12/14 · inline`
  2. 无 metrics 事件 → 断言: 行文本与现状格式一致（无计数段）
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-005: 活动流既有字段不变

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-004
- **测试步骤 (Steps)**:
  1. 既有活动流测试全数保持绿（不动既有断言）
- **Expected Result**: 全绿
- **Pass Criteria**: 全绿

### UT-006: 探针 WARN 触发（全 unknown/inline）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-005 AC-1
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: `status-source.js#synthesizeAttention`
- **测试步骤 (Steps)**:
  1. fixture：evidence-plan 含 `unit`；最新 pass 事件无 metrics → 断言: attention 含 `kind:"test-count-provenance"` WARN 且文本含 `unit`
  2. 事件改 `metrics_source:"inline"` → 断言: WARN 仍在
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-007: 探针沉默（有 parsed）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-005 AC-2
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-006
- **Precondition**: 事件 `metrics_source:"parsed"`
- **测试步骤 (Steps)**:
  1. 断言: attention 无该 kind 项
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-008: 探针静默（无 plan / 无 test-like）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-005 AC-3
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-006
- **Precondition**: 无 evidence-plan.json / 仅非 test-like id 两分支
- **测试步骤 (Steps)**:
  1. 两分支均断言: 无该 kind 项
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-009: test-like 词表真值表（钉 JS/Python 一致）

- **Scenario**: S-U3
- **Source**: prd.md §6（漂移缓解）
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 探针内部 test-like 判定
- **测试步骤 (Steps)**:
  1. 断言: `unit/api/e2e/integration/pyunit/test/test-api` → true；`lint/typecheck/build` → false
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-010: testData 两源齐装

- **Scenario**: S-U4
- **Source**: prd.md §5.2
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: status-route testData 装载函数
- **测试步骤 (Steps)**:
  1. tmp 任务放合法 report.json + attribution.json
  2. 断言: payload `testData.testStats.totalCases == 509`（字面 fixture）且 `testData.attribution.byGate` 存在
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-011: 单源缺失省键

- **Scenario**: S-U4
- **Source**: prd.md §5.2
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-010
- **测试步骤 (Steps)**:
  1. 仅 report.json → 断言: `testData.testStats` 在、`attribution` 键省略
  2. 仅 attribution.json → 断言: 反之
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-012: 损坏文件容错

- **Scenario**: S-U4
- **Source**: prd.md §5.2
- **Type**: UNIT
- **自动化方式**: node --test
- **被测方法**: 同 UT-010
- **Precondition**: report.json 内容 `"{oops"`
- **测试步骤 (Steps)**:
  1. 断言: 装载不抛错、`testData.testStats` 键省略
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真
