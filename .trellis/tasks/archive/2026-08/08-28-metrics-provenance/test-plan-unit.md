# 单元测试方案 (Unit Test Plan) — 测试 metrics 来源标注 + addedCases 防误读

> Generated from: `prd.md`（US-001/US-002 全部 AC）
> Date: 2026-08-28
> Scope: 纯逻辑、普通单测、无容器 / DB / HTTP；被测对象为 marketplace 侧 `workflows/ai-native-harness-dev/scripts/` 下的纯函数与 `main()` 入口

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 验证目标 | 关联用例 |
|-------------|---------|---------|---------|
| S-U1 | metrics 来源标注（写入侧） | append 的两条 metrics 路径各自落正确的 `metrics_source`，无 metrics 时两键均不出现 | UT-001, UT-002, UT-003, UT-004 |
| S-U2 | 投影与增量对照（读取侧） | record-check 透传 `metrics_source`、产出 `caseTotals`，且旧数据降级不炸 | UT-005, UT-006, UT-007, UT-008 |

## 涉及范围 (Affected Surface)

- **被测函数**: `gate_result.py#_resolve_metrics` / `#build_event` / `#main(append)` — metrics 与来源标注的产出点
- **被测函数**: `report_store.py#_run_entry_from_event` — runs 投影透传
- **被测函数**: `report_store.py#_compute_added_cases` / `#_rebuild_test_stats` — caseTotals 产出与降级
- **Mock 依赖**: 无（文件 IO 全部落在 `tempfile.TemporaryDirectory`）
- **不涉及**: 容器 / 真实 DB / HTTP / 浏览器

## Coverage Matrix

| Requirement | Test Cases |
|-------------|-----------|
| AC-US001-1: `--parse-output` 成功 → `metrics_source: "parsed"` | UT-001 |
| AC-US001-2: `--metrics` 内联 → `metrics_source: "inline"` | UT-002 |
| AC-US001-3: 无 metrics → 两键均缺 | UT-003 |
| AC-US001-4: 解析失败 → metrics 与 metrics_source 均缺、exit 0 | UT-004 |
| AC-US001-5: runs 透传 `metrics_source`；旧事件无键则 run 无键 | UT-005 |
| AC-US002-1: 双侧 total 合法 → `caseTotals.{before,after}` 与 `addedCases` 同批产出 | UT-006 |
| AC-US002-2: 任一侧 total 非法 → 该 suite 两键均不出现 | UT-007 |
| AC-US002-4: 旧事件/旧 report → 重建不回填不报错，schema 恒 1 | UT-008 |

## Test Cases

### UT-001: parse 路径落 `metrics_source: "parsed"`

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest（驱动 `gate_result.main`，与 `test_evidence_runtime.py::test_gate_append_with_parse_output_attaches_counts` 同型）
- **被测方法**: `gate_result.py#main(["append", ...])`
- **测试类建议**: `EvidenceRuntimeTest`（marketplace 侧 `tests/test_evidence_runtime.py` 追加用例）
- **Precondition**: tmp 项目布局；已保存 runner 输出文件内容为 `"3 failed, 20 passed, 2 skipped in 0.5s"`
- **测试步骤 (Steps)**:
  1. 构造输入: 输出文件 `out.txt` 内容 `<上述 pytest summary 字面值>`
  2. 调用 `gate_result.main(["append", "--task", task, "--phase", "check", "--gate", "unit", "--status", "pass", "--command", "pytest -q", "--duration-ms", "1200", "--hard", "--summary", "regression", "--parse-output", str(out_txt)])`
  3. 读取 `gate-result.jsonl` 首行 JSON
  4. 断言: `event["metrics"] == {"total": 25, "passed": 20, "failed": 3, "skipped": 2}`
  5. 断言: `event["metrics_source"] == "parsed"`
- **Expected Result**: 步骤 4、5 断言为真，`main` 返回 0
- **Pass Criteria**: 全部断言为真

### UT-002: inline 路径落 `metrics_source: "inline"`

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#build_event`（与既有 `test_gate_event_carries_inline_metrics` 同型扩展）
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 无
- **测试步骤 (Steps)**:
  1. 调用 `build_event(task="t", phase="check", gate="unit", status="pass", command="pnpm test", duration_ms=0, hard=None, summary="s", evidence=[], new_failures=0, metrics={"total": 14, "passed": 12, "failed": 2, "skipped": 0})`
  2. 断言: `event["metrics_source"] == "inline"`
  3. 断言: `event["schema"] == 1`
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真

