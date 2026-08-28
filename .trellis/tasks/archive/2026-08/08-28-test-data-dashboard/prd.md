# 测试数据上板 Requirements Specification

## 1. Overview (概述)

把前两个模板域任务产出的测试数据维度（metrics 计数、metrics_source 来源、testStats.bySuite/totalCases/addedCases/caseTotals、探针结论、attribution posterior）在 trellis workflow dashboard（状态卡面板）展示，共六个展示面。数据层已就绪且前向兼容，本任务纯 **npm 插件域**（`lib/` + `src-client/`），不走 marketplace-first，实现直接落库。

**范围外**：不改任何 Python 脚本与模板域文件；不做跨任务历史趋势图；不做浏览器 E2E 自动化（面板验证走 bundle 标记 + API 测试）；不做批量看板全量读 report.json（性能面）。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 验证链 chip 计数与来源徽标

**As a** 看板读者, **I want to** 验证链节点上直接看到测试计数与证据来源, **So that** 不开 jsonl 就知道"跑了多少、数字是解析的还是自报的"。

**Acceptance Criteria:**
- [x] **When** 验证链节点的最新 gate 事件带 `metrics` 且 `metrics_source=="parsed"`, **Then** chip 摘要追加计数（如 `195/195 passed`）并渲染绿色 parsed 徽标
- [x] **When** 最新事件 `metrics_source=="inline"`, **Then** 计数照显并渲染黄色 inline 徽标
- [x] **If** 事件无 metrics（unknown）, **Then** 无计数无徽标（不显示占位 0）
- [x] **While** 旧任务事件全无 metrics, **The system shall** chip 外观与现状一致（纯增量渲染）

### US-002: 活动流计数行

**As a** 看板读者, **I want to** 活动流里的测试门禁行带计数与来源, **So that** 时间线上直接看到每轮跑了多少。

**Acceptance Criteria:**
- [x] **When** 活动流行对应的事件带 metrics, **Then** 行文本追加 `· <passed>/<total> · <source>`；无 metrics 行为与现状一致

### US-003: testStats 统计卡

**As a** 看板读者, **I want to** 面板有测试统计卡（bySuite/totalCases/addedCases/caseTotals）, **So that** 用例总量与净增一目了然。

**Acceptance Criteria:**
- [x] **When** 任务存在 report.json 且 `testStats` 非空, **Then** 面板渲染统计卡：totalCases、bySuite 分项、addedCases（旁注净差语义）、caseTotals（before/after）
- [x] **If** report.json 缺失或 testStats 为空, **Then** 不渲染该卡（不显示空壳）
- [x] **When** addedCases 为负数或 0, **Then** 卡上可见原始 before/after（caseTotals）供读者自行判读

### US-004: 当前任务卡摘要行

**As a** 看板读者, **I want to** 当前任务卡显示一行测试摘要（totalCases 与 addedCases）, **So that** 不展开详情也有量级感。

**Acceptance Criteria:**
- [x] **When** 当前任务 report.json testStats 非空, **Then** 任务卡渲染一行 `🧪 <totalCases> cases（净增 <addedCases 汇总>）`；addedCases 缺失时只显示 totalCases
- [x] **If** testStats 空, **Then** 不渲染该行

### US-005: 探针 WARN 上 attention inbox

**As a** 看板读者, **I want to** 测试计数 unknown/仅自报时 attention inbox 出 WARN, **So that** 兜底被兜了在面板可见（与 delivery checklist 同口径）。

```mermaid
graph TB
    A[evidence-plan 有 test-like 命令?] -->|否| S[静默]
    A -->|是| B[逐 id 取最新 pass 门禁事件]
    B --> C{无事件 或 无 metrics?}
    C -->|是| W[WARN: 计数 unknown]
    C -->|否| D{metrics_source?}
    D -->|inline| W2[WARN: 仅自报]
    D -->|parsed| P[该 id covered]
    W --> Z[attention inbox: warning 项 含 id 清单]
    W2 --> Z
    P --> Q[全部 covered → 无项]
```

**Acceptance Criteria:**
- [x] **When** evidence-plan 存在 test-like 命令且其最新 pass 门禁事件计数缺失或 `metrics_source=="inline"`, **Then** attention inbox 出 WARN 项（severity warning，含命令 id 清单与建议文案）
- [x] **When** 任一 test-like id 最新 pass 事件 `metrics_source=="parsed"`, **Then** 该 id 不触发；全部 covered 时无项
- [x] **If** 无 evidence-plan 或无 test-like 命令, **Then** 静默
- [x] **While** 面板运行, **The system shall** 该规则为只读派生（不改 Python checklist 的输出，两侧规则以注释互引 + 同 fixture 行为一致）

