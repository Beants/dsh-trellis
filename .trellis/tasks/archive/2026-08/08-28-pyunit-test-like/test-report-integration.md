# 集成测试报告 — pyunit 纳入 test-like 判定（Check Agent 复核）

## Self-Check Complete

### Files Checked（检查文件）

- 五个同步文件本地 vs marketplace 逐一 `cmp`：`scripts/baseline.py`、`scripts/report_store.py`、`scripts/gate_result.py`、`tests/test_evidence_runtime.py`、`tests/test_report_store.py`
- 本任务自身狗粮产物：`.trellis/tasks/08-28-pyunit-test-like/report.json`（testStats）
- `test-plan-integration.md`（IT-001/002 脚本）、`prd.md` §4、`check.jsonl`

### Issues Found and Fixed（发现并修复的问题）

无代码问题。以下两处为 **IT-001 测试方案脚本的笔误级缺陷**，Check Agent 以 executor 注记方式在复跑中修正（未改动被测代码，也未改 marketplace）：

1. **fixture 文件名不符 unittest 发现规则**：脚本第 1 步写 `tests/t.py`，但 `python3 -m unittest discover -s tests` 默认 pattern 为 `test*.py`，`t.py` 不命中 → 直接手跑也得到 `Ran 0 tests`（复现验证过），第 3 步断言 `before total==1` 必然失败。**注记修正**：fixture 改名 `tests/test_t.py`。
2. **第 4 步事件与第 8 步期望不匹配**：脚本顺序在第 4 步（仅 1 个测试时）append gate 事件，但 `bySuite` 取自 gate 事件 metrics（非 after 快照），导致 `record-check` 后 `bySuite=={"pyunit":1}` ≠ 期望 `{"pyunit":2}`（复现验证过）。**注记修正**：将 `--parse-output` 的 append 移到第 5 步之后、使用最终（2 测试）真实 unittest 输出。

### Issues Not Fixed（未修复的问题）

无。`test-plan-integration.md` 原文未回改（属任务产物而非模板文件；两处注记已完整记录于本报告，供主会话决定是否回写方案文件）。

### Verification Results（验证结果，含逐用例表）

| 用例 | 断言要点 | 结果 | 依据 |
|------|---------|------|------|
| IT-001（含注记修正后逐字复跑） | ① tmp 项目 + 真 unittest；② plan id=pyunit；③ `before.json` pyunit `metrics.total==1` ✅；④ `--gate pyunit --parse-output` 直录 exit 0、事件 `metrics_source=="parsed"`、`metrics=={total:1,passed:1}` ✅；⑤ 加第二个测试后 `after.json` `total==2` ✅；⑥ `diff`：`new_failures=0 blocking=False` exit 0 ✅；⑦ `start` + `record-check` ✅；⑧ `testStats.bySuite=={"pyunit":2}`、`addedCases=={"pyunit":1}`、`caseTotals=={"pyunit":{before:1,after:2}}`、runs 全 `parsed` ✅；⑨ `rm -rf` 清理 ✅ | ✅ PASS（附 2 条 executor 注记） | 本会话 mktemp 全链实跑 |
| IT-002.1 marketplace pyunit | `Ran 225 / OK` | ✅（sourced） | **Check Agent 无权限跑 marketplace**，采信主会话实跑结果 |
| IT-002.2 本地 pyunit 同构 | `Ran 225 tests / OK (skipped=1)` — 与 MP 侧 Ran 数一致 | ✅ PASS | 本会话实跑 |
| IT-002.3 npm 回归 | `# fail 0` | ✅ PASS | 本会话实跑 |
| IT-002.4 触及文件 cmp | 5/5 **IDENTICAL**（正确路径为 `$MP/workflows/ai-native-harness-dev/...`；注意 MP 仓库根下另有同名 `scripts/` 目录，勿比错基准） | ✅ PASS | 本会话 `cmp -s` |
| 狗粮（本任务 report.json） | `bySuite=={unit:195, api:89, pyunit:225}`、`totalCases==509`、runs（unit/api/pyunit）全 `parsed`；`addedCases=={unit:0, api:0}`、`caseTotals` 仅 unit/api（pyunit 缺席 = bootstrap，before.json 捕获于修复前） | ✅ PASS（符合已 adjudicated 偏差 #2） | 本会话读取解析 |

### 总结（Summary）

集成层全部通过：IT-001 全链（真 unittest → snapshot before/after → diff → gate 直录 → record-check → testStats/addedCases/caseTotals）在 tmp 项目复跑成功，PRD US-001 AC-1/2/3 + US-002 AC-1 端到端成立；IT-002 双仓同构（本地 Ran 225 = MP 侧 Ran 225，MP 侧采信主会话）、npm `# fail 0`、5 个触及文件 cmp 全 IDENTICAL；本任务自身 report.json 狗粮数据与两项已裁决偏差完全吻合。无阻塞项。

### 问题记录

- **已解决（注记）**：IT-001 脚本两处缺陷（`tests/t.py` 命名、append 时序）——见上"发现并修复"，属方案脚本问题，非实现缺陷。
- **不修（已裁决）**：本任务 `addedCases`/`caseTotals` 无 pyunit（before.json 为修复前 bootstrap 尾巴）；skill-tests 双侧分歧维持现状（PRD §4），建议后续任务对齐。
- **来源标注**：marketplace 侧 pyunit 运行结果（`Ran 225 / OK`）为主会话实跑，Check Agent 未复跑。
