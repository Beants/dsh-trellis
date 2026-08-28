# 集成测试方案 (Integration Test Plan) — 测试 metrics 来源标注 + addedCases 防误读

> Generated from: `prd.md`（US-001/US-002 端到端链路 + marketplace-first 双仓纪律）
> Date: 2026-08-28
> Scope: 真实 CLI 子进程 + 真实双仓文件布局；无浏览器、无 DB、无 HTTP 服务

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 账本→投影端到端 | append（两条 metrics 路径）→ jsonl 落盘 → record-check → report.json 字段齐全 | IT-001 |
| S-I2 | marketplace-first 双仓同步回归 | marketplace 侧实现 → pyunit 同构绿 → cp 回本地 → 本地双侧回归 → 对账无新增 drift | IT-002, IT-003 |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| CLI | `python3 <MP>/workflows/ai-native-harness-dev/scripts/gate_result.py append --task <t> ...` | 无（本地脚本） | 入站 | 事件写入 `<task>/gate-result.jsonl` |
| CLI | `python3 <MP>/workflows/ai-native-harness-dev/scripts/report_store.py record-check <t>` | 无（本地脚本） | 入站 | 重建 `<task>/report.json` |
| CLI | `python3 -m unittest discover -s tests`（cwd = `<MP>/workflows/ai-native-harness-dev` 与本地 `.trellis/workflows/ai-native-harness-dev` 各一次） | 无 | 入站 | 双仓 pyunit 同构 |

**数据表 / Tables**

| 表名 | 读/写 | 断言用途 |
|------|-------|---------|
| 无数据库；落盘断言对象为 `gate-result.jsonl` / `baseline/{before,after}.json` / `report.json` | 写→读 | JSON 字段断言（步骤内给出确切 JSON path） |

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local |
| `MP`（marketplace 源仓库） | `/Users/xu/Documents/Projects/ai-native-trellis/marketplace` |
| `LT`（本地安装产物） | 本仓库 `.trellis/` |
| BASE_URL / DB / 登录账号 | 不适用（纯本地 CLI + 文件） |
| 测试数据 | 全部自造（`mktemp -d` 临时任务目录，用例内给出确切写入内容；结束 `rm -rf` 清理） |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-US001-1/2/5 端到端：append→jsonl→report.json 全链路字段 | IT-001 | COMPOSITE | API-Script |
| AC-US002-1 端到端：baseline 快照→caseTotals 出现在 report.json | IT-001 | COMPOSITE | API-Script |
| NFR/约束：marketplace pyunit 与本地 pyunit 同构（同 ran 数、0 failed） | IT-002 | COMPOSITE | API-Script |
| 约束 §4：触及文件两侧一致、npm 插件域零改动、对账无新增 drift | IT-003 | COMPOSITE | API-Script |

## Test Cases

### IT-001: append→jsonl→record-check→report.json 端到端

- **Scenario**: S-I1
- **Source**: prd.md §2 US-001 AC-1/2/5 + US-002 AC-1
- **Type**: COMPOSITE
- **自动化方式**: API-Script（bash + python3 -c 断言，逐字可粘贴）
- **环境**: local
- **涉及接口**: `gate_result.py append` / `report_store.py record-check`（见上表）
- **前置数据**: 全部自造，步骤 1-3 给出字面内容
- **测试步骤 (Steps)**:
  1. `T=$(mktemp -d) && mkdir -p "$T/.trellis/tasks/08-28-e2e-demo" && cd "$T" && echo "xu" > .trellis/.developer && printf '{"title":"demo","status":"in_progress","startedAt":"2026-08-28T09:00:00+08:00"}' > .trellis/tasks/08-28-e2e-demo/task.json`
  2. 写 before 快照：`mkdir -p .trellis/tasks/08-28-e2e-demo/baseline && printf '{"schema":1,"task":"08-28-e2e-demo","ts":"2026-08-28T01:00:00Z","commands":{"unit":{"command":"pytest","exit_code":0,"failures":[],"duration_ms":1,"metrics":{"total":176,"passed":176,"failed":0,"skipped":0}}}}' > .trellis/tasks/08-28-e2e-demo/baseline/before.json`
  3. 写 after 快照：同路径 `after.json`，`metrics.total` 改为 `178`
  4. 写 runner 输出：`printf '3 failed, 20 passed, 2 skipped in 0.5s' > /tmp/runner-out.txt`
  5. `python3 <MP>/workflows/ai-native-harness-dev/scripts/gate_result.py append --task 08-28-e2e-demo --phase check --gate unit --status pass --command "pytest -q" --duration-ms 1200 --hard --summary "regression" --parse-output /tmp/runner-out.txt`，断言: exit 0、stdout 含 `appended →`
  6. `python3 <MP>/workflows/ai-native-harness-dev/scripts/gate_result.py append --task 08-28-e2e-demo --phase check --gate api --status pass --command "pytest api" --duration-ms 300 --hard --summary "api" --metrics '{"total": 14, "passed": 12, "failed": 2, "skipped": 0}'`，断言: exit 0
  7. `python3 <MP>/workflows/ai-native-harness-dev/scripts/report_store.py start 08-28-e2e-demo`，断言: exit 0（规范生命周期：start 填充 schemaVersion 等基础字段；2026-08-28 修正——初版程序漏了本步导致 schemaVersion 断言失败，record-check 按契约只重建 testStats/lifecycle）
  8. `python3 <MP>/workflows/ai-native-harness-dev/scripts/report_store.py record-check 08-28-e2e-demo`，断言: exit 0
  9. 断言: `python3 -c` 读 `report.json`，JSON path 断言全部成立：
     - `$.testStats.runs[0].metrics_source == "parsed"` 且 `$.testStats.runs[0].total == 25`
     - `$.testStats.runs[1].metrics_source == "inline"`
     - `$.testStats.addedCases.unit == 2`
     - `$.testStats.caseTotals.unit == {"before": 176, "after": 178}`
     - `$.schemaVersion == 1`
  9. 断言: jsonl 首行 `"metrics_source" == "parsed"`、次行 `== "inline"`（账本层与投影层一致）
