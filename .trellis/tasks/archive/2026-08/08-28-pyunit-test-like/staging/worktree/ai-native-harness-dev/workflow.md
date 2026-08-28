# 开发工作流

> **本文档是可跨项目分发的工作流基准**。它定义流程与门禁（"接口"），项目定制内容通过 `.trellis/contracts/` 下的固定契约路径引用（"实现"由各采用项目自行提供）。
>
> **采用方式**：把本文件放到你的项目作为 `.trellis/workflow.md`（或经 `trellis workflow --template` 安装），然后按下文「扩展点清单（给采用项目组）」填写 `.trellis/contracts/` 下的契约实现。工作流正文不引用任何具体项目的 skill 名、启动脚本或系统名——只引用契约路径。

---

## 扩展机制：接口 / 实现分离

本工作流把"流程约定"与"项目实现"分离，类似接口与实现类：

| 层 | 位置 | 谁维护 | 内容 |
|---|---|---|---|
| **接口（契约）** | `.trellis/contracts/*.md` | 工作流定义骨架，采用项目填写内容 | 测试方案设计规范、质量检查与报告规范、PRD 格式、E2E 环境事实 |
| **实现** | 项目自选：channel agent（`.trellis/agents/*.md`）、skill、模板、人工流程 | 各采用项目 | 承载契约的具体执行者，只要产出满足契约即可 |

工作流正文只引用契约路径（如"按 `.trellis/contracts/test-design.md` 产出"），从不绑定具体 skill 名或工具。项目没有提供某个契约的实现时，对应环节退化为手工执行并显式标注，不得静默跳过。

**必备契约清单**（采用项目必须在 `.trellis/contracts/` 下提供）：

| 契约文件 | 职责 |
|---|---|
| `prd-format.md` | `prd.md` 的结构与质量契约 |
| `test-design.md` | 测试方案（测试步骤 + 测试用例）设计契约 |
| `check.md` | 质量检查、测试执行与测试报告契约 |
| `e2e-environment.md` | E2E 验证环境事实（启动方式、自动化框架、凭证、DB 访问） |

---

## 核心原则

1. **先规划再写代码** — 动手前先想清楚要做什么
2. **规范靠注入而非记忆** — 开发规范通过 hook/skill 注入，不从记忆里回忆
3. **一切落盘** — 调研、决策、教训都写进文件；对话会被压缩，文件不会
4. **增量开发** — 一次只做一个任务
5. **沉淀经验** — 每个任务结束后复盘，把新知识写回 spec
6. **测试先行** — 测试方案（1.1b）先于代码开发（2.1）；设计测试与执行测试必须是不同实体（inline 单实体平台以时间隔离代替，见 `.trellis/contracts/check.md` inline 豁免）

---

## Trellis 系统

### 开发者身份

首次使用时，初始化你的身份：

```bash
python3 ./.trellis/scripts/init_developer.py <your-name>
```

会创建 `.trellis/.developer`（已 gitignore）+ `.trellis/workspace/<your-name>/`。

### 规范系统（Spec System）

`.trellis/spec/` 按包（package）和层（layer）组织开发规范。

- `.trellis/spec/<package>/<layer>/index.md` — 入口，含 **Pre-Development Checklist** + **Quality Check**。真正的规范细则在其指向的 `.md` 文件里。
- `.trellis/spec/guides/index.md` — 跨包思考指南。

```bash
python3 ./.trellis/scripts/get_context.py --mode packages   # 列出包 / 层
```

**何时更新 spec**：发现新 pattern/约定 · 要固化的防 bug 经验 · 新的技术决策。跨项目仓库理解结论按仓库结论模板沉淀：`.trellis/workflows/ai-native-harness-dev/references/repo-conclusion-template.md`（purpose/key_business/upstreams/downstreams/summary 五字段）。

### 任务系统（Task System）

每个任务都有自己的目录，位于 `.trellis/tasks/{MM-DD-name}/`，包含 `task.json`、`prd.md`、可选的 `design.md`、可选的 `implement.md`、可选的 `research/`、测试方案与测试报告文件，以及给支持子智能体的平台用的 context manifest（`implement.jsonl`、`check.jsonl`）。

```bash
# Task lifecycle
python3 ./.trellis/scripts/task.py create "<title>" [--slug <name>] [--parent <dir>]
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py --task <name>  # capture evidence, then start
python3 ./.trellis/scripts/task.py current --source      # show active task and source
python3 ./.trellis/scripts/task.py finish                # clear active task (triggers after_finish hooks)
python3 ./.trellis/scripts/task.py archive <name>        # move to archive/{year-month}/
python3 ./.trellis/scripts/task.py list [--mine] [--status <s>]
python3 ./.trellis/scripts/task.py list-archive

# Code-spec context (injected into implement/check agents via JSONL).
# `implement.jsonl` / `check.jsonl` are seeded on `task create` for sub-agent-capable
# platforms; the AI curates real spec + research entries during planning when needed.
python3 ./.trellis/scripts/task.py add-context <name> <action> <file> <reason>
python3 ./.trellis/scripts/task.py list-context <name> [action]
python3 ./.trellis/scripts/task.py validate <name>

# Task metadata
python3 ./.trellis/scripts/task.py set-branch <name> <branch>
python3 ./.trellis/scripts/task.py set-base-branch <name> <branch>    # PR target
python3 ./.trellis/scripts/task.py set-scope <name> <scope>

# Hierarchy (parent/child)
python3 ./.trellis/scripts/task.py add-subtask <parent> <child>
python3 ./.trellis/scripts/task.py remove-subtask <parent> <child>

# PR creation
python3 ./.trellis/scripts/task.py create-pr [name] [--dry-run]
```

> 运行 `python3 ./.trellis/scripts/task.py --help` 查看权威且最新的完整列表。

**当前任务机制（Current-task mechanism）**：`task.py create` 创建任务目录，并（当有 session 身份时）自动设置 per-session active-task 指针，让 planning breadcrumb 立即触发。Harness 的标准激活入口是 `evidence_activate.py`：它在任务仍为 `planning` 时先采集 before 证据或记录明确的 not-applicable 决定，再委托 `task.py start` 写入同一个指针并把 `task.json.status` 翻成 `in_progress`。状态存于 `.trellis/.runtime/sessions/`。如果从 hook 输入、`TRELLIS_CONTEXT_ID` 或平台原生 session 环境变量都拿不到 context key，委托的 `task.py start` 会失败并给出 session 身份提示。`task.py finish` 删除当前 session 文件（status 不变）。`task.py archive <task>` 写入 `status=completed`，把目录移到 `archive/`，并删除任何仍指向该归档任务的 runtime session 文件。

**任务数据上报投影（report.json）**：Harness 工作流在生命周期节点指示 agent 跑 `report_store.py`（本 workflow 自带，纯标准库，不依赖内核改动）维护 `.trellis/tasks/<task-dir>/report.json`。它是 `task.json` 面向统计/上报消费端的**投影**，不是事实来源——脚本只读 `task.json`，从不回写。四个节点：

1. **Phase 1.4 激活成功后**：`report_store.py start <task-dir>` 初始化 taskNo / projectUrl / reporter / taskDescription / taskStartTime（幂等，重跑只补缺字段）。
2. **Phase 2.2 每次集成测试后**：`report_store.py record-check <task-dir>` 增量更新 testStats（三级统计）与 fixEvents（原子修复事件）。
3. **Phase 3.5 收尾时**：`report_store.py finish <task-dir>` 写入 `taskEndTime`（completedAtIso）。
4. **archive**：`task.py archive` 后文件随目录移入 `archive/YYYY-MM/`（随 git 走）。

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py start <task-dir>
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py record-check <task-dir>
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py finish <task-dir>
```

aborted 任务的 `taskEndTime` 保持 null，废弃状态由消费端结合同目录 `task.json` 的 `status` 判断。脚本对字段缺省、结构变异、损坏 JSON 都防御式处理（还没跑过检查的任务缺字段静默跳过防噪，其余异常 WARN；均 exit 0，不阻塞主流程）；参数错误 exit 2。装了本 workflow 即有，任何 trellis 版本可用。如需任务统计或上报，用 marketplace 的 `task-report-collector` skill。

**生命周期事件流（lifecycle-events.jsonl）**：门禁执行结果归 `gate-result.jsonl`（质量事实）；过程协作事实——人工介入、子智能体派发、plan review 结论、阶段转换、多模型咨询——由 `lifecycle_log.py` 追加到 `.trellis/tasks/<task-dir>/lifecycle-events.jsonl`（append-only，一行一事件）。五类事件与接线节点：

| kind | 记录时机 | 关键字段 |
|---|---|---|
| `human-gate` | 分流建任务同意 / PRD 确认 / 1.4 激活批准 / 熔断求助 / 3.4 commit 确认 | `anchor` |
| `dispatch` | 每次派发返回后（Worker 交接契约字段直接落盘） | `role`、`status`、`filesTouched` |
| `review-verdict` | plan review checklist 跑完时 | `verdict`、`mode` |
| `phase-transition` | 状态转换（激活→in_progress、archive→completed） | `fromStatus`、`toStatus` |
| `consult` | teacher 等多模型咨询后 | `channel`、`topic` |

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind human-gate --anchor activation-approval \
  --summary "用户批准 prd/design/测试方案"
```

漏记无法事后校验（与 gate 事件同一信任模型），但每个锚点一条命令的成本远低于丢失统计的价值。`triage-consent` 与 `prd-confirm` 发生在无脚本的会话门禁处：前者在分流征得同意时随手 append，后者与 `gate_prd_confirm.py --confirm` 同步追加一条。schema 与口径见 spec guide `lifecycle-events-protocol.md`。

### Workspace 系统

在 `.trellis/workspace/<developer>/` 下记录每次 AI session，用于跨 session 追踪。

- `journal-N.md` — session 日志。**单文件最多 2000 行**；超出后自动新建 `journal-(N+1).md`。
- `index.md` — 个人索引（总 session 数、最近活跃）。

```bash
python3 ./.trellis/scripts/add_session.py --title "Title" --commit "hash" --summary "Summary"
```

### Context 脚本

```bash
python3 ./.trellis/scripts/get_context.py                            # full session runtime
python3 ./.trellis/scripts/get_context.py --mode packages            # available packages + spec layers
python3 ./.trellis/scripts/get_context.py --mode phase --step <X.Y>  # detailed guide for a workflow step
```

---

