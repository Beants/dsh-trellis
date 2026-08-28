# 测试计数 artifact-first Requirements Specification

## 1. Overview (概述)

把测试计数的证据链做成三级降序阶梯：① report 产物（JUnit XML，新）→ ② stdout 正则（新增 node:test detector）→ ③ `--metrics` 内联自报（已存在，兜底位）→ ④ 缺失 = unknown。并在 delivery checklist 加 WARN 探针，当测试门禁计数仅有自报或未知时点名，推动各技术栈向 ①② 迁移。

**域归属（硬约束）**：全部改动属**模板域**，marketplace-first（sync 指南 §0）：先改 `/Users/xu/Documents/Projects/ai-native-trellis/marketplace`，测试绿后同步回本仓库 `.trellis/`。**npm 插件域零改动**（`lib/`、`src-client/`、`assets/`、根 `scripts/`、`test/`、`.trellis/spec/dsh-plugin/`）。

**范围外（显式排除）**：`pyunit` 不被 test-like 判定识别的既有缺口（`baseline.py:69/76`、`report_store.py:235`）——已登记 fast-follow，本任务不修；JUnit 之外的 JSON reporter 支持；改动 node:test 之外任何 runner 的正则行为。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: node:test 输出可解析（路②扩容）

**As a** 用 node --test 的 JS 项目（本仓库即如此）, **I want to** test_metrics 识别 node:test 的 spec 与 TAP 输出, **So that** 单元/API 测试门禁事件带真实计数而非 unknown。

**Acceptance Criteria:**
- [x] **When** 输出含 node:test spec 汇总块（`ℹ tests 14`、`ℹ pass 12`、`ℹ fail 2`、`ℹ skipped 0`、`ℹ todo 0`、`ℹ cancelled 0`）, **Then** `parse_counts` 返回 `{"total": 14, "passed": 12, "failed": 2, "skipped": 0}`；`cancelled` 计入 total（既非 pass 也非 fail）
- [x] **When** 输出含 TAP 汇总（`# tests 14`、`# pass 12`、`# fail 2`、`# skipped 0`）, **Then** 同样解析成功（TAP 无 `todo`/`cancelled` 行时按 0 计）
- [x] **If** spec 块缺 `tests`、`pass`、`fail` 任一关键行（截断输出）, **Then** 返回 None（未知不许读成全绿，与 unittest 截断规则同口径）
- [x] **When** 既有四类格式的 fixtures（vitest/jest、pytest、playwright、unittest）过新 detector, **Then** 解析结果与现状逐字节一致（无交叉误配——既有测试全数保持绿）

### US-002: evidence-plan `report` 产物字段（路①）

**As a** 任意技术栈的项目, **I want to** 在 evidence-plan 命令上声明标准产物路径（JUnit XML）, **So that** 计数从机器产物解析而非 stdout 文本，新栈只需装 reporter 而无需改解析代码。

**Acceptance Criteria:**
- [x] **When** evidence-plan 命令声明可选 `report`（非空 string 或 null，语义同 `coverage` 字段）, **Then** 解析通过；`report` 不参与 canonical plan SHA（增改不换指纹，与 `skip_before`/`timeout_seconds`/`coverage` 同列）
- [x] **When** snapshot 执行声明了 `report` 的命令且产物文件存在并可解析, **Then** metrics 计数取自产物；`coverage` 字段语义不变、可叠加
- [x] **If** 声明的 report 产物缺失或不可解析, **Then** stderr WARN 一条并回落 stdout 解析（行为同 coverage 缺失只 WARN 不阻断）；回落也失败则无 metrics 键
- [x] **When** `gate_result.py append --parse-output <junit.xml>`, **Then** 无需新 CLI 参数即解析出计数（`parse_counts` 对 `<?xml` 开头且根为 `testsuites`/`testsuite` 的内容走 JUnit 读取）
- [x] **When** JUnit 根元素含 `tests`/`failures`/`errors`/`skipped` 属性（`<testsuites>` 聚合或单 `<testsuite>`，多 `<testsuite>` 顶层并列时逐 suite 求和）, **Then** `{"total": tests, "failed": failures+errors, "skipped": skipped, "passed": total-failed-skipped}`（下限 0）；非 JUnit 的 XML 或缺 `tests` 属性 → None
- [x] **While** 任务账本消费新事件, **The system shall** `metrics_source` 仍为 `"parsed"`（产物路径与 stdout 同属解析路径），schema 恒为 1 不 bump

### US-003: 自报兜底点名探针（路③可见化）

**As a** 交付评审者, **I want to** delivery checklist 在测试计数仅有自报或未知时亮 WARN, **So that** 兜底被兜了会被看见，项目有迁移到 ①② 的可见推动力。

```mermaid
graph TB
    A[测试门禁事件带 metrics?] -->|否| W[WARN: 计数 unknown]
    A -->|是| B{metrics_source?}
    B -->|parsed| P[PASS: 机器解析计数]
    B -->|inline| W2[WARN: 仅自报计数]
    P --> Q[delivery checklist 不点名]
    W --> R[checklist WARN 建议接 report 产物或核对 runner 格式]
    W2 --> R
```

