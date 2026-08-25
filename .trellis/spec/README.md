# AI Native Harness Dev — Spec 模板

配合 Trellis 进行 AI 原生开发的可复用 Trellis 规范指南。

## 本模板安装什么

安装到 `.trellis/spec/guides/`：

- `executor-protocol.md` — AI 执行者的行为契约（执行者优先、证据等级、scope 蔓延预警、self-review 时机）。
- `evidence-and-quality-gates.md` — 10 道质量门禁，覆盖 spec 完整性、source 覆盖、架构影响、任务拆解、测试证据、review 证据、反糊弄（anti-slop）、证据响应、密钥处理、context 更新。
- `plan-artifact-contract.md` — Plan / Spec Freeze artifact 的文件归属：谁是 canonical、谁产出、谁消费。
- `baseline-and-gate-result-protocol.md` — `gate-result.jsonl` 与 `baseline/{before,after,diff}.json` 的 v0 schema，以及辅助命令契约。
- `lifecycle-events-protocol.md` — `lifecycle-events.jsonl` 过程协作事件的 v0 schema 与指标口径。
- `dashboard-evidence-contract.md` — dashboard 消费 Plan 就绪度、证据摘要、attention 项所用的 TypeScript 接口。
- `traceable-harness-contracts.md` — 可选的 Requirement/Case/evidence、只读角色，以及复杂/高风险工作的条件性 DAG/Join 契约。
- `script-first-architecture.md` — 确定性工作归脚本与 exit code；prompt 只保留语义判断。
- `methodology-ownership.md` — Trellis、Superpowers、外部 evidence 与项目治理之间的归属边界。
- `tool-interaction-contract.md` — 跨 Trellis、Code CLI、Orca 的 canonical/advisory 状态与写入边界。
- `trellis-extension-points.md` — 支持的 task hook、平台 hook、技能、智能体与更新边界。

## 本模板不安装什么

- 不含 task 状态、workspace 状态或密钥。
- 不含平台特定的 prompt 文件（`.claude/`、`.codex/`、`.cursor/`、`.opencode/`）。
- 不向 `.trellis/spec/` 复制运行时脚本。运行时辅助由配套的 workflow bundle 安装到
  `.trellis/workflows/ai-native-harness-dev/scripts/`。
- 不替换 workflow。workflow 模板（定制后的 `.trellis/workflow.md`）是独立的
  marketplace kind；见运行时安装文档。

## 安装

marketplace 必须先通过 Trellis 支持的 provider source 发布。当前 localhost 仓库
origin 不是已验证 registry。

```bash
export TRELLIS_MARKETPLACE_SOURCE='gh:owner/repository/marketplace#ref'
```

### 全新项目

```bash
trellis init --registry "$TRELLIS_MARKETPLACE_SOURCE" --template ai-native-harness-dev
```

### 已有项目（仅 append）

```bash
trellis init --registry "$TRELLIS_MARKETPLACE_SOURCE" --template ai-native-harness-dev --append
```

## 安装后

安装的文件是起点。当 `registry.spec` 被持久化后，`trellis update` 可以拉取更新的
registry 文件，但本地编辑仍走正常的哈希/冲突保护；不做语义自动合并。把持久的项目
规则提升到这里，把任务特定的事实留在 task 目录里。

## 版本

`id: ai-native-harness-dev` 是稳定的 CLI id。破坏性的 schema 或契约变更以新的
`id` 发布（例如 `ai-native-harness-dev-v2`）或 pin 到某个 Git ref（`#v1`）。

## 配套 artifact（不在本模板内）

| 配套 | 来源 | 用途 |
|---|---|---|
| 定制 workflow.md | workflow 模板（独立 marketplace kind） | 每 turn 路由、能力驱动的 plan review、集成与可选验收验证 |
| `release-plan` 技能 | 运行时包 | PRD 接入、source 覆盖、Spec Freeze 门禁 |
| `review` / `verify` 智能体 | `agents/ai-native-harness-dev/` | 可选的只读 plan review 与独立验收角色 |
| `.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py`、`baseline.py` | workflow bundle | evidence runtime v0 辅助 |
| Trellis Dashboard | 运行时包 | Attention Inbox、Evidence Panel（消费本模板中的契约） |