<!--
  WORKFLOW-STATE BREADCRUMB 契约（改下面这些 tag 块之前先读这段）

  下面 ## Phase Index 区里内嵌的 [workflow-state:STATUS] 块是 per-turn
  `<workflow-state>` breadcrumb 的唯一真相来源——所有受支持 AI 平台的
  UserPromptSubmit hook 都读它。inject-workflow-state.py（Python 平台）和
  inject-workflow-state.js（OpenCode 插件）只解析这些块——v0.5.0-rc.0 之后
  脚本里不再 baked 任何 fallback dict。

  STATUS 字符集：[A-Za-z0-9_-]+。当 hook 找不到 tag 时，降级为一句通用的
  "Refer to workflow.md for current step." —— 故意让它可见，好让用户发现
  并修复破损的 workflow.md。

  不变式（test/regression.test.ts）：
    workflow-walkthrough 里每个标了 `[required · once]` 的步骤，都必须在其
    所属 phase 的 [workflow-state:*] 块里有一条对应的 enforcement 行。
    breadcrumb 是唯一的 per-turn 通道；如果某必做步骤没在那提到，AI 会
    静默跳过它（Phase 1 planning gate 跳过、Phase 3.4 commit 跳过都是通过
    这个缺口暴露出来的）。本版本新增的 `[required · once]` 步骤：
    1.1b（测试方案设计，enforcement 在 planning 块）与
    2.1a（测试基线门禁，enforcement 在 in_progress 块）。

  TAG ↔ PHASE 作用域：
    [workflow-state:no_task]      → 没有 active task；Phase 1 之前
    [workflow-state:planning]     → 整个 Phase 1（status='planning'）
    [workflow-state:planning-inline] → Phase 1 的 Codex inline 变体
    [workflow-state:in_progress]  → Phase 2 + Phase 3.2-3.4
                                    （status 从 task.py start 到
                                    task.py archive 期间一直是 'in_progress'）
    [workflow-state:in_progress-inline] → Phase 2/3 的 Codex inline 变体
    [workflow-state:completed]    → 当前是 DEAD：cmd_archive 在同一次调用里
                                    翻转 status 并移动目录，所以 resolver
                                    丢失指针（块保留，留给未来一次显式的
                                    in_progress→completed 转换）

  编辑检查清单：
    - 改某个 [workflow-state:STATUS] 块时，同时检查对应 phase 的
      `[required · once]` walkthrough 步骤是否同步
    - `trellis update` 比较整个 workflow 文件；它不会 merge
      `[workflow-state:*]` 块。用
      `trellis workflow --template <id> --marketplace <source> --create-new`
      预览非原生 workflow 的改动。
-->

## Phase Index

```
Phase 1: Plan    → 分流、征得建任务同意，然后写规划产物（含测试方案）
Phase 2: Execute → 仅在 task status 变为 in_progress 后才实现；对照测试基线验证
Phase 3: Finish  → 验证、更新 spec、commit 并收尾
```

### 请求分流（Request Triage）

- 简单对话或小任务：只问这一 turn 是否该建 Trellis 任务。用户说不用，本 session 就跳过 Trellis。
- 复杂任务：问是否可以建 Trellis 任务并进入 planning。用户说不用，就别做大范围 inline 实现；解释、澄清 scope、或建议拆小。
- 用户同意建任务 ≠ 同意开始实现。planning 仍然先行。

### 规划产物（Planning Artifacts）

- `prd.md` — 需求、约束、验收标准。格式遵循 `.trellis/contracts/prd-format.md` 契约。别把技术设计或执行清单放这儿。
- `design.md` — 复杂任务的技术设计：边界、契约、数据流、权衡、兼容性、上线 / 回滚形态。
- `implement.md` — 复杂任务的执行计划：有序 checklist、验证命令、review gate、回滚点。
- `implement.jsonl` / `check.jsonl` — 给子智能体用的 spec/research manifest。它们不替代 `implement.md`。
- `test-plan-unit.md` + `test-plan-integration.md` — **测试方案**（步骤 1.1b 产出，实现之前；是 Phase 2 的验证基线）。按 `.trellis/contracts/test-design.md` 契约拆成两份独立文件，绝不合并。
- `test-report-unit.md` + `test-report-integration.md` — **测试报告**（2.2 集成测试产出）。按 `.trellis/contracts/check.md` 契约：两份独立文件、中文正文、总结 → 逐用例表 → 问题记录三段式。
- `acceptance-matrix.md` / `verification-contract.json` — 复杂或高风险任务可选的人/机可追溯产物；轻量任务不需要。
- 轻量任务可以只有 PRD + 两份测试方案。复杂任务在 Harness 激活前必须有 `prd.md`、`design.md`、`implement.md`、两份测试方案。

### 父 / 子任务树（Parent / Child Task Trees）

当一个用户请求包含多个可独立验证的交付物时，用父任务。父任务持有源需求集、任务地图、跨子任务验收标准、以及最终集成 review；除非父任务本身也有直接的活要干，否则通常不应作为实现目标。

子任务用于那些可以独立规划、实现、检查、归档的交付物。父子结构不是依赖系统：如果子任务 B 必须等子任务 A，把那个顺序写进子任务 B 的 `prd.md` / `implement.md`，并保持每个子任务的验收标准可测。

条件并行计划必须声明 `depends_on`、预测的 `touches`、以及 `global_changes`。共享文件、入口、协议/schema、数据库/配置、或发布状态的任务，分波次跑，或走一条串行集成车道。merge、publish、最终验证、commit 是 Join 阶段操作。

用 `task.py create "<title>" --slug <name> --parent <parent-dir>` 创建新子任务。用 `task.py add-subtask <parent> <child>` 关联已有任务，用 `task.py remove-subtask <parent> <child>` 解开错关联。

<!-- Per-turn breadcrumb：没有 active task（Phase 1 之前）时显示 -->

[workflow-state:no_task]
执行者协议(每 turn 第一优先级):先讲现象再讲范围。每条论断带证据等级 `[已验证]`/`[推测]`/`[代码既有用法]`/`[待业务确认]`。推荐依赖 `[推测]` 必须显式声明(见 `.trellis/workflows/ai-native-harness-dev/references/executor-protocol.md` 推测传播规则)。用户说"你来定"直接定 + 理由,不再抛选择题。决策数 > 5 时主动提示 scope 蔓延。用户问"现状是啥/你这是修什么"= 你已经失败,切 7 段调试汇报。
没有 active task。先对本 turn 做分流，征得建任务同意后再建任何 Trellis 任务。
简单对话 / 小任务：只问这一 turn 是否该建 Trellis 任务。用户说不用，本 session 跳过 Trellis。
复杂任务：问用户是否可以建 Trellis 任务并进入 planning 阶段。用户说不用，就解释、澄清 scope、或建议拆小。
[/workflow-state:no_task]

### Phase 1: Plan
- 1.0 创建任务 `[required · once]`（仅在征得建任务同意后）
- 1.1 需求探索 `[required · repeatable]`（`prd.md` 遵循 `.trellis/contracts/prd-format.md`；复杂任务还需 `design.md` + `implement.md`）
- 1.1b 测试方案设计 `[required · once]`（`test-plan-unit.md` + `test-plan-integration.md`，按 `.trellis/contracts/test-design.md`；实现之前产出，在 1.4 门禁与 prd/design 一起 review）
- 1.2 调研 `[optional · repeatable]`
- 1.3 配置 context `[required · once]` — Claude Code, Cursor, OpenCode, Codex, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Grok, Kimi Code（仅 sub-agent 派发平台；inline 平台跳过）
- 1.4 激活任务 `[required · once]`（HUMAN review gate：用户显式批准 prd + design + 测试方案——呈报时附 plan review 结论与 findings——后才激活；review evidence plan 后由包装器采集 before 并 start；status → in_progress）
- 1.5 完成条件

<!-- Per-turn breadcrumb：整个 Phase 1 期间（status='planning'）显示 -->

[workflow-state:planning]
多模型模式：若 `.trellis/agents/teacher.md` 存在，planner 遇到高难度技术问题（已穷尽代码/spec/归档 task 查证后）可 `trellis channel run --agent teacher` 咨询；teacher 只答疑不落盘，结论由 planner 纳入 artifact。调研落盘仍走 1.2 原生路径。
执行者协议(每 turn 第一优先级):先讲现象/预期/证据,再讲范围。禁止把 N 个 mismatch 当选择题抛给用户却不逐条说明。信息缺口 → 带默认动作的具体请求。每条论断带证据等级。**推荐依赖 `[推测]` 必须显式声明 + 暴露隐性假设**(见 `.trellis/workflows/ai-native-harness-dev/references/executor-protocol.md` 推测传播规则 + 隐性假设暴露)。用户说"你来定" → 直接定 + 理由。**Brainstorm 节奏**:每问新问题前列"已收敛决策清单";决策数 > 4 主动提供"批量授权"选项;决策数 > 5 或 scope gap > 3 倍或引入新子系统时主动提示 scope 蔓延;PRD Convergence Pass 后不能再问新问题,新问题归 v2 backlog。**Self-review 时机**:打算提 start 前 2 轮主动预告"我马上要跑 self-review"。
加载 `trellis-brainstorm`；留在 planning。第一个问题抛出前，先预载项目约定作为既定上下文：读项目约定目录（如 `.qoder/rules/` 的核心规范 + 与目标子域匹配的 L2/L3 文件，若项目有此体系）、`.trellis/spec/` 索引、项目级配置文件（若存在）。把它们当既定事实——项目约定已回答的问题不要再问用户。
每次 `prd.md` 更新遵循 `.trellis/contracts/prd-format.md` 契约：固定六段、EARS 验收标准、量化 NFR、显式边界、证据化数据模型、阻塞性 Open Questions。新增/变更流程需 Mermaid 图；表结构变更需 `erDiagram`；展示字段需来源披露；接口字段变更需赋值逻辑披露。
顺序：方案评审 (prd.md) -> 技术设计 (design.md + implement.md) -> 测试方案 (test-plan-unit.md + test-plan-integration.md，步骤 1.1b，按 `.trellis/contracts/test-design.md`) -> 人工 review 门禁 -> 标准激活 (1.4)。
轻量任务：`prd.md` + 两份测试方案够用。复杂任务：写完 `prd.md`、`design.md`、`implement.md` 和两份测试方案；激活任务前请求 review。
HUMAN review 门禁 (1.4)：把 prd + design + 测试方案**连同 plan review 结论**（verdict + blocking/advisory findings 含 file:line + 已按 findings 修复的说明）呈给用户，等显式批准后才激活；plan review 为 REJECTED 或 blocking 未解决时不得请求本门禁。绝不凭自己的判断激活。
多交付物 scope：考虑父任务加可独立验证的子任务；依赖必须写在子任务 artifact 里，不能靠树位置暗示。
子智能体模式：start 前把 `implement.jsonl`、`check.jsonl` 整理成 spec/research manifest（步骤 1.3，激活前必须完成；inline 平台跳过）。
测试方案（1.1b）必须在请求激活前产出并与 prd/design 一起呈交人工 review——缺测试方案不得请求 1.4 门禁。
测试分级在 1.1 定（docs 豁免/轻量≥unit/复杂 unit+api/高风险全三类）；plan review checklist 第 8 项（单源：`references/plan-review-dispatch.md`）要求 evidence-plan 命令集覆盖分级要求的测试层级（或 not_applicable 有理由）。

