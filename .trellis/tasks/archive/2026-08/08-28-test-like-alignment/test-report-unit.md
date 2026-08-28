# 测试报告 — test-like 一致性收尾（UT + IT 合并）

> Task: 08-28-test-like-alignment · Date: 2026-08-28 · Executor: Check Agent (DSH)
> 覆盖 test-plan-unit.md UT-001..003 与 test-plan-integration.md IT-001/002

## Self-Check Complete

### Files Checked

- `.trellis/workflows/ai-native-harness-dev/scripts/report_store.py` — `_is_test_like_gate` 已改为 `lowered in _TEST_LIKE_GATES or "test" in lowered`，注释声明单源来自 `baseline.py#_is_test_like_key`；`_is_test_like_command`（另一处）本就是子串规则，两侧一致。
- `.trellis/workflows/ai-native-harness-dev/scripts/delivery_checklist.py` — 探针处新增两行注释（`JS mirror: lib/status-source.js synthesizeAttention "test-count-provenance" probe — change one, check the other.`），纯注释零行为变化。
- `.trellis/workflows/ai-native-harness-dev/tests/test_report_store.py` — 真值表 skill-tests False→True；新增 parity 测试（11 id 逐一对照 baseline）与 skill-tests 事件进 bySuite 测试（`{"skill-tests": 5}`）。
- `baseline.py` / `gate_result.py` / 全部 JS 文件 — 未触及（git status 仅 `?? .trellis/tasks/08-28-test-like-alignment/`，workflows 目录被 gitignore，无 tracked 变更）。

### Verification Results

| # | 验证项 | 结果 |
|---|--------|------|
| 1 | 本地 pyunit `python3 -m unittest discover -s tests` | **Ran 227 tests, OK (skipped=1)** ✅（UT-001/002/003 含于其中） |
| 2 | `npm test`（JS 侧回归） | **# tests 303 / # pass 303 / # fail 0** ✅ |
| 3 | 双谓词 parity（lint/typecheck/build/pyunit/unit/api/e2e/integration/test/test-api/skill-tests 共 11 id，`_is_test_like_gate == baseline._is_test_like_key`） | **PARITY OK**（skill-tests=True，lint/typecheck/build=False，其余 True）✅ — 独立 python 脚本复测，与 UT-001 互证 |
| 4 | IT-002（修正版）tmp 项目：plan 含 skill-tests+lint，各一条 schema:1 pass 事件（skill-tests 带 metrics_source=parsed） | `report_store record-check` → **bySuite == {"skill-tests": 5}**、runs=[skill-tests]、lint 不入 ✅；`delivery_checklist --task` → test-count-provenance 探针**静默**（无 fallback WARN 点名 skill-tests）✅ |
| 5 | cmp 三份同步文件 vs marketplace（`marketplace/workflows/ai-native-harness-dev/…`） | **IDENTICAL** ×3（report_store.py / delivery_checklist.py / test_report_store.py）✅ |
| 6 | 未触及面 | `git status --short` 仅任务目录 untracked；staging 三份镜像与本地 cmp IDENTICAL；spec/ 无变更 ✅ |
| — | marketplace 侧 pyunit | 无法在本会话执行 — **sourcing：主会话报告 Ran 227 / OK**（IT-001 步骤 1 采信主会话记录） |

### Issues Found and Fixed

无需 self-fix（代码与测试均一次通过）。过程中发现的**计划文档勘误已在此前修正并确认在案**：

1. **IT-002 断言勘误**（已修入 test-plan-integration.md L65）：初版误期待 `lint` 被探针点名——lint 非 test-like，本就不在探针范围；修正为「探针静默（skill-tests parsed 已 covered）」。
2. **tests/t.py 命名注记**（此前会话记录，本轮未见残留文件，无需处理）：pyunit 临时文件不应以 `test*.py` 命名以免被 discover 误收。

执行注记（非缺陷）：IT-002 搭建 tmp 项目时探明确认 gate 事件需含 `schema:1` + `new_failures:0`、evidence-plan 需 `schema:1`+`mode:"required"`+`command` 字段（非常见误写的 `cmd`），方触发 exact-id 覆盖判定 —— 与 `delivery_checklist.py` 的 2026-08-26 hardening 逻辑一致。

### Issues Not Fixed

无。（tmp 项目其余 checklist blocker 如 baseline 工件缺失属 tmp 环境未构造项，与被测断言无关，不构成问题。）

### Summary

六项验证矩阵全绿：本地 pyunit 227 OK（skipped=1）、npm fail 0、双谓词 11-id parity 成立、IT-002（修正版）bySuite={skill-tests:5} 且探针静默、三文件 marketplace 同步 IDENTICAL、未触及面干净（marketplace pyunit 采信主会话 Ran 227/OK）。US-001/US-002 验收标准全部满足，本微任务通过检查。
