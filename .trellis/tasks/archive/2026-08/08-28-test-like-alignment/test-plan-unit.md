# 单元测试方案 (Unit Test Plan) — test-like 一致性收尾

> Generated from: `prd.md`（US-001/US-002）
> Date: 2028-08-28
> Scope: 纯逻辑单测

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | 判定对齐 | 双函数真值表一致 + 既有行为零回归 | UT-001, UT-002 |
| S-U2 | 互引注释 | 探针注释含 JS 镜像指引且无行为变化 | UT-003 |

## 涉及范围 (Affected Surface)

- **被测**: `report_store.py#_is_test_like_gate`、`delivery_checklist.py`（注释）
- **不涉及**: 容器 / DB / HTTP；`baseline.py` 不动（基准侧）

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-US001-1/2: 真值表对齐 + 零回归 | UT-001, UT-002 |
| AC-US001-3: skill-tests 事件进 testStats | UT-002 |
| AC-US002-1/2: 注释存在且纯注释 | UT-003 |

## Test Cases

### UT-001: 双函数真值表一致

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-1/2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_is_test_like_gate`（对照 `baseline.py#_is_test_like_key`）
- **测试类建议**: `ReportStoreTest`（更新 pyunit 任务的 UT-008 report_store 半断言：skill-tests False→True，删旁注）
- **测试步骤 (Steps)**:
  1. 对 id 清单 `["lint","typecheck","build","pyunit","unit","api","e2e","integration","test","test-api","skill-tests"]` 逐一断言 `_is_test_like_gate(id) == _is_test_like_key(id)`
  2. 断言: `skill-tests` 为 True
- **Expected Result**: 全部一致
- **Pass Criteria**: 断言为真

### UT-002: skill-tests 事件进 testStats

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_rebuild_test_stats`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: jsonl 一条 `gate:"skill-tests"` + metrics 事件
- **测试步骤 (Steps)**:
  1. record-check 后断言: `bySuite == {"skill-tests": <total>}` 且 runs 含该 suite
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真

### UT-003: 探针互引注释存在且无行为变化

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-1/2
- **Type**: UNIT
- **自动化方式**: python unittest（读源码断言 + 行为回归）
- **被测方法**: `delivery_checklist.py`（源码检查）+ 既有探针用例（行为不变）
- **测试步骤 (Steps)**:
  1. 断言: 探针实现附近源码含 `status-source.js` 与 `test-count-provenance` 字样的注释
  2. 既有探针三态测试全数保持绿
- **Expected Result**: 断言为真
- **Pass Criteria**: 断言为真
