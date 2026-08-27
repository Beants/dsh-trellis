# Test Report — Integration

任务：08-27-autowonder-borrow · 执行日：2026-08-27

## 结果摘要

| 项 | 结果 |
|---|---|
| JS API 套件（进程内 handler 直调 + 临时 Trellis 目录） | **PASS 121/121**（含 AW-IT-001..003；`node --test test/api/*.test.mjs`） |
| Python CLI 端到端（IT-004） | **PASS**（test_evidence_posterior 13/13 内含） |
| 浏览器 E2E | **not_applicable**：新 attention 条目走 AttentionItem 通用渲染（panel.jsx L1299 按 severity 渲染，无 kind 白名单），零新 UI 契约，无浏览器可测面 |

## 逐用例结果

| 计划用例 | 实际测试名 | 结果 | 关键断言 |
|---|---|---|---|
| IT-001 /api/status 产出 subagent-stall | status-route.test.mjs `AW-IT-001` | PASS | attention 含 kind 条目且唯一；二次 append 去重 |
| IT-002 live 关闭零侵入 | `AW-IT-002` | PASS | payload 无 `live` 键 |
| IT-003 /api/status 产出 rework-loop | `AW-IT-003` | PASS | rework-loop 与既有条目（prd-confirm 等）共存不排挤 |
| IT-004 evidence_posterior CLI 端到端 | test_evidence_posterior `test_full_cli_end_to_end`（IT-004 段） | PASS | byGate["unit"]=n3/p2/f1；byEvidence 含 spec 路径键；幂等重跑数值不变 |

## 环境与数据

- local（node --test 进程内 / unittest + tempfile 布局，抄 test_report_store.py make_project 手法）
- 无外部服务、无凭证、无真实 OSS/网络

## 失败与豁免

无失败。浏览器 E2E not_applicable 理由如上（零新交互面）。
