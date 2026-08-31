# Lifecycle Events Protocol (v0)

> 过程协作事实的落盘契约。门禁**执行结果**（pass/fail/warn/skipped）归 [Baseline and Gate-Result Protocol](./baseline-and-gate-result-protocol.md)；本文档只管"过程发生了什么"——人工介入、派发、review 结论、阶段转换、多模型咨询。

## 文件位置

位于 `.trellis/tasks/<task>/` 下：

```text
lifecycle-events.jsonl          append-only 事件日志；每个事件一行 JSON
```

由 workflow runtime 脚本 `lifecycle_log.py append` 维护。`report_store.py` 在 `record-check` / `finish` 时全量重建 `report.json` 的 `lifecycle` 段。

## Schema 版本

- v0 下 `schema: 1` 固定不变。
- 前向兼容：consumer 容忍未知字段；helper 从不删除未知字段。
- 破坏性变更要 bump `schema`。

## 事件公共字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schema` | int | yes | v0 下恒为 `1`。 |
| `ts` | string | yes | ISO 8601 UTC，由 helper 生成。 |
| `task` | string | yes | task 目录名。 |
| `kind` | enum | yes | 见下方 Kind 表。 |
| `actor` | string | no | 谁执行了该事件（人名/agent 名）。归责链——"SE 为评审质量负责"的审计依据；所有 kind 通用，缺省视为 unknown。 |
| `summary` | string | no | 单行备注。 |
| `data` | object | no | 自由扩展字段（必须是 JSON object）。 |

## Kind 表与专有字段

### `human-gate` — 人工介入瞬间

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `anchor` | enum | yes | `triage-consent\|prd-confirm\|activation-approval\|breaker-help\|commit-confirm\|other` |
| `question` | string | no | 当时问的问题 |
| `answer` | string | no | 用户答复 |

接线节点：请求分流建任务同意、PRD 确认门禁、Phase 1.4 激活批准、熔断求助（连续回滚 ≥3 次 PAUSE）、Phase 3.4 commit 确认。

### `dispatch` — 子智能体派发结果

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `role` | enum | yes | `implement\|check\|research\|verify\|builder` |
| `status` | enum | yes | Worker 交接契约：`DONE\|DONE_WITH_CONCERNS\|BLOCKED\|NEEDS_CONTEXT` |
| `filesTouched` | int | no | 非负整数 |

### `review-verdict` — plan review 结论

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `verdict` | enum | yes | `APPROVED\|CONDITIONAL\|REJECTED` |
| `mode` | enum | no | `inline\|agent`（缺省视为 inline） |

### `phase-transition` — 状态转换

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `fromStatus` | string | one of | 转换前状态 |
| `toStatus` | string | one of | 转换后状态 |

两者至少填一个。典型对：`planning→in_progress`（激活）、`in_progress→completed`（archive）。

### `consult` — 多模型咨询

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `channel` | string | yes | 咨询通道（如 `teacher`）；缺省落 `unknown` |
| `topic` | string | no | 咨询主题 |

### `sql-review` — SQL 审核证据（08-31 质量指标）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `mode` | enum | yes | `ai\|human`。gate_sql_review.py 在任务 diff 触碰 SQL 时要求两种 mode 各 ≥1（指标"SQL 审核覆盖率=100%，AI+人工"） |
| `scope` | string | no | 审核范围（如 `2 files`） |

AI 侧 = sql-engineer skill 审查（findings 按 P0/P1/P2 进 findings.jsonl 账本）；人工侧 = 评审人 sign-off（带 `actor`）。

## 指标口径（消费端按此计算）

- **人工介入轮数** = `human-gate` 事件数；按 `anchor` 分布呈现。brainstorm 会话内的普通问答不记——只记决策级确认。
- **步数**不做单一数字：不同质事件拼成一个"步"会失真。分列呈现 Σdispatch / Σgate 事件（来自 gate-result.jsonl）/ Σhuman-gate。
- **任务时长** = report.json `durationMs`（completedAtIso − startedAt 墙钟）。分段耗时由 `phases` 时间线推导（相邻 `enteredAt` 差值），无 phase-transition 事件的旧任务只有总墙钟。

## report.json `lifecycle` 段（投影形状）

```json
{
  "lifecycle": {
    "humanGates": {"total": 5, "byAnchor": {"activation-approval": 1, "commit-confirm": 1}},
    "dispatches": {"total": 6, "byRole": {"implement": 2, "check": 3}, "blocked": 1},
    "reviewVerdicts": [{"verdict": "APPROVED", "mode": "agent", "ts": "..."}],
    "phases": [{"status": "in_progress", "enteredAt": "..."}],
    "consults": {"byChannel": {"teacher": 2}},
    "sqlReviews": {"total": 2, "byMode": {"ai": 1, "human": 1}}
  },
  "durationMs": 86400000
}
```

缺失文件/无事件 = 该段不出现（unknown），绝不伪造 0。

## 已知限制（接受）

- 事件靠 agent 在节点上自觉 append，漏记无法事后校验——与 gate 事件同一信任模型。脚本中介的锚点（如熔断求助）未来可改为 hook 自动落盘。
- planning 起点用 task.json `createdAt` 近似（create 即 planning）。

## 非目标（v0）

- token 用量/速度/成本（平台侧数据，workflow 层不可得）
- 每 LLM turn 计数
- 活跃时长（剔除夜间/空闲需 session 级在线区间）
- 跨任务聚合（collector skill 的 summary 职责）
