# Baseline and Gate-Result Protocol (v0)

> evidence runtime v0 的 schema 参考。产出供 dashboard 包消费的文件。何时使用这些文件见 [Evidence and Quality Gates](./evidence-and-quality-gates.md)。过程协作事实（人工介入/派发/review 结论/阶段转换/咨询）的落盘契约见 [Lifecycle Events Protocol](./lifecycle-events-protocol.md)。

## 文件位置

位于 `.trellis/tasks/<task>/` 下：

```text
evidence-plan.json              已 review 的基线命令契约或明确 N/A 理由
gate-result.jsonl              append-only 事件日志；每个 gate 事件一行 JSON
baseline/
  before.json                  实现前的失败快照
  after.json                   实现后的失败快照
  diff.json                    计算出的 new/known/resolved 失败集合
```

dashboard 等通用 consumer 读取旧任务时，缺失文件仍显示为 `unknown`，而不是伪装成测试失败。Harness 交付则更严格：`evidence-plan.json` 必需；`required` 模式必须有完整 before/after/diff/pass 证据链，`not_applicable` 模式必须有唯一匹配的 skipped 事件。

> **快照溯源字段（2026-08-27 补齐，同日校准执行语义）**：`before.json` / `after.json`
> 自动携带 `workspace_sha256`（全部 git 跟踪文件 (路径, 内容哈希) 排序串的 SHA-256，
> 64-hex；非 git 环境降级 null + stderr WARN，快照主功能不受影响）与
> `captured_task_status`（快照时刻 `task.json.status`；缺失/损坏为 null）——此前
> snapshot 从不写这两个字段，导致每个任务交付前都要手工回填（08-26/08-27 两次
> 事故实录）。`workspace_sha256` 有两个写入方：snapshot 时的溯源指纹，与
> `evidence_activate` 激活时覆盖的变更侦测哈希（HEAD + tracked diff + untracked，
> 自排除任务证据路径；两者算法**有意不同**——溯源 vs 复用侦测——故
> `workspace_sha256_note` 始终描述当前值的来源算法）。交付门禁的机检为：
> `before.workspace_sha256` 64-hex 形状 + `captured_task_status === "planning"`；
> "摄于激活前"的真实性由激活流保证（evidence_activate 仅 planning 状态可跑、
> 重激活有复用守卫），而非交付时重算比对。**降级路径（同步指南 §7.1）**：mid-task
> 到达的修复类任务快照必然摄于激活后——当 `captured_task_status === "in_progress"`
> 且 diff 干净（`new_failures` 空 + `blocking:false`）且 lifecycle 留有人审 human-gate
> 事件时，该项从阻塞降为 WARN 复核。`--if-missing` 命中已存在快照时不重算（既有
> 语义不变）。

## Schema 版本

- v0 下 `schema: 1` 固定不变。
- 前向兼容：consumer 容忍未知字段。
- helper 在重写时从不删除未知字段（按文件类型 append-only 或整体重写）。
- 破坏性变更要 bump `schema`，称为 v1，不再是 v0。

## `evidence-plan.json` 契约

有可执行回归命令时使用 `required`：

```json
{
  "schema": 1,
  "mode": "required",
  "commands": [
    {"id": "test", "command": "python3 -m unittest discover -v"},
    {"id": "e2e", "command": "pnpm test:e2e", "skip_before": true, "timeout_seconds": 1800}
  ]
}
```