能力驱动的 plan review（**HARD BLOCK** —— 没 review 结论，不激活任务；AI 评审是人工终审的前置过滤器，verdict 永不替代 1.4 人工批准）：
  派发决策（按顺序检查，能力驱动、不绑定平台名）：
  1. 若 `.trellis/agents/review.md` 存在且 `trellis channel` 可用，派发一个只读 review 智能体：
     ```bash
     trellis channel run --agent review --cwd "$PWD" --timeout 10m \
       --message "Active task: $(python3 ./.trellis/scripts/task.py current --source 2>/dev/null || echo unknown). Review plan artifacts against the checklist. Return APPROVED|CONDITIONAL|REJECTED."
     ```
     若派发失败（provider 不可用、超时、非 0 退出），落到下一步。
  2. 若平台提供原生 subagent 派发工具（harness 级 Task/subagent 机制），按 `.trellis/workflows/ai-native-harness-dev/references/plan-review-dispatch.md` 的派发模板发一个只读评审 subagent（prompt 首行 `Active task: <task-path>`；只读、不自修、不再派发子智能体）。模板文件缺失时落到第 3 步，不得静默跳过。
  3. inline review：在主 session 里按同一份 checklist 跑一遍，标注为 `inline review`。
  不要虚构一个并未安装的具名 agent。
  检查项、评审员协议与报告格式单源在 `references/plan-review-dispatch.md`（channel / subagent / inline 三种形态同用）。
  收到 subagent 报告后：先 `git status` 后验只读（出现新改动即本轮作废、重审），再落账（仅 agent 形态在此落账；inline 形态在 1.4 节点统一落账）：
  ```bash
  python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
    --task <task-dir> --kind review-verdict --verdict <APPROVED|CONDITIONAL|REJECTED> --mode agent \
    --summary "Plan review: <verdict>"
  ```
  verdict 分流：REJECTED 或 blocking findings 未解决 → 修 artifact 后重审，**不得请求人工门禁**；CONDITIONAL → 带条件清单进人工门禁；APPROVED → 进人工门禁。
[/workflow-state:planning]

<!-- Per-turn breadcrumb：codex.dispatch_mode=inline 时整个 Phase 1 期间显示。
     仅 Codex 选择的 [workflow-state:planning] 替代版。主智能体在 Phase 2 直接
     改代码，所以跳过 jsonl 整理——inline workflow 加载 `trellis-before-dev`
     而不是向子智能体注入 JSONL。 -->

[workflow-state:planning-inline]
加载 `trellis-brainstorm`；留在 planning。第一个问题抛出前，先预载项目约定作为既定上下文：读项目约定目录（如 `.qoder/rules/` 的核心规范 + 与目标子域匹配的 L2/L3 文件，若项目有此体系）、`.trellis/spec/` 索引、项目级配置文件（若存在）。把它们当既定事实——项目约定已回答的问题不要再问用户。
每次 `prd.md` 更新遵循 `.trellis/contracts/prd-format.md` 契约：固定六段、EARS 验收标准、量化 NFR、显式边界、证据化数据模型、阻塞性 Open Questions。
顺序：方案评审 (prd.md) -> 技术设计 (design.md + implement.md) -> 测试方案 (test-plan-unit.md + test-plan-integration.md，步骤 1.1b) -> 人工 review 门禁 -> 标准激活 (1.4)。
轻量任务：`prd.md` + 两份测试方案够用。复杂任务：还需 `design.md` 和 `implement.md`。激活前等用户显式批准。
多交付物 scope：考虑父任务加可独立验证的子任务；依赖必须写在子任务 artifact 里，不能靠树位置暗示。
inline 模式：跳过 jsonl 整理；Phase 2 通过 `trellis-before-dev` 读取 artifact/spec。
请求 Spec Freeze 前，在标准 planning 块里 inline 跑一遍能力驱动的 plan review checklist（检查项单源：`.trellis/workflows/ai-native-harness-dev/references/plan-review-dispatch.md`），结果标注为 `inline review`。
[/workflow-state:planning-inline]

### Phase 2: Execute
- 2.1 实现 `[required · repeatable]`（按分级产出测试并自检：轻量 ≥ unit；1.1b 产出的测试方案是验证基线，实现者不得重新设计测试方案）
- 2.1a 测试基线门禁 `[required · once]`（校验 `test-plan-unit.md` + `test-plan-integration.md` 存在——正常由 1.1b 产出；仅缺失时在此兜底生成）
- 2.1b 代码 review `[required · repeatable]`（只做 review，不跑任何测试）
- 2.2 集成测试 `[required · repeatable]`（前置硬门禁：测试方案文件存在，否则执行者拒跑；按 test-plan 逐用例执行 api/e2e + evidence-plan after/diff + 最后一遍，必须产出两份测试报告）
- 2.2b 独立验收验证 `[conditional · repeatable]`
- 2.3 回滚 `[on demand]`

<!-- Per-turn breadcrumb：status='in_progress' 期间显示。
     Scope：整个 Phase 2 + Phase 3.2-3.4（status 从 task.py start 到
     task.py archive 一直是 'in_progress'；只有 archive 才翻它）。所以
     正文必须覆盖从实现到 commit 的每个必做步骤，包括 Phase 3.3 spec 更新
     和 Phase 3.4 commit。 -->

子智能体派发协议适用于所有平台和所有子智能体，包括 native Codex `SubagentStart` 注入（child-side 加载作兜底）、class-2 的 Gemini/Qoder/Copilot/Reasonix/Trae/Grok/Kimi Code、hook-backed 的 ZCode/Snow，以及 `trellis-research`：每个派发提示都以 `Active task: <task path from task.py current>` 开头，然后才是角色相关指令。在 Grok Build 上用 `spawn_subagent` 并把 `subagent_type` 设为 Trellis agent 名（如 `trellis-implement`）；在 Kimi Code 上派发内置 `coder` / `explore` 子智能体，配对应的 `.kimi-code/skills/trellis-<role>/SKILL.md`。

[workflow-state:in_progress]
多模型模式：若 `.trellis/agents/builder.md` 存在，2.1 实现优先 `trellis channel run --agent builder` 派发；builder 返回的 Worker 交接契约是证据，门禁判断（2.1b review、2.2 集成测试、delivery checklist）仍归主会话。派发失败落回平台原生 `trellis-implement`。
执行者协议(每 turn 第一优先级):(1) 任何"接口/数据不一致"的根因排查前,先读取并对齐项目真实环境配置;切换环境是 Human Gate。(2) 没请求矩阵不能声称"缓存/会话粘性/LLM 失败"。(3) 每条论断带证据等级 `[已验证]`/`[推测]`/`[代码既有用法]`/`[待业务确认]`。**推荐依赖 `[推测]` 必须显式声明 + 暴露隐性假设**(见 `.trellis/workflows/ai-native-harness-dev/references/executor-protocol.md` 推测传播规则 + 隐性假设暴露)。(4) 禁止过早声明硬阻塞 —— 先试归档 task / fixtures / mocks。(5) 用户说"你来定" → 直接定 + 理由,不再抛选择题。
工具：`trellis-implement` / `trellis-research` 仅是子智能体类型（Task/Agent tool，不是 Skill；没有同名的 skill）。`trellis-update-spec` 是 skill。`trellis-check` 两者都有；改代码后验证时优先用 Agent 形态。
流程：`trellis-implement` -> `trellis-check` -> `trellis-update-spec` -> commit（Phase 3.4）-> `/trellis:finish-work`。
主 session 默认：派发 implement/check 子智能体。子智能体自豁免：若已是 `trellis-implement`，不要再 spawn 另一个 `trellis-implement` / `trellis-check`；若已是 `trellis-check`，不要再 spawn 另一个 `trellis-check` / `trellis-implement`。派发仅限主 session。
派发提示以 `Active task: <task path from task.py current>` 开头。读取 context：jsonl 条目 -> `prd.md` -> `design.md if present` -> `implement.md if present`。
第一次改代码前，先跑 Phase 1.4 的 baseline snapshot（用 review 过的验证命令集）确保 `baseline/before.json` 存在。不要覆盖已有的 before snapshot。
2.1a 校验 `test-plan-unit.md` + `test-plan-integration.md` 存在（正常由 1.1b 产出；缺失在此兜底生成）；实现者不得重新设计测试方案。
2.1 按分级产出测试并自检（轻量 ≥ unit）；2.1b 代码 review（不跑测试）；2.2 集成测试（按 test-plan 逐用例执行 + evidence-plan after/diff，api/e2e 只在此判卷一次）。
[/workflow-state:in_progress]

<!-- Per-turn breadcrumb：codex.dispatch_mode=inline 且 status='in_progress' 时
     显示。仅 Codex 选择的 [workflow-state:in_progress] 替代版。主 session 直接
     改代码，不派发子智能体。 -->

[workflow-state:in_progress-inline]
流程：`trellis-before-dev` -> 改代码 -> `trellis-check` -> 验证 -> `trellis-update-spec` -> commit（Phase 3.4）-> `/trellis:finish-work`。
inline 模式下不要派发 implement/check 子智能体。
读取 context：`prd.md` -> `design.md if present` -> `implement.md if present`，加上 skill 加载的相关 spec/research。
第一次改代码前，先跑 Phase 1.4 的 baseline snapshot（用 review 过的验证命令集）确保 `baseline/before.json` 存在。不要覆盖已有的 before snapshot。
2.1a 校验 `test-plan-unit.md` + `test-plan-integration.md` 存在（正常由 1.1b 产出；缺失在此兜底生成）；实现者不得重新设计测试方案。
2.1 按分级产出测试并自检（轻量 ≥ unit）；2.1b 代码 review（不跑测试）；2.2 集成测试（按 test-plan 逐用例执行 + evidence-plan after/diff，api/e2e 只在此判卷一次）。
[/workflow-state:in_progress-inline]

### Phase 3: Finish
- 3.2 调试复盘 `[on demand]`
- 3.3 Spec 更新 `[required · once]`
- 3.4 提交变更 `[required · once]`
- 3.5 收尾提醒

> 注：步骤 3.1 已并入 2.2（最后一轮全 scope 检查）和 3.4（commit 前奏）。编号保持稳定，以免破坏外部引用。

<!-- Per-turn breadcrumb：status='completed' 时显示。
     正常流程里当前是 DEAD：cmd_archive 在把任务目录移到 archive/ 的同一次调用里
     写 status='completed'，所以 active-task resolver 丢失指针，hook 永远不会在
     已归档任务上触发。块保留，留给未来的 status 转换重设计（例如一次显式的
     in_progress→completed 命令）。与 live 块走同一个 spec 通道编辑。 -->

[workflow-state:completed]
代码已 commit。运行 `/trellis:finish-work`；若有未提交内容，先回 Phase 3.4。
[/workflow-state:completed]

### 规则

