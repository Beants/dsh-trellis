# 执行计划 — 测试数据上板

> 实现顺序按依赖：lib 数据层 → 路由 → 面板 → bundle → 测试收口。

## Checklist

1. [ ] `lib/status-source.js`：`evaluateChain` gate-command 分支增 `output.counts`/`output.provenance`（事件 metrics 存在才带）
2. [ ] `lib/status-source.js`：`buildActivity` 测试类行追加 `· passed/total · source`
3. [ ] `lib/status-source.js`：`synthesizeAttention` 增探针规则（test-like plan ids × 最新 pass 事件 metrics_source）→ `kind: "test-count-provenance"` WARN；注释互引 Python 探针（delivery_checklist.py）
4. [ ] `lib/status-route.js`：status payload 增 `testData = {testStats?, attribution?}`（两文件容错读取，缺失/损坏省键）
5. [ ] `src-client/panel.jsx`：chip 徽标（parsed 绿 / inline 黄 / 无不渲染）+ 统计卡（totalCases/bySuite/addedCases/caseTotals，空不渲染）+ 任务卡摘要行
6. [ ] `src-client/detail-rail.jsx`（或 panel，按结构择优）：attribution per-gate 小表
7. [ ] 单测追加（test/unit/）：链计数、活动流行、探针三态、真值表
8. [ ] API 测试追加（test/api/）：payload.testData 有/无两态、损坏 report.json 容错
9. [ ] `npm run build:client` 重建，确认 lib/client.js 含新标记
10. [ ] 全量回归：`npm test` 全绿 + pyunit 225 不受影响
11. [ ] review gate（自我审查 + 交付清单）→ 用户终审 → commit

## 验证命令

```bash
npm test                                   # 全绿底线（284+ 新增）
python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests  # 225 不受影响
npm run build:client                       # bundle 重建
git status --short                         # 触及面 = 白名单内
```

## Review gate

- AC 逐条对照（US-001~006）
- 探针规则与 Python 侧同 fixture 行为一致（测试留证）
- bundle 标记断言成立

## 回滚点

单 feat commit；revert + 重跑 build:client 即回滚。