- `commands` 至少一项；每项 `id` 唯一、非空且在任务周期内保持稳定。
- `command` 非空，并拒绝 `true`、`:`、`echo`、`printf` 等明显空跑命令。
- 每项命令可选 `skip_before`（bool，默认 `false`）：before 阶段跳过该命令（如依赖完整实现才能跑的长时 e2e）。
- 每项命令可选 `timeout_seconds`（正整数或 `null`，默认 `null`，即使用 baseline 默认 600s 超时）。
- 每项命令可选 `coverage`（非空 string 或 `null`）：该命令产出的覆盖率产物路径（相对 snapshot 的执行目录，即 `--cwd`，默认项目根），如 `"coverage/coverage-summary.json"`。snapshot 执行后读取该文件并把百分比合入 `metrics.coverage`；声明了但文件缺失只 WARN 不阻断。runner 无关——支持 coverage-summary.json（istanbul/v8）、lcov.info、coverage.xml（cobertura）。信任模型：路径来自已 review 的 plan（只读消费，不落盘到路径本身），不做沙箱。
- 每项命令可选 `report`（非空 string 或 `null`，语义同 `coverage`）：该命令产出的标准测试报告产物路径（JUnit XML；相对 snapshot 的执行目录，即 `--cwd`，默认项目根），如 `"reports/junit.xml"`。snapshot 执行后优先从该产物解析用例计数（`<testsuites>` 聚合或 `<testsuite>` 逐 suite 求和：failed = failures+errors、skipped 含 disabled、passed = total−failed−skipped，下限 0；无 `tests` 属性的 suite 降级按其 `<testcase>` 结构计数——total = testcase 数、含 `<failure>`/`<error>` 子元素计 failed、含 `<skipped>` 计 skipped，node 的 junit reporter 即此变体），产物缺失或不可解析只 WARN 一条并回落 stdout 解析，不阻断。与 `skip_before` / `timeout_seconds` / `coverage` 一样不参与 canonical plan SHA。
- 命令保留既有 shell 执行语义；plan 校验是防漏项机制，不是权限沙箱。调用者仍须获得运行这些命令所需的授权。

确实没有适用的可执行回归检查时使用 `not_applicable`：

```json
{
  "schema": 1,
  "mode": "not_applicable",
  "reason": "仅修改说明文档，没有可执行回归套件"
}
```

`reason` 必须非空且具体。canonical plan 使用 UTF-8、sorted-key、紧凑 JSON；其 SHA-256 写入 plan 驱动的 before/after snapshot。激活后修改 plan 会导致交付失败，即使命令字符串碰巧相同。

不变式：canonical plan SHA 只由 `{schema, mode, commands[i].{id, command}}` 决定；可选字段 `skip_before` / `timeout_seconds` / `coverage` 不参与哈希，因此为存量 plan 增改这些字段不会改变 SHA（保持既有 plan 指纹兼容）。

## `gate-result.jsonl` 事件 Schema

每个 gate 事件一个 JSON 对象：

```json
{
  "schema": 1,
  "ts": "2026-07-08T10:23:00Z",
  "task": "07-08-evidence-runtime-v0",
  "phase": "plan|implement|check|finish",
  "gate": "prd|design|baseline|lint|typecheck|test|test-api|test-e2e|unit|api|e2e|integration|self-review|soft-gate",
  "command": "pnpm test",
  "status": "pass|fail|warn|skipped",
  "duration_ms": 0,
  "hard": true,
  "summary": "short human-readable result",
  "evidence": ["relative/path/or/source-id"],
  "new_failures": 0
}
```

### 字段规则

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schema` | int | yes | v0 下恒为 `1`。 |
| `ts` | string | yes | ISO 8601 UTC。 |
| `task` | string | yes | task 目录名（如 `07-08-evidence-runtime-v0`）。 |
| `phase` | enum | yes | `plan\|implement\|check\|finish` 之一。 |
| `gate` | enum | yes | 见下方 Gate Enum 表。 |
| `command` | string | yes | 实际运行的 shell 命令。非命令型 gate（如 `self-review`）允许空字符串。 |
| `status` | enum | yes | `pass\|fail\|warn\|skipped`。 |
| `duration_ms` | int | yes | 挂钟耗时。非命令型 gate 为 `0`。 |
| `hard` | bool | yes | `true` = 硬门禁（可阻断）；`false` = 软门禁（仅留疤）。 |
| `summary` | string | yes | 单行结果。`fail` 时必须包含失败指示（如 exit code、第一条错误）。 |
| `evidence` | string[] | yes | 相对路径或 source ID。允许空数组。 |
| `new_failures` | int | yes | 来自 baseline diff 的计数。非 baseline gate 为 `0`。 |
| `metrics` | object | no | 结构化测试指标 `{total, passed, failed, skipped, coverage?}`。test 类 gate 由 baseline snapshot 自动解析，或 `append --parse-output` / `--metrics` 提供；缺失 = unknown，绝不伪造 0。详见下方 metrics 对象。 |
| `metrics_source` | enum | no | `parsed\|inline`，仅当 `metrics` 存在时出现。`parsed` = `append --parse-output` 从已保存的真实 runner 输出解析；`inline` = `--metrics` 内联自报。缺失 = unknown。 |

### metrics 对象

```json
{"total": 30, "passed": 28, "failed": 1, "skipped": 1,
 "coverage": {"lines": 85.2, "branches": 71.4}}
