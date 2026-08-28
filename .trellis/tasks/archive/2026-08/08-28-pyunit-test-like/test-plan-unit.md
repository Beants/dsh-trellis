# 单元测试方案 (Unit Test Plan) — pyunit 纳入 test-like 判定

> Generated from: `prd.md`（US-001/US-002 全部 AC）
> Date: 2026-08-28
> Scope: 纯逻辑、普通单测、无容器 / DB / HTTP

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | pyunit 全链判定 | 快照 metrics、testStats 计入、addedCases/caseTotals、不可解析回落 | UT-001, UT-002, UT-003, UT-004 |
| S-U2 | enum 言出必行 + 防误判 | `--gate pyunit` 直录、默认 hard、未知 id 仍拒、既有 id 判定不变 | UT-005, UT-006, UT-007, UT-008 |

## 涉及范围 (Affected Surface)

- **被测**: `baseline.py#_is_test_like_key`/`#snapshot`、`report_store.py#_is_test_like_gate`/`_rebuild_test_stats`、`gate_result.py#cmd_append`
- **Mock 依赖**: 无（tmp 目录文件 IO）
- **不涉及**: 容器 / 真实 DB / HTTP

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-US001-1: pyunit 快照带 metrics | UT-001 |
| AC-US001-2: pyunit 事件进 testStats | UT-002 |
| AC-US001-3: addedCases/caseTotals 产出 | UT-003 |
| AC-US001-4: 不可解析 → 无 metrics | UT-004 |
| AC-US001-5: lint/typecheck 不误判 | UT-008 |
| AC-US002-1/2/3: enum 直录/默认 hard/未知仍拒 | UT-005, UT-006, UT-007 |

## Test Cases

### UT-001: pyunit 快照带 metrics

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `baseline.py#snapshot`（经 `cmd_snapshot --plan`）
- **测试类建议**: `EvidenceRuntimeTest`（镜像 `test_snapshot_attaches_metrics_and_declared_coverage`，命令 id 换 `pyunit`）
- **Precondition**: plan 命令 `{"id": "pyunit", "command": "python3 -m unittest discover -s tests"}`；用真 unittest 输出 fixture `"Ran 5 tests in 0.1s\n\nOK"`
- **测试步骤 (Steps)**:
  1. 跑 snapshot（after 相位）
  2. 断言: 快照 `pyunit` 条目 `metrics == {"total": 5, "passed": 5, "failed": 0, "skipped": 0}`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-002: pyunit 事件进 testStats.runs/bySuite

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_is_test_like_gate` / `_rebuild_test_stats`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: jsonl 一条 `gate:"pyunit"` + metrics `{total: 7, passed: 7}` 事件
- **测试步骤 (Steps)**:
  1. 断言: `_is_test_like_gate("pyunit") is True`
  2. 跑 `record-check`
  3. 断言: `testStats.bySuite == {"pyunit": 7}` 且 `totalCases == 7` 且 `runs[0]["suite"] == "pyunit"`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-003: addedCases/caseTotals 对 pyunit 产出

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_compute_added_cases`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: before/after 快照 pyunit `metrics.total` = 212/216
- **测试步骤 (Steps)**:
  1. 调用 `_compute_added_cases(task_dir)`
  2. 断言: `added == {"pyunit": 4}` 且 `totals["pyunit"] == {"before": 212, "after": 216}`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-004: pyunit 输出不可解析 → 无 metrics

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-4
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `baseline.py#snapshot`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: pyunit 命令输出为噪声文本（如 `echo hello`）
- **测试步骤 (Steps)**:
  1. 跑 snapshot
  2. 断言: `pyunit` 条目无 `metrics` 键
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-005: `--gate pyunit` 直录被内置 enum 接受

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#main(["append", ...])`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 无 evidence-plan 的任务目录
- **测试步骤 (Steps)**:
  1. 调用 `gate_result.main(["append", "--task", t, "--phase", "check", "--gate", "pyunit", "--status", "pass", "--command", "unittest", "--duration-ms", "0", "--hard", "--summary", "s"])`
  2. 断言: 返回 0 且事件落盘 `gate == "pyunit"`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-006: pyunit 默认 hard=true

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#build_event`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 不传 hard 标志
- **测试步骤 (Steps)**:
  1. 调用 `build_event(..., gate="pyunit", hard=None, ...)`
  2. 断言: `event["hard"] is True`
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-007: 未知 id 仍被拒

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#main`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 无 plan 任务
- **测试步骤 (Steps)**:
  1. `gate_result.main([..., "--gate", "pyunitx", ...])`
  2. 断言: 返回 2
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-008: 既有 id 判定逐一不变（防误判回归）

- **Scenario**: S-U2
- **Source**: prd.md §2 US-001 AC-5
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `baseline.py#_is_test_like_key` / `report_store.py#_is_test_like_gate`
- **测试类建议**: `EvidenceRuntimeTest` + `ReportStoreTest` 各半
- **Precondition**: id 清单 `["lint", "typecheck", "build", "unit", "api", "e2e", "integration", "test", "test-api", "skill-tests", "pyunit"]`
- **测试步骤 (Steps)**:
  1. 断言: `lint/typecheck/build` 两函数均 False
  2. 断言: `unit/api/e2e/integration/test/test-api/skill-tests/pyunit` 两函数均 True
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真
