# 集成测试报告 — test-like 一致性收尾（IT-001/002）

> 契约说明：contracts/check.md 要求 UT/IT 两份独立报告。本任务 check agent 按 dispatch 指示写了合并版（主 session 指令偏离契约），归档后发现 delivery checklist 阻塞，由主 session 拆分补齐本文件。UT 内容见 test-report-unit.md。

## 总结

IT 两项全过（check agent 7f74d062 复验 + 主 session 各自执行，双仓 marketplace/本地脚本同构）：

- **IT-001 双仓同构与全量回归**：marketplace pyunit `Ran 227 / OK`（主 session 执行）；本地 `Ran 227 / OK (skipped=1)`（check agent 执行）；`npm test 303/0`（check agent 执行）；触及文件 cmp ×3 IDENTICAL；对账无新增 drift。
- **IT-002 同批事件两侧归类一致**（check agent 修正版复跑）：tmp 项目 plan 含 `skill-tests`（test-like）与 `lint`（非）各一命令、skill-tests 带 parsed 计数事件 → record-check `bySuite == {"skill-tests": 5}`、runs=[skill-tests]、lint 排除；delivery_checklist 探针对 parsed 的 skill-tests **静默**（covered）、对 lint 不归类（非 test-like 不在探针范围）——两侧对同一批事件的 test-like 归类一致。

## 逐用例表

| 用例 | 内容 | 执行者 | 结果 |
|------|------|--------|------|
| IT-001 | 双仓同构 + npm 回归 + 对账 | 主 session（MP pyunit）+ check agent（本地 pyunit/npm） | PASS |
| IT-002 | 同批事件两侧归类一致（修正版断言） | check agent | PASS |

## 问题记录

1. **方案笔误（已回写方案）**：初版 IT-002 断言误期待 `lint` 被探针点名——lint 非 test-like 本就不在探针范围；修正后探针静默为正确预期。
2. **执行注记**：tmp 事件需 `schema:1` + `new_failures:0`、plan 需 `command` 字段方满足 exact-id 覆盖判定（与 2026-08-26 硬化一致）。
