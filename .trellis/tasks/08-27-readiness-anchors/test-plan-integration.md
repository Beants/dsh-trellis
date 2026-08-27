# 集成测试方案 (Integration Test Plan) — readiness 事件与锚点保真

> Generated from: prd.md §AC-8/AC-9, implement.md Step 6
> Date: 2026-08-27
> Scope: 真实文件系统上的跨组件链路——激活流程→事件落账→面板推导；双仓套件真实执行

说明：本仓库无运行时服务/DB/浏览器面；「集成」在此项目语义 = 真实 fs + 真实双仓测试套件 + 正本↔装副本一致性，契约中 API/E2E/DB 表按 N/A 裁剪，不虚构。

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 激活→readiness 事件→面板点亮 端到端 | confirm → activate → gate-result 落事件 → deriveSteps 1.5 done | IT-001 |
| S-I2 | 拒绝路径端到端 | 未 confirm → activate exit 2 → 面板 1.5 仍 pending | IT-002 |
| S-I3 | 双仓套件全绿 | npm test + marketplace unittest 真实执行 | IT-003 |
| S-I4 | 正本↔装副本一致性 | diff 逐字节 + git status 干净 | IT-004 |
| S-I5 | 本任务自身冒烟 | 对 08-27-readiness-anchors 跑 readiness_check 两阶段 | IT-005 |

## 涉及范围 (Affected Surface)

**文件面（本项目无页面/接口/表，按实际替换）**

| 对象 | 路径 | 用途 |
|------|------|------|
| 事件文件 | `<task>/gate-result.jsonl` | 断言 append-only 新行 |
| 推导入口 | `lib/status-source.js` `deriveSteps`/`buildPhases` | 断言 1.5/1.3/2.1a 状态 |
| 激活入口 | marketplace `scripts/evidence_activate.py` | 真实调 CLI |
| 双仓套件 | `npm test`；marketplace `python3 -m unittest discover -s tests` | 真实执行 |
| 同步对 | marketplace 正本 4 文件 ↔ `.trellis/workflows/ai-native-harness-dev/` | diff |

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local（本机） |
| 工具链 | node ≥18.17（node:test）、python3（unittest） |
| marketplace 路径 | `../ai-native-trellis/marketplace`（相对本仓根） |
| 凭证 | 无需 |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-6/AC-3 链路 | IT-001, IT-002 | FS-COMPOSITE | 脚本（node:test fs 真实目录） |
| AC-9 双仓绿 | IT-003 | 套件执行 | 命令行 |
| AC-8 同步 | IT-004 | FS | diff + git status |
| 冒烟 | IT-005 | FS | CLI |

## Test Cases

### IT-001: 激活链路端到端（happy path）

- **Scenario**: S-I1；**Source**: AC-6+AC-3；**Type**: COMPOSITE；**自动化方式**: node:test（`test/unit/status-source-fs.test.mjs` 扩展，真实 tmp 目录）+ python unittest
- **环境**: local
- **测试步骤 (Steps)**:
  1. tmp 目录建任务：task.json（status=planning, meta.prd_confirmed=ISO 时间戳）+ prd.md + 合法 evidence-plan.json（commands: `[{"id":"unit","command":"npm test"}]`）
  2. 执行 `python3 ../ai-native-trellis/marketplace/workflows/ai-native-harness-dev/scripts/evidence_activate.py --task <tmp>`（task_script 用 stub：只写 status=in_progress）
  3. 断言: exit 0；`baseline/before.json` 存在；status=in_progress
  4. 执行 `readiness_check.py --task <tmp>`
  5. 断言: exit 0；`gate-result.jsonl` 末行 `gate=="readiness" && status=="pass"`
  6. node 侧读该 gate-result.jsonl → `deriveSteps`（plan 段，status 已 in_progress 前的快照语义按现状口径）
  7. 断言: 1.5 行 `state==="done"`
- **数据还原 (Restore)**: 无需清理（tmp 目录，用例自建自弃）
- **Expected Result**: 事件落账且面板推导点亮
- **Pass Criteria**: 全部断言为真

### IT-002: 拒绝路径端到端

- **Scenario**: S-I2；**Source**: AC-7；**Type**: COMPOSITE；**自动化方式**: python unittest（CLI 级）
- **Steps**:
  1. 同 IT-001 步 1 但 meta 无 prd_confirmed
  2. 执行 evidence_activate CLI
  3. 断言: exit 2；stderr 含 `gate_prd_confirm`；status 仍 planning；无 before.json；gate-result.jsonl 不存在或无 readiness 行
- **数据还原**: 无需清理（tmp）
- **Pass Criteria**: 全部断言为真（拒绝且零副作用）

### IT-003: 双仓套件真实执行

- **Scenario**: S-I3；**Source**: AC-9；**Type**: 套件；**自动化方式**: 命令行
- **Steps**:
  1. 本仓根执行 `npm test`
  2. 断言: `# fail 0`，用例数 ≥ 279+新增
  3. 执行 `cd ../ai-native-trellis/marketplace/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests`
  4. 断言: 输出 `OK`，用例数 ≥ 168+新增
- **Expected Result**: 双仓全绿
- **Pass Criteria**: 断言为真

### IT-004: 正本↔装副本一致性

- **Scenario**: S-I4；**Source**: AC-8；**Type**: FS；**自动化方式**: diff
- **Steps**:
  1. 对 4 个文件逐一 `diff <marketplace 正本> <.trellis/workflows 装副本>`
  2. 断言: 四个 diff 均为空
  3. 本仓 `git status --short` 过滤 `.trellis/workflows`
  4. 断言: 无输出（gitignored 生效）
- **Expected Result**: 逐字节一致且不进版本控制
- **Pass Criteria**: 断言为真

### IT-005: 本任务冒烟（两阶段）

- **Scenario**: S-I5；**Source**: AC-6；**Type**: FS；**自动化方式**: Manual（一次性的本任务活体验证，无 fixture 复用价值）
- **Steps**:
  1. 激活前对本任务目录跑 `readiness_check.py --task .trellis/tasks/08-27-readiness-anchors`
  2. 断言: exit 1（jsonl 已 curate、prd_confirmed 未落时按实际缺失项）
  3. 走完 1.4（confirm + activate）后复跑
  4. 断言: exit 0 且事件 pass
- **数据还原**: 产生的 readiness 事件保留（append-only 语义即设计）
- **Pass Criteria**: 阶段性断言为真

## Negative Cases

### IT-006: 旧事件不可洗白（append-only 语义）

- **Type**: COMPOSITE
- **Steps**:
  1. gate-result.jsonl 预置 `readiness fail`，再追加 `readiness pass`
  2. deriveSteps 断言 1.5 done（latest-wins）；反向序列断言非 done
- **Pass Criteria**: latest-wins 双向成立

## Gaps / Risks

- evidence_activate 的 task.py start 委托在测试中用 stub（真实 task.py 属 trellis 核心面，不在本任务改动范围）。
- IT-001 步 6 的 plan 段推导依赖 status 快照口径，若 status 已 in_progress 则 plan 段非激活段——用 buildPhases 全段输出断言（plan 段步骤行仍计算）。
