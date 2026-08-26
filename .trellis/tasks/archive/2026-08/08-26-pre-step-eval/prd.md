# Pre-step injection route evaluation

## Goal

对「dsh-trellis 的每轮工作流状态注入是否应支持 `agent/pre-step` 路线（可选
`injectMode: prompt-section | pre-step`）」做出**有源码依据的做/不做决策**。
产出 research 文档（含证据锚点）+ 决策结论；若结论为「做」则本任务延伸为实现
规划（实现本身另立任务）。

## Background

- 现路线：per-agent systemPrompt section（`app:trellis`），每次 prompt 组装
  重新求值，输出进 system 前缀。
- 候选路线：订阅 `agent/pre-step` cooperative waterfall，向本轮消息批注入
  user-role 消息——官方 `@deepseek-ai/dsh-agent-instructions` 插件的用法，
  同类项目 @banana-peeljj12/dsh-trellis 亦走此路线。
- 本插件 README（P1 修正后）声称：pre-step 注入「会进入消息流并在多轮间累积
  可见」——**该论断尚未经源码验证**，是本次调研要证实/证伪的核心事实。

## Research questions

- Q1 `agent/pre-step` 的精确契约：payload 字段、`PreStepDecision` 形状、
  waterfall 顺序语义（源码级，非 README 转述）。
- Q2 官方 `dsh-agent-instructions` 的注入模式：消息如何构造（source kind）、
  如何进批（splice 位置）、如何去重。
- Q3 **消息保留语义**（决策关键）：被 splice 进请求批的 user-role 消息，
  在 turn 结束后是（a）留存进会话历史逐轮累积，还是（b）每轮由 inbox 重投、
  不入历史？token 成本模型完全取决于此。
- Q4 现有 prompt-section 路线能否覆盖 pre-step 的独占能力（逃生词跳过等）：
  section provider 能否感知本轮用户消息？
- Q5 子代理：`agent/pre-step` 是否对 subagent 也触发？上游 Trellis 语义是
  跳过子代理（有独立的 inject-subagent-context）；若走 pre-step 需要什么
  判定才能对齐？
- Q6 决策：做/不做 `injectMode` 可配置，理由与（若做）最小安全实现蓝图。

## Non-goals

- 不在本任务写任何插件代码；不重写注入机制。
- 不评估 `agent/request-error` / `agent/turn-stopping`（与本插件无关）。

## Acceptance Criteria

- [ ] research/pre-step-injection.md 落盘，Q1–Q6 每条结论带源码文件/行级
      证据或显式标注 [推测] 及推测依据。
- [ ] Q3 的保留语义有一锤定音的源码证据（agent loop 的批→请求→历史路径），
      并与 README 现有表述对账（不一致则改 README）。
- [ ] 决策明确（做/不做 + 触发重评的条件），沉淀进 `.trellis/spec/dsh-plugin/`
      或 index 平台事实段。
- [ ] 全量测试套件无回归（research 任务不动代码，跑一遍作为 sanity）。
