# 测试 metrics 来源标注 + addedCases 防误读 Requirements Specification

## 1. Overview (概述)

给 evidence runtime v0 的测试计数补两个透明度缺口：gate 事件的 `metrics` 带来源标注（`metrics_source: parsed|inline`，区分"从真实 runner 输出解析"与"agent 内联自报"），report.json 的用例增量（`addedCases` 净差）旁附 before/after 原始总数（`caseTotals`），防止净差被误读为"新增用例数"。

**域归属（硬约束）**：本任务全部改动属**模板域**，按 marketplace-sync-guide §0 marketplace-first 执行——先改 `/Users/xu/Documents/Projects/ai-native-trellis/marketplace`，测试绿后同步回本仓库 `.trellis/`。**npm 插件域（`lib/`、`src-client/`、`assets/`、根 `scripts/`、`test/`、`.trellis/spec/dsh-plugin/`）零改动**（已核实：lib/src-client 无 `addedCases`/`testStats`/`metrics_source` 消费方，`lib/status-source.js` evaluateChain 不读 metrics）。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: gate 事件的 metrics 来源可追溯

**As a** 交付评审者与看板消费者, **I want to** 在 `gate-result.jsonl` 事件与 `report.json` 的 runs 里看到每条 metrics 的来源, **So that** 我能区分"从真实 runner 输出解析的数字"与"agent 内联自报的数字"，评估证据强度。

```mermaid
graph TB
    A[gate_result.py append] -->|--metrics JSON| B{_resolve_metrics}
    A -->|--parse-output FILE| B
    B -->|inline 路径| C[metrics_source = inline]
    B -->|parsed 路径| D[metrics_source = parsed]
    B -->|两参数都没给| E[无 metrics 键<br/>无 metrics_source 键]
    C --> F[事件追加 gate-result.jsonl<br/>schema 恒为 1]
    D --> F
    E --> F
    F --> G[report_store record-check 全量重建]
    G -->|事件含 metrics_source| H[runs 条目透传 metrics_source]
    G -->|事件无该键 旧事件| I[runs 条目不含该键<br/>缺失 = unknown 不伪造]
```

**Acceptance Criteria:**
- [ ] **When** `gate_result.py append --parse-output <已保存的 runner 输出文件>` 成功解析出计数并追加事件, **Then** 事件含 `"metrics_source": "parsed"` 且 `metrics` 对象形状与现状一致
- [ ] **When** `gate_result.py append --metrics '{"total": 14, "passed": 12, "failed": 2, "skipped": 0}'` 成功追加事件, **Then** 事件含 `"metrics_source": "inline"`
- [ ] **When** append 调用不带 `--metrics` 也不带 `--parse-output`, **Then** 事件既无 `metrics` 键也无 `metrics_source` 键（缺失 = unknown，绝不伪造）
- [ ] **If** `--parse-output` 指向不可读文件或输出无法识别为任何 runner 格式, **Then** 行为与现状一致（`metrics` 整体缺省、exit 0），且 `metrics_source` 同样不出现
- [ ] **When** `report_store.py record-check` 重建 `testStats.runs`, **Then** 每条带 `metrics` 的事件投影为 run 条目并透传 `metrics_source`；无该键的旧事件产生的 run 条目不含该键，重建不报错

### US-002: 用例增量附带前后原始总数

**As a** 测试报告读者, **I want to** 在 `report.json` 的 `addedCases` 旁看到每个 suite 的 before/after 原始 total, **So that** 我能识别净差语义（新增 3 删 1 → `addedCases = 2`；删多于增时为负）而不把它误读为"新增用例数"。

