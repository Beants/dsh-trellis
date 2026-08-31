# 单元测试报告 (Unit Test Report) — 读侧接入 findings 与 sqlReviews 投影

对应基线：`test-plan-unit.md`（SHA 冻结于 evidence_activate）。执行环境：node --test，本仓 `test/unit/`。

## ① 总结（Summary）

- 结论: **通过**
- 代码检查: 2.1b check agent 审 8 文件，0 issue，0 修复（判「可提交」；severity 按规格 `warning` 收敛，见 Issue Log #1）
- Unit: **12/12 passed**（0 fail, 0 blocked）
- 测试过程问题: 1 个（阻塞 0，属计划字面 vs 规格偏离，非代码缺陷）
- 放行建议: **可提交**

全量回归：`npm test` 318 passed / 0 failed（基线 303 + 新增 15，其中本计划 UT 占 12）；`baseline.py diff`：`new_failures=0 known_failures=0 blocking=False`（after 快照 2026-08-31）。

## ② 逐用例结果表

> 用例级证据 = 分文件 `node --test` 的 TAP `ok` 行（下表「TAP 行」列）；Actual Input 为用例代码内字面 fixture（与冻结方案一致），Actual Output 为断言通过的实际观察。

| ID | Description | Result | Actual Input | Actual Output/Assertion Evidence |
|----|-------------|--------|--------------|----------------------------------|
| UT-001 | loadTestData 读取 report.findings 逐字段一致 | ✅ PASS | report.json：`{"findings":{total:3, bySeverity:{P0:1/open, P1:1/fixed, P2:1/wont_fix}, openP0P1:1, p0p1FixRate:0.5}}`（mkdtemp 目录） | `test/unit/status-test-data.test.mjs` TAP `ok 14 "08-31 UT-001 loadTestData 读取 report.findings 并逐字段一致"`——`deepStrictEqual` 全过（含 `p0p1FixRate===0.5`） |
| UT-002 | loadTestData 读取 lifecycle.sqlReviews（含无 actors 变体） | ✅ PASS | 变体 A `{total:2,byMode:{ai:1,human:1},actors:["maxu8"]}`；变体 B `{total:1,byMode:{ai:1}}`（无 actors） | TAP `ok 15 "08-31 UT-002 …（含无 actors 变体）"`——A 深度相等；B 挂载且 `"actors" in b === false`（不伪造） |
| UT-003 | 无 report.json / 仅 testStats → 新键不在场 | ✅ PASS | 变体 A 仅 attribution.json；变体 B report.json 仅 `{"testStats":{"totalCases":5}}` | TAP `ok 16 "08-31 UT-003 …legacy 零变化"`——两变体 `.findings`/`.sqlReviews` 均 `undefined` |
| UT-004 | 畸形 JSON → 不抛错且新键缺省 | ✅ PASS | report.json 字面 `"{broken json"` + 合法 attribution.json | TAP `ok 17 "08-31 UT-004 …"`——不抛异常，返回仅含 `attribution` 键 |
| UT-005 | sql-review 事件顶层 actor 提升（无 actor 不伪造） | ✅ PASS | jsonl 两行：human（mode/actor=maxu8）+ ai（无 actor） | `test/unit/status-source.test.mjs` TAP `ok 33 "08-31 UT-005 …"`——`payload.actor==="maxu8" && payload.mode==="human"`；ai 行 `payload.actor === undefined` |
| UT-006 | human-gate 带 actor 同样提升（三键共存） | ✅ PASS | `{kind:"human-gate", anchor:"activation-approval", actor:"xu", verdict:"approved"}` | TAP `ok 34 "08-31 UT-006 …"`——`actor/anchor/verdict` 三键共存于 payload |
| UT-007 | openP0P1>0 → findings-open-p0p1 WARN | ✅ PASS | `findings={openP0P1:1,…}` + neutral 基线（空 gate/lifecycle） | TAP `ok 35 "08-31 UT-007 …"`——items 含 `kind:"findings-open-p0p1"`、`severity:"warning"`（偏离说明见 Issue #1） |
| UT-008 | openP0P1=0 / findings 缺失 → 无该探针 | ✅ PASS | 变体 A `{openP0P1:0}`；变体 B `null` | TAP `ok 36 "08-31 UT-008 …"`——两变体均无 `findings-open-p0p1` 项（缺参不炸） |
| UT-009 | test-like 门禁无 coverage.branches → coverage-unknown WARN | ✅ PASS | gate 事件（unit/api pass，无 coverage 键）+ chain 无 branches | TAP `ok 37 "08-31 UT-009 …"`——items 含 `kind:"coverage-unknown"` |
| UT-010 | 覆盖率有记录（branches=91）→ 无 coverage-unknown | ✅ PASS | 同 UT-009 输入 + `coverage.branches=91` | TAP `ok 38 "08-31 UT-010 …"`——无 `coverage-unknown` 项（非 test-like 豁免分支同断言） |
| UT-011 | formatFixRate：0.5→50% / null→unknown / 1→100% | ✅ PASS | 三输入 `0.5`、`null`、`1` | `test/unit/panel-findings-format.test.mjs` TAP `ok 1 "UT-011 formatFixRate…"`——`"50%"`/`"unknown"`（非 "0%"）/`"100%"` |
| UT-012 | findingsSummaryLine：文案 + null 可判空 | ✅ PASS | `{total:3,openP0P1:1,p0p1FixRate:0.5}`；`null` | TAP `ok 2 "UT-012 …"`——文案含 total 与未闭环数；`null → null` |

覆盖行：PASS 12 + FAIL 0 + BLOCKED 0 = **12**（= test-plan-unit.md 用例总数）。

## ③ 测试过程问题记录（Issue Log）

| # | 关联用例 | 问题现象（实际观察） | 是否阻塞 | 临时处置 | 根因 | 解决过程及代码修改 | 修复状态 |
|---|----------|---------------------|----------|----------|------|-------------------|----------|
| 1 | UT-007 / UT-009 | 冻结计划字面写 `severity === "warn"`；实现与测试断言用 `severity:"warning"` | 否 | 按 spec 断言（测试实跑通过） | 计划措辞用了 WARN 级 shorthand；`.trellis/spec/guides/dashboard-evidence-contract.md` AttentionItem 定义 severity ∈ {critical, warning, info}，且 status-source.js 既有 9 处 attention 项全用 `"warning"`，panel.jsx :1821 有 `warning→warn` tint 映射 | 2.1b check agent 判定为**正确偏离、不改代码**：「若对计划字面有异议应改计划而非代码」。处置：不改冻结计划（SHA 已冻结），偏离记录于本报告 + 集成报告，交付说明中呈报 | 记录在案（非缺陷） |
