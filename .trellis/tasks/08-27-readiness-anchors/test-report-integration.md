# 集成测试报告 — readiness 事件与锚点保真

## ① 总结（Summary）

**通过**。集成级 6/6 用例全 PASS（含临时仓库真实 CLI 端到端、双仓套件真实执行、正本↔装副本逐字节一致性）。1 个流程性 Issue（快照命令集误用，重跑即消，无代码变更）。无未修复项，建议放行。

## ② 逐用例结果表

| 用例 | 执行方式 | 实际输入 → 观察输出 | 结果 |
|---|---|---|---|
| IT-001 激活链路端到端 | 临时 git 仓库真实 CLI（`evidence_activate.py --task sample`，stub task.py 于 .trellis/scripts/） | 全绿夹具 → exit 0；`baseline/before.json` 生成；status→in_progress；gate-result.jsonl 末行 `readiness / pass / hard:False / summary:"1.5 all hard conditions met"`（激活自动接线） | PASS |
| IT-002 拒绝路径端到端 | 同上夹具，meta 去掉 prd_confirmed | exit 2；stderr `error: meta.prd_confirmed not set — run gate_prd_confirm.py --confirm before activating`；status 保持 planning；无 before.json / gate-result.jsonl（拒绝且零副作用） | PASS |
| IT-003 双仓套件真实执行 | `npm test`；marketplace `python3 -m unittest discover -s tests` | dsh-trellis `# tests 284 / # fail 0`；marketplace `Ran 176 tests / OK`（两行 FAIL stdout 为夹具缺 prd.md 时 readiness 事件的正常输出，非断言失败） | PASS |
| IT-004 正本↔装副本一致性 | `diff` 四文件 + 1.5 节 + `git status` | gate_result.py / evidence_activate.py / readiness_check.py / test_workflow_runtime.py 逐字节 IDENT；`.trellis/workflow.md` 1.5 节与正本 IDENT（安装位）；`git status` 过滤 `.trellis/workflows` 零输出（gitignored 生效） | PASS |
| IT-005 本任务两阶段冒烟 | `readiness_check.py --task 08-27-readiness-anchors` | 阶段 2（当前）：`PASS: 1.5 all hard conditions met`，exit 0，事件落账。阶段 1（激活前应 fail）：本任务激活发生于实现之前（旧路径），以 scratch 仓库同形态补测——planning 态 exit 1，summary 列明 `status is 'planning'` + `before.json missing` | PASS |
| IT-006 latest-wins 双向 | `UT-086` 断言组3 | [pass→fail] 非 done / [fail→pass] done：旧 pass 不可洗白新 fail，append-only 语义成立 | PASS |

## ③ 测试过程问题记录（Issue Log）

1. **after 快照首跑出现 2 个假 new failures**（`[lint]/[typecheck] ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`）：根因是 `baseline.py snapshot` CLI 未传 `--plan`，落到默认命令集（lint/typecheck/test），而本仓 evidence-plan 只声明 unit/integration。修复：重跑带 `--plan <task>/evidence-plan.json`，diff 复算 `new_failures=0, blocking=False`。使用错误，无代码变更。
2. **marketplace workflow.md 同步位置错误**：直拷到 `.trellis/workflows/ai-native-harness-dev/workflow.md` 产生散件（安装布局实为 `.trellis/workflow.md` 顶层位）。修复：删除散件，以等价 patch 写入安装位并 diff 验证 1.5 节一致。
3. **scratch e2e 首跑被 `set -e` 截断**（拒绝路径 exit 2 属预期）：IT-002 证据已捕获，剩余步骤分跑补齐。无代码影响。