```

- counts 为非负 int；coverage 各项为 0–100 number（保留 2 位小数）。
- 允许部分存在（只有 counts 或只有 coverage）；识别不了的 runner 输出整个字段不出现。
- 覆盖率读 evidence-plan 声明的标准产物文件（coverage-summary.json / lcov.info / coverage.xml），不解析 stdout——跨 runner 通用。
- 每条携带 metrics 的 test 类 gate 事件即一条"测试运行记录"；`report_store.py record-check` 据此重建 report.json 的 `testStats.runs`。
- 来源标注：`parsed` 由 `gate_result.py --parse-output` 经 `test_metrics.parse_counts` 从已保存的 runner 输出解析得出；`inline` 由 `--metrics` 内联 JSON 自报得出。事件无 `metrics` 时无 `metrics_source`；`report_store.py record-check` 将该键原样透传进 `testStats.runs[]`（旧事件无此键则 run 无此键，缺失 = unknown）。
- stdout 正则识别 node:test 的 spec（`ℹ tests/pass/fail/...`）与 TAP（`# tests/...`）汇总块（`todo` 计 skipped、`cancelled` 只计 total；截断输出不产出计数）；evidence-plan 声明了 `report`（JUnit XML）的命令在 snapshot 中产物优先——产物缺失/不可解析时 WARN 后回落 stdout 正则，`--parse-output` 对 `<?xml` 开头的 JUnit 内容同样走产物语义解析。

### Gate Enum

| Gate | 默认 `hard` | 典型 `phase` |
|---|---|---|
| `prd` | false | plan |
| `design` | false | plan |
| `baseline` | true | implement (before), check (after) |
| `lint` | true | check |
| `typecheck` | true | check |
| `test` | true | check |
| `test-api` | true | check |
| `test-e2e` | true | check |
| `unit` | true | check |
| `api` | true | check |
| `e2e` | true | check |
| `integration` | true | check |
| `pyunit` | true | check |
| `self-review` | true | plan |
| `soft-gate` | false | any |
| `readiness` | false | plan |
| `sql-review` | true | check |

> **命令型 gate 的链路匹配规则（2026-08-25 沉淀）**：dsh-trellis 状态卡片的验证链按
> `e.gate === <evidence-plan command id>` 匹配 gate-command 节点
> （`lib/status-source.js` `evaluateChain`，`e.gate === node.commandId || e.gate === node.id`）。
> 因此**命令型 gate 事件的 `gate` 值必须等于 evidence-plan 对应命令的 `id`**
> （如本仓库 plan 的 `unit`/`api`），否则链节点永远不点亮（事故实录：08-24 落记用
> enum 合规的 `test`/`test-api`，08-25 卡片上 `unit`/`api` 节点一直显示「必过未开始」；
> 08-26 复发：`bundle` 被 exit 2 拒绝，被迫手写 JSONL 行）。
> 上表 enum 是默认词汇表；**plan 自定义命令 id 对命令型 gate 事件合法**。
> **结构性修复（2026-08-26，替代 08-25 的补丁式扩枚举）**：`gate_result.py append` 的
> 合法 id 集合 = 内置 enum ∪ **本任务 evidence-plan.json 声明的全部 command id**
> （`_allowed_gate_ids`，无 plan 任务回落纯 enum）。08-25 往封闭枚举里加词只治了
> `unit`/`api`/`e2e`/`integration` 四个词，同类问题在下一个新 id（`bundle`）上立即
> 复发——单一事实源应是任务自己的 plan，不是中央枚举。未知 id（plan 未声明）照旧
> exit 2；plan 内 id 默认 hard=true。上游 marketplace 与本地 `.trellis/workflows/`
> 副本已同步打补丁。
> **交付门禁同口径硬化（2026-08-26）**：`delivery_checklist.py` 新增三条硬阻塞——
> ① evidence-plan 每个 command id 必须有**精确同 id** 的 pass gate 事件（记成
> enum 合规的 `test` 不再放行）；② check 阶段跑过 → `test-report-unit.md` /
> `test-report-integration.md` 必须存在；③ implement/check 证据存在 →
> `meta.prd_confirmed` 必须已落账。教训：**checklist 绿 ≠ 面板链绿**——两套
> 判据必须读同一份词汇表。
> **stub 盲区教训（2026-08-26，bc5e4f4 收录）**：降级链的单测 stub 若只返回值、不会**异步 reject**，则同步 try/catch 接不住异步拒绝的缺陷在 UT 全绿下照常过闸（`persistence.readFrom` 对未知 id 异步拒绝 → unhandled rejection → dsh fail-loud 杀宿主，真机才炸）。测降级链的 stub 必须模拟真实服务的失败时序（异步抛错），且 async 化后要显式断言 read() rejects-never。
> **`sql-review` gate 语义（2026-08-31，质量指标 7）**：该 gate 不是命令执行结果，而是 `gate_sql_review.py` 的路由判定——diff 触碰 SQL 文件时要求 lifecycle 存在 `kind=sql-review` 且 `mode=ai` 与 `mode=human` 各 ≥1，判定通过后由主会话落 `--gate sql-review` 事件（hard）。它是 enum 内置词而非 plan 命令 id：匹配不到验证链节点属预期（SQL 路由是内容门禁，不是测试命令）。