1. 先判断你在哪个 Phase，然后从该 Phase 的下一步继续
2. 每个 Phase 内按顺序执行步骤；`[required]` 步骤不能跳
3. Phase 可以回滚（例如 Execute 暴露 prd 缺陷 → 回 Plan 修，再重回 Execute）
4. 标了 `[once]` 的步骤：输出已存在就跳过，不重跑
5. artifact 是否存在决定下一步；缺 `design.md` / `implement.md` 对轻量任务是合法的，对复杂任务则是 planning 不完整。

### Active Task 路由

在 active task 内，当用户请求匹配下列某种意图时，先路由，再按需加载详细 phase 步骤。

### Skill 路由

当用户请求匹配下列某种意图时，先加载对应 skill（或派发对应子智能体）—— 不要跳过 skill。

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

| 用户意图 | 路由 |
|---|---|
| 想要新功能 / 需求不清楚 | `trellis-brainstorm` |
| 准备写代码 / 开始实现 | 按 Phase 2.1 派发 `trellis-implement` 子智能体 |
| 写完了 / 想验证 | 按 Phase 2.1b/2.2 派发 `trellis-check` 子智能体（先 review，后集成测试） |
| 卡住 / 同一个 bug 修了好几次 | `trellis-break-loop` |
| Spec 需要更新 | `trellis-update-spec` |
| 提到过往 AI 对话 / "上次怎么解的" / "之前讨论过吗" | `trellis-session-insight`（或装了 `mem-recall` 用它） |

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

| 用户意图 | Skill |
|---|---|
| 想要新功能 / 需求不清楚 | `trellis-brainstorm` |
| 准备写代码 / 开始实现 | `trellis-before-dev`（然后在主 session 里直接实现） |
| 写完了 / 想验证 | `trellis-check`（先 2.1b review，后 2.2 集成测试） |
| 卡住 / 同一个 bug 修了好几次 | `trellis-break-loop` |
| Spec 需要更新 | `trellis-update-spec` |
| 提到过往 AI 对话 / "上次怎么解的" / "之前讨论过吗" | `trellis-session-insight`（或装了 `mem-recall` 用它） |

[/codex-inline, Kilo, Antigravity, Devin]

### 不要跳过 skill

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

| 你在想 | 为什么是错的 |
|---|---|
| "这简单，我在主线程里直接写" | 派发 `trellis-implement` 是更省事的路；跳过它会诱使你在主线程里写代码、丢失 spec context —— 子智能体会被注入 `implement.jsonl`，你不会 |
| "我在 plan mode 里已经想过了" | plan-mode 的产物在内存里 —— 子智能体看不到；必须先落盘到 prd.md |
| "我已经知道 spec 了" | spec 可能自你上次读过后已更新；子智能体拿的是新副本，你未必 |
| "先写代码，回头再 check" | `trellis-check` 能暴露你自己注意不到的问题；越早越省 |

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

| 你在想 | 为什么是错的 |
|---|---|
| "这简单，直接写" | 简单任务经常会长复杂；`trellis-before-dev` 不到一分钟，还能加载你需要的 spec context |
| "我在 plan mode 里已经想过了" | plan-mode 的产物在内存里 —— 写代码前必须先落盘到 prd.md |
| "我已经知道 spec 了" | spec 可能自你上次读过后已更新；再读一遍 |

[/codex-inline, Kilo, Antigravity, Devin]

### AI Native Plan 路由

对于超出单个 Trellis 任务范围的复杂、多交付物、或高风险规划，在征得建任务同意后加载 `release-plan`。它在 Trellis 之上协调基于文件的 Plan 产物（`plan-state.yaml`、source-index、decision log）和 Spec Freeze 门禁。

当请求匹配以下任意一项时路由到 `release-plan`：

- PRD 加会议纪要、多周或多 story 的 scope
- Jira 缺陷、生产问题、或需要结构化分级的支持升级
- 上游字段 / API / schema / event / 权限变更
- 指标、报表、对账、或数据不一致的调查
- prompt、工具、workflow、或 agent 行为的回归
- 任何需要在开始实现前做 Spec Freeze 的请求

对修复类任务、调试 session、以及任何执行阶段的 turn，还要加载 `.trellis/workflows/ai-native-harness-dev/references/executor-protocol.md`。它约束 agent 行为（executor 优先、证据等级标注、环境边界保护、下环境结论前先有请求矩阵），不论是否使用 Plan 产物。

拿不准时，优先走更简单的路：Trellis 原生的 brainstorm/implement/check 能处理大多数单任务工作。`release-plan` 用于规划面本身需要落盘的情况。

### 多模型角色映射（可选）

当项目采用多模型分工（例如 planner + builder + teacher）时，通过 `.trellis/agents/` 把角色映射到不同模型：

| 角色 | Agent 文件 | 建议模型 | Workflow 映射 |
|---|---|---|---|
| Planner（主会话） | （主会话本身，不经 channel） | 如 GLM-5.2（配 opencode） | Phase 1 需求/设计/决策、2.1b/2.2/2.2b 门禁、Phase 3 |
| Builder | `.trellis/agents/builder.md` | 如 DeepSeek V4 | Phase 2.1 实现派发 |
| Teacher | `.trellis/agents/teacher.md` | 如 Kimi3 | planner 高难度问题答疑（任意 phase 按需咨询）；不调研落盘、不执行 |
| Review / Verify | `.trellis/agents/{review,verify}.md` | 可独立配置 | 1.4 plan review、2.2b 独立验收 |

**Teacher 咨询派发**（planner 遇到超出自身把握的高难度技术问题时，能力驱动，派发失败则 planner 自行标注 `[推测]` 继续）：

```bash
trellis channel run --agent teacher --cwd "$PWD" --timeout 20m \
  --message "Question: <具体问题>. Context: <背景>. What we already know: <已知>. What we need: <需要什么>."
```

向 teacher 提问遵循 executor-protocol 的问题结构；teacher 只答疑不落盘，有价值的结论由 planner 写进 `research/` 或 design artifact；`[推测]` 结论不能作为设计决策的唯一依据。

约定：
- 派发决策一律走能力驱动原则：agent 文件存在且派发成功 → channel worker；否则落回平台原生子智能体或 inline。
- agent frontmatter 的 `provider`/`model` 决定 worker 实际使用的 CLI 与模型；用 `trellis channel run --model <id>` 可临时覆盖。
- 所有门禁决策权（evidence gate、baseline diff、gate_result、delivery checklist）留在主会话；worker 只产出交接证据，不做生命周期决策。
- 主会话 planner 模型的选择由各平台自身配置决定（如 opencode 的 model 配置），不在本 workflow 范围内。

### 护栏（Guardrails）

- 同意建任务 ≠ 同意实现；实现要等 artifact review 和 evidence plan review 后的标准激活。
- 轻量任务可以只有 PRD；复杂任务需要 `design.md` + `implement.md`。
- Planning 必须落盘到任务 artifact；检查必须在报告完成前跑。
- 任何 PASS 或完成声明都需要来自当前代码状态的 fresh 命令证据。读 exit code 和相关输出后再报成功；更早的某次跑或实现者的报告都不算数。

### 加载步骤详情

每一步，运行下面命令取详细指引：

```bash
python3 ./.trellis/scripts/get_context.py --mode phase --step <step>
# e.g. python3 ./.trellis/scripts/get_context.py --mode phase --step 1.1
```

---

## Phase 1: Plan

目标：给请求分级，需要任务时征得建任务同意，并产出实现前所需的 planning artifact。

#### 1.0 创建任务 `[required · once]`

仅在征得建任务同意后创建任务目录。该命令把 status 设为 `planning`、写 `task.json`、创建默认 `prd.md`，并在有 session 身份时自动把 active 指针指向新任务：

```bash
python3 ./.trellis/scripts/task.py create "<task title>" --slug <name>
```

`--slug` 只是人类可读的名字。**不要**加 `MM-DD-` 日期前缀；`task.py create` 会自动加。

对任务树，先建父任务，再用 `--parent <parent-dir>` 建每个子任务。不要因为子任务存在就 start 父任务；start 持有下一个可独立验证交付物的那个子任务。

这条命令成功后，per-turn breadcrumb 自动切到 `[workflow-state:planning]`，告诉 AI 留在 planning。

这里只跑 `create` —— 不要同时跑 `start`。`start` 会把 status 翻成 `in_progress`，在 planning artifact 被 review 之前就把 breadcrumb 切到实现阶段。把 `start` 留给步骤 1.4。

当 `python3 ./.trellis/scripts/task.py current --source` 已指向某任务时跳过。

#### 1.1 需求探索 `[required · repeatable]`

加载 `trellis-brainstorm` skill，按该 skill 的指引与用户交互式探索需求。

brainstorm skill 会引导你：
- 一次只问一个问题
- 优先做调研而非问用户
- 优先给选项而非开放式提问
- 每次用户回答后立即更新 `prd.md`
- 当交付物可独立验证时，把大 scope 拆成父任务 + 子任务
- 让 `prd.md` 聚焦于需求和验收标准
- 复杂任务在开始实现前产出 `design.md` 和 `implement.md`

需求澄清、PRD 收敛和复杂任务的 `design.md` / `implement.md` 由 Trellis `trellis-brainstorm` 统一负责。不要再创建 Superpowers 计划目录或第二套规划账本；确定性的 artifact 完整性由本 workflow 的 advisory checker 负责。

考虑父/子拆分时：
- 一个请求包含多个可独立验证的交付物时，用父任务。
- 父任务持有源需求、子任务映射、跨子任务验收标准、最终集成 review。
- 子任务持有可以独立规划、实现、检查、归档的实际交付物。
- 父子结构不是依赖系统。若子任务 B 依赖子任务 A，把那个顺序写进子任务 B 的 `prd.md` / `implement.md`。
- start 持有下一个交付物的子任务。除非父任务自身有直接实现工作，否则不要 start 父任务。

需求变化时回到这一步，修订相关 artifact。

**测试分级与业务用例**：brainstorm 期间与用户约定任务分级，且每条验收标准必须是可观察/可执行形态——given/when/then，或"命令 + 期望输出"。分级决定 2.1 要产出的测试层级与 1.4 evidence-plan 的命令集：

- **docs/纯配置**：无可执行回归面 → evidence-plan 用 `not_applicable` + 具体理由
- **轻量**（PRD-only，无 design.md）：至少 unit
- **复杂**（有 design.md）：unit + api（集成）
- **高风险**（有 verification-contract 或 prd 声明）：unit + api + e2e 全三类，BC-* 冻结，2.2b 独立验收

复杂/高风险任务：把可观察验收标准物化为 `acceptance-matrix.md`；高风险任务冻结 `verification-contract.json`（BC-* 期望冻结；freeze 时点 = 1.4 plan review）。轻量任务：`prd.md` 的验收标准节即业务用例清单，不造第二套账本。

