# 单元测试方案 (Unit Test Plan) — 任务选择器归档按需加载

> Generated from: prd.md (US-001/002/003), design.md §3.1/§3.2, 既有 test/unit/archive-list.test.mjs（重写基线）
> Date: 2026-08-26
> Scope: 纯逻辑 + tmpdir 真实文件系统 fixture（本仓库既有单测形态，无 HTTP 层、无容器、无 DB）

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | 归档分页语义 | limit/offset 窗口切片、跨月重组、total 全量计数 | UT-001, UT-002, UT-003, UT-004 |
| S-U2 | 排序与容错保持 | dirname 排序键、坏目录跳过、空态形状 | UT-005, UT-006 |
| S-U3 | archiveTotal 廉价计数 | readdir 目录计数语义（不读 task.json） | UT-007 |
| S-U4 | parseArchiveQuery 校验钳制 | cwd 400、limit/offset 默认与钳制 | UT-008, UT-009, UT-010 |

## 涉及范围 (Affected Surface)

- **被测函数**: `listArchivedTasks(cwd, {limit, offset})`（重构后）— 分页 + total；
  `countArchiveTotal(cwd)`（新增）— 轮询门控计数；`parseArchiveQuery(searchParams)`（新增）— 入参校验
- **Mock 依赖**: 无（真实 tmpdir fixture，沿用既有 `mkdtempSync` 形态）
- **不涉及**: HTTP 层（handler 在集成层）、浏览器组件、`resolveActiveTask`（未变更；其归档解析既有用例原样保留在重写文件中）

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| US-001-AC3（首页月分组渲染契约：排序） | UT-001, UT-005 |
| US-002-AC1（offset 翻页不重不漏） | UT-002 |
| US-002-AC2（加载尽 total 语义） | UT-003, UT-004 |
| US-001-AC5（空/损坏归档形态） | UT-006 |
| US-003-AC2（archiveTotal 目录计数） | UT-007 |
| US-003-AC3（无 archive 目录 → 0） | UT-006, UT-007 |
| US-003-AC1 / US-002（/api/archive 字段语义前置） | UT-008, UT-009 |
| design §3.2（cwd 校验 400） | UT-010 |

## Test Cases

### UT-001: 默认 limit=10 跨月窗口并按月重组

- **Scenario**: S-U1
- **Source**: prd.md US-001-AC3 / design §3.1
- **Type**: UNIT
- **自动化方式**: node:test（项目声明）
- **被测方法**: `listArchivedTasks`
- **测试类建议**: `test/unit/archive-list.test.mjs`
- **Precondition**: tmpdir fixture：`.trellis/tasks/archive/2026-08/` 下 7 个任务目录（`08-31-t1`…`08-01-t7`，各含合法 task.json）；`2026-07/` 下 5 个（`07-30-t8`…`07-02-t12`）
- **测试步骤 (Steps)**:
  1. 构造 fixture 如上（task.json 形如 `{"id":"t1","status":"completed"}`）
  2. 调用 `listArchivedTasks(cwd)`（不传分页参数）
  3. 断言: `result.total === 12`
  4. 断言: `result.groups` 形如 `[{month:"2026-08",tasks:[…7]},{month:"2026-07",tasks:[…3]}]`（7+3=10）
  5. 断言: `groups[0].tasks` 顺序 `t1…t7`（dirname desc）、`groups[1].tasks` 为 `t8,t9,t10`
- **Expected Result**: 默认页 = 展平序前 10 条重组后的两个月分组
- **Pass Criteria**: 步骤 3-5 全部成立

### UT-002: offset 翻页与首页无重叠、无间隙

- **Scenario**: S-U1
- **Source**: prd.md US-002-AC1
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `listArchivedTasks`
- **Precondition**: 同 UT-001 fixture（total 12）
- **测试步骤 (Steps)**:
  1. 调用 `listArchivedTasks(cwd, {limit:10, offset:10})`
  2. 断言: 第二页展平 id = `["t11","t12"]`（groups 内 `2026-07` 2 条）
  3. 断言: 首页 ∪ 第二页 = 全部 12 个 id，交集为空
- **Expected Result**: 窗口 [10,12) 精确补齐首页剩余
- **Pass Criteria**: 两页并集无重复无遗漏

### UT-003: total 与页窗口无关

- **Scenario**: S-U1
- **Source**: prd.md US-002-AC2（「已加载全部 M 条」的数据前提）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `listArchivedTasks`
- **Precondition**: 同 UT-001 fixture
- **测试步骤 (Steps)**:
  1. 分别以 `{limit:10, offset:0}`、`{limit:10, offset:10}`、`{limit:2, offset:0}` 调用
  2. 断言: 三次调用 `total` 均为 `12`
- **Expected Result**: total 恒为合法条目总数
- **Pass Criteria**: 三次 total 相等且 = 12

### UT-004: offset ≥ total → 空窗口

- **Scenario**: S-U1
- **Source**: prd.md US-002-AC2 / design §3.1 第 4 步
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `listArchivedTasks`
- **Precondition**: 同 UT-001 fixture
- **测试步骤 (Steps)**:
  1. 调用 `listArchivedTasks(cwd, {limit:10, offset:12})`
  2. 断言: `groups` 为 `[]` 且 `total === 12`
  3. 调用 `listArchivedTasks(cwd, {limit:10, offset:100})`
  4. 断言: 同上
