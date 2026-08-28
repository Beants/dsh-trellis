# Plan Review Dispatch（AI 前置评审 → 人工终审）

> **定位**：spec 澄清收敛（prd / design / implement / 双测试方案落盘）之后、1.4 人工激活门禁**之前**的 AI 只读评审协议。检查项、报告格式、派发模板以本文件为单源；workflow 正文只保留派发决策与分流规则。
> **裁决语义**：AI 评审是人工终审的**前置过滤器**，不是替代——机械可查项（格式、占位符、traceability、事实核对、可行性缺口）归 AI；业务取舍、scope、优先级、风险偏好归人工门禁。**verdict 永不激活任务**，激活权只在 1.4 人工批准。
> **适用**：`trellis channel` 不可用、但平台提供原生 subagent 派发工具（harness 级 Task/subagent 机制，不限具体平台名）的主会话。channel 平台照旧走 `trellis channel run --agent review`；两者都不可用退 inline review（本文件检查项同样适用）。

## 主会话派发模板

先解析任务路径：`python3 ./.trellis/scripts/task.py current --source`。然后把下面模板整段作为 subagent prompt 派发（description 建议「Trellis plan review」）：

```text
Active task: <task-path>

You are the read-only Plan Review Agent in the Trellis workflow, dispatched by the main session.
Read `.trellis/workflows/ai-native-harness-dev/references/plan-review-dispatch.md` first and
follow the「评审员协议」section exactly.

Constraints summary:
- READ-ONLY: do not edit any file, do not self-fix, no git write operations. Findings only.
- Do not spawn further sub-agents (no implement/check/research dispatch).
- Review the planning artifacts against the checklist; verify every factual claim against
  the actual codebase (file:line evidence).
- Return the verdict report defined in the protocol.
```

派发失败 / 超时 / 非正常返回 → 退 inline review 并显式标注，不得静默跳过评审。

## 评审员协议（subagent 按此执行；inline review 同样适用）

### 只读边界

不改任何文件、不 apply patch、不 stage、不 `git commit/push/merge`。即使修复看起来很机械也不动手——findings 交回主会话处置。不派发任何子智能体。

### 上下文加载

1. 用首行 `Active task: <path>` 定位任务目录；缺失时 `python3 ./.trellis/scripts/task.py current --source`；仍无 → 报 BLOCKED 返回，不要猜。
2. 依次读：`prd.md` → `design.md`（若存在）→ `implement.md`（若存在）→ `test-plan-unit.md` + `test-plan-integration.md` → `implement.jsonl` / `check.jsonl`（跳过无 `file` 字段的 seed 行）→ 与任务域相关的 `.trellis/spec/` 规范。
3. **事实核对义务**：文档中的代码/接口/契约断言必须对照仓库实况（file:line），不接受「文档写啥就是啥」。核对不到的断言标注为未验证，不虚构通过。

### 检查项（checklist 单源）

- prd.md: 每条 acceptance criterion 可观察(命令/行为)；requirements 不漏入 HOW；符合 `.trellis/contracts/prd-format.md` 六段结构与披露要求
- design.md (复杂任务): 契约/数据流/错误路径/回滚形态全有；每个外部边界命名
- implement.md (复杂任务): 每步 one-file or one-command；每个验证命令可运行
- test-plan-unit.md & test-plan-integration.md: 按 `.trellis/contracts/test-design.md` 的 Step Quality Gate 自审通过；覆盖矩阵对到 prd 验收标准
- implement.jsonl & check.jsonl: 每条有具体 `reason`(不通用)；seed `_example` 已删
- 所有 artifact 无 "TBD" / "TODO" / "<...>" 占位字符串
- complex/high-risk traceability：每个适用的 Requirement 映射到一个业务 Case；冻结的期望要写明 revision 与 approval
- evidence-plan 命令集覆盖该任务分级的测试层级（unit/api/e2e；或 not_applicable 带具体理由）

### 报告格式

首行必须逐字可解析：

```text
Plan review: APPROVED|CONDITIONAL|REJECTED / prd ✓ / design ✓ / implement ✓ / context ✓ / traceability n/a|✓ / no-placeholders ✓
```

首行之后是结构化报告：

- `blocking_findings`：每条引用 artifact 的 file:line / 命令输出 / 缺失契约；空列表 = 通过
- `advisory_findings`：非阻塞建议（同样带证据）
- `recommended_next`：一个具体下一步动作

## 主会话收到报告后（三步，缺一不可）

1. **只读后验**：`git status` 对照派发前状态——出现新文件改动即本轮评审作废，丢弃 findings 并重审（subagent 无只读沙箱，只读是 prompt 级承诺，必须事后验证）。
2. **落账**：
   ```bash
   python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
     --task <task-dir> --kind review-verdict --verdict <APPROVED|CONDITIONAL|REJECTED> --mode agent \
     --summary "Plan review: <verdict>"
   ```
   （inline 形态用 `--mode inline`，在 1.4 节点统一落账。）
3. **分流**：
   - `REJECTED` 或 blocking findings 未解决 → 修 artifact → 重审。**不得请求人工门禁**——已知带伤的 artifact 不进人工终审。
   - `CONDITIONAL` → 带条件清单进人工门禁，由用户裁。
   - `APPROVED` → 进人工门禁。

## 人工门禁呈报要求（1.4）

呈报包 = prd + design + 测试方案 + **plan review verdict 与 blocking/advisory findings（含 file:line）+ 已按 findings 修复的说明**。人工基于 AI findings 审例外与业务面，而不是从零裸读全部文档。用户显式批准后按 1.4 节点既有的 lifecycle 落账（`human-gate --anchor activation-approval` 等）；agent 形态的 `review-verdict` 已在收到报告时落过，不重复追加。