**Acceptance Criteria:**
- [ ] **When** record-check 重建时 baseline `before.json` 与 `after.json` 同一 suite 的 `metrics.total` 均为非负 int, **Then** `testStats.caseTotals.<suite>` = `{"before": <before.total>, "after": <after.total>}`，且同 suite 的 `addedCases.<suite>` = `after - before`（语义与现状一致）
- [ ] **When** 任一侧 `metrics` 缺失或 `total` 非 int, **Then** 该 suite 不进 `caseTotals` 也不进 `addedCases`（现状语义不变，宁缺勿造）
- [ ] **If** baseline 两快照任一缺失或损坏, **Then** `caseTotals` 与 `addedCases` 均不出现于 `testStats`，record-check 仍正常完成（现状降级行为不变）
- [ ] **While** 消费旧任务（事件无 `metrics_source`、report 无 `caseTotals`）, **The system shall** 全量重建后不回填、不报错、schema 恒为 `1`（v0 前向兼容：consumer 容忍未知字段，本次为非破坏性变更）

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: `record-check` 全量重建耗时不因新增字段显著变化——单任务事件数 ≤1000 时重建 <1s（现状为毫秒级本地 JSON 读写，新增为纯内存赋值）。
- **Reliability**: `metrics_source` 为常量赋值，无新增 IO/解析路径，不得使 append 主功能新增失败模式；baseline 读取失败时的降级路径与现状完全一致。
- **Security**: 无新增网络、凭证或路径信任面（`--parse-output` 的既有信任模型不变）。
- **Observability**: `gate_result.py append` 与 `report_store.py record-check` 的 stdout/stderr 输出格式不变；不加新日志。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ **不改 npm 插件域任何文件**：`lib/`、`src-client/`、`assets/`、根 `scripts/`、`test/`、`.trellis/spec/dsh-plugin/`。
- ❌ **不 bump schema**：v0 前向兼容（baseline-and-gate-result-protocol.md「Schema 版本」节），新增可选字段属非破坏性变更。
- ❌ **不改 `addedCases` 现有形状与语义**（`{<suite>: int}` 净差保留）；`caseTotals` 只作为兄弟键新增。
- ❌ **不在本任务清既有双仓 drift**（开工前对账基线已登记：plan-review 组文件、`gate_ac_checklist.py`、`delivery_checklist.py`/`readiness_check.py`/`task_resolver.py` 双侧差异、本地 workflow.md 落后 plan-review 协议段——全部为既有基线，回填归独立任务）；验收口径 = 触及文件两侧一致 + 不新增 drift。
- ❌ **不新增 CLI 参数**：`metrics_source` 由 `_resolve_metrics` 内部分支决定，`append`/`record-check` 命令行签名不变。
- ❌ **不强制 metrics 必须走解析路径**：`--metrics` 内联自报仍是合法路径（本任务只做透明化，不做强证明）。
- ✅ 实现顺序 marketplace-first（sync 指南 §3 七步）：marketplace 改 → marketplace pyunit 绿 → cp 回本地 `.trellis/` 对应路径 → 本地回归（`npm test` + pyunit discover）→ marketplace 提交（feat 单语义单元）→ 复跑 §2 对账。
- ✅ 触及文件白名单：marketplace 侧 `workflows/ai-native-harness-dev/scripts/gate_result.py`、`scripts/report_store.py`、`scripts/baseline.py`（仅当文档同步需要时核对，不改行为）、`tests/test_evidence_runtime.py`、`tests/test_report_store.py`、`specs/ai-native-harness-dev/guides/baseline-and-gate-result-protocol.md`（metrics 字段表 + metrics 对象节）、`workflows/ai-native-harness-dev/workflow.md`（数据链路句，marketplace 侧版本）。
- ✅ `manifest.json` 不动（无新增 script 文件）。
- ✅ 测试落位既有测试文件（`test_evidence_runtime.py` / `test_report_store.py`），不新建文件。

## 5. Data Model (数据模型摘要)

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| gate-result.jsonl 事件 | `metrics_source` (enum `parsed`\|`inline`，可选) | 仅当 `metrics` 存在时出现；缺失 = unknown；append-only 追加，不改历史行 |
| report.json `testStats.runs[]` | `metrics_source` (透传，可选) | 事件无该键则 run 无该键；全量重建幂等 |
| report.json `testStats.caseTotals` | `{<suite>: {"before": int, "after": int}}` | 新兄弟键；与 `addedCases` 同批同源计算 |
| baseline before/after.json `commands[].metrics.total` | 只读消费 | 本任务不改 baseline.py 行为 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|----------------|------------------|-------|
| `metrics_source` | `gate_result.py` `_resolve_metrics` 分支：`--metrics` → `inline`；`--parse-output` → `parsed` | enum(`parsed`\|`inline`) | 评审/看板判断测试计数证据强度：parsed = 脚本从保存的真实输出解析，inline = agent 自报 | `report.json testStats.runs[].metrics_source`；人工检视 jsonl | 可选；旧事件无此键 = unknown；不改变自报合法性 |
| `testStats.caseTotals` | `baseline/before.json` 与 `after.json` 的 `commands[<suite>].metrics.total` | object(`{before, after}`) | 报告读者核对净差 `addedCases` 的原始依据，识别"增 3 删 1 = 2"类误读 | `report.json testStats.caseTotals` | 可选；任一侧 total 非 int 即整体不出该 suite |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|------------------|-------------------|------------------|
| `metrics_source` | `gate_result.py append` → `gate-result.jsonl` | 出站（本地文件） | 条件分支：`--metrics` 提供且校验通过 → `"inline"`；`--parse-output` 提供且解析出计数 → `"parsed"`；无 metrics → 键不出现 | 始终执行（跟随 `_resolve_metrics` 结果） | 现有逻辑 `scripts/gate_result.py:221-241`（`_resolve_metrics`），新增键在 `build_event`（`scripts/gate_result.py:136-191`） |
| `runs[].metrics_source` | `report_store.py record-check` → `report.json` | 出站（本地文件） | 直接映射：事件含该键则 `run["metrics_source"] = event["metrics_source"]`，否则键不出现 | 仅当事件带 metrics | 现有投影 `scripts/report_store.py:278-297`（`_run_entry_from_event`） |
| `testStats.caseTotals[<suite>]` | `report_store.py record-check` → `report.json` | 出站（本地文件） | 计算公式：`{"before": before_metrics["total"], "after": after_metrics["total"]}`；两侧 total 均为非负 int 才产出 | 仅当两侧 metrics.total 合法 | 现有计算 `scripts/report_store.py:308-345`（`_compute_added_cases`，同循环扩展） |

## 6. Open Questions (开放问题)

- [x] ~~workflow.md 本地侧落后于 marketplace（plan-review 组 drift），② 的数据链路句改在哪侧~~ → 已定：只改 marketplace 侧对应句；本地 workflow.md 的回填归独立回填任务，本任务不动本地 workflow.md（见 §4 约束）。
- 无其他阻塞项。**以上无未决阻塞，可进入测试方案设计与激活评审。**
