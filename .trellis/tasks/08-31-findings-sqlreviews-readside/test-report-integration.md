# 集成测试报告 (Integration Test Report) — 读侧接入 findings 与 sqlReviews 投影

对应基线：`test-plan-integration.md`（SHA 冻结于 evidence_activate）。执行环境：node --test 进程内直调 status 路由核心 `computeStatus`（本仓 api 级惯例，方案 §涉及范围已声明）；DSH Web GUI 冒烟（IT-004）为 Manual 路线。

## ① 总结（Summary）

- 结论: **有条件通过**（自动化 3/3 全过；IT-004 人工冒烟待执行，恢复条件见下）
- Integration: **3/4 passed**（0 fail, **1 blocked**=IT-004 人工路线待执行）
- 测试过程问题: 0 个
- pyunit 守卫（模板域零改动负向声明）：`Ran 302 tests … OK (skipped=2)`（2 skip = 安装布局 manifest 合法跳过，与 marketplace 同构）
- 放行建议: **可提交**——IT-004 为视觉冒烟，组件逻辑已由 UT-011/UT-012 纯函数 + bundle 构建断言覆盖；建议用户在 GUI 刷新后 2 分钟内完成冒烟（真实数据已备好：本任务 report.json findings 投影 = P1×1 fixed / 修复率 100%）

## ② 逐用例结果表

| ID | Description | Result | Actual Input | Actual Output/Assertion Evidence |
|----|-------------|--------|--------------|----------------------------------|
| IT-001 | 新投影端到端：payload 携带 findings/sqlReviews/actor 时间线行 | ✅ PASS | mkdtemp 任务树：task.json + report.json（findings 三档 fixture + lifecycle.sqlReviews `{total:2,byMode:{ai:1,human:1},actors:["maxu8"]}`）+ lifecycle-events.jsonl 两行 sql-review（human 带 actor=maxu8 / ai） | `test/api/status-test-data.test.mjs` TAP `ok 7 "08-31 IT-001 新投影端到端：payload 携带 findings/sqlReviews/actor 时间线行"`——`testData.findings` deepStrictEqual、`testData.sqlReviews` 逐字段、activity 行匹配 `/SQL sign-off/` 且携带 mode+actor |
| IT-002 | legacy 任务零回归：testData 键集合 = [attribution] | ✅ PASS | 任务树仅 task.json + attribution.json（无 report.json） | TAP `ok 8 "08-31 IT-002 legacy 任务零回归：testData 键集合 = [attribution]"`——`Object.keys(testData)` 仅 `["attribution"]`，既有顶层键与基线一致 |
| IT-003 | 畸形 report.json 优雅降级：不抛错，新键缺省 | ✅ PASS | report.json 字面 `"{broken"` + 合法 attribution.json | TAP `ok 9 "08-31 IT-003 畸形 report.json 优雅降级：不抛错，新键缺省"`——computeStatus 正常返回，testData 仅含 attribution |
| IT-004 | DSH Web GUI 面板视觉冒烟（findings 卡 / SQL 行 / 摘要行） | ⏸ BLOCKED | 计划路线：GUI 打开 Trellis 面板 → 当前任务（含 findings 数据）→ 断言三面在场/缺省隐藏 | **人工路线未执行**（自动化无法驱动宿主 GUI 注入环境）。恢复条件：① 用户刷新 `http://127.0.0.1:3080`（bundle 已重建）；② 查看当前任务 `08-31-findings-sqlreviews-readside` 面板：应见 findings 卡（P1 行 fixed 1、修复率徽标 100%）+ 任务卡 `🔎 1 findings（P0/P1 未闭环 0）` 摘要行 + attention 出现 coverage-unknown WARN（npm test 未采覆盖率，符合 D3 不伪装）；③ SQL 行应整体隐藏（本任务无 sql-review 事件——no-empty-shells 正例）；④ 切到无数据 legacy 任务：三面全部消失 |

覆盖行：PASS 3 + FAIL 0 + BLOCKED 1 = **4**（= test-plan-integration.md 用例总数）。

自动化方式对账：API-Script 3（IT-001~003，以进程内 computeStatus 直调实现——方案 §涉及范围注记的等价通道）；Manual 1（IT-004，理由已注记：宿主 GUI 注入依赖）。

## ③ 测试过程问题记录（Issue Log）

无。

（关联说明：单元报告 Issue #1 的 severity 字面偏离同样影响 UT-007/UT-009 所支撑的探针展示，不影响本报告用例判定。）

## 待人工核验清单

| 项 | 原因 | 现场位置 | 恢复条件 |
|----|------|----------|----------|
| IT-004 GUI 视觉冒烟 | 自动化无浏览器绑定；宿主注入环境仅人可操作 | DSH Web GUI（127.0.0.1:3080）Trellis 面板，当前任务 08-31-findings-sqlreviews-readside | 用户刷新页面后按 ② 表 IT-004 行的 4 步断言执行并回报结果 |
