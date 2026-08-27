# 单元测试报告 — readiness 事件与锚点保真

## ① 总结（Summary）

**通过**。单元级 10/10 用例全 PASS（分布于双仓套件：dsh-trellis `npm test` 284/284，marketplace `python3 -m unittest` 176/176）。红灯阶段额外暴露并修复 1 个潜伏缺陷（`stepAnchorHit` 对无识别维度 evidence 的 vacuous-true）。无未修复项，建议放行。

- 执行命令：`npm test`（本仓根）；`cd ../ai-native-trellis/marketplace/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests`
- 结果：284 pass / 0 fail（基线 279 + 净增 5）；176 pass / 0 fail（基线 168 + 净增 8）

## ② 逐用例结果表

| 用例 | 实际执行载体 | 实际输入 → 观察输出 | 结果 |
|---|---|---|---|
| UT-001 gateId 精确命中 | 代码用例 `UT-086` 断言组1（test/unit/status-source-fs.test.mjs） | gateEvents=[{gate:"readiness",status:"pass",phase:"plan"}] + map 行 1.5 → `state==="done"` | PASS |
| UT-002 gateId 不命中（同 phase 其它 gate） | `UT-086` 断言组2 | gateEvents=[{gate:"baseline",…pass,phase:"plan"}] → 1.5 `state!=="done"`（gatePhase 过宽缺陷回归锚） | PASS |
| UT-003 latest-wins + gateStatus 过滤 | `UT-086` 断言组3-5 | [pass,fail]→非 done；[fail,pass]→done；{gateId:baseline,gateStatus:skipped} 只认 skipped；无 gateId 时 gateStatus 不单独生效（→pending） | PASS |
| UT-004 jsonlRealEntries 三态 | `UT-087` | 仅 `_example` 种子行→pending；追加真实行→done；文件删除→pending | PASS |
| UT-005 1.5 端到端点亮 | `UT-088`（buildPhases+BUILTIN_PHASE_MAP） | readiness pass 事件→plan 卡 1.5 done；无事件→pending 且非 untracked（「？」消失，宁可吵披露） | PASS |
| UT-006 map 四行改锚 | `UT-089` | research/ 存在→1.2 done+optional 保留；种子 jsonl→1.3 非 done；baseline skipped 事件（无 before.json）→2.1a done；双缺→pending | PASS |
| UT-007 readiness 全绿路径 | marketplace `test_readiness_check_green_task_passes` | in_progress+链齐+真实 jsonl → exit 0，gate-result.jsonl 追加 {gate:readiness,status:pass,phase:plan,hard:false} | PASS |
| UT-008 readiness 缺项分派 | marketplace `test_readiness_check_seed_only_jsonl_fails` / `missing_prd_confirmation_fails` / `complex_missing_implement_md_fails` / `missing_research_is_warn_only` | 种子 jsonl→fail（summary 含 implement.jsonl）；无 prd_confirmed→fail；有 design 无 implement.md→fail；仅缺 research/→pass+warn | PASS |
| UT-009 activate 前置拒绝 | marketplace `test_evidence_activation_rejects_unconfirmed_prd` | prd_confirmed 缺失→返回 2，status 仍 planning，无 baseline/ 无 gate 文件（tripwire task.py 未执行）；+CLI 级见 IT-002 | PASS |
| UT-010 回归锚 | 全量套件 + `UT-090` | 284/284 零回归；deriveSteps 输出字段集 === {id,label,state,optional,reason} | PASS |

## ③ 测试过程问题记录（Issue Log）

1. **UT-074 红灯暴露潜伏缺陷**：`stepAnchorHit` 对不含任何已识别维度的 evidence 对象返回 vacuous true——旧词汇下 `{gateId:...}` 会无条件点亮步骤（2.1a 假 done 即此效应）。调查：node --test 单跑 UT-074 见 `current '2.1b' !== '2.1'`，2.1a 被 OR 数组第二分支 `{gateId,gateStatus}` 空命中。修复：`lib/status-source.js` `stepAnchorHit` 增加 `KNOWN_ANCHOR_DIMS` 守卫——无识别维度即不命中。属本任务发现并修复的真实缺陷，非测试问题。
2. **2 个既有断言按新规范更新**（UT-069 步骤顺序 +6 项、UT-071/UT-079 的 1.2 行 untracked→pending）：map 行语义变更的设计内涟漪，已在用例内注释标注 08-27。
3. **测试文件 edit 工具拒绝**（bash 追加后未重读）：重读后重试成功，流程性，无代码影响。
