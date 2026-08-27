# Test Report — Unit

任务：08-27-autowonder-borrow · 执行日：2026-08-27 · 框架：node --test（JS）/ unittest（Python）

## 结果摘要

| 套件 | 计划命令 | 结果 | 计数 |
|---|---|---|---|
| JS unit | `node --test test/unit/*.test.mjs` | **PASS** | 95/95（含 AW-UT-001..004、AW-UT-006..010） |
| Python unit | `python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests` | **PASS（已知失败豁免）** | 139 ran / 136 pass / 3 known（全在 test_workflow_runtime，预存，见基线裁定） |

## 逐用例结果（计划 vs 实际）

| 计划用例 | 实际测试名 | 结果 |
|---|---|---|
| UT-001 超阈产出 | session-log.test.mjs `AW-UT-001` | PASS |
| UT-002 done 不产出 | `AW-UT-002` | PASS |
| UT-003 startedMs null 跳过 | `AW-UT-003` | PASS |
| UT-004 不传 opts 兼容 | `AW-UT-004`（+AW-IT-002 live-off） | PASS |
| UT-005 映射与去重 | AW-IT-001（端到端层覆盖，check 代理判语义等价） | PASS |
| UT-006 rework-loop | status-source.test.mjs `AW-UT-006` | PASS |
| UT-007 交替不足 | `AW-UT-007` | PASS |
| UT-008 blocked-run | `AW-UT-008` | PASS |
| UT-009 无 dispatch 静默 | `AW-UT-009`（deep-equal） | PASS |
| UT-010 环打断消失 | `AW-UT-010` | PASS |
| UT-011 后验数值 | test_posterior_numbers_3pass_1fail | PASS |
| UT-012 warn/skipped 排除 | test_warn_skipped_excluded | PASS |
| UT-013 空事件 exit 0 | test_empty_*（两例） | PASS |
| UT-014 坏行跳过 | test_corrupt_line_skipped | PASS |
| UT-015 markdown 只读 | test_markdown_stdout_only | PASS |
| UT-016 只读契约 | test_gate_result_untouched | PASS |
| US-004/005/006 | not_applicable（纯文档交付物，零可测面——覆盖矩阵声明） | N/A |

## 失败用例与处理

无新增失败。3 个预存失败（test_workflow_runtime 交付断言 vs 0fd65e7 硬化）为基线已知项，与本任务改动无因果（本任务未触碰 delivery_checklist.py / gate 语义）；主会话已按基线口径裁定非阻塞并落 lifecycle human-gate 留痕。

## 基线 diff 判读

`baseline/diff.json` 报 5 条 "new failures" + 2 条 "resolved"：逐条核实为 stderr 行级噪声（3 条为新 CLI 参数校验测试的预期错误输出；2 条为临时目录路径非确定性，前后各现一次互为伪影）。硬证据：`FAILED (failures=3)` 与三个 FAIL 标识符 before/after 逐一相同；pyunit exit code 前后均 1。真实新失败 = 0。
