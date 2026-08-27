# Test Report — Integration

任务：08-27-baseline-snapshot-fields · 执行日：2026-08-27

## 结果摘要

| 项 | 结果 |
|---|---|
| IT-001 marketplace 全套 | **PASS**（147/3 已知，见 unit 报告） |
| IT-002 双侧一致性对账 | **PASS**：`diff -rq` 后 workflows+specs 域内容文件零差异；仅剩 contracts/、manifest.json（registry 专有）与 workflow.md 安装位置映射（内容已 cmp 相同） |
| IT-003 本地全量回归 | **PASS**：JS 216/216（unit 154 + api 62，含 autowonder 补交测试）；pyunit 147/3 已知（双仓同构） |
| IT-004 吃狗粮链路 | **PASS**：before/after 快照由新版 baseline.py 产出且两哈希真实不同（5215e141… vs a0ee3486…）；`captured_task_status` 自动出现；delivery_checklist 终态 **READY** |

## 环境与数据

local；tempdir 布局 + 真 git init；无外部服务。

## 已知裁定（透明披露，当日已规则化）

`before.captured_task_status === "in_progress"`（非 planning）：marketplace-first 指令于任务激活后
到达，快照摄于激活后是事实（lifecycle human-gate anchor=other 留痕）。**该场景当日已从一次性
豁免升级为正式规则**：sync guide §7.1 降级路径落地——`in_progress` + 干净 diff + human-gate
三条件全机检，满足则阻塞项降为 WARN 复核（本次任务即首个适用者，checklist 终态 READY 含该
WARN）。下个全新任务将走完整 happy path（planning 时激活）。
