# 单元测试报告 — 测试数据上板 (08-28-test-data-dashboard)

> Check Agent 复核版。执行器：Check Agent（DSH subagent）；命令：`node --test test/unit/*.test.mjs`、`npm test`。

## 一、总结

单元层全量通过：`node --test test/unit/*.test.mjs` → **208 pass / 0 fail**（新增文件 `test/unit/status-test-data.test.mjs` 贡献 13 例，其中 UT-001..012 + UT-006b）。全仓 `npm test` → **303 pass / 0 fail**。四个测试场景组（S-U1 链计数与来源 / S-U2 活动流行 / S-U3 探针规则 / S-U4 testData 装载）全覆盖，PRD US-001/002/005 的 AC 与 §5.2 装载三态逐条被测试钉住。

复核结论（代码走查 + 直接执行）：

- `evaluateChain` 输出 `counts`/`provenance` 为条件携带（`numericMetrics` 要求 passed/total 均为有限数字，杜绝畸形 metrics 出占位 0）；Check Agent 另以旧 schema 事件（完全无 metrics 键）直接调用 `evaluateChain` 验证：output 仅 `{summary, ts, source}`，无 `counts`/`provenance` 键 — **旧任务 chip 外观零变化（US-001 AC-4）实测成立**。
- 探针三态（unknown / inline / parsed）+ 两个静默条件（无 evidence-plan / 无 test-like id）+ 无 pass 事件分支（UT-006b）全部有断言；与 Python `delivery_checklist.py` 探针逐条件比对：判定顺序（无 pass 事件 → flagged；无 metrics dict 或 `metrics_source != "parsed"` → flagged）语义一致，同 fixture 行为一致由 UT-006..009 钉住。
- `isTestLikeKey` 采用 substring "test" 规则（与 Python `baseline._is_test_like_key` 对齐，非 startsWith），UT-009 真值表含大小写（`E2E-Tests` → true）与反例（`lint/typecheck/build/readiness/baseline` → false）。
- `loadTestData` 三态（双源齐装 / 单源省键 / 损坏-空-双缺 → null）与 UT-402 duality 契约（`testData` 外键恒在、内键条件省略）一致。

复核中未发现单元层缺陷；唯一修复（IT-001e 补 mtime 断言）在集成层，见 test-report-integration.md。

## 二、逐用例表

| 用例 | 结果 | 断言要点（复核确认） |
|------|------|---------------------|
| UT-001 parsed 出 counts+provenance | ✅ PASS | `{passed:195,total:195}` + `provenance==="parsed"` |
| UT-002 inline 出 counts+provenance | ✅ PASS | counts 照出、`provenance==="inline"` |
| UT-003 无/畸形 metrics 不出键 | ✅ PASS | `"counts" in output === false`（含非数字 metrics 反例） |
| UT-004 活动流行追加计数 | ✅ PASS | `/· 12\/14 · inline$/`；无 metrics 与非 test-like（lint）行不变 |
| UT-005 既有活动流断言不变 | ✅ PASS | 三类合并 ts 排序 + `unit pass · 0.5s` 原格式 |
| UT-006 探针 WARN（unknown/inline） | ✅ PASS | severity warning、title 含 id 与「仅自报/未知」 |
| UT-006b 无 pass 事件也触发 | ✅ PASS | 仅缺事件的 `api` 进 WARN、已 parsed 的 `unit` 不进 |
| UT-007 探针沉默（全 parsed） | ✅ PASS | 0 项 |
| UT-008 探针静默（无 plan / 无 test-like） | ✅ PASS | 两分支均 0 项 |
| UT-009 test-like 词表真值表 | ✅ PASS | 正例 9 项含 `skill-tests`/`E2E-Tests`，反例 6 项 |
| UT-010 testData 两源齐装 | ✅ PASS | `totalCases==509` + `attribution.byGate` 存在 |
| UT-011 单源缺失省键 | ✅ PASS | 双向：仅 report / 仅 attribution 各省对应键 |
| UT-012 损坏/空/双缺容错 | ✅ PASS | `"{oops"`、`testStats:{}`、双缺 → 均 null 不抛错 |
| npm test（全仓回归） | ✅ PASS | 303 pass / 0 fail（284 基线 + 19 新增全绿） |

## 三、问题记录

| # | 级别 | 描述 | 状态 |
|---|------|------|------|
| 1 | 记录 | 集成测试 IT-001e 名称声称「快照 mtime」但原实现仅比对内容（见集成报告 #1） | 已修复（集成层） |

无未修复单元层问题。已接受的偏差（净差语义旁注、D6 attribution 落点 panel、substring 规则）与实现一致，不作问题计。
