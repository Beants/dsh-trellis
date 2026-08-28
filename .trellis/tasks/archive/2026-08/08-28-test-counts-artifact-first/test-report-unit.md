# 单元测试报告 (Unit Test Report) — 测试计数 artifact-first

> 执行者：Check Agent（DSH subagent）
> 执行日期：2026-08-28
> 基线：`test-plan-unit.md`（UT-001..011，方案正文定义的用例集合）
> 执行环境：local，`/Users/xu/Documents/Projects/dsh-trellis/.trellis/workflows/ai-native-harness-dev`（本地模板副本，与 marketplace 已 cmp 逐字节一致）

## ① 总结（Summary）

- 结论: **通过**
- 代码检查: checked 8 files（4 scripts + 3 test files + 1 protocol guide，双仓 cmp 均 IDENTICAL），found 1 issue（测试方案编号不一致，非代码缺陷），fixed 0，1 open（见 Issue Log #1，属基线文档、不越权重写）
- Unit: 11/11 passed（0 fail，0 blocked）
- Integration: 见 `test-report-integration.md`（本报告不含 IT 用例）
- 测试过程问题: 1 个（阻塞 0 个，已修复 0 个，未修复 1 个——测试方案文档问题，不影响用例判定）
- 放行建议: **可提交**（附一条主 session 待办：本地 protocol guide 2 处新增 bullet 尚未 commit，见集成报告 Issue Log #3）

关键验证事实：
- 全量 pyunit：`Ran 216 tests ... OK (skipped=1)` —— 新增用例全部落绿，既有四类 runner fixtures 零回归（UT-004 的硬前提）。
- round-2 结构降级 fallback 的五个形态（聚合属性根 / 属性 suite 求和 / 无属性 suite / 混合 / 空结构→None）经 Check Agent 直接脚本逐一复验，结果与 PRD §5 数据模型逐项一致（证据见 Issue Log 前的复验记录与 UT-008 行）。
- npm 回归：`# fail 0`（195 unit 用例 + 89 api 用例，node:test spec 输出现在被真实解析——本任务狗粮目标在主 session 账本中首次达成 parsed）。

## ② 逐用例结果表

| ID | Description | Result | Actual Input | Actual Output/Assertion Evidence |
|----|-------------|--------|--------------|----------------------------------|
| UT-001 | node:test spec 汇总块出计数 | ✅ PASS | `parse_counts("ℹ tests 14\nℹ suites 2\nℹ pass 12\nℹ fail 2\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 595\n", "")`（`tests/test_test_metrics.py::test_node_test_spec_summary_block`） | 全量 pyunit 绿；`{"total": 14, "passed": 12, "failed": 2, "skipped": 0}`（todo 计 skipped=0、cancelled 只计 total） |
| UT-002 | TAP 汇总出计数 | ✅ PASS | `parse_counts("# tests 14\n# pass 12\n# fail 2\n# skipped 0\n", "")`（`test_node_test_tap_summary`） | 同上套件绿；返回 `{"total": 14, "passed": 12, "failed": 2, "skipped": 0}`（无 todo/cancelled 行按 0） |
| UT-003 | spec 块截断 → None | ✅ PASS | `parse_counts("ℹ tests 14\nℹ pass 12\n", "")`（缺 fail 行）（`test_node_test_truncated_block_returns_none`） | 返回 `None`——tests/pass/fail 三关键行缺一即 unknown，绝不读成全绿（与 unittest 截断同口径） |
| UT-004 | 既有四类格式零回归 | ✅ PASS | 全量既有 `test_test_metrics.py` fixtures（vitest/jest/pytest/playwright/unittest）+ pytest 样例 `"3 failed, 20 passed, 2 skipped in 0.5s"`（`test_existing_pytest_sample_unchanged_by_new_detector`） | 本地 `python3 -m unittest discover -s tests` → `Ran 216 tests / OK (skipped=1)`；pytest 样例仍为 `{"total": 25, "passed": 20, "failed": 3, "skipped": 2}` |
| UT-005 | report 字段解析 + 不参与 plan SHA | ✅ PASS | tmp 两份 plan（A 带 `"report": "reports/junit.xml"`，B 不带）+ 非法类型 `"report": 123`（`tests/test_evidence_runtime.py::test_evidence_plan_report_field_parses_and_keeps_plan_sha`） | 三断言全过：均解析成功且 A.report 正确；`canonical_plan_sha256(A)==canonical_plan_sha256(B)`；123 抛 `EvidencePlanError`（evidence_plan.py:127-133 与 coverage 同构校验） |
| UT-006 | snapshot 产物优先 + coverage 叠加 | ✅ PASS | plan 命令 `{"id":"unit","command":"cat fixture.out","report":"reports/junit.xml","coverage":"coverage/coverage-summary.json"}`，junit `<testsuites tests="30" failures="1" errors="0" skipped="2">`，stdout 为不可解析噪声（`test_snapshot_report_artifact_takes_priority_and_merges_coverage`） | `baseline/after.json` unit 条目 `metrics == {"total":30,"passed":27,"failed":1,"skipped":2,"coverage":{...}}`——计数来自产物、coverage 来自声明产物（实测 IT-002 端到端亦复现此优先级） |
| UT-007 | report 产物缺失 → WARN + stdout 回落 | ✅ PASS | `"report": "reports/missing.xml"`（文件不存在）+ pytest 可解析 stdout（`test_snapshot_missing_report_artifact_warns_and_falls_back_to_stdout`） | counts 为 stdout 解析结果非 None；stderr 恰一条 `WARN` 提及产物路径（IT-002 对照组实测 stderr：`WARN: report artifact not found: .../reports/junit.xml`） |
| UT-008 | `--parse-output` 识别 JUnit + 属性语义 | ✅ PASS | 三 fixture：聚合 `<testsuites tests="30" failures="1" errors="2" skipped="3">`；两顶层并列 `<testsuite>`（10/1/2 + 5/0/1）；`<foo bar="1"/>` 非 JUnit XML；及 `gate_result.main append --parse-output <junit>`（`test_parse_counts_reads_aggregated_testsuites_xml` / `..._sums_multiple_testsuite_children` / `..._non_junit_xml_returns_none` / `test_gate_append_parse_output_reads_junit_xml_as_parsed`） | 聚合 → `{"total":30,"passed":24,"failed":3,"skipped":3}`；并列求和 → `{"total":15,"passed":11,"failed":1,"skipped":3}`；非 JUnit → `None`；append 事件 `metrics_source=="parsed"`。Check Agent 另以独立脚本复验 round-2 五形态：`agg:{total:30,passed:24,failed:3,skipped:3}` / `multi:{15,11,1,3}` / `node 无属性结构计数:{2,1,1,0}` / `mixed:{12,8,1,3}` / 三种空结构均 `None` |
| UT-009 | 探针 WARN 触发（全 inline/未知） | ✅ PASS | plan 含 test-like 命令 `unit`；pass 事件 metrics 缺失分支 + `metrics_source:"inline"` 分支各一（`tests/test_workflow_runtime.py::test_delivery_probe_warns_when_test_gate_counts_unknown` / `..._inline`） | 两分支 warnings 均出现含 `unit` 的探针 WARN；IT-003 端到端实测 stdout：`⚠ 测试门禁计数仅自报/未知: unit — 建议接 report 产物（JUnit XML）...`（落 Warnings 段、非 Missing 段 = 不阻塞） |
| UT-010 | 探针不触发（有 parsed） | ✅ PASS | 同 UT-009 但事件 `metrics_source:"parsed"`（`test_delivery_probe_silent_when_test_gate_counts_parsed`） | warnings 无该探针 WARN；IT-003 状态二实测追加 parsed 事件后 WARN 消失 |
| UT-011 | 探针静默（无 test-like 命令） | ✅ PASS | plan 仅非 test-like 命令 id（`test_delivery_probe_silent_without_test_like_commands`） | warnings 无该探针 WARN（单一事实源 `baseline._is_test_like_key` 判定，delivery_checklist.py:324-347） |