### US-006: attribution posterior 小表

**As a** 看板读者, **I want to** 详情栏看到各 gate 的归因后验（mean/conservative）, **So that** 哪个门禁证据薄弱一目了然。

**Acceptance Criteria:**
- [x] **When** 任务存在 attribution.json, **Then** 详情栏渲染 per-gate 小表（n/pass/fail/mean/conservative）
- [x] **If** attribution.json 缺失（多数旧任务）, **Then** 不渲染该节

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 状态路由新增读取 ≤2 个小 JSON（report.json/attribution.json，均 <100KB 量级）；面板无新增轮询；渲染纯同步。
- **Reliability**: 所有新数据读取容错（缺失/损坏 → 对应展示面隐藏），不得使状态路由 5xx 或面板崩溃；现有测试 284 全绿为底线。
- **Security**: 无新增外部 IO；路径仍限任务目录内既有文件。
- **Observability**: bundle 重建含新标记（IT 断言）；无新增服务端日志。

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ **不改模板域任何文件**（`.trellis/workflows/`、`.trellis/spec/guides/`、workflow.md）——与上两任务方向相反，本任务纯插件域。
- ❌ **不改 Python 脚本**（探针规则在 JS 侧只读派生，两侧注释互引）。
- ❌ **不做看板批量读**（任务卡摘要仅当前任务；列表页不逐任务读 report.json）。
- ❌ **不做 e2e 浏览器自动化**（面板验证 = 单测 + API 路由测试 + bundle 标记断言）。
- ❌ **不改数据 schema**（只读消费；v0 前向兼容）。
- ✅ 技术选型：面板既有栈（src-client/*.jsx + esbuild bundle）；路由扩展既有 status-route.js；`build:client` 重建后 IT 断言 bundle 标记（沿用 usage-telemetry IT-003 模式）。
- ✅ 触及文件白名单：`lib/status-source.js`（evaluateChain/buildActivity/synthesizeAttention 扩展）、`lib/status-route.js`（payload 增 testData）、`src-client/panel.jsx`（chip 徽标/统计卡/摘要行）、`src-client/detail-rail.jsx`（attribution 小表，若结构更合）、`test/unit/*.test.mjs`、`test/api/*.test.mjs`。
- ✅ 交付含 `npm run build:client` 重建 + bundle 标记断言。

## 5. Data Model (数据模型摘要)

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| 状态路由 payload 增段 | `testData: {testStats?, attribution?}` | 两源皆可缺；损坏 → 对应键省略 |
| evaluateChain 节点 output | 增 `counts?: {passed, total}`, `provenance?: "parsed"\|"inline"` | 结构化字段，面板渲染用 |
| attention 项 | `kind: "test-count-provenance"` | severity warning；只读派生 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|----------------|------------------|-------|
| `counts`/`provenance` | 最新 gate 事件 `metrics`/`metrics_source` | object/enum | chip 与活动流直接读数，区分证据强度 | 验证链 chip、活动流行 | 缺失不渲染 |
| `testData.testStats` | `<task>/report.json` | object | 统计卡与任务卡摘要 | 面板测试卡、任务卡行 | 缺失不渲染 |
| `testData.attribution` | `<task>/attribution.json` | object | 证据薄弱门禁定位 | 详情栏小表 | 缺失不渲染 |
| attention `test-count-provenance` | gateEvents + evidence-plan 派生 | 派生项 | 与 delivery checklist 探针同口径上板 | attention inbox | 只读，无写路径 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|------------------|-------------------|------------------|
| `testData.testStats` | status 路由 payload | 出站 | 直接映射 `report.json.testStats`（存在且为 object 才带） | 每次状态请求 | 新增读取，落点 `lib/status-route.js`（既有任务文件读取区 :224-255 同型） |
| `testData.attribution` | status 路由 payload | 出站 | 直接映射 `attribution.json`（容错同上） | 每次状态请求 | 新增读取 |
| `output.counts/provenance` | `evaluateChain` | 出站 | 条件分支：事件 metrics 存在 → counts；`metrics_source` 存在 → provenance | 每次链评估 | 现有 `lib/status-source.js:1597-1609` |

## 6. Open Questions (开放问题)

- [x] ~~探针规则 JS/Python 双实现漂移风险~~ → v1 接受：JS 只读派生 + 两侧注释互引 + 同 fixture 行为一致测试；未来若漂移再考虑单源化。
- [x] ~~看板是否批量读 report.json~~ → 不做（§4）。
- 无其他阻塞项。
