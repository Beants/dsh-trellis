# 单元测试方案 (Unit Test Plan) — readiness 事件与锚点保真

> Generated from: prd.md §AC-1..AC-5, design.md §Contract
> Date: 2026-08-27
> Scope: 纯逻辑单测——stepAnchorHit 布尔判定、readiness 判定矩阵；无容器/DB/HTTP

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | gateId 锚点维度 | gate 事件按 id 精确命中、latest-wins、gateStatus 过滤 | UT-001, UT-002, UT-003 |
| S-U2 | jsonlRealEntries 探针 | 种子行不算、真实条目算、缺文件不算 | UT-004 |
| S-U3 | map 行点亮 | 1.5/1.3/2.1a/1.2 四行新锚点在 deriveSteps 端到端生效 | UT-005, UT-006 |
| S-U4 | readiness 判定矩阵 | readiness_check 九项重算的 pass/fail 分派 | UT-007, UT-008 |
| S-U5 | activate 前置 | prd_confirmed 缺失时拒绝且无副作用 | UT-009 |
| S-U6 | 回归锚 | 词汇表扩展不破坏既有锚点语义 | UT-010 |

## 涉及范围 (Affected Surface)

- **被测函数**: `stepAnchorHit` / `deriveSteps`（`lib/status-source.js`）；`readiness_check.check_readiness` / `evidence_activate.activate`（marketplace scripts，unittest）
- **Mock 依赖**: 文件系统用 tmp 目录构造（node: `node:test` + fs；python: `tempfile`）——不 mock，探针语义即 IO 判定
- **不涉及**: 容器 / 真实 DB / HTTP / 面板渲染

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-1 gateId/gateStatus | UT-001, UT-002, UT-003 |
| AC-2 jsonlRealEntries | UT-004 |
| AC-3 1.5 点亮 | UT-005 |
| AC-4 1.3/2.1a/1.2 | UT-006 |
| AC-5 payload 不回缩 | UT-010（+ 既有 279 用例全量回归） |
| AC-6 readiness 矩阵 | UT-007, UT-008 |
| AC-7 activate 前置 | UT-009 |

## Test Cases

### UT-001: gateId 精确命中

- **Scenario**: S-U1
- **Source**: prd.md AC-1
- **Type**: UNIT
- **自动化方式**: node:test（`test/unit/status-source.test.mjs`）
- **被测方法**: `stepAnchorHit`（经 `deriveSteps` 公开面驱动）
- **Precondition**: gateEvents = `[{gate:"readiness", status:"pass", phase:"plan"}]`，mapSpec evidence `{gatePhase:"plan", gateId:"readiness", gateStatus:"pass"}`
- **测试步骤 (Steps)**:
  1. 构造 gateEvents 数组（上述字面值）
  2. 以 map 行 1.5 调 `deriveSteps`
  3. 断言: id="1.5" 的行 `state === "done"`
- **Expected Result**: 1.5 done
- **Pass Criteria**: 断言为真

### UT-002: gateId 不命中（其它 gate 同 phase）

- **Scenario**: S-U1；**Source**: AC-1；**Type**: UNIT
- **Steps**:
  1. gateEvents = `[{gate:"baseline", status:"pass", phase:"plan"}]`
  2. 同上调用
  3. 断言: 1.5 行 `state !== "done"`（gatePhase 相同但 gateId 不同不得点亮——gatePhase 过宽缺陷的回归锚）
- **Pass Criteria**: 断言为真

### UT-003: latest-wins + gateStatus 过滤

- **Scenario**: S-U1；**Source**: AC-1；**Type**: UNIT
- **Steps**:
  1. gateEvents = `[{gate:"readiness",status:"pass",phase:"plan"},{gate:"readiness",status:"fail",phase:"plan"}]`（顺序数组）
  2. 同上调用
  3. 断言: 1.5 行 `state !== "done"`（最新 fail 洗掉旧 pass）
  4. 交换两事件顺序，断言 1.5 `state === "done"`
