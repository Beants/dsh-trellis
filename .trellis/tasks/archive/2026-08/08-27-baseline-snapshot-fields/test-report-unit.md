# Test Report — Unit

任务：08-27-baseline-snapshot-fields · 执行日：2026-08-27 · 框架：unittest（marketplace 与本地双侧）

## 结果摘要

| 套件 | 命令 | 结果 | 计数 |
|---|---|---|---|
| marketplace 全套 | `unittest discover -s tests`（marketplace 仓库内） | **PASS（3 已知豁免）** | 147 ran / 144 pass / 3 known |
| 本地全套 | `unittest discover -s .trellis/…/tests` | **PASS（3 已知豁免）** | 147 ran / 144 pass / 3 known（与 marketplace 同构 ✓） |
| 干净模块跑（精确 id 证据） | 排除 test_workflow_runtime | **PASS** | 125/125 |
| JS unit | `node --test test/unit/*.test.mjs` | **PASS** | 154/154（含 AW-UT-001..010，autowonder 补交） |
| JS api | `node --test test/api/*.test.mjs` | **PASS** | 62/62（含 AW-IT-001..003） |

> 计数勘误（2026-08-27 下午）：早期 gate 事件曾记 unit 95/95、api 121/121——系从已归档
> autowonder 报告照抄、从未在本树为真；终态以复跑实测为准（154/62），gate-result 已改写
> 并注明。147 = 原 144 + 3 例 delivery 降级路径回归测试。

## 逐用例结果

| 计划用例 | 实际测试名 | 结果 |
|---|---|---|
| UT-001 两字段自动携带 | BaselineSnapshotFieldsTest.test_snapshot_carries_provenance_fields | PASS（64-hex regex + planning + note） |
| UT-002 task.json 损坏降级 | test_snapshot_corrupt_task_json_degrades_to_null | PASS（null + exit 0） |
| UT-003 非 git 降级 | test_snapshot_non_git_degrades_with_warn | PASS（null + stderr WARN） |
| UT-004 内容敏感 | test_workspace_sha_is_content_sensitive | PASS（before≠after） |
| UT-005 if-missing 语义 | test_if_missing_keeps_existing_snapshot | PASS（字节+mtime 不变） |
| （追加）降级路径三例 | test_delivery_downgrades_midtask_before_with_adjudication / …without_human_gate_still_blocks / …with_dirty_diff_still_blocks | PASS×3（in_progress+clean diff+human-gate→WARN；缺任一仍阻塞） |

## 失败与豁免

3 个预存失败同 borrow 任务基线（test_workflow_runtime 交付断言 vs 0fd65e7 硬化），FAIL 标识符
before/after 逐一相同（guide-§5 硬判据），双侧一致（同构性本身是 US-002 验收点）。本任务零新增失败。