**Acceptance Criteria:**
- [x] **When** evidence-plan 存在 test-like 命令且其 pass 门禁事件的计数**全部**缺失或 `metrics_source=="inline"`, **Then** delivery checklist 输出 WARN（含涉事命令 id 清单），不阻塞交付
- [x] **When** 任一 test-like 命令的 pass 门禁事件 `metrics_source=="parsed"`, **Then** 不出该 WARN
- [x] **If** 任务无 test-like 命令（如纯文档任务）, **Then** 探针静默
- [x] **While** 探针运行, **The system shall** 只读 gate-result.jsonl 与 evidence-plan.json，不新增任何写路径

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 新增解析均为单文件线性扫描；`parse_counts`/`read_report` 单次 <10ms @ ≤1MB 输入；snapshot 耗时增量可忽略。
- **Reliability**: JUnit/正则解析失败一律回落，不得使 snapshot/append 主功能新增失败模式；缺 `tests` 属性等半结构输入 → None（缺失 = unknown，绝不伪造 0）。
- **Security**: 产物路径信任模型与既有 `coverage` 字段完全一致（来自已 review 的 plan，只读消费，不做沙箱）。
- **Observability**: 回落发生时 stderr 恰一条 WARN（与 coverage 缺失 WARN 同格式）；不新增其他日志。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ **不改 npm 插件域任何文件**。
- ❌ **不 bump schema**（v0 前向兼容；`report` 为可选字段）。
- ❌ **不修 pyunit test-like 缺口**（已登记 fast-follow，PRD §1 显式排除）。
- ❌ **不加 CLI 参数**（`--parse-output` 自动识别 JUnit；`report` 只进 plan）。
- ❌ **不改既有四类 runner 正则的匹配结果**（US-001 AC-4 回归锁定）。
- ❌ **不强制任何项目接 report**（未声明时行为与现状一致）。
- ✅ 实现顺序 marketplace-first 七步（§3 流程）：marketplace 改 → pyunit 绿 → cp 回本地 → 双侧回归 → marketplace 提交 → 复跑对账。
- ✅ 触及文件白名单：`scripts/test_metrics.py`、`scripts/evidence_plan.py`、`scripts/baseline.py`、`scripts/delivery_checklist.py`、既有测试文件追加用例（`tests/test_evidence_runtime.py`、`tests/test_test_metrics.py`——两侧已存在且同构、`tests/test_workflow_runtime.py`）、`specs/ai-native-harness-dev/guides/baseline-and-gate-result-protocol.md`（metrics 对象节 + report 字段说明）、`workflows/ai-native-harness-dev/workflow.md`（evidence-plan 契约句，marketplace 侧）。
- ✅ `manifest.json` 不动（不新增文件，用例落既有测试文件）。
- ✅ 本仓库狗粮：evidence-plan 的 unit/api 命令**不改**（node --test spec 输出现在可解析即受益）；pyunit 因 test-like 缺口仍无 metrics（fast-follow 另修）。

## 5. Data Model (数据模型摘要)

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| evidence-plan.json commands[] | `report` (string\|null，可选) | 产物路径相对 snapshot 执行目录（同 `coverage` 语义）；不参与 plan SHA |
| test_metrics 解析结果 | `{total, passed, failed, skipped}` | JUnit 属性映射：failed=failures+errors、skipped 含 disabled、passed=total−failed−skipped（下限 0） |
| gate-result.jsonl 事件 | `metrics` + `metrics_source:"parsed"` | 产物路径与 stdout 同属 parsed；无新键 |
| delivery checklist 输出 | WARN 项（含命令 id 清单） | 不阻塞；仅 test-like 命令参与 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|----------------|------------------|-------|
| `commands[].report` | 用户在已 review 的 evidence-plan 中声明 | string（路径）或 null | 让计数从机器产物解析，新栈零解析代码接入 | snapshot 的 `commands[].metrics`（间接） | 可选；缺省 = 现状行为；信任模型同 `coverage` |
| checklist WARN 项 | `gate-result.jsonl` 测试类事件的 `metrics_source` 分布 | string 列表 | 评审时看见"计数只有自报/未知"的测试面，推动接产物 | `delivery_checklist.py` stdout WARN 段 | 不阻塞；无 test-like 命令时静默 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|------------------|-------------------|------------------|
| `commands[].report` | evidence-plan.json 解析 | 入站 | 直接映射（string 非空或 null）；非法类型报 `EvidencePlanError` | 始终执行 | 现有 `coverage` 字段同构逻辑 `scripts/evidence_plan.py:117-123` |
| snapshot `commands[].metrics` | `baseline.py snapshot` → `baseline/<phase>.json` | 出站 | 条件分支：声明 report 且产物可解析 → `read_report` 结果；产物缺失/不可解析 → WARN + `build_metrics(stdout)` 回落；均失败 → 键不出现 | 仅 test-like 命令（现状规则不变） | 现有 `scripts/baseline.py:190-218, 339-345` |
| `parse_counts` XML 分支 | `gate_result.py append --parse-output` | 出站 | 条件分支：文件头 `<?xml` 且根标签 `testsuites`/`testsuite` → `read_report`；否则走既有文本 detectors | 仅当输入为 XML | 现有 `scripts/gate_result.py:233-240` + `scripts/test_metrics.py:210-219` |
| checklist WARN | `delivery_checklist.py` → stdout | 出站 | 计算公式：test-like plan 命令中，pass 事件计数缺失或 `metrics_source=="inline"` 的命令 id 集合非空 → WARN 文本含集合 | 每次 checklist 运行 | 新增探针，落点 `scripts/delivery_checklist.py`（lifecycle WARN 探针 :288-320 同型） |

## 6. Open Questions (开放问题)

- [x] ~~JUnit `disabled` 属性是否计入 skipped~~ → 计入（部分 runner 用 disabled 表跳过，漏计会虚高 passed）。
- [x] ~~多 `<testsuite>` 顶层并列且无 `<testsuites>` 包裹~~ → 逐 suite 求和（真实工具两种布局都出）。
- 无其他阻塞项。**以上无未决阻塞，可进入测试方案设计与激活评审。**
