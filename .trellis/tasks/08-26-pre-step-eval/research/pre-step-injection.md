# Research: pre-step 注入路线评估（含 runtime-context 第三路线的发现）

> 任务 08-26-pre-step-eval · 2026-08-26。证据等级遵循 executor-protocol
> （`[已验证]` = 有依赖包源码文件/行级锚点；`[推测]` = 推理，附依据）。
>
> **结论先行**：不做 `injectMode` 可配置，维持 prompt-section 单路线。若未来
> 迁移，首选**不是** `agent/pre-step`，而是本次调研新发现的原生第三路线
> `systemPrompt.context()`（durable user-role snapshot，内容变化时才物化）。

## 结论速览（PRD Q1–Q6）

| # | 问题 | 结论 | 等级 |
|---|---|---|---|
| Q1 | pre-step 契约 | **每个 step**（非每 turn）触发的 cooperative waterfall：payload `{agent, messages: claimed, turn, step, signal}` + `next()`；listener 返回 `{kind:'reject'}` 或 `{kind:'enter', messages}`（**整批替换**）。reject 会丢弃已认领消息 | 已验证 |
| Q2 | 官方注入模式 | `dsh-agent-instructions`：compose 出期望消息（source kind `agent-instructions`）→ 在 enter 决策里 splice 到最后一条被认领消息之后；syncInbox 对 claimed **和会话历史**（`session.events` 的 `user/message` 事件）做 sameContextPayload 去重 | 已验证 |
| Q3 | 消息保留语义 | decision.messages 的每条都被 `session.append("user/message", …)` 持久化——**手动注入必然进历史**。累积速度取决于插件自身去重：官方模式=按内容版本累积；不做去重=逐轮累积 | 已验证 |
| Q4 | section 路线能否感知用户消息（逃生词） | 不能。`AssembleContext` 仅 `{scope?, signal?}`，text provider 拿不到本轮消息。逃生词是 pre-step 路线的**独占能力**（但非本插件需求） | 已验证 |
| Q5 | 子代理 | pre-step 经 scope-filtered dispatch 对 subagent 同样触发；本插件已有 `isSubagent()`（`session.header.parentSession !== undefined`）可直接复用做跳过 | 已验证 |
| Q6 | 决策 | 不做。见「决策」节 | — |

## Q3 决定性证据：手动注入的 token 成本模型

`dsh-agent-loop/lib/index.js`（turn 循环内，每 step 一次 preStep → 决策后）：

```js
// :501  waterfall("agent/pre-step", {messages: claimed, turn, step, signal},
//        () => Promise.resolve({kind:"enter",
//          messages: context === void 0 ? claimed : [...claimed, context]}))
// :554
for (const message of decision.messages)
  this.session.append("user/message", message, { surfaceOp: "append" });
```

[已验证] 被 splice 进 decision 批的消息与用户消息同等待遇：持久化为
`user/message` 会话事件。README（dsh-agent）「Accepted content becomes
retained history」与此一致。

因此成本模型只由**插件侧去重**决定：

- 官方 `agent-instructions` 在 `syncInbox` 里对 `agent.session.surface.nodes`
  中的 `user/message` 事件做 `sameContextPayload` 比对（其 lib/index.js
  ~:1215–1240）——相同内容不重投 → **每个不同内容版本留一条**；
- 同类项目 @banana-peeljj12/dsh-trellis 的 handler（其 lib/index.js :855–
  867）**没有任何历史去重**，`injectStep: 1` 即每个新 turn 首步各注一条 →
  **逐轮累积**（长会话下稳定内容的重复消息持续吃 token）。[已验证]

## 意外收获：路线 C —— `systemPrompt.context()`

调研中发现 DSH 为「会变的状态」准备了第一类公民原语，此前未被本项目知晓：

- **`PromptContext`**（`dsh-system-prompt/lib/types/index.d.ts:70–77`）：
  `{name, order, text | (AssembleContext) => string}`，「Dynamic model
  context materialized as a **durable user-role snapshot**」；
- **公开注册**：`systemPrompt.context(ctx)`（`dsh-system-prompt/lib/index.js:196–199`），
  与 `section()` 同构的声明式注册；
