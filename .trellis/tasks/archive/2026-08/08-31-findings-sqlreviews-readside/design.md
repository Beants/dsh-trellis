# 设计：读侧接入 findings 与 sqlReviews 投影

## 架构与边界

纯插件域改动，三层数据流（沿用 testStats 通路，零新管线）：

```
report_store.py（写侧， marketplace 分发， 本任务零改动）
  └─ report.json: {findings, lifecycle.sqlReviews, testStats, …}
       └─ lib/status-route.js  loadTestData()   ← 扩展两个读取键（R1/R2）
            └─ payload.testData.{findings, sqlReviews}
                 └─ src-client/panel.jsx        ← findings 卡 + SQL 双证据行 + 任务卡摘要行（R4/R5）
lib/status-source.js                              ← 两处独立小改（R3/R6）
  ├─ PAYLOAD_HOIST_FIELDS += "actor"              （lifecycle 时间线解析）
  └─ synthesizeAttention(inputs += findings)      （两个新 WARN 探针）
```

## 数据契约（producer = marketplace report_store.py，consumer = 本插件）

### report.findings（findings_log.py:231-262 summarize）

```json
{
  "total": 3,
  "bySeverity": { "P0": {"total":1,"fixed":0,"wont_fix":0,"open":1}, "P1": {...}, "P2": {...} },
  "openP0P1": 1,
  "p0p1FixRate": 0.5          // null 当 (P0+P1 total − wont_fix) ≤ 0；非 null 时 round(x, 4)（findings_log.py:259）
}
```

- bySeverity 键集合开放（severity 由 findings_log 调用方传入）；面板按出现顺序全档位渲染，openP0P1 只取 P0/P1。
- 消费规则：非空对象才挂键；`p0p1FixRate=null` → 面板显示 unknown（D3，不伪装成 0%）。

### report.lifecycle.sqlReviews（report_store.py:453-480）

```json
{ "total": 2, "byMode": {"ai": 1, "human": 1}, "actors": ["maxu8"] }
```

- `actors` 可缺（无带 actor 的 sign-off 时 report_store 不写该键）。
- 双证据语义（指标 7）：`byMode.ai ≥ 1 && byMode.human ≥ 1` 为齐备；缺 human → 面板提示态（非门禁判定——那是 gate_sql_review.py 的职责，读侧只呈现）。

### lifecycle-events.jsonl kind=sql-review（status-source 直读路径）

顶层字段 `mode` + `actor`（lifecycle-events-protocol）。`mode` 已在 `PAYLOAD_HOIST_FIELDS`（status-source.js:257-270），本任务补 `actor`。`actor` 同时是 human-gate / sql-review 两类事件的通用归责字段，提升它对既有 human-gate 事件无破坏（payload 仅多一个键，timeline 渲染按 kind 取用）。

## 关键改动点

| 文件 | 改动 | 锚点 |
|---|---|---|
| lib/status-route.js | loadTestData 增读 `report.findings` / `report.lifecycle?.sqlReviews`，同族容错 | :155-180 |
| lib/status-source.js | PAYLOAD_HOIST_FIELDS += `"actor"` | :257-270 |
| lib/status-source.js | synthesizeAttention 增 `findings` 入参 + 两探针（openP0P1>0 WARN；coverage unknown WARN，从 gate 事件 metrics 探测） | :1716- |
| lib/status-route.js | computeStatus 把 findings 传入 synthesizeAttention | :334-473 区域 |
| src-client/panel.jsx | FindingsCard（对齐 `TestStatsCard`（:1484）版式）、SqlReviewLine、任务卡 findings 摘要行（`TestSummaryLine`（:1465，使用点 :2638）同款） | 测试统计卡邻位（按符号名定位，不依赖行号） |

## 权衡记录

- **D1 投影 vs 直读**：选投影（6bad6b3 点名契约；避免 summarize() 的 Python/JS 双实现漂移——PAYLOAD_HOIST 注释明言的 producer/consumer 契约风险）。新鲜度代价与 testStats 同款（record-check/finish 时幂等全量重建）。
- **探针数据源**：attention 探针走 payload 内的 findings（同一 loadTestData 结果），不二次读盘——synthesizeAttention 由 computeStatus 喂参，保持纯函数可测。
- **coverage unknown 探针**：从 gate-result.jsonl 的 `metrics.coverage.branches` 缺席推断（evaluateChain 已归一化 metrics），不解析 lcov 产物——读侧不做采集。

## 兼容与回滚

- Legacy 任务：report.json 无新键 → testData 缺键 → 面板整体隐藏（TestSummaryCard 同款 "no empty shells" 惯例，panel.jsx:1446 注释）。
- API 兼容：payload 只增键不改既有键名；status-test-data 回归快照保 AC4。
- 回滚：单 commit 纯插件域，revert 即净；bundle 重建命令 `npm run build:client`。
