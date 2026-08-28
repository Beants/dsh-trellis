# 技术设计 — 测试数据上板

> 输入：prd.md（六展示面）。域：npm 插件域（lib/ + src-client/），本地直接实现，无 marketplace 交互。

## 1. 边界与数据流

```
<task>/gate-result.jsonl ──┐
<task>/evidence-plan.json ─┤ 既有读取
<task>/report.json ────────┤ 新增读取（容错）
<task>/attribution.json ───┘
        │
lib/status-route.js ── payload.testData = {testStats?, attribution?}   （US-003/004/006 数据源）
lib/status-source.js ── evaluateChain output.{counts,provenance}       （US-001）
                      ── buildActivity 行文本                          （US-002）
                      ── synthesizeAttention 探针项                    （US-005）
src-client/panel.jsx ── chip 徽标 / 统计卡 / 任务卡摘要行               （US-001/002/003/004）
src-client/detail-rail.jsx ── attribution 小表                         （US-006）
```

原则：**面板与路由是只读投影**——不写任何任务文件；所有新读取失败/缺失 → 对应展示面隐藏，路由不得 5xx。

## 2. 关键决策

| # | 决策 | 理由 |
|---|---|---|
| D1 | 路由扩展既有 status payload（`testData` 段）而非新端点 | 面板单次取数；避免新路由注册面 |
| D2 | `evaluateChain` 出结构化 `counts`/`provenance`，徽标样式在 panel 决定 | lib 层保持数据性；样式集中客户端 |
| D3 | 探针 JS 侧只读派生（读 gateEvents + evidence-plan），不读 Python checklist 输出 | 面板为只读投影、无写路径；漂移风险以注释互引 + 同 fixture 行为一致测试缓解（PRD §6 已记录） |
| D4 | 任务卡摘要仅当前任务；列表/看板不批量读 | N×report.json 读取是性能面（PRD §4） |
| D5 | test-like 判定 JS 侧内联 `["unit","api","e2e","integration","pyunit"] + startsWith("test")`，注释指明 Python 单源 `baseline._is_test_like_key` | JS 无法 import Python；两词表刚在同周对齐（pyunit 任务），漂移风险低且被 UT-008 式真值表测试钉住 |
| D6 | attribution/detail-rail 渲染落点在实现时按现有 JSX 结构二选一（detail-rail 或 panel），PRD 已授权 | 不预判面板内部分区 |

## 3. 兼容性

- 旧任务（无 metrics/report/attribution）：所有新面隐藏，视觉与现状一致。
- report.json 损坏：读取失败 → `testData.testStats` 省略，不抛错。
- bundle：`npm run build:client` 重建；IT 断言新标记串存在于 `lib/client.js`。

## 4. 回滚

单 commit（feat），回滚 = revert 该 commit + 重跑 build:client。无数据迁移、无 schema 变更。

## 5. 上线/验证形态

unit（新 JS 纯函数与派生规则）+ api（路由 payload、bundle 标记）+ pyunit 回归（模板域 225 不受影响）。e2e 不适用（无浏览器自动化设施，面板行为以 bundle 标记 + 路由断言覆盖——PRD §4）。
