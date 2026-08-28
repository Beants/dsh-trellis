# 单元测试报告 (Unit Test Report) — 测试 metrics 来源标注 + addedCases 防误读

> 对应基线：`test-plan-unit.md`（2026-08-28，UT-001..UT-008）
> 执行实体：check agent（Trellis Phase 2.2）；UT-001..008 已由实现落在
> `tests/test_evidence_runtime.py` / `tests/test_report_store.py`，check 阶段全量重跑确认。

## ① 总结（Summary）

**结论：通过。** UT-001..UT-008 共 8/8 通过；本地 pyunit 全量
`python3 -m unittest discover -s tests` → **Ran 163 tests / OK**（0 failed，较开工前水位净增 8 例，
与新增用例数吻合，无既有用例被删改）。npm 插件域回归 `npm test` → **284 tests / fail 0 / exit 0**
（插件域零改动，水位不回退）。

关键风险：无阻塞项。一条已登记的既有缺口（`pyunit` 不被 test-like 规则识别）见 ③ 问题记录，
为 fast-follow，不阻塞本任务验收。

建议：**放行**。

## ② 逐用例结果表

| 用例 | 结果 | 实际输入 | 实际观察/证据 |
|------|------|---------|--------------|
| UT-001 parse 路径落 `metrics_source:"parsed"` | ✅ PASS | `gate_result.main(append … --parse-output out.txt)`，out.txt = `"3 failed, 20 passed, 2 skipped in 0.5s"`（`tests/test_evidence_runtime.py:936`） | exit 0；jsonl 首行 `metrics == {total:25, passed:20, failed:3, skipped:2}`、`metrics_source == "parsed"`（:974-978 断言全真） |
| UT-002 inline 路径落 `metrics_source:"inline"` | ✅ PASS | `build_event(…, metrics={"total":14,…})`（`:980`） | `event["metrics_source"] == "inline"`、`event["schema"] == 1`（:994-995） |
| UT-003 无 metrics 两键均不出现 | ✅ PASS | `build_event(…, metrics=None)`（`:997`） | `"metrics" not in event` 且 `"metrics_source" not in event`（:1011-1012） |
| UT-004 解析失败 metrics 与来源均缺、不报错 | ✅ PASS | ① out.txt = `"hello world, nothing to see here"` ② `--parse-output /nonexistent/path.txt`（`:1014`） | ① exit 0，jsonl 首行无 `metrics` 无 `metrics_source`（:1050-1055）；② `EnumValidationError` → exit 2（现状行为，:1057-1064） |
| UT-005 runs 投影透传 `metrics_source` | ✅ PASS | `e_new` 含 `metrics_source="parsed"`、`e_old` 不含（`tests/test_report_store.py:395`） | `_run_entry_from_event(e_new)["metrics_source"] == "parsed"`；old 产 run 无该键（:399-403） |
| UT-006 双侧 total 合法 → caseTotals 与 addedCases 同批 | ✅ PASS | before `unit.metrics.total=176` / after `=178`，lint 无 metrics（`:405`） | `added == {"unit": 2}`、`totals == {"unit": {"before":176, "after":178}}`、totals 无 lint 键（:440-441；lint 键断言由 `totals` 精确相等隐式覆盖） |
| UT-007 任一侧 total 非法 → 两键均不出现 | ✅ PASS | before：unit 有 total=10、api 无 metrics；after：unit 无 metrics、api 有 total=5（`:443`） | `added is None` 且 `totals is None`（与现状「`added or None`」口径一致，:482-483） |
| UT-008 旧事件 + 旧快照全量重建向后兼容 | ✅ PASS | jsonl 一条旧式带 metrics 事件（无 `metrics_source`）；baseline 两侧 metrics 齐全（`:485`） | `start`+`record-check` 均 exit 0；`runs[0]` 无 `metrics_source`；`addedCases == {"unit":2}`；`caseTotals == {"unit":{"before":176,"after":178}}`；`schemaVersion == 1`（:526-531） |

**回归说明（npm / npm 插件域）**：

- 本地 pyunit（`cd .trellis/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests`）：
  `Ran 163 tests in 5.793s / OK`——本 check agent 实际执行。
- `npm test`（仓库根）：`# tests 284 / # pass 284 / # fail 0`，exit 0——本 check agent 实际执行。
- 插件域零改动核验：`git status --short -- lib src-client assets scripts test .trellis/spec/dsh-plugin` 输出为空。
- marketplace 侧同构 pyunit（`Ran 185 tests / OK`）：**main session 执行**（check agent 沙箱不可写对仓、
  不重复跑），两侧测试文件已 `cmp` 逐字节一致，同构性由此间接保证。

## ③ 测试过程问题记录（Issue Log）

| # | 问题 | 处置 |
|---|------|------|
| 1 | （既有缺口，非本任务引入，**不修复**）`pyunit` 不被 test-like 规则识别：`baseline.py:69` `_TEST_LIKE_KEYS = {"unit","api","e2e","integration"}` 且 `:76` 仅匹配 `"test" in lowered`——`"pyunit"` 无 "test" 子串、不在集合；`report_store.py:235` `_is_test_like_gate` 同样要求 `in _TEST_LIKE_GATES or startswith("test")`——`"pyunit"` 两条都不满足。后果：本仓库自己的 pyunit 命令在 baseline 快照中不产 `metrics`、pyunit gate 事件不进 `testStats.runs`（本任务自己的 `metrics {total:163}` 只存在于 gate-result.jsonl 账本层，见 integration 报告）。已读码确认该解读成立，登记为 fast-follow。 | 不修复（超出本任务白名单；PRD §4 约束本任务不动该行为） |
| 2 | 无其他问题：8 个用例一次全绿，无重试、无绕过、无修复轮次。 | — |
