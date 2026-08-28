# 单元测试报告 — pyunit 纳入 test-like 判定（Check Agent 复核）

## Self-Check Complete

### Files Checked（检查文件）

- `.trellis/workflows/ai-native-harness-dev/scripts/baseline.py`（L69 `_TEST_LIKE_KEYS` 含 `pyunit`）
- `.trellis/workflows/ai-native-harness-dev/scripts/report_store.py`（L51 `_TEST_LIKE_GATES` 含 `pyunit`）
- `.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py`（`VALID_GATES` 含 `pyunit`、`DEFAULT_HARD_BY_GATE["pyunit"]=True`）
- `.trellis/workflows/ai-native-harness-dev/tests/test_evidence_runtime.py`（UT-001/004/005/006/007/008-baseline 半）
- `.trellis/workflows/ai-native-harness-dev/tests/test_report_store.py`（UT-002/003/008-report_store 半，含 skill-tests 分歧注释）
- `.trellis/tasks/08-28-pyunit-test-like/prd.md`、`test-plan-unit.md`、`check.jsonl`

### Issues Found and Fixed（发现并修复的问题）

无 —— 本地实现与测试未发现问题，无需自修复。

### Issues Not Fixed（未修复的问题）

无。备注（已 adjudicated，非遗留问题）：`skill-tests` 在 baseline 侧为 True（子串规则）、report_store 侧为 False（startswith 规则）的既有分歧，PRD §4 禁止本任务改动；UT-008 两半各自断言真实行为，且 `test_report_store.py:452-455` 有解释性注释，文档义务履行到位。建议后续单开一个小任务做两侧行为对齐（如统一为子串规则或都显式列词表），避免新 id 双侧判定不一致的认知负担。

### Verification Results（验证结果，含逐用例表）

整套件：`python3 -m unittest discover -s tests` → **`Ran 225 tests` / `OK (skipped=1)`**（matrix 1 ✅，与预期完全一致）。`npm test` → **`# fail 0`**（matrix 2 ✅）。

| 用例 | 断言要点 | 结果 | 依据 |
|------|---------|------|------|
| UT-001 | pyunit 快照条目 `metrics == {total:5, passed:5, failed:0, skipped:0}` | ✅ PASS | `test_evidence_runtime.py:325`（`test_snapshot_pyunit_command_attaches_metrics`） |
| UT-002 | `_is_test_like_gate("pyunit")` True；`bySuite=={"pyunit":7}`、`totalCases==7`、`runs[0].suite=="pyunit"` | ✅ PASS | `test_report_store.py:395` |
| UT-003 | before/after 212/216 → `added=={"pyunit":4}`、`totals["pyunit"]=={before:212, after:216}` | ✅ PASS | `test_report_store.py:410` |
| UT-004 | pyunit 输出不可解析 → 快照条目无 `metrics` 键 | ✅ PASS | `test_evidence_runtime.py:374` |
| UT-005 | 无 plan 任务 `--gate pyunit` 直录 exit 0、事件落盘 `gate=="pyunit"` | ✅ PASS | `test_evidence_runtime.py:1283` |
| UT-006 | 不传 hard 标志 → `event["hard"] is True` | ✅ PASS | `test_evidence_runtime.py:1317` |
| UT-007 | `--gate pyunitx` → exit 2（未知 id 拒绝语义不变） | ✅ PASS | `test_evidence_runtime.py:1332` |
| UT-008 | lint/typecheck/build 双侧 False；unit/api/e2e/integration/test/test-api/skill-tests/pyunit 按 per-side 真值逐一断言（含 skill-tests 分歧注释） | ✅ PASS | `test_evidence_runtime.py:418-430` + `test_report_store.py:449-465` |
| npm test | 插件域回归零改动 | ✅ `# fail 0` | — |

### 总结（Summary）

单元层全部通过：225 用例 OK（skipped=1 与既有基线一致），UT-001..008 覆盖 PRD US-001/US-002 全部 AC 的纯逻辑面；三处词汇扩容（baseline/report_store/gate_result）行为与 PRD §5 数据模型一致，npm 插件域零改动。无阻塞项。

### 问题记录

- 无未解决问题。
- 建议（非本任务范围）：skill-tests 双侧判定分歧值得开后续对齐任务。