## Baseline 文件 Schema

### `baseline/before.json` 与 `baseline/after.json`

结构相同。由 `baseline.py snapshot` 产出：

```json
{
  "schema": 1,
  "task": "07-08-evidence-runtime-v0",
  "ts": "2026-07-08T10:00:00Z",
  "plan_sha256": "<canonical evidence-plan SHA-256>",
  "evidence_plan": {"sha256": "<canonical evidence-plan SHA-256>"},
  "commands": {
    "lint": {"command": "pnpm lint", "exit_code": 0, "failures": []},
    "typecheck": {"command": "pnpm typecheck", "exit_code": 1, "failures": ["src/foo.ts:12:7 - error TS2322"]},
    "test": {"command": "pnpm test", "exit_code": 1, "failures": ["FAIL src/foo.test.ts > bar"]}
  }
}
```

`commands` 是以字符串为键的 map。旧 `--commands` 路径默认键为 `lint`、`typecheck`、`test`；`--plan` 路径使用 plan 中的稳定命令 ID。`failures` 是归一化失败签名的字符串数组。

每条实际执行的命令条目还可携带可选 `metrics` 对象（形状同 gate 事件的 metrics）：snapshot 对每条命令的输出做 runner 无关的用例数解析（vitest/jest、pytest、unittest、playwright），plan 声明了 `coverage` 时合入覆盖率百分比。识别不了的输出没有 `metrics` 键（缺失 = unknown）；skipped 条目不产生 metrics。新增用例数由消费端按 `after.metrics.total − before.metrics.total` 计算；`report_store.py record-check` 另在 `testStats.caseTotals` 附上各 suite 的 before/after 原始 total 对照，防止净差被误读为"新增用例数"。

skipped 条目语义：`skip_before=true` 的命令在 before 阶段不执行，以 `{"command": ..., "skipped": true, "exit_code": null, "failures": [], "duration_ms": 0}` 落盘；任一相位被 `skipped` 的命令不参与 diff 比较。命令超时（exit 124）时无论归一化结果如何，都会追加固定签名 `[timeout after <N>s]` 到 `failures`，保证 diff 能识别并阻断新出现的超时。

plan 驱动的 snapshot 必须写入相同的 `plan_sha256`。标准激活入口创建的 before 还会写入：

- `captured_task_status: "planning"`：证明快照先于状态翻转。
- `workspace_sha256`：Git HEAD、tracked binary diff 与未跟踪文件内容的指纹；仅排除当前任务的 `baseline/` 和 `gate-result.jsonl`。

这两个字段用于安全重试。只有任务仍为 `planning`、plan SHA 和 workspace SHA 都一致时，激活入口才复用已有 before；它绝不覆盖 before。

### `baseline/diff.json`

由 `baseline.py diff` 产出：

```json
{
  "schema": 1,
  "task": "07-08-evidence-runtime-v0",
  "before": "baseline/before.json",
  "after": "baseline/after.json",
  "new_failures": ["src/bar.ts:5:3 - error TS2345"],
  "known_failures": ["src/foo.ts:12:7 - error TS2322"],
  "resolved_failures": [],
  "blocking": true
}
```

`blocking = (new_failures.length > 0)`。是否阻断由调用方（gate_result.py 或 AI）决定；该文件只是证据。

