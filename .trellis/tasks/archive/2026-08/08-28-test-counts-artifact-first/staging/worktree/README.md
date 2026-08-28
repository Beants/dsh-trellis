# AI Native Harness Dev 工作流包

此工作流包会将 AI Native Harness 工作流及其确定性运行时安装到目标项目中：

```text
<project>/.trellis/workflow.md
<project>/.trellis/workflows/ai-native-harness-dev/
├── manifest.json
├── references/
├── scripts/
└── tests/
```

工作流、规范、技能和智能体是彼此独立的 marketplace 组件。切换工作流不会隐式安装其他组件。

## 来源与安装目标对照表

| 组件 | Marketplace 来源 | 安装目标 | 是否需要 |
| --- | --- | --- | --- |
| 工作流 | `workflows/ai-native-harness-dev/workflow.md` | `.trellis/workflow.md` | 必需 |
| 工作流运行时 | `workflows/ai-native-harness-dev/{scripts,references,tests}` | `.trellis/workflows/ai-native-harness-dev/` | 必需 |
| 规范指南 | `specs/ai-native-harness-dev/` | `.trellis/spec/` | 推荐 |
| 发布计划 | `skills/release-plan/` | 平台技能根目录 | 大型或高风险计划需要 |
| Superpowers 方法 | TDD、系统化调试、代码审查三个技能目录 | 平台技能根目录 | Trellis 原生流程未覆盖的方法 |
| 只读角色 | `agents/ai-native-harness-dev/{review,verify}.md` | `.trellis/agents/` | 必需 |
| 多模型角色 | `agents/ai-native-harness-dev/{builder,teacher}.md` | `.trellis/agents/` | 多模型分工时需要 |

## 从 Git Registry 安装

将 marketplace 目录作为 Git 仓库的根目录发布，或者显式指定其子目录。所选 registry 根目录下必须保留 `index.json`。

```bash
SRC='https://gitlab-cloud.hisense.com/ai-engineering-practices/trellis-marketplace.git'
```

新项目同时安装工作流和配套规范：

```bash
trellis init \
  --registry "$SRC" --template ai-native-harness-dev \
  --workflow-source "$SRC" --workflow ai-native-harness-dev
```

已有项目先预览，再显式启用：

```bash
trellis workflow \
  --marketplace "$SRC" --template ai-native-harness-dev --create-new

# 检查 .trellis/workflow.md.new 后再启用。只有在接受完整的工作流差异后，
# 才使用 --force。
trellis workflow \
  --marketplace "$SRC" --template ai-native-harness-dev --force
```

当前启用且非原生的 `.trellis/workflow.md` 仍由用户管理。Trellis 不会对单个阶段或 `workflow-state` 块进行语义合并。

## 单独安装技能

使用 pinned skills CLI 从已发布 marketplace 仓库一次安装需要的技能：

```bash
npm exec --yes --package=skills@1.5.16 -- skills add \
  https://gitlab-cloud.hisense.com/ai-engineering-practices/trellis-marketplace.git \
  --skill release-plan \
  test-driven-development \
  systematic-debugging \
  requesting-code-review \
  --yes
```

Trellis 原生的 `trellis-brainstorm` 和任务规划 artifacts 负责需求澄清与
实施计划；workflow 自身的验证门禁负责 evidence-before-claims，因此不再
分发同义的 Superpowers skills。

智能体（`review.md`、`verify.md`）由一键安装器自动复制到 `.trellis/agents/`。
已有项目按照 AI 安装协议的步骤 4 安装。工作流在 Phase 1.4 和 2.2b 检查
`.trellis/agents/` 下是否存在对应文件：存在则通过 `trellis channel run --agent`
派发，不存在或派发失败则降级为主会话内联执行。

## 基线生命周期自动化

默认工作流会显式执行完整的基线流程：

1. 阶段 1.4 先 review 任务目录下的 `evidence-plan.json`。
2. 标准激活入口在任务仍为 `planning` 时创建 `before.json`，然后才委托 `task.py start`。
3. 阶段 2.1b 使用同一份 evidence plan 创建 `after.json`。
4. 阶段 2.1b 计算 `diff.json`，并且只阻止新出现的失败。
5. 阶段 2.1b 将 baseline gate 结果写入 `gate-result.jsonl`。
6. 阶段 2.2 将 lint / typecheck / test 结果写入 `gate-result.jsonl`。

此流程无需修改用户拥有的 `.trellis/config.yaml`。

有可执行回归命令时，任务目录中的 `evidence-plan.json` 使用 `required` 模式：

```json
{
  "schema": 1,
  "mode": "required",
  "commands": [
    {"id": "test", "command": "python3 -m unittest discover -v"}
  ]
}
```

