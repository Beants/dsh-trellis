# 集成测试方案 (Integration Test Plan) — pyunit 纳入 test-like 判定

> Generated from: `prd.md`（US-001/US-002 端到端 + 双仓纪律）
> Date: 2026-08-28
> Scope: 真实 CLI 子进程 + 真实 unittest 运行 + 双仓布局

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | pyunit 端到端计数 | 真跑 unittest → snapshot before/after → diff → 事件 → record-check → testStats/addedCases/caseTotals 全链 | IT-001 |
| S-I2 | 双仓同步回归 | 双仓 pyunit 同构 + npm 回归 + 对账无新增 | IT-002 |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| CLI | `python3 <MP>/.../scripts/{baseline,gate_result,report_store}.py ...` | 无 | 入站 | 全链被测 |
| CLI | `python3 -m unittest discover -s tests`（MP 与本地各一次） | 无 | 入站 | 双仓同构 |

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local |
| `MP` / `LT` | 同前两个任务的定义 |
| 测试数据 | 全部自造（mktemp -d 临时项目；真 unittest 测试目录；结束 rm -rf） |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-US001-1/2/3 端到端全链 | IT-001 | COMPOSITE | API-Script |
| AC-US002-1 端到端（无 plan 直录 pyunit） | IT-001 | COMPOSITE | API-Script |
| 约束：双仓同构 + npm 回归 + 对账 | IT-002 | COMPOSITE | API-Script |

## Test Cases

### IT-001: pyunit 全链端到端

- **Scenario**: S-I1
- **Source**: prd.md §2 US-001 AC-1/2/3 + US-002 AC-1
- **Type**: COMPOSITE
- **自动化方式**: API-Script（bash 逐字可粘贴）
- **环境**: local
- **测试步骤 (Steps)**:
  1. `T=$(mktemp -d)`；建 `.trellis/tasks/demo/`、`.developer`、task.json（同前任务布局）；`mkdir -p tests && printf 'import unittest\nclass T(unittest.TestCase):\n    def test_ok(self):\n        pass\n' > tests/test_t.py`
  2. 写 plan：`{"schema":1,"mode":"required","commands":[{"id":"pyunit","command":"python3 -m unittest discover -s tests"}]}`
  3. `baseline.py snapshot --task demo --phase before --plan <plan>`，断言: `before.json` 的 `pyunit.metrics.total == 1`
  4. after 快照后追加 `--gate pyunit --status pass --parse-output <最终 unittest 输出>`（无 plan 的直录亦验证 enum；2026-08-28 修正：bySuite 取自事件 metrics，append 须在 after 之后用最终输出，否则计数错位）
  5. 再写 after 用 plan（新增第二个测试后重跑）或直接改快照 metrics total=2 后 `snapshot --phase after`，断言: `after.json` pyunit metrics total==2
  6. `baseline.py diff`，断言: `new_failures=0 blocking=false` exit 0
  7. `report_store.py start demo && report_store.py record-check demo`
  8. 断言: `report.json` `testStats.bySuite == {"pyunit": 2}`、`addedCases == {"pyunit": 1}`、`caseTotals == {"pyunit": {"before": 1, "after": 2}}`、runs 全 `metrics_source=="parsed"`
- **数据还原 (Restore)**: `rm -rf "$T"`
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真

### IT-002: 双仓同构 + 本地回归 + 对账

- **Scenario**: S-I2
- **Source**: prd.md §4（七步 §3 第 3/5/7 步）
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. MP 侧 `python3 -m unittest discover -s tests`，断言: OK 并记录 Ran 数
  2. 本地同命令，断言: OK 且 Ran 数相同
  3. `npm test`，断言: `# fail 0`
  4. 触及文件 `cmp` 全 IDENTICAL；全量对账无新增 drift（合法残留同前：contracts/manifest.json/workflow.md 路径映射 + local-only 指南 + index.md 本地行差）
- **数据还原 (Restore)**: 无需清理
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真