## 失败归一化（best-effort）

失败签名按命令名归一化。未知格式则记录匹配 `/error|fail|✗/i` 的行的前 200 字符。

| 格式 | 正则 |
|---|---|
| TypeScript | `^(?<file>.+?):(?<line>\d+):(?<col>\d+)\s*-\s*error\s+(?<code>TS\d+)\s+(?<msg>.+)$` |
| ESLint | `^(?<file>.+?):(?<line>\d+):(?<col>\d+):\s+(?<msg>.+?)\s+\[` |
| vitest / jest | `^\s*FAIL\s+(?<file>.+?)\s+>\s+(?<name>.+)$` 或 `✕ <name> (<time>)` |
| 未知 | 匹配 `/error\|fail\|✗/i` 的行的前 200 字符 |

dashboard 必须容忍自由格式的字符串。

## Scenario: Evidence-first Task Activation

### 1. Scope / Trigger

当 Harness 任务从 `planning` 进入 `in_progress` 时适用。目标是保证 before 证据先于状态翻转，并让绕过标准入口的任务无法静默交付。

### 2. Signatures

```text
evidence_activate.py --task <task-name-or-path>
baseline.py snapshot --task <task> --phase after --plan <plan-path>
delivery_checklist.py --task <task>
```

### 3. Contracts

- 输入：任务目录必须有合法 `task.json` 和 `evidence-plan.json`。
- required 输出：planning 状态的 before、同 plan 的 after、diff、hard baseline pass。
- not_applicable 输出：唯一匹配 plan reason 的 soft skipped baseline 事件。
- 边界：包装器只委托项目本地 `task.py start`，不修改 Trellis CLI、项目 config 或平台权限。

### 4. Validation & Error Matrix

| 条件 | 结果 |
|---|---|
| task 不是 `planning` | exit 2；不采集、不委托 start |
| plan 缺失、JSON 损坏或违反 schema | exit 2；不委托 start |
| required 首次激活 | 先写 before 和指纹，再委托 start |
| required 重试且 plan/workspace 指纹一致 | 复用 before；绝不覆盖 |
| required 重试且任一指纹变化 | exit 2；不委托 start |
| not_applicable 重试且恰好一条事件完全匹配 | 复用事件，再委托 start |
| not_applicable 事件重复、损坏或 reason 不一致 | exit 2；不追加第二条事件 |
| 委托的 `task.py start` 失败 | 原样返回其 exit code；已采集证据保留供合法重试 |
| in_progress 任务缺 before | 激活入口拒绝回填；delivery checklist 阻断；人工例外也不转成 Harness PASS |

### 5. Good / Base / Bad Cases

- Good：required plan 在激活前 review，before/after 命令与 plan SHA 一致，diff 无新失败且 hard gate pass。
- Base：纯文档任务使用具体 reason 的 not_applicable plan，并保留唯一 skipped 事件。
- Bad：直接运行原始 `task.py start` 后再伪造 before，或通过修改 plan 避开失败。

### 6. Tests Required

- 断言 before 文件在委托 start 观察任务状态前已经存在。
- 断言 required 重试只在 plan/workspace 指纹一致时复用 before。
- 断言 not_applicable 重试保持唯一事件，reason 改变时拒绝。
- 断言 delivery 阻断缺失 plan、命令不一致、plan SHA 不一致、缺 hard pass 和 blocking diff。
- 断言 manifest 安装两个 evidence runtime 文件，且 activation 入口可执行。

### 7. Wrong vs Correct

Wrong：

```bash
python3 ./.trellis/scripts/task.py start <task-dir>
```

Correct：

```bash
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py \
  --task <task-dir>
```

## Helper 命令契约

### `.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py`

```text
--task <task-dir-name-or-path>
```

标准激活入口只接受 `planning` 任务。它先读取任务目录中的 `evidence-plan.json`：

- `required`：在项目根目录执行 plan 命令，写入带 plan/workspace 指纹的 `baseline/before.json`，再用当前 Python 解释器和参数数组委托 `.trellis/scripts/task.py start`。
- `not_applicable`：先追加一条 `gate=baseline`、`status=skipped`、`hard=false`、`command=""`、`summary=<reason>`、`evidence=["evidence-plan.json"]` 的事件，再委托 start。