- **Pass Criteria**: 两条断言均真

### UT-004: jsonlRealEntries 三态

- **Scenario**: S-U2；**Source**: AC-2；**Type**: UNIT
- **Steps**:
  1. tmp 任务目录写 `implement.jsonl` 内容 `{"_example": {...}}\n`
  2. map 行 1.3（jsonlRealEntries）→ 断言 `state !== "done"`
  3. 追加一行 `{"file":"a.md","reason":"r"}`
  4. 断言 `state === "done"`
  5. 删文件 → 断言 `state !== "done"`
- **Pass Criteria**: 三态断言均真

### UT-005: 1.5 端到端点亮（含「？」消失）

- **Scenario**: S-U3；**Source**: AC-3；**Type**: UNIT
- **Steps**:
  1. 构造含 readiness pass 事件的输入，跑 `buildPhases`
  2. 断言 plan 段 1.5 行 `state === "done"` 且不再是 `untracked`
  3. 无该事件的对照组 → 断言 `state === "pending"`
- **Pass Criteria**: 两组断言均真

### UT-006: 1.3 种子退回 / 2.1a skipped 兜底 / 1.2 research

- **Scenario**: S-U3；**Source**: AC-4；**Type**: UNIT
- **Steps**:
  1. 仅种子 implement.jsonl → 1.3 `state !== "done"`
  2. gateEvents 含 `{gate:"baseline",status:"skipped",phase:"plan"}`、无 before.json → execute 段 2.1a `state === "done"`
  3. taskDir 下建 `research/` 目录 → 1.2 `state === "done"` 且 `optional === true`
- **Pass Criteria**: 三条断言均真

### UT-007: readiness 全绿路径（python unittest）

- **Scenario**: S-U4；**Source**: AC-6；**Type**: UNIT
- **Steps**:
  1. tmp 任务目录：prd.md + meta.prd_confirmed + 合法 evidence-plan.json + status=in_progress + before.json + implement/check.jsonl 真实条目
  2. 调 `readiness_check.check_readiness`
  3. 断言: 返回 pass；gate-result.jsonl 追加行 `gate=="readiness" && status=="pass"`
- **Pass Criteria**: 断言为真

### UT-008: readiness 缺项路径

- **Scenario**: S-U4；**Source**: AC-6；**Type**: UNIT
- **Steps**:
  1. 逐项摘除：prd_confirmed → fail；种子 jsonl → fail；复杂任务（有 design.md）缺 implement.md → fail
  2. 断言: 各自 fail 且 summary 含缺失项名；仅缺 research/ → pass（warn 级）
- **Pass Criteria**: 分派正确

### UT-009: activate 前置拒绝（python unittest）

- **Scenario**: S-U5；**Source**: AC-7；**Type**: UNIT
- **Steps**:
  1. tmp 任务 status=planning、无 meta.prd_confirmed
  2. 调 `activate(...)`
  3. 断言: 返回 2；task.json status 仍 planning；无 before.json；无 gate 事件
  4. 置 meta.prd_confirmed 后复跑（stub task.py start）→ 断言走到委托
- **Pass Criteria**: 拒绝与放行两路径均真

### UT-010: 词汇表回归锚

- **Scenario**: S-U6；**Source**: AC-5；**Type**: UNIT
- **Steps**:
  1. 跑既有 `test/unit/status-source.test.mjs` 全量（279 基线）
  2. 断言: 全部通过；`deriveSteps` 输出行字段集 = `{id,label,state,optional,reason}`
- **Pass Criteria**: 零回归

## Step Quality Gate 自审

场景表 ✓ / 涉及范围 ✓ / 步骤字面（构造输入为确切 JSON 字面值）✓ / 用例映射场景 ✓ / 无 Integration 依赖 ✓ / 自动化标签（node:test / unittest）✓ / 无 SQL-UI 项（N/A）✓
