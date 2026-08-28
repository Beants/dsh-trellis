# test-like 一致性收尾 Requirements Specification

## 1. Overview (概述)

收掉两个在册小尾巴：① `report_store._is_test_like_gate` 对齐 `baseline._is_test_like_key` 的子串规则（消除 `skill-tests` 双函数判定分歧）；② `delivery_checklist` 探针补 JS 镜像反向注释（US-005「两侧注释互引」补全）。均为模板域微改动，marketplace-first。

**范围外**：不改 `baseline.py`（其子串规则是对齐基准）；不改任何 JS 面板代码；不新增任何词表字面量。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 三处 test-like 判定语义一致

**As a** 交付评审者, **I want to** 快照/报告/探针三处 test-like 判定同语义, **So that** 同一 gate id 不会在快照有计数而报告缺席（或反之）。

**Acceptance Criteria:**
- [x] **When** `_is_test_like_gate` 判定 `skill-tests`, **Then** 返回 True（对齐 baseline 子串规则：`"test" in lowered`）
- [x] **While** id 为 `lint`/`typecheck`/`build`/`pyunit`/`unit`/`api`/`e2e`/`integration`/`test`/`test-api`, **The system shall** 判定结果与现状逐一相同（False 的仍 False，True 的仍 True）
- [x] **When** 一条 `gate:"skill-tests"` 的带 metrics 事件经过 record-check, **Then** 进入 `testStats.runs`/`bySuite`（此前被排除）
- [x] **If** delivery_checklist 探针读到的 gate-result 与 report_store 对同一批事件做出不同 test-like 归类, **Then** 该状态不可能存在（两侧词表与规则逐字一致）

### US-002: 探针两侧注释互引补全

**As a** 后续维护者, **I want to** delivery_checklist 探针处注明 JS 镜像位置, **So that** 两侧规则变更时能同步发现。

**Acceptance Criteria:**
- [x] **When** 阅读 `delivery_checklist.py` 探针实现, **Then** 注释指明 JS 镜像位于 `lib/status-source.js` `synthesizeAttention` 的 `test-count-provenance` 探针及改一处须查另一处
- [x] **While** 该注释落盘, **The system shall** 不改变任何运行时行为（纯注释）

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 判定同复杂度，零增量。
- **Reliability**: `lint`/`typecheck` 等非测试 id 的排除语义经 UT-008 真值表锁定，零回归。
- **Security**: 无影响。
- **Observability**: 无新增日志。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 不改 `baseline.py`（对齐基准）；不改 JS 面板；不 bump schema；不新增词表字面量。
- ❌ 不在探针行为上做任何变更（② 纯注释）。
- ✅ marketplace-first 七步；两个语义单元各一个提交（① 对齐 + ② 注释，或合并为一个「test-like 一致性收尾」提交——实现时按 diff 体量定，倾向合并）。
- ✅ 触及白名单：`scripts/report_store.py`、`scripts/delivery_checklist.py`、`tests/test_report_store.py`（真值表更新）。`baseline.py`/`gate_result.py` 不动。

## 5. Data Model (数据模型摘要)

无实体变更；仅判定谓词语义对齐。不适用 5.1/5.2（无新字段、无接口赋值逻辑变化）。

## 6. Open Questions (开放问题)

- [x] ~~对齐方向~~ → report_store 采用子串规则（baseline 为声明单源；反向对齐会缩减既有行为，属回归）。
- 无其他阻塞项。