**需求确认门禁**：离开 1.1 前，跑确认门禁脚本并把输出给用户看：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_prd_confirm.py --task <task-dir>
```

它从 `prd.md` 抽出 5 行需求摘要，请用户确认。用户同意后：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_prd_confirm.py --task <task-dir> --confirm
```

用户想改 → 回到需求探索。这防止 AI 把猜测当需求。

离开需求探索前，跑可移植的 Plan contract advisory：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/plan_contract_check.py --task <task-dir>
```

这个检查是 advisory 的，永远 exit 0。在 plan review 里把它的 `warnings` 摆出来，而不是静默当作硬门禁。

**Bug 复现**（conditional）：对修 bug 类任务，若用户明确要求复现，在进入技术设计前先在项目的测试/沙箱环境里复现。若 bug 报告已含清晰的 request/expected/actual，默认跳过——"流程要给已经清楚的事留快车道"。

#### 1.1b 测试方案设计 `[required · once]`

在需求探索收敛后、实现之前，按 `.trellis/contracts/test-design.md` 契约产出测试方案：`test-plan-unit.md` + `test-plan-integration.md`。两份文件独立，绝不合并；它们是 Phase 2 实现的验证基线——实现者（2.1）按测试方案执行测试，不得重新设计测试方案。

- 按 `.trellis/contracts/test-design.md` 的 Step Quality Gate 自审每步；覆盖矩阵对到 `prd.md` 验收标准。
- 测试方案与 prd/design 一起呈交 1.4 人工 review 门禁；缺测试方案不得请求激活。

产出已存在则跳过（`[once]`）。

#### 1.2 调研 `[optional · repeatable]`

调研可在需求探索期间任何时候进行。它不限于本地代码——你可以用任何可用工具（MCP server、skill、web 搜索等）查外部信息，包括第三方库文档、业界实践、API 参考等。

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

派发调研子智能体：

- **Agent type**：`trellis-research`
- **Task description**：Research <specific question>
- **Key requirement**：调研产出必须落盘到 `{TASK_DIR}/research/`

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

在主 session 里直接做调研，把结论写进 `{TASK_DIR}/research/`。`codex-inline` 是把工作留在主 session 的显式模式。

[/codex-inline, Kilo, Antigravity, Devin]

**调研 artifact 约定**：
- 一个调研主题一个文件（如 `research/auth-library-comparison.md`）
- 把第三方库用法示例、API 参考、版本约束记进文件
- 记下你发现的相关 spec 文件路径，供日后参考

brainstorm 和调研可以自由穿插——停下来调研一个技术问题，再回去跟用户聊。

**关键原则**：调研产出必须写进文件，不能只留在聊天里。对话会被压缩；文件不会。

#### 1.3 配置 context `[required · once]`

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

整理 `implement.jsonl` 和 `check.jsonl`，好让 Phase 2 的子智能体拿到正确的 spec/research context。这两个文件在 `task create` 时用一行自描述的 `_example` 做了 seed；你这步的活是填入真实条目。

**位置**：`{TASK_DIR}/implement.jsonl` 和 `{TASK_DIR}/check.jsonl`（已存在）。

**格式**：一行一个 JSON 对象 —— `{"file": "<path>", "reason": "<why>"}`。路径相对仓库根。

**该放什么**：
- **Spec 文件** —— 与本任务相关的 `.trellis/spec/<package>/<layer>/index.md` 和任何具体规范文件（`error-handling.md`、`conventions.md` 等）
- **调研文件** —— 子智能体要查的 `{TASK_DIR}/research/*.md`

**不该放什么**：
- 代码文件（`src/**`、`packages/**/*.ts` 等）—— 那些是子智能体实现时读的，不在这里预登记
- 你即将改的文件 —— 同理

**两个文件的分工**：
- `implement.jsonl` → 实现子智能体要正确写代码所需的 spec + research
- `check.jsonl` → check 子智能体所需的 spec（质量规范、check 约定，需要的话同一份 research）

这些 manifest 不替代 `implement.md`。`implement.md` 是复杂任务的人类可读执行计划；jsonl 文件只列要注入/加载的 context 文件。

**如何发现相关 spec**：

```bash
python3 ./.trellis/scripts/get_context.py --mode packages
```

列出每个包 + 其 spec 层及路径。挑出与本任务域匹配的条目。

**如何追加条目**：

直接在编辑器里编辑 jsonl 文件，或用：

```bash
python3 ./.trellis/scripts/task.py add-context "$TASK_DIR" implement "<path>" "<reason>"
python3 ./.trellis/scripts/task.py add-context "$TASK_DIR" check "<path>" "<reason>"
```

有了真实条目后删掉 seed 的 `_example` 行（可选 —— 消费方会自动跳过它）。

就绪门禁：Harness 激活前，`implement.jsonl` 和 `check.jsonl` 都必须各含至少一条真实的 `{"file": "...", "reason": "..."}` 条目。仅 seed 的 `_example` 行不算就绪。

仅当两个文件都已有真实整理过的条目时，才跳过这一步。

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

跳过这一步。context 由 Phase 2 的 `trellis-before-dev` skill 直接加载。

[/codex-inline, Kilo, Antigravity, Devin]

#### 1.4 激活任务 `[required · once]`

artifact review 后，在任务目录创建并 review `evidence-plan.json`。有可执行回归命令时使用 `required`：

> **落账提醒（2026-08-26 事故补丁）**：用户显式批准规划摘要后，**立即**运行
> `gate_prd_confirm.py --task <task-dir> --confirm` 并同步 append 一条 `prd-confirm`
> lifecycle 事件——口头批准不落账，面板会一直红「PRD 待确认」，且 delivery checklist
> 已将其设为硬阻塞。

**呈报内容（AI 前置评审交人工终审）**：请求本门禁时，呈报包 = prd + design + 测试方案 + plan review verdict 与 findings（含 file:line）+ 已按 findings 修复的说明；plan review 为 REJECTED 或 blocking findings 未解决时不得请求本门禁（先修再重审）。协议、检查项与 subagent 派发模板见 `.trellis/workflows/ai-native-harness-dev/references/plan-review-dispatch.md`。

```json
{
  "schema": 1,
  "mode": "required",
  "commands": [
    {"id": "unit", "command": "python3 -m unittest discover -v"},
    {"id": "api",  "command": "pnpm test:api", "skip_before": true},
    {"id": "e2e",  "command": "pnpm test:e2e", "skip_before": true, "timeout_seconds": 1800}
  ]
}
```

命令 ID 必须唯一且稳定，命令必须能从项目根目录运行，并来自已 review 的验证计划。命令集应覆盖任务分级要求的测试层级（轻量 ≥ unit、复杂 unit + api、高风险 unit + api + e2e；docs/纯配置用 `not_applicable`）。E2E/慢集成套件用 `skip_before: true`——planning 期 before snapshot 不跑，避免无意义空跑；before 阶段该命令标记 `skipped`，不参与 diff。E2E 用 `timeout_seconds` 豁免 baseline 默认 600s 超时。测试计数可声明 `report`（非空 string 或 `null`，语义同 `coverage` 的产物路径）：该命令产出的 JUnit XML 报告路径，snapshot 优先从产物解析计数，产物缺失只 WARN 不阻断且不参与 plan SHA。确实没有适用的可执行回归检查时，使用带具体理由的 `not_applicable`，不要伪造空跑命令：

```json
{
  "schema": 1,
  "mode": "not_applicable",
  "reason": "仅修改说明文档，没有可执行回归套件"
}
```

轻量任务 `prd.md` 够用。复杂任务在激活前必须有 `prd.md`、`design.md`、`implement.md` 并经 review。在子智能体派发平台上，激活前 `implement.jsonl` 和 `check.jsonl` 都必须有真实整理过的条目。runtime 消费方为兼容性容忍缺失或仅 seed 的 manifest，但那种容忍不是 planning 就绪状态。

使用 Harness 标准入口激活：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py \
  --task <task-dir>
```

`required` 模式会在任务仍为 `planning` 时先创建 `baseline/before.json`，记录当前 plan 和工作区指纹，然后才委托 `task.py start`；`not_applicable` 模式会先追加一条可审计的 soft skipped baseline 事件。委托成功后 breadcrumb 自动切到 `[workflow-state:in_progress]`，Phase 2 / 3 随之展开。

不要把原始 `task.py start` 当作 Harness 激活路径。marketplace 无法拦截直接调用，但交付 checklist 会阻止证据缺失或不一致的任务。任务一旦已是 `in_progress`，缺失的 before 不能事后回填；应在人工确认后恢复到 planning 并重新激活。若确实无法恢复，只能记录人工批准的交付例外，checklist 仍保持非通过，不能声明 Harness PASS。

若委托的 `task.py start` 报 session 身份错误（从 hook 输入、`TRELLIS_CONTEXT_ID` 或平台原生 session 环境变量都拿不到 context key），按错误里的提示设好 session 身份后重试。required 只有 plan 和工作区指纹都未变化时才复用首次 before，且绝不覆盖它；not_applicable 只有 reason 未变化且恰好已有一条匹配事件时才复用。

**上报投影初始化**：激活成功后立即跑一次，初始化该任务的 `report.json`（幂等，重跑只补缺字段，不阻塞主流程；见「任务系统」节）：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py start <task-dir>
```

**生命周期事件落盘（1.4 节点）**：用户批准 prd/design/测试方案后、激活成功后，追加三条事件（人工批准、review 结论、阶段转换；失败不阻塞主流程）：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind human-gate --anchor activation-approval \
  --summary "用户批准 prd/design/测试方案"
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind review-verdict --verdict APPROVED --mode inline \
  --summary "Plan review: APPROVED"
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind phase-transition --from-status planning --to-status in_progress
```

`--verdict` 按实际 checklist 结论填 `APPROVED|CONDITIONAL|REJECTED`。review-verdict 这条：inline 形态在此追加；agent 形态已在收到报告时落过账（见 planning 块与 `references/plan-review-dispatch.md`），此处跳过、不重复追加。

#### 1.5 完成条件

| 条件 | 必需 |
|------|:---:|
| `prd.md` 存在 | ✅ |
| 用户确认任务可进入实现 | ✅ |
| `evidence-plan.json` 已 review 且契约有效 | ✅ |
| 测试分级已定，evidence-plan 覆盖对应层级（或 not_applicable 有理由） | ✅ |
| 已通过 `evidence_activate.py` 激活（status = in_progress） | ✅ |
| required 有 planning 状态的 before；not_applicable 有匹配的 skipped 事件 | ✅ |
| `research/` 有 artifact（复杂任务） | 推荐 |
| `design.md` 存在（复杂任务） | ✅ |
| `implement.md` 存在（复杂任务） | ✅ |

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

| `implement.jsonl` 和 `check.jsonl` 各含至少一条真实整理过的条目（seed 行不算） | ✅ |

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

