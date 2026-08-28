# Spec 两阶段采纳协议（Spec Staging & Adoption）

> 设计来源：AutoWonder 记忆两阶段采纳语义（`PENDING → ADOPTED | REJECTED`，
> scope 提升必须人工 review，`MEMORY_ALREADY_REVIEWED` 防偷换）——
> 原始证据见 `.trellis/tasks/08-27-autowonder-borrow/research/autowonder-notes.md` §4。

本协议是纯文字约定：由 Phase 3.3（Spec 更新）的流程约束 AI 行为，不新增任何脚本。
适用对象：Phase 3.3 update-spec 产出的所有 spec 变更。

## 1. Staging 目录布局与 frontmatter

spec 变更**先写暂存区**，不直接覆盖正式 spec：

```
.trellis/spec/.staging/<mirror-of-target-path>.md
```

暂存文件路径镜像其目标正式路径。例如目标是
`.trellis/spec/dsh-plugin/status-data-contract.md`，则写
`.trellis/spec/.staging/dsh-plugin/status-data-contract.md`。

每个暂存文件带 frontmatter：

```yaml
---
status: pending        # pending | adopted | rejected
sourceTask: 08-27-autowonder-borrow   # 产出该变更的任务目录名
scope: package         # package | guides | cross-layer（跨层提升时）
---
```

- `status: pending` — 待人工 review；AI 不得将其视为已生效规范
- `scope: package` — 单个包内层级的修改；`guides` — 跨包指南；
  `cross-layer` — 影响多个包或从 package 提升到 guides 的结构变化

`.trellis/spec/.staging/` 是纯约定目录：spec 由团队拥有，`trellis update`
模板刷新不触碰 spec 目录，因此 staging 文件不会被升级覆盖。

## 2. 采纳 / 拒绝动作

- **采纳**：人工 review 通过后 → 将暂存文件移动到目标正式路径
  （保持 frontmatter，改 `status: adopted`）。只有 adopted 文件才算团队生效规范。
- **拒绝**：暂存文件留在 `.trellis/spec/.staging/`，frontmatter 改为
  `status: rejected`，供审计留档；不得删除后不留痕。
- 只有人类能执行采纳动作——AI 只能把变更放进 staging 并注明来源任务。

## 3. 采纳指纹

采纳落地时，为该文件记录指纹并追加到产出任务的 `task.json`：

```json
{"path": "<正式 spec 路径>", "sha256": "<内容 sha256 hex>", "adoptedAt": "<UTC ISO>"}
```

写入通道：`task.py set-meta meta.specAdoptions '<json>'`（追加进
`meta.specAdoptions[]` 数组）。既有 meta 通道可写，无 schema 冲突。

## 4. 提升（promotion）与重审（re-review）

- **scope 提升**：`cross-layer`（package → guides、影响面跨包）的采纳必须
  显式人工确认，并记一条 lifecycle human-gate 锚点 `other`、summary 注明被
  提升的路径。
- **防偷换重审**：后续任务发现某个已采纳正式文件的当前内容 sha256 与
  `meta.specAdoptions[]` 里记录的指纹不符 → 该文件视为**未经 review 的变更**，
  必须重新走人工 review 后才能在其上继续叠加新的 spec 更新。禁止在 hash
  漂移未解释的情况下静默沿用该规范。