- **数据还原 (Restore)**: `rm -rf "$T" /tmp/runner-out.txt`（自造临时目录，无需恢复共享状态）
- **Expected Result**: 步骤 5-9 断言全部成立
- **Pass Criteria**: 全部断言为真

### IT-002: 双仓 pyunit 同构 + 本地全量回归

- **Scenario**: S-I2
- **Source**: prd.md §4 约束（marketplace-first 七步 §3 第 3/5 步）
- **Type**: COMPOSITE
- **自动化方式**: API-Script（bash 逐字可粘贴）
- **环境**: local
- **测试步骤 (Steps)**:
  1. `cd <MP>/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests 2>&1 | tail -3`，断言: 输出 `OK`（0 failed），记录 `Ran N tests` 的 N
  2. `cd <本仓库>/.trellis/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests 2>&1 | tail -3`，断言: 输出 `OK` 且 `Ran N tests` 与步骤 1 的 N **相同**（同构）
  3. `cd <本仓库> && npm test`，断言: exit 0（npm 插件域零改动下的回归水位，219 用例基线不回退）
- **数据还原 (Restore)**: 无需清理（只读运行测试）
- **Expected Result**: 三步断言成立
- **Pass Criteria**: 双仓 ran 数相同且均 0 failed；npm test exit 0

### IT-003: 对账验收——触及文件一致且 drift 无新增

- **Scenario**: S-I2
- **Source**: prd.md §4 约束（sync 指南 §8 验收清单）
- **Type**: COMPOSITE
- **自动化方式**: API-Script（bash 逐字可粘贴）
- **环境**: local
- **前置数据**: 无（对仓只读）
- **测试步骤 (Steps)**:
  1. `MP=/Users/xu/Documents/Projects/ai-native-trellis/marketplace; LT=<本仓库>/.trellis`
  2. `diff $MP/workflows/ai-native-harness-dev/scripts/gate_result.py $LT/workflows/ai-native-harness-dev/scripts/gate_result.py`，断言: 输出为空
  3. `diff $MP/workflows/ai-native-harness-dev/scripts/report_store.py $LT/workflows/ai-native-harness-dev/scripts/report_store.py`，断言: 输出为空
  4. `diff $MP/specs/ai-native-harness-dev/guides/baseline-and-gate-result-protocol.md $LT/spec/guides/baseline-and-gate-result-protocol.md`，断言: 输出为空
  5. 复跑 §2 全量对账，与开工前登记的既有 drift 基线（plan-review 组、`gate_ac_checklist.py`、`delivery_checklist.py`/`readiness_check.py`/`task_resolver.py`、本地 workflow.md 落后、guides/index.md）逐项比对，断言: 差异集合 == 既有基线，无本任务新增条目
  6. `git -C <本仓库> status --short -- lib src-client test .trellis/spec/dsh-plugin`，断言: 输出为空（npm 插件域零改动）
- **数据还原 (Restore)**: 无需清理（只读断言）
- **Expected Result**: 步骤 2-6 断言全部成立
- **Pass Criteria**: 触及文件两侧一致；drift 集合无新增；插件域零改动

## Negative Cases

### IT-004: 损坏输入沿既有降级路径，不产生半新键

- **Scenario**: S-I1
- **Source**: prd.md §2 US-001 AC-4 + US-002 AC-3
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. 复用 IT-001 步骤 1 的 tmp 布局，另写 `baseline/after.json` 为损坏 JSON（如 `'{oops'`），before.json 合法
  2. `gate_result.py append ... --parse-output /nonexistent.txt`，断言: exit 2（EnumValidationError 路径，现状行为）
  3. 手工补一条合法旧式事件行（无 metrics_source）到 jsonl 后跑 `report_store.py record-check 08-28-e2e-demo`，断言: exit 0 且 `$.testStats` 无 `addedCases`、无 `caseTotals`（after 损坏 → 两键整体不出现），runs 无 `metrics_source`
- **数据还原 (Restore)**: `rm -rf "$T"`
- **Expected Result**: 全部断言成立（降级不炸、无半新键）
- **Pass Criteria**: 全部断言为真
