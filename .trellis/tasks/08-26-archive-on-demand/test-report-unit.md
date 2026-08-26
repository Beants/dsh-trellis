# 单元测试报告 (Unit Test Report) — 任务选择器归档按需加载

> 对应基线：`test-plan-unit.md`（UT-001…010）
> 执行环境：local，node --test（Node v22），`node --test test/unit/archive-list.test.mjs`

## ① 总结（Summary）

- 结论: **通过**
- 代码检查: checked 4 files（lib/status-source.js、lib/status-route.js、test/unit/archive-list.test.mjs、test/api/archive-view.test.mjs），found 1 issue（测试夹具日期取模回绕），fixed 1，0 open
- Unit: 10/10 passed（0 fail, 0 blocked）
- 附带守卫：4 个 resolveActiveTask 归档解析用例（行为不变守卫，计划「不涉及」区声明保留）亦全绿
- 测试过程问题: 1 个（阻塞 0 个，已修复 1 个，未修复 0 个）
- 放行建议: 可提交

## ② 逐用例结果表

| ID | Description | Result | Actual Input | Actual Output/Assertion Evidence |
|----|-------------|--------|--------------|----------------------------------|
| UT-001 | 默认 limit=10 跨月窗口并按月重组 | ✅ PASS | tmpdir：2026-08 七任务（08-31-t1…08-01-t7）+ 2026-07 五任务（07-30-t8…07-02-t12）；`listArchivedTasks(cwd)` | `total===12`；`groups` 月序 `["2026-08","2026-07"]`；7+3 切分；2026-07 组 = `[t08,t09,t10]`；`truncatedCount===undefined`（node:test ok 1） |
| UT-002 | offset 翻页与首页无重叠、无间隙 | ✅ PASS | 同上夹具；`{limit:10, offset:0}` 与 `{limit:10, offset:10}` | 第二页 `["t11","t12"]`；两页并集 size 12、交集 0（ok 2） |
| UT-003 | total 与页窗口无关 | ✅ PASS | 三次调用：offset 0/10、limit 10/10/2 | 三次 `total === 12`（ok 3） |
| UT-004 | offset ≥ total → 空窗口 | ✅ PASS | `{limit:10, offset:12}` 与 `{limit:10, offset:100}` | 两次 `groups: []` 且 `total === 12`（ok 4） |
| UT-005 | 月内排序键是目录名而非 meta.id | ✅ PASS | 2026-08：`08-01-alpha`(id zebra)、`08-02-beta`(id alpha)、`08-03-gamma`(id mid) | id 序 `["mid","alpha","zebra"]`（dirname desc，非 id 字典序）（ok 5） |
| UT-006 | 容错与空态 | ✅ PASS | 变体 a：1 合法 + 坏 JSON + 无 task.json + 空月 + 非月目录；变体 b：无 archive 目录 | a：`total===1`、仅 2026-08 一组 `["good"]`；b：`{total:0, groups:[]}`（ok 6） |
| UT-007 | countArchiveTotal 目录计数语义 | ✅ PASS | 2 合法月共 4 目录（含 3 个无/坏 task.json）+ `backup/` 非月目录 5 目录；另无 archive tmpdir | 合法月 `=== 4`（对照 UT-006 验证计数 1 —— 门控/验证两语义差异坐实）；无目录 `=== 0`（ok 7） |
| UT-008 | parseArchiveQuery 合法输入与默认值 | ✅ PASS | `cwd=/tmp/x&limit=25&offset=30`；`cwd=/tmp/x` | `{cwd:"/tmp/x",limit:25,offset:30}`；默认 `{limit:10,offset:0}`（ok 8） |
| UT-009 | parseArchiveQuery 数值钳制 | ✅ PASS | limit=0/500/abc；offset=-5/6000/2.9 | 1 / 100 / 10；0 / 5000 / 2（floor）（ok 9） |
| UT-010 | parseArchiveQuery cwd 校验 400 | ✅ PASS | `cwd=relative/path`；空 params | 均抛 `StatusQueryError`、`statusCode===400`、message === `"cwd must be an absolute path"`（ok 10） |

覆盖行：PASS 10 + FAIL 0 + BLOCKED 0 = 10（= test-plan-unit.md 用例总数）。

## ③ 测试过程问题记录（Issue Log）

| # | 关联用例 | 问题现象（实际观察） | 是否阻塞 | 临时处置 | 根因 | 解决过程及代码修改 | 修复状态 |
|---|----------|---------------------|----------|----------|------|-------------------|----------|
| 1 | UT-001/UT-002（首轮跑 3 fail：`Expected ["t11","t12"] actual ["t10","t11"]`） | 首轮运行 `node --test test/unit/archive-list.test.mjs test/api/archive-view.test.mjs` → 3 not ok；断言 diff 显示 2026-07 月内顺序错位（t12 排进第一页第 2 位） | 否 | 记录后立即继续跑其余用例（其余 17 用例均独立通过） | 测试夹具（非产品代码）：日期生成公式 `30 - ((i-8)*7) % 28` 取模回绕——i=12 时 `(28)%28=0` 得 `07-30-t12`，与 `07-30-t8` 同日，dirname 排序把 t12 提到月首；测试方案的 12 条新→旧序列假设被夹具自身破坏 | 检查断言 diff 中 t12 的异常位置 → 打印夹具 dirname 发现 07-30 重复 → 去掉多余 `%28`/`%30` 取模（等差 `31-(i-1)*5` / `30-(i-8)*7` 本就无回绕需求）。改 `test/unit/archive-list.test.mjs`（makePagedWorkspace）与 `test/api/archive-view.test.mjs`（makePagedProject）两处夹具公式；产品代码零改动 | 已修复（重跑 20/20 绿） |
