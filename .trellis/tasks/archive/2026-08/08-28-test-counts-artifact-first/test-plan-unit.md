# 单元测试方案 (Unit Test Plan) — 测试计数 artifact-first

> Generated from: `prd.md`（US-001/US-002/US-003 全部 AC）
> Date: 2026-08-28
> Scope: 纯逻辑、普通单测、无容器 / DB / HTTP；被测对象为 marketplace 侧 `workflows/ai-native-harness-dev/scripts/` 纯函数与 `main()` 入口

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | node:test 文本解析（路②） | spec/TAP 汇总块出计数；截断出 None；既有格式零回归 | UT-001, UT-002, UT-003, UT-004 |
| S-U2 | report 产物链路（路①） | plan 解析、SHA 稳定、snapshot 产物优先与回落、JUnit 语义、`--parse-output` 识别 | UT-005, UT-006, UT-007, UT-008, UT-009, UT-010 |
| S-U3 | 自报点名探针 | WARN 触发/不触发/静默三态 | UT-009, UT-010, UT-011 |

## 涉及范围 (Affected Surface)

- **被测函数**: `test_metrics.py#parse_counts`（新增 node detector + XML 分支）、`#read_report`（新）
- **被测函数**: `evidence_plan.py#_parse_required` / `#canonical_plan_payload`
- **被测函数**: `baseline.py#_build_command_metrics` / `#snapshot`
- **被测函数**: `gate_result.py#_resolve_metrics`（经由 `parse_counts`）
- **被测函数**: `delivery_checklist.py`（新探针函数，经由 `check_task`）
- **Mock 依赖**: 无（文件 IO 全落 `tempfile.TemporaryDirectory`）
- **不涉及**: 容器 / 真实 DB / HTTP / 浏览器

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-US001-1: spec 块计数 | UT-001 |
| AC-US001-2: TAP 计数 | UT-002 |
| AC-US001-3: 截断 → None | UT-003 |
| AC-US001-4: 既有格式零回归 | UT-004 |
| AC-US002-1: report 字段解析 + 不入 SHA | UT-005, UT-006 |
| AC-US002-2/3: snapshot 产物优先 + 缺失回落 | UT-007, UT-008 |
| AC-US002-4/5: `--parse-output` 识别 JUnit + 属性语义 | UT-009, UT-010 |
| AC-US003-1/2/3: 探针三态 | UT-009, UT-010, UT-011 |

## Test Cases

### UT-001: node:test spec 汇总块出计数

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `test_metrics.py#parse_counts`
- **测试类建议**: `TestMetricsTest`（marketplace 侧 `tests/test_test_metrics.py` 追加用例）
- **Precondition**: 输入字面值 = `"ℹ tests 14\nℹ suites 2\nℹ pass 12\nℹ fail 2\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 595\n"`
- **测试步骤 (Steps)**:
  1. 调用 `parse_counts(input, "")`
  2. 断言: `== {"total": 14, "passed": 12, "failed": 2, "skipped": 0}`（cancelled 0 计入 total 口径）
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-002: TAP 汇总出计数

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `test_metrics.py#parse_counts`
- **测试类建议**: `TestMetricsTest`
- **Precondition**: 输入 = `"# tests 14\n# pass 12\n# fail 2\n# skipped 0\n"`
- **测试步骤 (Steps)**:
  1. 调用 `parse_counts(input, "")`
  2. 断言: `== {"total": 14, "passed": 12, "failed": 2, "skipped": 0}`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-003: spec 块截断 → None

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `test_metrics.py#parse_counts`
- **测试类建议**: `TestMetricsTest`
- **Precondition**: 输入 = `"ℹ tests 14\nℹ pass 12\n"`（缺 fail 行）
- **测试步骤 (Steps)**:
  1. 调用 `parse_counts(input, "")`
  2. 断言: 返回 `None`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-004: 既有四类格式零回归（无交叉误配）

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-4
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `test_metrics.py#parse_counts`
- **测试类建议**: `TestMetricsTest`
- **Precondition**: 既有测试的全部 fixtures（不动它们）；另备 pytest 样例 `"3 failed, 20 passed, 2 skipped in 0.5s"`
- **测试步骤 (Steps)**:
  1. 跑全量既有 `test_test_metrics.py` 用例，断言全绿
  2. 断言: pytest 样例解析结果与现状一致 `{"total": 25, "passed": 20, "failed": 3, "skipped": 2}`
- **Expected Result**: 全绿且计数一致
- **Pass Criteria**: 断言为真

