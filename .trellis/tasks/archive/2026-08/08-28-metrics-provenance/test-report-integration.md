# 集成测试报告 (Integration Test Report) — 测试 metrics 来源标注 + addedCases 防误读

> 对应基线：`test-plan-integration.md`（2026-08-28，IT-001..IT-004）
> 执行实体：check agent（IT-001/IT-004 端到端重跑、IT-002 本地侧、IT-003）+ main session（marketplace 侧步骤）。

## ① 总结（Summary）

**结论：通过。** IT-001..IT-004 共 4/4 通过（IT-001/IT-004 由 check agent 按测试方案脚本原样重跑；
IT-002 双仓同构经「marketplace 侧 main session 执行 + 两侧文件 `cmp` 逐字节一致 + 本地侧 check agent
重跑」组合证据判定；IT-003 六项断言全部成立）。对账验收：5 个触及文件 marketplace↔本地逐字节一致、
npm 插件域零改动、本地 protocol 文档 diff 恰为 3 处新增、marketplace HEAD = `e276892`（feat 单语义单元）。

关键风险：无阻塞项。既有缺口（`pyunit` 非 test-like）与既有 drift 基线均未恶化，见 ③。

建议：**放行**（marketplace 提交已完成，主 session 只剩本地 git 收尾）。

## ② 逐用例结果表

| 用例 | 执行者 | 结果 | 实际输入与观察/证据 |
|------|--------|------|--------------------|
| IT-001 append→jsonl→record-check→report.json 端到端 | **check agent**（本地脚本路径重跑） | ✅ PASS | 按方案步骤 1-9 原样执行：before `unit.total=176` / after `=178`；步骤 5 `--parse-output`（内容 `3 failed, 20 passed, 2 skipped in 0.5s`）→ exit 0、stdout 含 `appended →`；步骤 6 `--metrics` 内联 → exit 0；`start`/`record-check` 均 exit 0；report.json 断言全真：`runs[0].metrics_source=="parsed"` 且 `total==25`、`runs[1].metrics_source=="inline"`、`addedCases.unit==2`、`caseTotals.unit=={"before":176,"after":178}`、`schemaVersion==1`；jsonl 首行 `"parsed"`、次行 `"inline"`（账本层与投影层一致）。临时目录已清理。 |
| IT-002 双仓 pyunit 同构 + 本地全量回归 | 拆分：marketplace 侧 **main session 执行**（`Ran 185 tests / OK`，check agent 沙箱不可跑对仓）；本地侧 **check agent** 执行 | ✅ PASS | 本地 `python3 -m unittest discover -s tests` → `Ran 163 tests / OK`；`npm test` → `284 tests / fail 0 / exit 0`。同构性证据：两侧 `tests/test_evidence_runtime.py`、`tests/test_report_store.py` 及两个 script `cmp` 逐字节一致（见 IT-003），故 185 vs 163 的差 = marketplace 侧独有的非本任务用例（对仓测试集超集），本任务触及的用例集两侧完全一致。 |
| IT-003 对账验收——触及文件一致且 drift 无新增 | **check agent**（对仓只读） | ✅ PASS | ① `cmp` 5 个触及文件（`scripts/gate_result.py`、`scripts/report_store.py`、`tests/test_evidence_runtime.py`、`tests/test_report_store.py`、`specs/…/baseline-and-gate-result-protocol.md` ↔ 本地 `spec/guides/`）全部 **IDENTICAL**；② `git status --short -- lib src-client assets scripts test .trellis/spec/dsh-plugin` 输出为空（插件域零改动）；③ 本地 protocol guide `git diff` 恰为 3 处新增（字段表 `metrics_source` 行、metrics 对象「来源标注」条、baseline schema 段 caseTotals 句），无其他改动；④ marketplace 侧 `workflow.md:953` 已含 caseTotals 数据链句、本地 `.trellis/workflow.md` 零提及（符合 PRD §4：本地回填归独立任务，计入既有 drift 基线）；⑤ 全量 drift 对账由 **main session** 复跑：差异集合 == 开工前既有基线（plan-review 组、gate_ac_checklist.py、delivery_checklist.py 等），5 个触及文件已不在 drift 列表；⑥ marketplace HEAD = `e276892`（`feat(harness-dev): 测试 metrics 来源标注 + addedCases 防净差误读`，单语义单元），工作区干净、无 IDE 配置污染（main session 证据）。 |
| IT-004 损坏输入沿既有降级路径，不产生半新键 | **check agent**（本地脚本路径重跑） | ✅ PASS | after.json 写为 `'{oops'`（before 合法）；`--parse-output /nonexistent.txt` → **exit 2**、stderr `error: --parse-output unreadable: …`（现状 EnumValidationError 路径）；补一条旧式事件（无 metrics_source）后 `record-check` → exit 0、stderr `WARN: after.json is corrupt …; skipping addedCases`；`testStats` 无 `addedCases`、无 `caseTotals`，所有 runs 无 `metrics_source`（降级不炸、无半新键）。临时目录已清理。 |

**对账验收补充（狗粮链路，main session 执行、check agent 交叉核对）**：本任务自己的
`gate-result.jsonl` 现有 5 条事件——readiness/baseline/unit/api 无 metrics 键（node/npm 输出不可被
`test_metrics.parse_counts` 识别，既有降级，`metrics_source` 相应不出现，符合「缺失 = unknown 不伪造」）；
pyunit 事件带 `metrics {total:163, passed:163, failed:0, skipped:0}` + `metrics_source:"parsed"`
——check agent 直接读取 jsonl 逐条核对属实。

**双仓回归**：本地 pyunit 163/OK + npm test 284/0 fail（check agent）；marketplace pyunit 185/OK
（main session 执行，check agent 未独立复跑——沙箱限制，非证据缺失）。

## ③ 测试过程问题记录（Issue Log）

| # | 问题 | 处置 |
|---|------|------|
| 1 | IT-001 首次脚本化执行时 check agent 自身的 bash 包装错误：`set -e` 使步骤 2 预期的 exit 2 在捕获前中断脚本（测试方案本身正确，纯执行包装问题）。去掉 `set -e` 改显式 `RC=$?` 捕获后重跑，全部断言一次通过。 | 执行侧修正，未触及任何被测代码；无代码变更 |
| 2 | （既有缺口，main session 已登记 fast-follow，**不修复**）`pyunit` 非 test-like：`baseline.py:69/76`（`_TEST_LIKE_KEYS` 无 pyunit、无 "test" 子串）与 `report_store.py:235`（`startswith("test")` 不匹配）双重不识别 → 本仓库自己的 pyunit 计数不进 baseline 快照 metrics、不进 `testStats.runs`，只停留在 gate-result.jsonl 账本层。check agent 读码确认该解读成立。 | 不修复（超出本任务文件白名单与 PRD §4「不改 baseline.py 行为」约束） |
| 3 | 本地 `.trellis/workflow.md` 落后 marketplace（plan-review 组既有 drift）：本任务只改了 marketplace 侧 `workflow.md:953` 数据链句，本地侧未回填。 | 不修复（PRD §6 已裁决：回填归独立任务） |
| 4 | 无失败用例、无熔断、无绕过。 | — |