- **物化与去重由 core 承担**：`RuntimeContextProjection.project()`（`dsh-agent-loop/lib/index.js:26–80`）
  ——`if (this.retained?.text === snapshot) return;`，**内容不变不产生消息**；
  变化才生成一条 user 消息（source `{kind:"plugin",
  plugin:"@deepseek-ai/dsh-system-prompt", form:"snapshot", sections}`），经
  preStep 的**默认决策**（waterfall 之前，:500–506）拼进消息批；
- **快照语义显式自描述**（`joinContextSections`，`dsh-system-prompt/lib/index.js:84–88`）：
  文本头是 "Current runtime context. This snapshot supersedes earlier
  runtime-context snapshots."；清空时投 "Current runtime context: none.
  Earlier runtime-context snapshots no longer apply."；
- **自愈**：快照被 compaction 类替换事件（`isReplacementSurfaceEvent`）移除后
  `retained=null`，下一步重新物化 [已验证：RuntimeContextProjection 构造器与
  session/event 监听]；
- **全局开关**：`includeRuntimeContext` 配置（默认 true，false 时
  `suppressRuntimeContext()`，`dsh-system-prompt/lib/index.js:155,176`）——
  部署可整体关闭，这是相对 section 路线的**可靠性弱点**。

## 三路线对比

| | A. `systemPrompt.section`（现路线） | B. `agent/pre-step` 手动注入 | C. `systemPrompt.context()` |
|---|---|---|---|
| 文本去向 | system 前缀，每次组装重新求值 | user-role 消息，splice 进当步批 | user-role 快照，**仅内容变化时**物化 |
| 历史累积 | 无 | 无去重→逐轮；官方模式→按版本 | core 自动按内容去重 |
| 失败模式 | 无（声明式） | listener 持有 reject 权，bug 可丢弃用户消息 | 无（声明式，物化归 core） |
| 全局关闭 | 无 | 无 | `includeRuntimeContext`（默认 true）可关 |
| 感知用户消息 | 否 | 是（逃生词独占） | 否 |
| 实现成本 | 已在线 | 高（handler + 去重两套逻辑） | 极低（一次注册，builder 复用） |
| 对状态注入的适配度 | 中（状态混在常驻指令里） | 低（成本最高、风险最高） | **高（就是为此设计的）** |

## 决策（Q6）

**不做 `injectMode` 可配置，维持 prompt-section 单路线。** 理由：

1. **无痛点**。section 每轮重组、始终在场、零历史成本、无全局开关可使其
   失效；无任何「模型忽略工作流」的反馈。切换解决的是不存在的问题。
2. **路线 B 被 C 支配**。对「状态注入」这一用例，B 的 user-role 持久化 C
   同样具备且自动去重、零 waterfall 风险；B 仅存优势（感知用户消息=逃生词）
   不是本插件需求。同类项目手写 B 且无去重（逐轮累积）恰是反面教材。
3. **双模式维护成本不成比例**。注入是本插件最核心、测试断言最深的行为
   （status-card R5「注入行为照旧」是硬验收项）；双模式=双测试面+用户配置
   负担，收益为零。

**重新评估触发条件**（满足任一则考虑迁移，迁移首选 C 而非 B）：

- 出现「模型中途忘记/忽略工作流」的真实使用反馈（section 注意力不足证据）；
- 需要 transcript 内可见的状态变更轨迹（审计/复盘需求——与本项目证据文化
  契合，届时 C 的快照即天然证据）；
- DSH 为 runtime-context 快照增加显式 UI/导出能力。

**若迁移的蓝图（split 设计）**：常驻指令（load trellis-start、DO-NOT-skip
提示）留在 section；状态行（`Task: <id> (<status>)` + 阶段指引）迁 context：

```js
promptCtx.systemPrompt.context({
  name: "trellis:workflow-state",
  order: -90,
  text: () => buildWorkflowStateText(cwd, sessionId),  // builder 复用现 section 的
});
```

子代理跳过沿用 `agent/created` 里的 `isSubagent()`；README 需注明
`includeRuntimeContext: false` 的部署会失去注入（可靠性弱于 section）。

## README 对账修正

P1 写下的「`agent/pre-step` 的 user-role 注入会进入消息流并在多轮间累积
可见」方向正确但不精确：官方去重模式下按**内容版本**累积，同类项目（无
去重）才逐轮累积。已在 README（中/英）修正表述，并把路线 C 记为已评估的
未来首选路径。