### UT-003: 无 metrics 时两键均不出现

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-3
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#build_event`
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: 无
- **测试步骤 (Steps)**:
  1. 调用 `build_event(..., metrics=None)`（参数同 UT-002，metrics 传 None）
  2. 断言: `"metrics" not in event`
  3. 断言: `"metrics_source" not in event`
- **Expected Result**: 两断言为真
- **Pass Criteria**: 全部断言为真

### UT-004: 解析失败时 metrics 与来源均缺、不报错

- **Scenario**: S-U1
- **Source**: prd.md §2 US-001 AC-4
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `gate_result.py#main(["append", ...])`（`--parse-output` 指向无 runner 特征文本）
- **测试类建议**: `EvidenceRuntimeTest`
- **Precondition**: `out.txt` 内容为 `"hello world, nothing to see here"`
- **测试步骤 (Steps)**:
  1. 调用 `gate_result.main([... "--parse-output", str(out_txt)])`（其余同 UT-001）
  2. 断言: 返回值 `== 0`
  3. 读取 jsonl 首行，断言: `"metrics" not in event` 且 `"metrics_source" not in event`
  4. 追加第二用例分支：`--parse-output /nonexistent/path.txt`，断言 `EnumValidationError` 被转为 exit 2（与现状 `_resolve_metrics` OSError 行为一致）
- **Expected Result**: 步骤 2、3、4 断言为真
- **Pass Criteria**: 全部断言为真

### UT-005: runs 投影透传 `metrics_source`，旧事件无键则无键

- **Scenario**: S-U2
- **Source**: prd.md §2 US-001 AC-5
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_run_entry_from_event`
- **测试类建议**: `ReportStoreTest`（marketplace 侧 `tests/test_report_store.py` 追加用例）
- **Precondition**: 构造两个带 metrics 的事件：`e_new` 含 `metrics_source="parsed"`，`e_old` 不含该键
- **测试步骤 (Steps)**:
  1. 调用 `report_store._run_entry_from_event(e_new)`
  2. 断言: `run["metrics_source"] == "parsed"`
  3. 调用 `report_store._run_entry_from_event(e_old)`
  4. 断言: `"metrics_source" not in run`
- **Expected Result**: 步骤 2、4 断言为真
- **Pass Criteria**: 全部断言为真

### UT-006: 双侧 total 合法时产出 caseTotals 且与 addedCases 同批

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-1
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_compute_added_cases`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: tmp 任务目录写入 `baseline/before.json`（`unit.metrics.total=176`）与 `baseline/after.json`（`unit.metrics.total=178`）；lint 命令条目无 metrics
- **测试步骤 (Steps)**:
  1. 调用 `report_store._compute_added_cases(task_dir)`
  2. 断言: `added == {"unit": 2}`（现状语义不变）
  3. 断言: `totals["unit"] == {"before": 176, "after": 178}`（新返回结构）
  4. 断言: `totals` 不含 lint 键
- **Expected Result**: 三断言为真
- **Pass Criteria**: 全部断言为真

### UT-007: 任一侧 total 缺失或非法时该 suite 两键均不出现

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-2
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#_compute_added_cases`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: before.json `unit` 有 `metrics.total=10`、`api` 无 metrics；after.json `unit` 无 metrics、`api` 有 `metrics.total=5`
- **测试步骤 (Steps)**:
  1. 调用 `report_store._compute_added_cases(task_dir)`
  2. 断言: 返回中 unit 与 api 均不产生 added/caseTotals 条目
  3. 断言: 返回值为 `None` 或空（与现状「`added or None`」口径一致）
- **Expected Result**: 断言为真
- **Pass Criteria**: 全部断言为真

### UT-008: 旧事件 + 旧快照全量重建向后兼容

- **Scenario**: S-U2
- **Source**: prd.md §2 US-002 AC-4
- **Type**: UNIT
- **自动化方式**: python unittest
- **被测方法**: `report_store.py#main(["record-check", ...])`
- **测试类建议**: `ReportStoreTest`
- **Precondition**: tmp 项目：jsonl 中一条旧式带 metrics 事件（无 `metrics_source`）；baseline 快照两侧 metrics 齐全
- **测试步骤 (Steps)**:
  1. 调用 `report_store.main(["record-check", "demo"])`，断言返回 `== 0`
  2. 读取 report.json，断言: `runs[0]` 不含 `metrics_source`
  3. 断言: `testStats["addedCases"] == {"unit": 2}`（现状键保留）
  4. 断言: `testStats["caseTotals"] == {"unit": {"before": 176, "after": 178}}`（新键由快照计算，与事件无关）
  5. 断言: `report["schemaVersion"] == 1`
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真
