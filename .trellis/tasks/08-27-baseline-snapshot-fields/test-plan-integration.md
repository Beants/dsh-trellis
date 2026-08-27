# Integration Test Plan: marketplace 补齐 + baseline 字段

## IT-001 marketplace 全套测试 [US-002]

- 环境：local，`/Users/xu/Documents/Projects/ai-native-trellis/marketplace`
- 步骤：补齐后 `cd workflows/ai-native-harness-dev && python3 -m unittest discover -s tests`
- 断言: 新增用例全过；无因合并引入的失败（marketplace 侧无 test_workflow_runtime 的 3 已知失败——那是本地预存）
- 注意：marketplace tests 若有自-owned known failures 先记录再比较

## IT-002 双侧一致性对账 [US-002 AC4]

- 步骤：`diff -rq` marketplace `workflows/ai-native-harness-dev` vs 本地 `.trellis/workflows/ai-native-harness-dev`；`diff -rq` specs guides
- 断言: 仅剩 manifest.json / 根 README.md / （specs index.json 不在 workflow 目录）注册表元数据差异；scripts/references/tests/workflow.md/README.md（workflow 级）全一致

## IT-003 本地全量回归 [US-003 AC1]

- 步骤：`npm test`；`python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests`
- 断言: js 216/216；pyunit 除 3 已知外零新失败

## IT-004 吃狗粮链路 [US-003 AC2]

- 步骤：本任务（08-27-baseline-snapshot-fields）自身跑 `baseline.py snapshot --phase before/after`（新版）+ `delivery_checklist.py --task 本任务`
- 断言: 两快照自动含两字段；checklist 无 "workspace SHA missing"/"not captured during planning" 阻塞项

## 覆盖矩阵

| AC | 用例 |
|---|---|
| US-002 AC1-AC4 | IT-001 + IT-002 |
| US-003 AC1/AC2 | IT-003 / IT-004 |