确实没有适用的可执行回归检查时，使用带具体理由的 `not_applicable` 模式。激活入口会记录一条可审计的 soft skipped baseline 事件：

```json
{
  "schema": 1,
  "mode": "not_applicable",
  "reason": "仅修改说明文档，没有可执行回归套件"
}
```

标准激活命令：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py \
  --task <task-dir>
```

不要直接用原始 `task.py start` 代替该命令。marketplace 无法拦截低层调用，但 `delivery_checklist.py` 会阻止缺失、不完整或不一致的证据链。任务一旦已是 `in_progress`，缺失的 before 不能事后回填；需要人工确认后恢复到 planning 并重新激活。若无法恢复，只能记录人工批准的交付例外，checklist 仍保持非通过，不能声明 Harness PASS。

可复用工作流配置扩展的 Trellis 原生机制提案见 `references/config-extension-design.md`。

## 技能与子智能体调用时机

以下表格列出 workflow 各阶段加载的 skill 和 sub-agent。**Trellis 原生**表示由 `trellis init` 自动安装；**Marketplace** 表示需从 marketplace 单独安装；**可选**表示平台或项目不具备时 workflow 自动 fallback。

### Trellis 原生技能（`trellis init` 自动安装）

| 技能 | 加载时机 | 用途 | 安装来源 |
| --- | --- | --- | --- |
| `trellis-brainstorm` | Phase 1.1 需求澄清 | 逐条提问、更新 prd.md、拆分 parent/child | Trellis CLI |
| `trellis-before-dev` | Phase 2.1 (inline 平台) | 加载 spec + research 上下文后直接在主会话编码 | Trellis CLI |
| `trellis-check` | Phase 2.2 质量检查 (inline 平台) | spec 合规、lint/typecheck/test、scope 合规 | Trellis CLI |
| `trellis-update-spec` | Phase 3.3 spec 更新 | 将新知识写回 `.trellis/spec/` | Trellis CLI |
| `trellis-break-loop` | Phase 3.2 调试复盘 | 根因分类、解释失败链、预防建议 | Trellis CLI |
| `trellis-session-insight` | 任意时刻用户引用过往对话 | 调用 `trellis mem` 搜索历史 AI 会话 | Trellis CLI |

### Trellis 原生子智能体（`trellis init` 自动安装）

| 子智能体 | 派发时机 | 派发方式 | 上下文注入 |
| --- | --- | --- | --- |
| `trellis-research` | Phase 1.2 研究阶段 | `Task(subagent_type="trellis-research")` | 无 JSONL 注入；自行读取 research/ 目录 |
| `trellis-implement` | Phase 2.1 实现阶段 | `Task(subagent_type="trellis-implement")` | `inject-subagent-context.js` 自动注入 `implement.jsonl` + `prd.md` + `design.md` + `implement.md` |
| `trellis-check` | Phase 2.2 质量检查 (sub-agent 平台) | `Task(subagent_type="trellis-check")` | `inject-subagent-context.js` 自动注入 `check.jsonl` + `prd.md` + `design.md` + `implement.md` |

> **inline vs sub-agent**：Claude Code / Cursor / OpenCode / CodeBuddy / Droid / Pi 使用 sub-agent 派发；codex-inline / Kilo / Antigravity / Devin 使用 skill 内联。Codex 默认 inline，可通过 `.trellis/config.yaml` 的 `codex.dispatch_mode: sub-agent` 切换。

### Marketplace 技能（需单独安装）

| 技能 | 加载时机 | 用途 | 安装来源 |
| --- | --- | --- | --- |
| `release-plan` | Phase 1.0 之后，当请求超出单 task 范围 | 文件化 Plan artifacts、Spec Freeze gate | Marketplace `skills/release-plan/` |
| `test-driven-development` | Phase 2.1 (inline 平台，行为变更时) | RED-GREEN-REFACTOR 循环 | Marketplace `skills/test-driven-development/` (Superpowers pinned) |
| `systematic-debugging` | Phase 3.2 调试复盘 | 根因排查方法论 | Marketplace `skills/systematic-debugging/` (Superpowers pinned) |
| `requesting-code-review` | Phase 2.2 质量检查 | plan/requirements 对比，scope 合规 | Marketplace `skills/requesting-code-review/` (Superpowers pinned) |
| `mem-recall` | 任意时刻用户引用过往对话 | `trellis mem` CLI 的 marketplace 版本（与 `trellis-session-insight` 功能等价） | Marketplace `skills/mem-recall/` |

### 必需智能体（安装器自动安装到 `.trellis/agents/`）

| 智能体 | 派发时机 | 派发方式 | Fallback |
| --- | --- | --- | --- |
| `review` | Phase 1.4 plan review（复杂/高风险任务） | `trellis channel run --agent review` | 主会话内联跑 plan review checklist，标记为 `inline review` |
| `verify` | Phase 2.2b 独立验收（当 `verification-contract.json` 存在时） | `trellis channel run --agent verify` | 主会话内联只读验证；若无契约文件则记录为 not applicable |

### 运行时脚本调用时机

| 脚本 | 调用阶段 | 用途 |
| --- | --- | --- |
| `gate_prd_confirm.py` | 1.1 → 1.2 之间 | 提取 PRD 摘要，用户确认后记录 |
| `plan_contract_check.py` | 1.1 结束前 | PRD/design/implement 完整性 advisory 检查 |
| `evidence_plan.py` | 1.4 + 2.1b + 3.4 | 校验 evidence plan 并计算 canonical SHA-256 |
| `evidence_activate.py` | 1.4 | 在 planning 状态采集 before 或记录 N/A，然后委托 `task.py start` |
| `baseline.py snapshot --phase before` | 1.4 激活入口内部 | 记录实现前测试基线 |
| `baseline.py snapshot --phase after` | 2.1b | 记录实现后测试结果 |
| `baseline.py diff` | 2.1b | 计算 new/known/resolved failures |
| `gate_result.py append` | 2.1b (baseline gate) + 2.2 (lint/typecheck/test gate) | 追加事件到 `gate-result.jsonl` |
| `test_metrics.py parse` | 2.1b / 2.2（由 baseline snapshot 内部调用，也可手动管道） | 从 runner 输出解析用例数与覆盖率产物 |
| `lifecycle_log.py append` | 1.4 / 派发返回后 / 熔断求助 / 3.4 commit 确认等节点 | 追加过程协作事件到 `lifecycle-events.jsonl` |
| `scar_summary.py` | 2.2 (有 WARN 时) | 汇总软门禁伤疤 |
| `rollback_counter.py` | 2.3 每次 rollback | 记录回退事件，≥3 次触发熔断 |
| `verification_contract_check.py` | 2.2b | 校验 Requirement/Case/freeze/execution |
| `delivery_checklist.py` | 3.4 提交前 | 交付物完整性检查 |
| `spec_freshness.py` | 3.3 spec 更新时 | spec 陈旧度 advisory |
| `workflow_integrity_check.py` | 3.5 (定期) | workflow.md 阶段定义自检 |
| `task_resolver.py` | （内部模块，不直接调用） | 上述所有脚本的共享 task 目录解析器 |

### `archive_evidence.py`（after_archive 钩子，归档证据自动化）

安装 workflow 不会自动接线——需要在项目 `.trellis/config.yaml` 显式启用（一次性）：

```yaml
hooks:
  after_archive:
    - "python3 .trellis/workflows/ai-native-harness-dev/scripts/archive_evidence.py"