委托失败后可以在任务仍为 planning 时重试。required 的 before 只在 plan/workspace 指纹完全一致时复用；not_applicable 只在 reason 未变化且恰好已有一条匹配事件时复用，重复、损坏或不一致的 activation 事件都会拒绝。任务已是 `in_progress` 时，入口拒绝制造或回填 before。直接调用低层 `task.py start` 无法由 marketplace 拦截，但缺失或不一致的证据会被 delivery checklist 阻断。

### `.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append`

```
append --task <task-dir-name>
       --phase plan|implement|check|finish
       --gate prd|design|baseline|lint|typecheck|test|test-api|test-e2e|unit|api|e2e|integration|self-review|soft-gate
       --status pass|fail|warn|skipped
       --command "<shell command>"
       --duration-ms <int>
       --hard|--soft
       --summary "<one line>"
       [--evidence path1,path2,...]
       [--new-failures <int>]
       [--task-root <path>]   # 默认：自动探测 .trellis/tasks/
```

向 `<task-root>/<task>/gate-result.jsonl` 追加一行 JSON。文件不存在则创建。校验 enum 值；非法 enum 以 exit 2 退出。绝不覆盖已有行（append-only）。

### `.trellis/workflows/ai-native-harness-dev/scripts/baseline.py snapshot`

```
snapshot --task <task-dir-name>
         --phase before|after
         [--task-root <path>]
         [--plan <evidence-plan-path> | --commands lint,typecheck,test]
         [--cwd <path>]                      # 默认：项目根目录
         [--if-missing]
```

`--plan` 与 `--commands` 互斥。标准 Harness 路径使用 `--plan`，依次运行 plan 中的命令并写入 canonical plan SHA；旧调用方仍可使用 `--commands`。`not_applicable` plan 不能创建 snapshot。`--if-missing` 只为兼容旧调用方保留，标准 before 由 `evidence_activate.py` 负责，after 由 Phase 2.1b 显式创建。

### `.trellis/workflows/ai-native-harness-dev/scripts/baseline.py diff`

```
diff --task <task-dir-name>
     [--task-root <path>]
```

读取 `baseline/before.json` + `baseline/after.json`，计算 new/known/resolved 失败集合，写入 `baseline/diff.json`，打印摘要。

- Exit 0：非阻断
- Exit 1：阻断（存在 new failures）
- Exit 2：缺少 before.json 或 after.json（附提示信息）

## Canonical 命令序列

```bash
# 1. review <task-dir>/evidence-plan.json 后，在 planning 状态激活
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/evidence_activate.py \
  --task <task-dir>

# 2. 在此处进行实现

# 3. required 模式：实现后使用同一份 plan
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/baseline.py snapshot \
  --task <task-dir> --phase after --plan <task-dir>/evidence-plan.json

# 4. required 模式：计算 diff
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/baseline.py diff \
  --task <task-dir>

# 5. required 模式：记录 hard baseline gate
python3 ./.trellis/workflows/ai-native-harness-dev/scripts/gate_result.py append \
  --task <task-dir> --phase implement --gate baseline \
  --command "evidence-plan.json" --status pass \
  --duration-ms 0 --hard --summary "new_failures=0" \
  --evidence baseline/diff.json --new-failures 0
```

`not_applicable` 模式只执行第 1 步；激活入口写入的唯一匹配 soft skipped 事件就是完整 baseline 证据，不创建 after/diff，也不伪造 hard pass。

交付前，`delivery_checklist.py` 会重新读取当前 plan，并校验 required 的 before/after 命令契约、三方 plan SHA、非阻断 diff 和 hard pass；not_applicable 则要求恰好一条与 reason 完全匹配的 soft skipped 事件。

## 前向兼容

consumer（dashboard、未来的 scoring、未来的平台 hook）必须：

- 把缺失文件当作 `unknown`，而不是 `failed`。
- 容忍未知的 JSON 字段（前向兼容）。
- 重写时绝不静默丢弃未知字段（helper 保留它们）。
- 破坏性变更时 bump `schema`。

## 非目标（v0）

- `.phase-metrics.jsonl`（独立的子任务）
- evaluation scoring 字段（advisory 或 hard）
- 多项目 baseline 聚合
- baseline 轮转 / 清理
- 修改 Trellis CLI 或自动改写项目拥有的 `.trellis/config.yaml`
- 绕过平台命令授权或把激活包装器当作权限沙箱
