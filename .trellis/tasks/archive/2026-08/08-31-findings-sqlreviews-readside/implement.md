# 执行计划：读侧接入 findings 与 sqlReviews 投影

## 有序 checklist

1. [ ] **fixture 基准先行**：手算固定基准——P0 open×1、P1 fixed×1、P2 wont-fix×1 → `{total:3, bySeverity:{P0:{total:1,fixed:0,wont_fix:0,open:1}, P1:{total:1,fixed:1,wont_fix:0,open:0}, P2:{total:1,fixed:0,wont_fix:1,open:0}}, openP0P1:1, p0p1FixRate:0.5}`。p0p1FixRate 口径只算 P0+P1：分母 =(1+1)−(0+0)=2，分子 =(0+1)=1 → 0.5。写进测试注释，AC1 断言用。
2. [ ] **lib/status-route.js**：loadTestData 增两键读取（findings / lifecycle.sqlReviews），容错同 testStats；computeStatus 把 findings 喂 synthesizeAttention。
3. [ ] **lib/status-source.js**：PAYLOAD_HOIST_FIELDS += `"actor"`；synthesizeAttention 增 findings 入参 + openP0P1 探针 + coverage-unknown 探针（注释互引 delivery_checklist.py `_check_findings_closure` / `_check_coverage_threshold`）。
4. [ ] **测试先行补齐**（TDD：2、3 步每写一块前先落对应用例）：
   - `test/unit/status-source-fs.test.mjs` / 新文件：actor 提升、两探针正反例。
   - `test/unit/status-test-data.test.mjs`：loadTestData 新键 + legacy 回归。
   - `test/api/status-test-data.test.mjs`：payload 端到端（findings + sqlReviews + actor）。
5. [ ] **src-client/panel.jsx**：FindingsCard + SqlReviewLine + 任务卡摘要行（版式对齐测试统计卡，no empty shells）。
6. [ ] **panel 测试**：渲染存在/隐藏两态（沿用现有面板测试模式，若无 DOM 测试先例则经 api 层断言 payload + 组件纯函数抽测）。
7. [ ] **spec 回写**：`.trellis/spec/dsh-plugin/status-data-contract.md` 补 `testData.findings` / `testData.sqlReviews` / lifecycle payload `actor` 三组字段契约（R8，git 跟踪文件，进 commit）。
8. [ ] **验证**：`npm test` 全绿；`npm run build:client` 重建 bundle；grep bundle 含新面标识。
9. [ ] **负向声明验证**：`git status` 确认 `.trellis/workflows|contracts|agents|workflow.md` 与 `*.py` 零改动（spec/dsh-plugin 除外）。

## 验证命令

```bash
npm test                                   # AC4/AC5/AC6（存量 303 + 新增）
npm run build:client && grep -c 'FindingsCard\|sqlReviews' lib/client.js   # AC7
git status --short | grep -v '^??' | grep -E '\.trellis/(workflows|contracts|agents)|\.trellis/workflow\.md|\.py$' && echo VIOLATION || echo CLEAN   # AC8（spec/dsh-plugin 除外）
```

## 风险文件与回滚点

- 高风险：`lib/status-source.js`（2105 行核心解析，PAYLOAD_HOIST 改动影响所有 lifecycle payload——靠 actor-only 追加 + 回归快照兜住）。
- 中风险：`src-client/panel.jsx`（~2750 行 JSX；新卡插入位选测试统计卡邻位，按真实符号名 `TestStatsCard`（:1484）/ `TestSummaryLine`（:1465）定位，不依赖行号）。
- 回滚：单 commit revert；无数据迁移、无 schema 破坏（payload 只增键）。

## task.py start 前检查

- [ ] implement.jsonl / check.jsonl 经 `task.py add-context` 登记真实条目（spec guides + marketplace references）。
- [ ] 测试方案两份（test-plan-unit / test-plan-integration）就位并冻结。
- [ ] prd 摘要获用户显式批准 → `gate_prd_confirm.py --confirm` 落账。
- [ ] plan review 派发（subagent 只读评审）→ verdict 落 lifecycle。
- [ ] evidence-plan.json 就位 → `evidence_activate.py` 激活。