```

`task.py archive` 在目录移动 + 自动提交之后触发该钩子（`TASK_JSON_PATH` 指向归档后的 task.json），补两份核心不会写的证据：

1. **`task.json.commit`** —— 归档时推导 work commit sha（HEAD 为 `chore(task): archive` 提交时取 `HEAD~1`，否则取 HEAD；已有值不覆盖）。dashboard 的 3.4 步骤锚点与 finish 卡注消费该字段。
2. **`lifecycle-events.jsonl` 的 `phase-transition(in_progress→completed)` 事件** —— lifecycle 协议定义为归档必落、但无核心写入者（report.json 的 phases 时间线因此截断在激活）。顶层规范形状，summary 携带 short sha。

HEAD 是 archive 自动提交时，两处写入 **amend 进该提交**（树保持干净）；`--no-commit` 路径只写文件并 WARN 树脏（证据优先）。全程 best-effort：任何失败打 WARN 退出 0，绝不阻塞归档本身。三路径行为（正常 amend / --no-commit / 非 git 环境）见 dsh-trellis 仓 spec `status-data-contract.md` 的 lifecycle 场景。

## 验证已安装的运行时

工作流包包含用于验证软件开发期间运行时行为的测试。这些测试不验证 marketplace 分发、引导安装程序或工作流编写机制本身。

```bash
python3 -m unittest discover \
  -s .trellis/workflows/ai-native-harness-dev/tests \
  -p 'test_*.py' -v
```

## 效果验证

三组对比实验（各 10 次，共 30 次，全部交互式对话）验证了本工作流的实际效果。完整 Harness 在 30 次实验中是**唯一**能产出基线快照（90%）和门禁证据（80%，26 条事件）的环境。详见 [`docs/experiments/`](../../docs/experiments/)。
