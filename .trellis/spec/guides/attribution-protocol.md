# Attribution Protocol — 证据归因账本

> 产物：`<task>/attribution.json`，由
> `.trellis/workflows/ai-native-harness-dev/scripts/evidence_posterior.py`
> 从 `gate-result.jsonl` 只读聚合生成。消费 gate 事件 schema 见
> [Baseline and Gate-Result Protocol](./baseline-and-gate-result-protocol.md)。

## Schema（schema:1）

```json
{
  "schema": 1,
  "task": "08-27-autowonder-borrow",
  "generatedAt": "2026-08-27T08:00:00Z",
  "eventCount": 42,
  "skippedLines": 1,
  "byGate":    { "<gate-id>":     { "n", "pass", "fail", "warn", "skipped",
                                    "posteriorMean", "posteriorSd", "ess",
                                    "conservativeScore" } },
  "byEvidence": { "<evidence-token>": { ...同上 } }
}
```

- 聚合输入：白名单内 status（pass/fail/warn/skipped）的 gate 事件；坏 JSON 行与
  非白名单 status 行跳过并计入 `skippedLines`。
- 后验：Beta(1,1) 先验，α = pass+1、β = fail+1；`posteriorMean = α/(α+β)`，
  `posteriorSd = sqrt(αβ/((α+β)²(α+β+1)))`，`ess = α+β`，
  `conservativeScore = posteriorMean − posteriorSd`。warn/skipped 不进后验，仅计数。
- `byEvidence` 按 evidence 数组中每个非空字符串 token 聚合（spec 路径 / 来源 id）。
- 空缺或空文件 → exit 0 + 空聚合；重跑幂等（数值不变）。

## 何时生成

Phase 3.4 提交变更前（交付 checklist）：每个任务收尾时跑一次

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_posterior.py --task <task-dir>
```

可选参数：`--markdown`（stdout 人读表格，不写文件）、`--min-events N`（滤掉样本数 < N 的组）。

## 如何消费

- **人类直读**：任务产物查看端点以 text/plain 渲染 attribution.json
  （`/trellis-card/api/artifact?name=attribution.json`）。
- **report 消费者**：直接读 `byGate`——`conservativeScore` 低即"该 gate 结论
  可信度弱"；`byEvidence` 回答"哪条命令、哪个 spec 文件与失败相关"。
- 归因账本是只读派生产物：脚本绝不修改 gate-result.jsonl 或任何既有文件；
  attribution.json 随 task 目录归档。