### UT-005: report 字段解析 + 不参与 plan SHA

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `evidence_plan.py#load_evidence_plan_path` / `#canonical_plan_sha256`
- **测试类建议**: `EvidenceRuntimeTest`（`tests/test_evidence_runtime.py` 追加，镜像既有 coverage SHA 用例 `test_evidence_plan_optional_fields_do_not_change_plan_sha`）
- **Precondition**: tmp 写两份 plan：A 带 `"report": "reports/junit.xml"`，B 不带（其余相同）
- **测试步骤 (Steps)**:
  1. 断言: 两份均解析成功（`RequiredEvidencePlan`，A 的 `commands[0].report == "reports/junit.xml"`）
  2. 断言: `canonical_plan_sha256(A) == canonical_plan_sha256(B)`
  3. 构造 `"report": 123`（非法类型），断言: 抛 `EvidencePlanError`
- **Expected Result**: 三断言为真
- **Pass Criteria**: 断言为真

### UT-006: snapshot 产物优先 + coverage 叠加

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `baseline.py#snapshot`
- **测试类建议**: `EvidenceRuntimeTest`（镜像 `test_snapshot_attaches_metrics_and_declared_coverage`）
- **Precondition**: plan 命令 `{"id": "unit", "command": "cat fixture.out", "report": "reports/junit.xml", "coverage": "coverage/coverage-summary.json"}`；junit 产物 `<testsuites tests="30" failures="1" errors="0" skipped="2"><testsuite .../></testsuites>`；stdout 为不可解析噪声；coverage-summary.json 存在
- **测试步骤 (Steps)**:
  1. 调用 `snapshot(...)`（经 `cmd_snapshot` 走 `--plan` 路径）
  2. 读 `baseline/after.json`（以实际执行 phase 为准）对应命令条目
  3. 断言: `metrics == {"total": 30, "passed": 27, "failed": 1, "skipped": 2, "coverage": {...}}`（计数来自产物、coverage 来自声明产物）
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-007: report 产物缺失 → WARN + stdout 回落

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `baseline.py#_build_command_metrics`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 命令声明 `"report": "reports/missing.xml"`（文件不存在）；stdout = pytest 可解析样例；捕获 stderr
- **测试步骤 (Steps)**:
  1. 调用 `_build_command_metrics(stdout, "", options)`
  2. 断言: 返回 counts 为 stdout 解析结果（非 None）
  3. 断言: stderr 恰含一条 `WARN` 且提及 report 产物路径
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-008: `--parse-output` 识别 JUnit + 属性语义

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-4/5
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `test_metrics.py#parse_counts`（XML 输入）与 `#read_report`
- **测试类建议**: `TestMetricsTest` / `EvidenceRuntimeTest` 各一半
- **Precondition**: 三个 fixture：`<testsuites tests="30" failures="1" errors="2" skipped="3">`（聚合）；两个顶层并列 `<testsuite>`（tests 10/5, failures 1/0, skipped 2/1）；`<foo bar="1"/>` 非 JUnit XML
- **测试步骤 (Steps)**:
  1. 聚合样例 → 断言: `{"total": 30, "passed": 24, "failed": 3, "skipped": 3}`
  2. 并列样例 → 断言: `{"total": 15, "passed": 11, "failed": 1, "skipped": 3}`（逐 suite 求和）
  3. 非 JUnit XML → 断言: `None`
  4. `gate_result.main(["append", ..., "--parse-output", junit路径])` → 断言: 事件 metrics 同步骤 1 且 `metrics_source == "parsed"`
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 断言为真

### UT-009: 探针 WARN 触发（全 inline/未知）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-003 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `delivery_checklist.py#check_task`
- **测试类建议**: `WorkflowRuntimeTest`（`tests/test_workflow_runtime.py` 追加，复用 `write_required_evidence_chain` fixture）
- **Precondition**: plan 含 test-like 命令 `unit`；其 pass 事件 metrics 缺失（或 `metrics_source:"inline"` 两分支各断言一次）
- **测试步骤 (Steps)**:
  1. 调用 `check_task(task_dir)`
  2. 断言: `warnings` 中存在提及 `unit` 的 WARN 项
  3. inline 分支：事件带 `metrics` + `metrics_source:"inline"` → 断言 WARN 仍在
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-010: 探针不触发（有 parsed）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-003 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `delivery_checklist.py#check_task`
- **测试类建议**: `WorkflowRuntimeTest`
- **Precondition**: 同 UT-009 但事件 `metrics_source:"parsed"`
- **测试步骤 (Steps)**:
  1. 调用 `check_task(task_dir)`
  2. 断言: warnings 中无该探针 WARN
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-011: 探针静默（无 test-like 命令）

- **Scenario**: S-U3
- **Source**: prd.md §2 US-003 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `delivery_checklist.py#check_task`
- **测试类建议**: `WorkflowRuntimeTest`
- **Precondition**: plan 仅 `not_applicable` 或命令 id 均非 test-like（如 `lint-only`）
- **测试步骤 (Steps)**:
  1. 调用 `check_task(task_dir)`
  2. 断言: warnings 中无该探针 WARN
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真
