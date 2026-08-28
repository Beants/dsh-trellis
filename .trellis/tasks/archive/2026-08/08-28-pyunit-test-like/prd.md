# pyunit 纳入 test-like 判定 Requirements Specification

## 1. Overview (概述)

`pyunit`（本仓库 evidence-plan 的 python 测试命令 id）不被 test-like 判定识别：`baseline.py` 快照不解析其 metrics、`report_store.py` 不把其事件计入 `testStats.runs`，导致本仓库自己的 pyunit 计数停留在 jsonl 账本层。本任务把 `pyunit` 纳入三处 test-like 词汇 + `gate_result` 内置 enum，使"快照 metrics → 账本 → testStats → addedCases/caseTotals"对 pyunit 全链打通。

**域归属（硬约束）**：模板域 marketplace-first（sync 指南 §0），先改 `/Users/xu/Documents/Projects/ai-native-trellis/marketplace`，测试绿后同步回本仓库。**npm 插件域零改动**。

**范围外（显式排除）**：其他新 id 的泛化识别规则（如 endswith("unit") 类模糊匹配——显式拒绝，避免 lint/typecheck 类 id 被误判的风险面）；`test_unit` 类含 "test" 子串的 id 本就命中现有规则，不在本任务范围。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: pyunit 全链计数闭环

**As a** 用 pyunit id 的 Python 项目, **I want to** pyunit 的测试计数走完"快照 → 账本 → testStats"全链, **So that** 交付报告的 testStats/addedCases/caseTotals 覆盖 Python 套件，不再只有账本层的孤数。

**Acceptance Criteria:**
- [x] **When** baseline snapshot 执行 id 为 `pyunit` 的命令且输出可解析, **Then** 快照条目带 `metrics`（现状：无 metrics 键）
- [x] **When** report_store 重建 testStats 且存在 `gate=="pyunit"` 的带 metrics 事件, **Then** 该事件进入 `runs`/`bySuite`，`totalCases` 计入 pyunit
- [x] **When** baseline before/after 快照的 pyunit 均 metrics 齐全, **Then** `addedCases.pyunit` 与 `caseTotals.pyunit` 正常产出
- [x] **If** pyunit 输出不可解析, **Then** 行为与其他 test-like id 一致：无 metrics 键（缺失 = unknown，绝不伪造 0）
- [x] **While** lint/typecheck 类命令 id 或未知 id 经过 test-like 判定, **The system shall** 维持现状不误判（`lint`/`typecheck`/`build` 均非 test-like）

### US-002: gate_result 内置 enum 补 pyunit（言出必行）

**As a** 非 plan 驱动的任务, **I want to** `gate_result.py append --gate pyunit` 被内置 enum 接受, **So that** protocol guide Gate Enum 表里的 `pyunit` 行（默认 hard=true）在代码里真实成立，而不是只有挂了 evidence-plan 才可用。

**Acceptance Criteria:**
- [x] **When** `gate_result.py append --gate pyunit ...`（无 evidence-plan 任务）, **Then** exit 0 正常追加（现状 exit 2 拒绝）
- [x] **While** `pyunit` 未经 `--hard`/`--soft` 显式标注, **The system shall** 默认 `hard=true`（与 protocol guide Gate Enum 表一致）
- [x] **If** gate id 既非内置 enum 也非 plan 声明 id, **Then** 照旧 exit 2（未知 id 拒绝语义不变）

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 集合成员判断，零可测开销。
- **Reliability**: 纯词汇扩容，不新增解析路径与 IO；既有 id 的判定结果逐一不变。
- **Security**: 无新攻击面。
- **Observability**: 无新增日志（探针 WARN 语义不变——修复后本仓任务 pyunit 有 parsed 计数，探针自然沉默）。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ **不改 npm 插件域任何文件**。
- ❌ **不 bump schema**。
- ❌ **不做模糊匹配泛化**（拒绝 endswith/in 类规则扩容；只加显式 `pyunit` 字面量）。
- ❌ **不改既有 id 的判定结果**（`unit`/`api`/`e2e`/`integration`/`*test*` 全数保持）。
- ✅ 实现顺序 marketplace-first 七步。
- ✅ 触及文件白名单：`scripts/baseline.py`（`_TEST_LIKE_KEYS`）、`scripts/report_store.py`（`_TEST_LIKE_GATES` + `_is_test_like_gate` 判定式）、`scripts/gate_result.py`（`VALID_GATES` + `DEFAULT_HARD_BY_GATE`）、既有测试文件追加用例（`test_evidence_runtime.py` / `test_report_store.py` / `test_workflow_runtime.py`）、`specs/ai-native-harness-dev/guides/baseline-and-gate-result-protocol.md`（如需一行 test-like 词汇说明）。
- ✅ `manifest.json` 不动。
- ✅ 狗粮：修复后本仓库下个任务的 before/after 快照 pyunit 带 metrics、`addedCases.pyunit`/`caseTotals.pyunit` 首次产出。

## 5. Data Model (数据模型摘要)

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| `baseline.py _TEST_LIKE_KEYS` | `{"unit","api","e2e","integration","pyunit"}` | 快照侧 metrics 解析开关 |
| `report_store.py _TEST_LIKE_GATES` | `("unit","api","e2e","integration","pyunit")` | 报告侧 runs/addedCases/caseTotals 开关 |
| `gate_result.py VALID_GATES` / `DEFAULT_HARD_BY_GATE` | `"pyunit"` / `"pyunit": True` | enum 表言出必行 |

### 5.1 New Field Provenance (新增字段来源说明)

不涉及新增展示字段；本任务为既有判定集合的词汇扩容。

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

不涉及接口字段赋值逻辑变更——三处均为既有判定集合的字面量扩容，无新字段、无新赋值路径。

## 6. Open Questions (开放问题)

- [x] ~~是否用 endswith("unit") 泛化~~ → 显式拒绝（§4），避免误判面扩大。
- 无其他阻塞项。**无未决阻塞，可进入测试方案设计与激活评审。**