激活成功后 `evidence_activate.py` 自动调用 `readiness_check.py` 重算上表（1.5 硬条件；jsonl 行仅 sub-agent 平台适用——create 时播种的文件存在才检查，inline 平台无此文件自动跳过），并追加一条 `phase=plan, gate=readiness`（soft）事件到 `gate-result.jsonl`——pass/fail 随重算结果，缺项即时可见，不必等到 Phase 3 交付清单。激活侧配套硬化：`meta.prd_confirmed` 未落账的任务，`evidence_activate.py` 直接拒绝激活（exit 2）——口头批准过不了机器门禁。也可随时手动复跑：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/readiness_check.py --task <task-dir>
```

---

## Phase 2: Execute

目标：把 review 过的 planning artifact 变成通过质量检查的代码。

#### 2.1 实现 `[required · repeatable]`

**多模型模式**（适用于下面所有平台分支）：若 `.trellis/agents/builder.md` 存在，优先派发 builder worker，替代平台原生 `trellis-implement` 子智能体；派发失败（provider 不可用、超时、非 0 退出）时落回原生派发：

```bash
TASK=$(python3 ./.trellis/scripts/task.py current --source 2>/dev/null)
trellis channel run --agent builder --cwd "$PWD" --timeout 60m \
  --file "$TASK/implement.jsonl" \
  --message "Active task: $TASK. 实现 review 过的任务 artifact；按分级产出 unit/api/e2e 测试；跑 implement.md 声明的验证命令；按 Worker 交接契约返回 status/files_touched/checks_run/evidence/recommended_next。"
```

builder 返回的交接契约是结构化证据：`DONE`/`DONE_WITH_CONCERNS` 进 2.1b；`BLOCKED`/`NEEDS_CONTEXT` 回 planning 或补充上下文后重派。门禁判断永远归主会话。

[Claude Code, Cursor, OpenCode, codex-sub-agent, CodeBuddy, Droid, Pi, ZCode, Snow, Oh My Pi]

派发实现子智能体：

- **Agent type**：`trellis-implement`
- **Task description**：实现 review 过的任务 artifact，参考 `{TASK_DIR}/research/` 下的材料；按分级产出 unit/api 测试（高风险另含 e2e）；跑完项目的 lint 和 type-check
- **Dispatch prompt guard**：提示必须以 `Active task: <task path>` 开头，然后明确说被派发的 agent 已是 `trellis-implement` 子智能体，必须直接实现，不要再 spawn 另一个 `trellis-implement` / `trellis-check`。

平台 hook/plugin 自动处理：
- 读取 `implement.jsonl`，把引用的 spec/research 文件注入 agent 提示
- 注入 `prd.md`、（若有）`design.md`、（若有）`implement.md`
- 对 Codex，`SubagentStart` 提供原生 context 注入；agent profile 保留 child-side 加载作为兜底

[/Claude Code, Cursor, OpenCode, codex-sub-agent, CodeBuddy, Droid, Pi, ZCode, Snow, Oh My Pi]

[Gemini, Qoder, Copilot, Reasonix, Trae, Grok, Kimi Code]

派发实现子智能体：

- **Agent type**：`trellis-implement`
- **Task description**：实现 review 过的任务 artifact，参考 `{TASK_DIR}/research/` 下的材料；按分级产出 unit/api 测试（高风险另含 e2e）；跑完项目的 lint 和 type-check
- **Dispatch prompt guard**：提示必须以 `Active task: <task path>` 开头，然后明确说被派发的 agent 已是 `trellis-implement`，必须直接实现，不要再 spawn 另一个 `trellis-implement` / `trellis-check`。

基于 pull 的子智能体定义自动处理 context 加载要求：
- 用 `task.py current --source` 解析 active task，再读 `prd.md`、（若有）`design.md`、（若有）`implement.md`
- 读取 `implement.jsonl`，要求 agent 在写代码前加载每个引用的 spec/research 文件

[/Gemini, Qoder, Copilot, Reasonix, Trae, Grok, Kimi Code]

[Kiro]

派发实现子智能体：

- **Agent type**：`trellis-implement`
- **Task description**：实现 review 过的任务 artifact，参考 `{TASK_DIR}/research/` 下的材料；按分级产出 unit/api 测试（高风险另含 e2e）；跑完项目的 lint 和 type-check
- **Dispatch prompt guard**：告诉被派发的 agent 它已经是 `trellis-implement` 子智能体，必须直接实现，不要再 spawn 另一个 `trellis-implement` / `trellis-check`。

平台 prelude 自动处理 context 加载要求：
- 读取 `implement.jsonl`，把引用的 spec/research 文件注入 agent 提示
- 注入 `prd.md`、（若有）`design.md`、（若有）`implement.md`

[/Kiro]

[codex-inline, Kilo, Antigravity, Devin, DSH]

1. 加载 `trellis-before-dev` skill 读取项目规范
2. 读 `{TASK_DIR}/prd.md`，再（若有）`design.md`，再（若有）`implement.md`
3. 参考 `{TASK_DIR}/research/` 下的材料
4. 按 review 过的 artifact 实现代码
5. **代码同时产出验证手段**：写/更新验证实现的测试。"让产生问题的人同时产生验证手段" —— 没测试的代码不算"done"。
6. 对行为变更，加载（若可用）Superpowers `test-driven-development` 并应用 `RED-GREEN-REFACTOR`：先看到新测试因预期原因失败，再写最小实现。已批准的业务期望在写代码期间不能被静默改掉。
7. 若 `verification-contract.json` 存在，从已批准的业务 Case 派生技术 Case 和自动化选择器，再校验 contract。
8. 跑项目的 lint 和 type-check

[/codex-inline, Kilo, Antigravity, Devin]

**按分级产出测试（全平台共享要求，inline 与派发分支同等适用）**：

- 按分级产出测试：轻量 ≥ unit、复杂 unit + api、高风险另含 e2e（从冻结的 BC 派生）。api/e2e 测试在 2.1 产出、由 2.2 集成测试统一执行，实现期不跑。
- **实现期自检**：跑 `implement.md` 声明的验证命令（未列则跑项目标准测试套），unit 层级必须自检至绿——这是 2.1 完成标准的一部分。
- 代码同时产出验证手段：写/更新验证实现的测试——没测试的代码不算 "done"。行为变更用（若可用）Superpowers `test-driven-development` 的 RED-GREEN-REFACTOR：先看到新测试因预期原因失败，再写最小实现；已批准的业务期望在写代码期间不能被静默改掉。
- 高风险任务：从已批准业务 Case 派生技术 Case 与自动化选择器，并校验 `verification-contract.json`。

**Worker 交接契约**：被派发的实现者返回 `DONE`、`DONE_WITH_CONCERNS`、`BLOCKED` 或 `NEEDS_CONTEXT`，附带 `files_touched`、确切检查、证据、未决 finding、以及一个 `recommended_next`。这是结构化交接证据，不是第二套生命周期账本。inline 执行在向其他角色或 session 交接工作时也报同样字段。

**交接三语义**（implement/check/research/verify/builder 全部适用）：

1. **显式下一棒**：worker 交接文本必须显式声明下一棒（具体角色 or HUMAN）；未声明下一棒的交接文本视为未完成交接，主会话不得据此推进。
2. **往返上限**：同一对角色之间自动重派/回退累计 ≥ 3 次（对齐 circuitBreakerThreshold）时，停止继续自动重派，升级真人处理，并记一条 lifecycle human-gate（anchor `breaker-help`）。
3. **兜底归属**：目标 agent 定义文件缺失或派发失败时，按 assignee → 指定 operator → 仓库 owner 的兜底链落到具体的人；禁止让任务悬空无人认领。（与 2.2b 的内联降级链衔接：那里管"执行方式降级"，这里管"交接目标归属到人"。）

**派发结果落盘**：每次派发返回后（implement/check/research/verify/builder 同样适用），把交接契约追加为一条 `dispatch` 事件：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind dispatch --role implement --status DONE \
  --files-touched <N> --summary "<one line>"
```

#### 2.1a 测试基线门禁 `[required · once]`

进入实现后第一件事，校验测试基线存在：`test-plan-unit.md` + `test-plan-integration.md` 必须都在任务目录里。正常由 1.1b 产出；仅当缺失时在此兜底生成（按 `.trellis/contracts/test-design.md` 契约，两份独立文件，绝不合并）。缺失即补，补完继续；已存在则直接跳过（`[once]`）。这一步保证 2.1b / 2.2 永远有验证基线可依，实现者不得重新设计测试方案。

#### 2.1b 代码 review `[required · repeatable]`

顺序是开发 → review → 集成测试。review 放在集成测试之前：scope/需求/设计层面的问题是集成测试失败最常见的根因，先 review 通过再投入昂贵的 api/e2e 执行，避免在有 scope 问题的代码上白跑集成测试。**这一步只做 review，不跑任何测试**——unit 已在 2.1 自检至绿，api/e2e 全部属于 2.2。

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

派发 check 子智能体（只做 review）：

- **Agent type**：`trellis-check`
- **Task description**：对照 spec 和任务 artifact review 所有代码变更；直接修任何 finding；确保 lint 和 type-check 通过；**不执行任何测试用例——unit 属 2.1 自检，api/e2e 属 2.2 集成测试**
- **Dispatch prompt guard**：告诉被派发的 agent 它已经是 `trellis-check` 子智能体，必须直接 review/修复，不要再 spawn 另一个 `trellis-check` / `trellis-implement`。

review 范围（对应 `.trellis/contracts/check.md` 契约 Step 1-3）：
- 对照 spec review 代码变更
- 对照 `prd.md`、（若有）`design.md`、（若有）`implement.md` review 代码变更
- **Scope 合规**：验证改动文件留在计划 scope 内 —— 把 diff 与 `implement.md` checklist 和 `design.md` 边界对比。用 Superpowers `requesting-code-review` skill 的 plan/requirements 对比；在 auto-fix 前把任何计划外路径、被删的计划步骤、或 `design.md` 里没有的新抽象标为 finding。
- **安全检查**：改动涉及认证、数据处理、API、隐私或 AI 集成时，加载 `.trellis/spec/guides/security-standard-checklist.md`，验证所有适用的 `[强制]` 项；违规作为 blocking finding。
- **SQL 审查**：diff 含 SQL 语句（DDL、DML、原始查询、迁移文件或 MyBatis/JPA mapping）时，加载 Superpowers `sql-engineer` skill，并按其 `sql-review-checklist` 审查 SQL；P0/P1 blocking，P2 advisory。
- 自动修它发现的问题
- 跑 lint 和 typecheck 验证

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