**覆盖行**：PASS 11 + FAIL 0 + BLOCKED 0 = 11（= 方案正文定义的用例总数）。

**补充回归（非 test-plan 用例，deliverable 要求记录）**：`npm test`（仓库根）→ `# fail 0`（`# tests 195 / # pass 195` 同源输出，即本任务 unit 门禁的 parsed 计数来源）；本地 pyunit `Ran 216 / OK (skipped=1)`。marketplace 侧同构 pyunit 由主 session 执行（`Ran 216 / OK`，主 session 执行，本 agent 无 marketplace 写权限故仅 cmp 只读核验两侧逐字节一致）。

## ③ 测试过程问题记录（Issue Log）

| # | 关联用例 | 问题现象（实际观察） | 是否阻塞 | 临时处置 | 根因 | 解决过程及代码修改 | 修复状态 |
|---|----------|---------------------|----------|----------|------|-------------------|----------|
| 1 | 全体 | `test-plan-unit.md` 内部编号不一致：S-U3 场景行与 Coverage Matrix 引用 UT-011/012/013 与 UT-009/010（AC-US003-1/2/3 行），但方案正文用例定义止于 UT-011（US-003 实际用例为 UT-009/010/011，且 UT-009 在测试文件中拆为 unknown/inline 两个函数） | 否 | 按方案正文 UT-001..011 判定；所有 AC（US001-1..4 / US002-1..5 / US003-1..3）经 matrix 映射逐条核对均有对应用例且全绿，无覆盖空洞 | 测试方案成文时矩阵与用例体的编号偏移 | 无代码修改——测试方案是检查基线，Check Agent 不得重设计（contracts/check.md 硬约束）；已上报主 session 知悉 | 未修复（基线文档，非代码缺陷；AC 覆盖无实际缺口） |
| 2 | UT-008 | 无运行期问题。记录一次核验发现：真实 node junit reporter 的 `<testcase>` 同时携带 `failure` 属性与 `<failure>` 子元素，结构计数按子元素判定正确（实测 failed=1）；若未来 node 只出属性不出子元素，结构计数会漏计——当前实测与字节级 fixture 均含子元素 | 否 | 无需处置 | node 输出格式观察记录，非缺陷 | 无修改；已在 test_test_metrics.py 字节级 fixture（`test_node_junit_reporter_failure_and_skipped_case`）锁定现行格式 | 无需修复（观察项） |

无其他问题：8 个同步文件（4 scripts + 3 tests + protocol guide）双仓 `cmp` 全部 IDENTICAL，本地模板与 staging/ 副本亦全部 IDENTICAL，未发现需要 Self-fix 的代码缺陷。
