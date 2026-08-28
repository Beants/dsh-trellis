# 集成测试方案 (Integration Test Plan) — 测试计数 artifact-first

> Generated from: `prd.md`（US-001~003 端到端链路 + marketplace-first 双仓纪律）
> Date: 2026-08-28
> Scope: 真实 CLI 子进程 + 真实 node --test 运行 + 双仓文件布局；无浏览器、无 DB、无 HTTP 服务

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 真实 runner 计数端到端 | 真跑 node --test → stdout/JUnit 两条路 → append → 账本含 parsed 计数 | IT-001 |
| S-I2 | snapshot report 字段端到端 | plan 声明 report → snapshot → 快照 metrics 来自产物 | IT-002 |
| S-I3 | checklist 探针端到端 | inline-only 任务 WARN 出现；parsed 任务不出现 | IT-003 |
| S-I4 | marketplace-first 双仓同步回归 | 双仓 pyunit 同构 + 本地回归 + 对账无新增 | IT-004 |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| CLI | `node --test <file>` 与 `node --test --test-reporter=junit <file>` | 无 | 本地 | 真实 runner 输出/产物来源 |
| CLI | `python3 <MP>/workflows/ai-native-harness-dev/scripts/{gate_result,baseline,report_store,delivery_checklist}.py ...` | 无 | 入站 | 账本/快照/报告/清单 |
| CLI | `python3 -m unittest discover -s tests`（MP 与本地各一次） | 无 | 入站 | 双仓同构 |

**数据表 / Tables**: 无数据库；落盘断言对象为 `gate-result.jsonl` / `baseline/after.json` / checklist stdout。

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local |
| `MP` | `/Users/xu/Documents/Projects/ai-native-trellis/marketplace` |
| `LT` | 本仓库 `.trellis/` |
| 测试数据 | 全部自造（`mktemp -d` 临时项目 + 字面 fixture；结束 `rm -rf` 清理） |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-US001-1/2 端到端：真 runner 输出 → 账本 parsed 计数 | IT-001 | COMPOSITE | API-Script |
| AC-US002-4/5 端到端：JUnit 产物 → `--parse-output` → parsed | IT-001 | COMPOSITE | API-Script |
| AC-US002-2 端到端：plan report 字段 → snapshot 产物计数 | IT-002 | COMPOSITE | API-Script |
| AC-US003-1/2 端到端：探针 WARN 两态 | IT-003 | COMPOSITE | API-Script |
| 约束：双仓同构 + npm 回归 + 对账无新增 | IT-004 | COMPOSITE | API-Script |

## Test Cases

### IT-001: 真实 node --test 两条计数路端到端

- **Scenario**: S-I1
- **Source**: prd.md §2 US-001 AC-1/2 + US-002 AC-4/5
- **Type**: COMPOSITE
- **自动化方式**: API-Script（bash 逐字可粘贴）
- **环境**: local
- **测试步骤 (Steps)**:
  1. `T=$(mktemp -d) && mkdir -p "$T/.trellis/tasks/demo" && cd "$T" && echo xu > .trellis/.developer && printf '{"title":"d","status":"in_progress","startedAt":"2026-08-28T09:00:00+08:00"}' > .trellis/tasks/demo/task.json`
  2. 写真实测试文件：`mkdir tests && printf 'import test from "node:test";\nimport assert from "node:assert";\ntest("ok", () => assert.ok(true));\ntest("bad", () => assert.ok(false));\n' > tests/demo.test.mjs`
  3. stdout 路：`node --test tests/demo.test.mjs > out.spec 2>&1; echo exit=$?`（预期 exit 1，1 pass 1 fail）
  4. `python3 <MP>/.../gate_result.py append --task demo --phase check --gate unit --status fail --command "node --test" --duration-ms 900 --hard --summary "1 fail" --parse-output out.spec`
  5. 断言: jsonl 首行 `metrics == {"total": 2, "passed": 1, "failed": 1, "skipped": 0}` 且 `metrics_source == "parsed"`
  6. JUnit 路：`node --test --test-reporter=junit tests/demo.test.mjs > out.junit 2>&1`（或手写等价 junit fixture：`<testsuite tests="2" failures="1" errors="0" skipped="0">`）
  7. `gate_result.py append ... --gate api --status fail --parse-output out.junit`
  8. 断言: jsonl 次行 `metrics_source == "parsed"` 且 metrics total=2 failed=1
- **数据还原 (Restore)**: `rm -rf "$T"`
- **Expected Result**: 步骤 5、8 断言为真
- **Pass Criteria**: 全部断言为真

### IT-002: plan report 字段 → snapshot 产物计数

- **Scenario**: S-I2
- **Source**: prd.md §2 US-002 AC-2/3
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. 复用 IT-001 步骤 1 布局；写 `evidence-plan.json`：`{"schema":1,"mode":"required","commands":[{"id":"unit","command":"node --test tests/demo.test.mjs","report":"reports/junit.xml"}]}`（junit 产物预置 `reports/junit.xml`）
  2. `python3 <MP>/.../baseline.py snapshot --task demo --phase after --plan .trellis/tasks/demo/evidence-plan.json`
  3. 断言: `after.json` 的 `unit` 条目 `metrics == {"total": 2, "passed": 1, "failed": 1, "skipped": 0}`（来自产物而非 stdout——stdout 同源时以删除产物对照组区分：`mv reports/junit.xml /tmp/j.bak` 重跑 snapshot，断言 metrics 仍在且 stderr 有 WARN）
- **数据还原 (Restore)**: `rm -rf "$T" /tmp/j.bak`
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真

### IT-003: checklist 探针两态端到端

- **Scenario**: S-I3
- **Source**: prd.md §2 US-003 AC-1/2
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. 复用布局；补写探针依赖的 plan：`printf '{"schema":1,"mode":"required","commands":[{"id":"unit","command":"node --test tests/demo.test.mjs"}]}' > .trellis/tasks/demo/evidence-plan.json`
  2. append `--gate unit --status pass --metrics '{"total":2,"passed":1,"failed":1,"skipped":0}'`（内联自报）
  3. `python3 <MP>/.../delivery_checklist.py --task demo`，断言: stdout WARN 段含 `unit` 与"自报/未知"字样，exit 0
  4. 追加一条 `--gate unit --status pass --parse-output out.spec`（parsed 计数）再跑
  5. 断言: WARN 消失（parsed 覆盖后探针沉默），exit 0
- **数据还原 (Restore)**: `rm -rf "$T"`
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真

### IT-004: 双仓同构 + 本地回归 + 对账

- **Scenario**: S-I4
- **Source**: prd.md §4（marketplace-first 七步 §3 第 3/5/7 步）
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. `cd <MP>/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests 2>&1 | grep -E "^(Ran|OK|FAILED)"`，断言: OK
  2. `cd <本仓库>/.trellis/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests 2>&1 | grep -E "^(Ran|OK|FAILED)"`，断言: OK 且 Ran 数与步骤 1 相同
  3. `npm test`（本仓库根），断言: `# fail 0`
  4. 触及文件 `cmp` 全 IDENTICAL；复跑全量对账断言无新增 drift（合法残留：contracts/manifest.json/workflow.md 路径映射 + local-only sync 指南 + index.md 本地行差）
- **数据还原 (Restore)**: 无需清理（只读）
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真