加载 `trellis-check` skill，按其指引只做 review（对应 `check.md` 契约 Step 1-3）：
- Spec 合规
- lint / type-check（不跑测试——unit 属 2.1 自检，api/e2e 属 2.2）
- 跨层一致性（改动跨层时）
- Scope 合规：用 Superpowers `requesting-code-review` 的 plan/requirements 对比 `implement.md` / `design.md`；标出计划外路径或抽象
- 安全检查：改动涉及认证、数据处理、API、隐私或 AI 集成时，加载 `.trellis/spec/guides/security-standard-checklist.md`，验证所有适用的 `[强制]` 项；违规作为 blocking finding
- SQL 审查：diff 含 SQL 语句（DDL、DML、原始查询、迁移文件或 MyBatis/JPA mapping）时，加载 Superpowers `sql-engineer` skill，并按其 `sql-review-checklist` 审查；P0/P1 blocking，P2 advisory

发现 finding → 修 → 重查，直到全绿；review 环节不发起任何测试执行。

[/codex-inline, Kilo, Antigravity, Devin]

**路由**：finding 清零、lint/typecheck 全绿 → 进 **2.2 集成测试**；发现需要改实现思路或较大代码缺陷 → 回 **2.1 实现**，修复后重新 review。lint/typecheck 结果按下文「记录门禁结果」的命令记入证据链（`--phase check`）。

#### 2.2 集成测试 `[required · repeatable]`

review 全绿后进入。本步是任务里 api/e2e 的**唯一判卷点**：unit 已在 2.1 自检，2.1b 只做 review，任何测试层级都不跑第二遍。

[Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

派发 check 子智能体（执行测试）：

- **Agent type**：`trellis-check`
- **Task description**：对照两份 test-plan 逐用例执行（按自动化方式标签），产出两份测试报告；review 已在 2.1b 完成，本轮不做代码审查
- **Dispatch prompt guard**：告诉被派发的 agent 它已经是 `trellis-check` 子智能体，必须直接执行测试并出报告，不要再 spawn 另一个 `trellis-check` / `trellis-implement`。

执行者的活（对应 `.trellis/contracts/check.md` 契约 Step 4-5）：
- **硬门禁**：开始执行前确认 `test-plan-unit.md` + `test-plan-integration.md` 存在（见 2.1a），缺失则拒跑
- 逐条执行或验证两份 test-plan 里的**每一个用例，零遗漏**；无法执行的用例标 `BLOCKED`/`SKIPPED` + 明确理由，绝不静默丢弃
- 按声明的自动化路线执行：`API-Script`（HTTP 脚本断言）/ `Playwright`（浏览器自动化）/ `SQL-Only`（DB 断言）/ `Manual`（手工路线 + 证据）
- 每个用例记录**实际**输入与**实际**输出证据，产出 `test-report-unit.md` / `test-report-integration.md` 两份独立报告，绝不合并

[/Claude Code, Cursor, OpenCode, codex-sub-agent, Kiro, Gemini, Qoder, CodeBuddy, Copilot, Droid, Pi, Oh My Pi, ZCode, Snow, Reasonix, Trae, Grok, Kimi Code]

[codex-inline, Kilo, Antigravity, Devin, DSH]

加载 `trellis-check` skill，按其指引执行两份 test-plan 的用例并出报告（对应 `check.md` 契约 Step 4-5；review 已在 2.1b 完成，不重复）。inline 平台以时间隔离代替实体隔离：对照 1.1b 落盘的既定基线执行，实现后不得回头改测试方案让用例通过。

[/codex-inline, Kilo, Antigravity, Devin]

**evidence-plan after/diff（机械回归证明）**：

1. 读取 Phase 1.4 review 过的 `evidence-plan.json`。`mode=required` 时，用同一份 plan 抓 after snapshot：
   `python3 ./.trellis/workflows/ai-native-harness-dev/scripts/baseline.py snapshot --task <task-dir> --phase after --plan <task-dir>/evidence-plan.json`。
   E2E/慢套件若在 after 阶段仍需长时间跑，命令集里的 `timeout_seconds` 提供兜底（按命令豁免 baseline 默认 600s 超时）；`skip_before` 的命令在 after 阶段正常执行。命令集应与 test-plan 用例的自动化脚本或项目既有回归套件**复用**，不要另立第二套与之重叠的全量套件。
2. `mode=required` 时，跑 `python3 ./.trellis/workflows/ai-native-harness-dev/scripts/baseline.py diff --task <task-dir>` —— 只有新失败阻塞，历史失败放行。不要修改 plan 来掩盖失败；before、after 和当前 plan 的 SHA 必须一致。
3. `mode=required` 时，把 baseline 门禁结果记进证据链：
   ```bash
   python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append \
     --task <task-dir> --phase implement --gate baseline \
     --command "evidence-plan.json" \
     --status pass|fail \
     --duration-ms 0 \
     --hard \
     --summary "new_failures=N" \
     --new-failures <N>
   ```
   `diff.json` 显示 0 个新失败时用 `pass`，否则 `fail`。`<N>` 是 diff 里的 `new_failures` 计数。
4. `mode=not_applicable` 时，不创建 after/diff，也不追加 hard pass；Phase 1.4 的唯一一条匹配 soft skipped 事件就是该分支的完整 baseline 证据。
5. 新失败、plan SHA 不一致或证据缺失 → 回 **2.1 实现**或修正 planning 状态；不要回填 before。

**最后一遍（Phase 3.4 commit 前）**：一个任务的最后一次 2.2 必须跑全 scope，不能只看最新实现块。用 `python3 ./.trellis/scripts/get_context.py --mode packages` 列出所有受影响包，再加载每个包的 spec index Quality Check 部分。全 scope = 全受影响包的 spec Quality Check **加** 分级要求的全量集成回归（api/e2e）——最后一轮的全量跑与上面的 evidence-plan after snapshot 是**同一次执行**，结果同时记入 diff 与 test gate（api 用 `--gate test-api`，e2e 用 `--gate test-e2e`），不要用一次聚合跑替代分级覆盖；unit 已在 2.1 自检至绿，不在 2.2 重跑。这能抓到迭代中途局部 2.2 抓不到的跨层 / 多包问题。

**路由**：用例 FAIL 多为实现问题 → 回 **2.1 实现**修复重测；方案本身与需求不符 → 记入 Issue Log，回 **1.1b** 重设计（执行者不得自行改方案）。全绿 → 进 **2.2b**（若触发）/ Phase 3。
**最后一遍（Phase 3.4 commit 前）**：一个任务的最后一次 2.2 必须跑全 scope，不能只看最新实现块。用 `python3 ./.trellis/scripts/get_context.py --mode packages` 列出所有受影响包，再加载每个包的 spec index Quality Check 部分。全 scope = 全受影响包的 spec Quality Check **加** 分级要求的全部测试套件（unit/api/e2e）——测试结果按套件分别 append test gate，**`--gate` 值必须等于 evidence-plan 对应命令的 `id`**（plan 写的是 `unit`/`api` 就记 `--gate unit`/`--gate api`；2026-08-25 起 enum 已接受这些 per-suite id。落记成别的值会让 dsh-trellis 状态卡的验证链节点匹配不上、永远不点亮——08-24 事故实录）。不要用一次聚合跑替代分级覆盖。这能抓到迭代中途局部 2.2 抓不到的跨层 / 多包问题。

**记录门禁结果**：2.1b review 记 lint/typecheck，2.2 集成测试记 test gate（api/e2e，baseline gate 见上）；每步通过后把结果追加到证据链：

```bash
# Record lint result
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append \
  --task <task-dir> --phase check --gate lint \
  --command "<lint-command>" --status pass|fail \
  --duration-ms <ms> --hard --summary "<one-line result>"

# Record typecheck result
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append \
  --task <task-dir> --phase check --gate typecheck \
  --command "<typecheck-command>" --status pass|fail \
  --duration-ms <ms> --hard --summary "<one-line result>"

# Record test result
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append \
  --task <task-dir> --phase check --gate test \
  --command "<test-command>" --status pass|fail \
  --duration-ms <ms> --hard --summary "<one-line result>"
```

对不阻塞但应作为 scar 可见的软门禁，用 `warn` 而非 `fail`。

**落盘测试报告（contracts/check.md 契约，delivery checklist 硬阻塞）**：每次质量检查
完成后，任务目录必须存在 `test-report-unit.md` 与 `test-report-integration.md` 两份独立
报告（中文正文、总结 → 逐用例表 → Issue Log 三段式，1:1 对应两份 test-plan 的用例 ID）。
2026-08-26 事故：check 全绿但报告未落盘，面板执行段「产物缺失」而 checklist 放行。

**上报投影更新**：每次质量检查后跑一次 `record-check`，从 append-only 事实源重建 `report.json` 的 testStats 与 lifecycle（全量重建，幂等，不阻塞检查流程）。data 链路：testStats 以 `gate-result.jsonl` 中带 `metrics` 的 test 类事件为主源（runs/bySuite/totalCases），新增用例数来自 baseline before/after 快照对比（addedCases，旁附 caseTotals 记录 before/after 原始 total，防净差被误读为"新增用例数"）；lifecycle 段聚合自 `lifecycle-events.jsonl`。`task.json` 的 `quality_checks` 仅在 jsonl 无运行记录时作为兼容降级读取——不要再依赖手写 `quality_checks`：测试命令的用例数由 baseline snapshot 自动解析（或 `gate_result.py append --parse-output` 落盘），无需 agent 手工誊抄：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py record-check <task-dir>
```

**软门禁 scar**：若 2.1b review 或 2.2 集成测试发现 WARN 级问题，通过 evidence runtime 记录它们，并在继续前生成一个可见的 scar 摘要：

```bash
# Generate scar summary for inclusion in check reports
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/scar_summary.py --task <task-dir> --markdown
```

"你不能阻止 AI 偷懒，但你可以让偷懒变得很醒目" —— WARN scar 必须对任何查看任务证据链的人都可见。scar 摘要应在 Phase 3.3 spec 更新 review 时摆出来。

**熔断器（Circuit breaker）**：若任一阶段连续回滚 ≥3 次，熔断器强制暂停：

```bash
# Record a rollback event (call on each 2.3 Rollback)
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/rollback_counter.py --task <task-dir> --record --phase <phase>

# Check status
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/rollback_counter.py --task <task-dir> --status

# Reset after user intervention
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/rollback_counter.py --task <task-dir> --reset
```

熔断器触发（exit code 2）时，在重试前 PAUSE 并向用户求助，同时把这次人工求助落盘：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
  --task <task-dir> --kind human-gate --anchor breaker-help \
  --summary "连续回滚 ≥3 次，熔断暂停并求助"
```

"任意阶段连续打回 ≥3 次时触发熔断" —— 这能防止无限 fix-revert 循环。

#### 2.2b 独立验收验证 `[conditional · repeatable]`

当存在 `verification-contract.json`、任务标为复杂/高风险、或已批准计划要求独立验收时，跑这一步。

1. 派发决策（按顺序检查）：
   - 若 `.trellis/agents/verify.md` 存在，派发一个只读 verify 智能体：
     ```bash
     trellis channel run --agent verify --cwd "$PWD" --timeout 15m \
       --message "Active task: $(python3 ./.trellis/scripts/task.py current --source 2>/dev/null || echo unknown). Execute applicable P0/P1 cases and return structured results."
     ```
若派发失败，落到 inline 验证（执行降级；交接目标归属仍按 2.1「交接三语义」的兜底链落到具体的人）。
   - inline 验证：在主 session 里担起同一个只读角色。本次内不编辑代码或冻结期望。
2. 用 `python3 ./.trellis/workflows/ai-native-harness-dev/scripts/verification_contract_check.py <task>/verification-contract.json --require-frozen` 校验 contract。
3. 从其声明的命令独立执行所有适用的 P0/P1 业务和技术 Case。不要把实现者报告的结果当作执行证据。高风险分级的 E2E 主体验证走这一步：verification-contract 里 automatable case 的 `automation.command` 即执行命令，独立执行、不信任实现者报告。
4. 验证者返回结构化结果事件，不编辑任务文件。
   监督 session 校验后追加到 `case-results.jsonl`，再用 `--require-results` 重跑。把需求设计覆盖、
   自动化覆盖、执行覆盖、通过率、证据完整性当作各自独立的指标。
5. 任何 `FAIL`、`BLOCKED`、过期的 spec revision、缺证据、或未批准的期望变更，都回 2.1/2.2。修完后，重跑完整的受影响验证集。

若任务不选可追溯或独立验收，把这一步记为不适用并继续。绝不为了凑足 workflow 而生成空 Case artifact。

#### 2.3 回滚 `[on demand]`

每次回滚，记录事件以供熔断器追踪：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/rollback_counter.py --task <task-dir> --record --phase <phase-id>
```

- check 暴露 prd 缺陷 → 回 Phase 1，修 `prd.md`，再重做 2.1
- 实现跑偏 → 回退代码，重做 2.1
- 需要更多调研 → 调研（同 Phase 1.2），把结论写进 `research/`

---

## Phase 3: Finish

目标：确保代码质量、沉淀教训、记录本次工作。

#### 3.2 调试复盘 `[on demand]`

对活跃 bug 或失败测试，在官方提供时用 Superpowers `systematic-debugging`，先定位根因再改代码。修完后，若问题重复出现或暴露了可复用知识，加载 `trellis-break-loop` 来：
- 给根因分类
- 解释先前修复为何失败
- 提议预防措施

上游调试 skill 可能提到 `verification-before-completion` 这个相关 skill。本 workflow 里不要加载它：修复后的 fresh 验证由 Phase 2.1b 代码 review、Phase 2.2 集成测试（含最后一遍全 scope 检查）、以及 Phase 3.4 evidence-before-claims 门禁负责。

目标是沉淀调试教训，让同类问题不再复发。

**体验正确性 review**：除技术根因外，还要问："用户是否经历了侵蚀对 workflow 信任的摩擦？"——例如过多确认提示、不清的错误信息、感觉冗余的步骤。"做撞墙复盘不能只看技术正确性，还要看体感正确性"——若存在侵蚀信任的摩擦，把它记为 `.trellis/spec/` 或 `docs/` 的 workflow 改进候选项。

#### 3.3 Spec 更新 `[required · once]`

加载 `trellis-update-spec` skill，review 本任务是否产出了值得记录的新知识：
- 新发现的 pattern 或约定
- 你踩过的坑
- 新的技术决策

相应更新 `.trellis/spec/` 下的文档。即使结论是"无需更新"，也要走一遍这个判断。

做该判断时跑 spec 新鲜度 advisory：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/spec_freshness.py --root .
```

过期条目是 review 提示，不是自动重写或完成阻塞。

#### 3.4 提交变更 `[required · once]`

**交付前 checklist**：提交前验证所有交付物齐全：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/delivery_checklist.py --task <task-dir>
```

exit 0 = 可提交，1 = 有阻塞问题。修复缺失项后再继续。

**AC 内容级门禁**：delivery checklist 会硬性校验 prd.md 验收项全勾；未全勾或 stale 时，先跑 `gate_ac_checklist.py --task <task-dir>`（全勾时写入 `meta.ac_checked_at`，`--status` 为只读 staleness 检查）再重跑 checklist。

在声称任务完成或可提交前，针对当前工作树重跑相关全 scope 检查，读它们的 exit code 和失败计数。不要复用过期输出，也不要把别的 agent 的成功报告当执行证据。

**Spec-sync 前奏**：起草 commit 前，问：本任务是否修了个 bug、或暴露了该落进 `.trellis/spec/` 的非显然知识，好让未来的你（或未来 AI）不重蹈覆辙？若是，先回 Phase 3.3——spec 写作属于同一任务的 commit 批次，不是被遗忘的后续。

AI 驱动本任务代码变更的分批 commit，好让 `/finish-work` 之后能干净运行。目标：先产出 work commit，再让记账（archive + journal）commit 落地——绝不交错。

**逐步**：

1. **查看脏状态**：
   ```bash
   git status --porcelain
   ```
   把每个脏路径快照下来。工作树干净则跳到 3.5。

2. **从近期历史学 commit 风格**（让起草的提交信息融入）：
   ```bash
   git log --oneline -5
   ```
   注意前缀约定（`feat:` / `fix:` / `chore:` / `docs:` ...）、语言（中文/English）、长度风格。

3. **把脏文件分两类**：
   - **本 session 由 AI 编辑** —— 你在本 session 通过 Edit/Write/Bash 调用写/改的文件。你清楚改了什么、为什么。
   - **未识别** —— 你本 session 没碰过的脏文件（可能是用户手动改的、上个 session 的 WIP 残留、或无关工作）。不要静默把它们捎进去。

4. **起草 commit 计划**。把 AI 编辑的文件按逻辑分组（一个连贯改动单元一个 commit，不是一个文件一个 commit）。每条：`<commit message>` + 文件列表。未识别文件单列底部。

5. **一次性展示计划，请求一次确认**。格式：
   ```
   Proposed commits (in order):
     1. <message>
        - <file>
        - <file>
     2. <message>
        - <file>

   Unrecognized dirty files (NOT in any commit — confirm include/exclude):
     - <file>
     - <file>

   Reply 'ok' / '行' to execute. Reply with edits, or '我自己来' / 'manual' to abort.
   ```

6. **确认后**：按顺序对每批跑 `git add <files>` + `git commit -m "<msg>"`。不要 amend。不要 push。确认本身落一条人工介入事件：
   ```bash
   python3 ./.trellis/workflows/ai-native-harness-dev/scripts/lifecycle_log.py append \
     --task <task-dir> --kind human-gate --anchor commit-confirm \
     --summary "用户确认分批 commit 计划"
   ```

7. **被拒时**（用户回 "不行" / "我自己来" / "manual" / 对计划有任何反对）：停。不要尝试第二份计划。用户会手动提交；他们确认后你跳到 3.5。

**规则**：
- 任何地方都不要 `git commit --amend` —— 三段三 commit 流程（work commit → archive commit → journal commit）。
- 这一步绝不 push 到远端。
- 若用户想要不同的信息措辞但接受文件分组，改信息后再确认一次——但若他们拒绝分组，退出到 manual 模式。
- 分批计划是一次提示；不要逐 commit 提示。

#### 3.5 收尾提醒

收尾前跑一次 `finish`，把 `taskEndTime` 与墙钟 `durationMs` 写入该任务的 `report.json`（同时聚合最终 lifecycle 段）：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/report_store.py finish <task-dir>
```

之后提醒用户可以跑 `/finish-work` 收尾（归档任务、记录 session）。任务 archive 后其 `report.json` 已终态落盘并随目录进 `archive/YYYY-MM/`（见「任务系统」节）；如需任务统计或上报，可使用 marketplace 的 `task-report-collector` skill（`collect` / `summary` / `report --dry-run`）。

**可选 workflow 自检**（推荐定期跑，不必每个任务）：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/workflow_integrity_check.py
```

这验证 workflow.md 的 phase/step 定义内部自洽——让 workflow 定义成为可机器校验的资产。

---

## 定制 Trellis（给 fork）

本节面向想改 Trellis workflow 本身的开发者。所有定制都通过编辑本文件完成；脚本只是解析器。

### 改一个步骤的含义

编辑上面 Phase 1 / 2 / 3 区里对应步骤的 walkthrough 正文。关键不变式：
- 没有活跃任务时，必须先分流、并在建任何 Trellis 任务前征得建任务同意。
- planning 必须区分轻量 PRD-only 任务与在 start 前需要 `prd.md`、`design.md`、`implement.md` 的复杂任务。
- 每条必做执行路径都必须让 Phase 3.4 commit 提示在 `/trellis:finish-work` 之前可达。

所有 tag 块都在上面的 `## Phase Index` 区里，紧跟每个 phase 摘要之后：

| Scope | 对应 tag |
|---|---|
| 没有活跃任务（Phase 1 之前） | `[workflow-state:no_task]`（Phase Index ASCII 图之后） |
| 整个 Phase 1（任务已建 → 准备好实现） | `[workflow-state:planning]`（Phase 1 摘要之后） |
| Codex inline Phase 1 | `[workflow-state:planning-inline]` |
| Phase 2 + Phase 3.2–3.4（实现 + check + 收尾） | `[workflow-state:in_progress]`（Phase 2 摘要之后） |
| Codex inline Phase 2 + Phase 3.2–3.4 | `[workflow-state:in_progress-inline]` |
| Phase 3.5 之后（已归档） | `[workflow-state:completed]`（Phase 3 摘要之后；**当前 DEAD**） |

### 改 per-turn 提示文本

直接编辑对应 `[workflow-state:STATUS]` 块的正文。编辑后跑 `trellis update`（模板维护者）或重启 AI session（定制自己的项目）——无需改脚本。

### 加自定义 status

加一个新块：

```
[workflow-state:my-status]
your per-turn prompt text
[/workflow-state:my-status]
```

约束：
- STATUS 字符集：`[A-Za-z0-9_-]+`（允许下划线和连字符，如 `in-review`、`blocked-by-team`）
- 必须有一个生命周期 hook 把 `task.json.status` 写成你的自定义值，否则该 tag 永远不被读
- 生命周期 hook 在 `task.json.hooks.after_*` 里，绑定 `after_create / after_start / after_finish / after_archive` 之一

### 加生命周期 hook

给你的 `task.json` 加 `hooks` 字段：

```json
{
  "hooks": {
    "after_finish": [
      "your-script-or-command-here"
    ]
  }
}
```

支持的事件：`after_create / after_start / after_finish / after_archive`。注意 `after_finish` ≠ status 变更（它只清 active-task 指针）；用 `after_archive` 发"任务完成"通知。

### 完整契约

关于 workflow 状态机的 runtime 契约、所有 status 写入位置、伪 status（`no_task` / `stale_<source_type>`）、hook 可达性矩阵及其他深层细节，见：

- `.trellis/scripts/inject-workflow-state.py` — 实际解析器（只读 workflow.md，无内嵌文本）