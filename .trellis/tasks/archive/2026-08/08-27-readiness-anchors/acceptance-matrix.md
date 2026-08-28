# 验收矩阵 — readiness-anchors（归档补档，2026-08-27）

> PRD 验收标准 → 证据映射。九条 AC 全部由双测试报告逐条闭环（UT-001..010 /
> IT-001..006），无 Manual 残留项；本表为交付后的追溯补档（当时豁免理由：
> 测试报告即映射，不造第二套账本——面板 complex 级产物清单仍会索要，补齐
> 以消红并留一页账）。

| AC | 判据摘要 | 证据 | 结论 |
|---|---|---|---|
| AC-1 | stepAnchorHit 支持 gateId(±gateStatus)，含命中/不命中/latest-wins/ARRAY OR | UT-086（PRD AC-1→UT-001/002/003） | ✓ 自动化 |
| AC-2 | jsonlRealEntries 探针：种子不算/真实算/缺文件不算 | UT-087（AC-2→UT-004） | ✓ 自动化 |
| AC-3 | map 1.5 行改锚 {gatePhase:plan, gateId:readiness, gateStatus:pass} | UT-088（AC-3→UT-005） | ✓ 自动化 |
| AC-4 | 1.3 jsonlRealEntries / 2.1a OR-skipped / 1.2 research 三行改锚 | UT-089（AC-4→UT-006） | ✓ 自动化 |
| AC-5 | 既有套件零回归 + payload 字段集冻结 | UT-090 + npm test 284/284（AC-5→UT-010） | ✓ 自动化 |
| AC-6 | readiness_check.py 重算 1.5 → append gate=readiness 事件，exit 0/1/2 | marketplace UT-007/008（AC-6） | ✓ 自动化 |
| AC-7 | activate() 前置 prd_confirmed：缺失 exit 2 零副作用 | marketplace test_evidence_activation_rejects_unconfirmed_prd + IT-002（AC-7→UT-009） | ✓ 自动化 |
| AC-8 | VALID_GATES+readiness(soft)；workflow.md 接线；装副本逐字节一致 | IT-004（四文件 IDENT + 1.5 节 IDENT + gitignored 验证）（AC-8） | ✓ 自动化 |
| AC-9 | 双仓套件全绿（284 + 176，含新增用例） | IT-003（AC-9） | ✓ 自动化 |

**汇总**：自动化覆盖 9/9 条 AC；Manual 残留 0。真实任务端到端另见 IT-001/IT-005
（scratch 仓库 CLI 链路 + 本任务 readiness 实测 PASS）。

## 归档时保留项

无。唯一 WARN（degraded 激活未记 branch）已补记 `branch: main`。