- **Expected Result**: 越界窗口返回空分组、total 照常
- **Pass Criteria**: 两次调用均成立

### UT-005: 月内排序键是目录名而非 meta.id

- **Scenario**: S-U2
- **Source**: prd.md §4 排序契约冻结（旧事故防回归：id 无日期前缀倒序）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `listArchivedTasks`
- **Precondition**: tmpdir：`2026-08/` 下 3 目录 `08-01-alpha`(id `"zebra"`)、`08-02-beta`(id `"alpha"`)、`08-03-gamma`(id `"mid"`)
- **测试步骤 (Steps)**:
  1. 调用 `listArchivedTasks(cwd, {limit:10, offset:0})`
  2. 断言: `groups[0].tasks` id 顺序 `["mid","alpha","zebra"]`（按 dirname `08-03/08-02/08-01` desc，而非 id 字典序）
- **Expected Result**: dirname 是唯一排序事实源
- **Pass Criteria**: 顺序断言成立

### UT-006: 容错与空态

- **Scenario**: S-U2
- **Source**: prd.md US-001-AC5 / US-003-AC3
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `listArchivedTasks`
- **Precondition**: tmpdir 变体 a）`2026-08/` 含 1 合法 + 1 坏 JSON + 1 无 task.json 目录；`2026-07/` 仅 1 坏目录；b）无 `archive/` 目录
- **测试步骤 (Steps)**:
  1. 变体 a 调用 `listArchivedTasks(cwd, {limit:10, offset:0})`
  2. 断言: `total === 1`；`groups` 仅 `2026-08` 一组 1 条（坏目录不计、空月不产组）
  3. 变体 b 调用
  4. 断言: `{total: 0, groups: []}`
- **Expected Result**: 损坏静默跳过；无目录安全降级
- **Pass Criteria**: 两组断言成立

### UT-007: countArchiveTotal 目录计数语义

- **Scenario**: S-U3
- **Source**: prd.md US-003-AC2/AC3、§5.1（门控语义：不读 task.json）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `countArchiveTotal`
- **Precondition**: tmpdir：`2026-08/`（1 合法 + 1 坏 JSON 目录）、`2026-07/`（2 目录，task.json 均缺）、`backup/`（非月形状，含 5 目录）；另备无 `archive/` 的 tmpdir
- **测试步骤 (Steps)**:
  1. 调用 `countArchiveTotal(cwd)`
  2. 断言: 结果 `=== 4`（1+1+2；`backup/` 整体忽略）
  3. 对无 archive 目录的 tmpdir 调用
  4. 断言: `=== 0`
- **Expected Result**: 计数 = 合法月目录下子目录数之和，与 task.json 有效性无关
- **Pass Criteria**: 两断言成立（坏目录计入 → 与 UT-006 的 total=1 差异即门控/验证两语义的对照）

### UT-008: parseArchiveQuery 合法输入与默认值

- **Scenario**: S-U4
- **Source**: prd.md §5.2（limit/offset 赋值逻辑）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `parseArchiveQuery`
- **Precondition**: `new URLSearchParams("cwd=/tmp/x&limit=25&offset=30")`
- **测试步骤 (Steps)**:
  1. 调用 `parseArchiveQuery(sp)`
  2. 断言: `{cwd:"/tmp/x", limit:25, offset:30}`
  3. 以 `new URLSearchParams("cwd=/tmp/x")` 调用
  4. 断言: `{cwd:"/tmp/x", limit:10, offset:0}`
- **Expected Result**: 显式参数透传，缺失取默认 10/0
- **Pass Criteria**: 两组断言成立

### UT-009: parseArchiveQuery 数值钳制

- **Scenario**: S-U4
- **Source**: prd.md §4（limit∈[1,100]、offset∈[0,5000]、非数字取默认）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `parseArchiveQuery`
- **Precondition**: cwd 恒为 `/tmp/x`，仅变 limit/offset
- **测试步骤 (Steps)**:
  1. `limit=0` → 断言 limit=1（数值下界钳制）
  2. `limit=500` → 断言 limit=100
  3. `limit=abc` → 断言 limit=10（非数字取默认）
  4. `offset=-5` → 断言 offset=0
  5. `offset=6000` → 断言 offset=5000
  6. `offset=2.9` → 断言 offset=2（整数化截断）
- **Expected Result**: 数值钳边界、非数字回默认，均不抛错
- **Pass Criteria**: 6 组断言全部成立

### UT-010: parseArchiveQuery cwd 校验 400

- **Scenario**: S-U4
- **Source**: prd.md §5.2（cwd 赋值逻辑：同 parseStatusQuery 文案）
- **Type**: UNIT
- **自动化方式**: node:test
- **被测方法**: `parseArchiveQuery`
- **Precondition**: `new URLSearchParams("cwd=relative/path")` 与 `new URLSearchParams("")`
- **测试步骤 (Steps)**:
  1. 相对路径调用：`assert.throws(() => parseArchiveQuery(sp), StatusQueryError)`
  2. 断言: 抛出对象 `statusCode === 400` 且 `message === "cwd must be an absolute path"`
  3. 空 params 调用：断言同样抛 400
- **Expected Result**: 与 /api/status 完全同构的 cwd 守卫
- **Pass Criteria**: 两形态均精确抛 400 与文案
