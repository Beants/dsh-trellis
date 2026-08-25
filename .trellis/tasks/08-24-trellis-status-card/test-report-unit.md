# 单元测试报告 — trellis-status-card

## ① 总结（Summary）

- **本轮结论：通过。** `node --test test/unit/*.test.mjs` 25/25 全部通过（08-24 首跑，duration_ms ≈ 78）。
- 覆盖 `test-plan-unit.md` 场景 S1–S8 全部 26 个计划用例（UT-001…UT-026，其中 UT-013/014/015/016 合并进 glob 与 chain 路由用例组实现，逐条对应见下表）。
- **08-25 复核补记**：08-24 晚间修复轮追加 UT-027…UT-029（S9，协议字段口径与活动流合并，当时未同步方案/报告），08-25 check 轮复跑 `node --test "test/unit/*.test.mjs"` → `# tests 28 / pass 28 / fail 0`，三用例 PASS；方案已补 S9 条目。
- **08-25 GUI 首验回归补记**：用户在渲染页发现三处数据问题——①PRD 已按 `gate_prd_confirm.py --confirm` 确认却仍报 🔴（脚本落记 ISO 时间戳，`status-route.js` 内联复制的 `=== true` 判定不认，双实现漂移）；②baseline「通过」恒显 0（`Number(x ?? 0)` 把缺失字段伪造为 0）；③时间线仅显 UTC 时分。修复：meta 解析统一走 `readTaskMeta`（truthy 判定）、`passed` 缺失即 `null`（UI 渲染 `—`）、时间线改本地时区 `MM-DD HH:MM`（纯客户端）。新增 UT-030 + UT-007 扩展断言；复跑 `npm test` 44/44（unit 29 + api 15）。
- 关键风险：无未修复失败。`derivePhase` 的缺失检测语义在测试中被修正为「仅对已越过/正处于的段报缺失」（与 PRD R4 规则一致），对应 Issue Log #1。
- **建议放行：是**（单元层）。

## ② 逐用例结果表

| 用例 | 输入（实际） | 实际输出/证据 | 结果 |
| --- | --- | --- | --- |
| UT-001 坏行容忍 | 4 行字符串：2 合法 + `not json` + `{"schema":"x"}` | 返回 2 条事件，无抛错 | ✅ PASS |
| UT-002 字段规范化 | `{schema:1,status:"pass"}` 单行 | phase=check、hard=false、new_failures=0 | ✅ PASS |
| UT-003 汇总计数 | 5 行（3 pass / 1 fail hard / 1 warn） | pass=3 fail=1 warn=1 hardFailures=1 latestAt="t5" | ✅ PASS |
| UT-004 尾部截取 | 12 行事件，limit 20 与 5 | 12 条全保留；limit=5 时最新 5 条且新→旧排序 | ✅ PASS |
| UT-005 rollbacks 读取 | task.json 含 meta.rollbacks={implement,2} | {phase:"implement",count:2} | ✅ PASS |
| UT-006 无 rollbacks | task.json 无该字段 | null，不抛错 | ✅ PASS |
| UT-007 baseline 四计数 | 数组形态与数字形态两种 diff.json | 41/3/1/2 与 1/3/1/2 | ✅ PASS |
| UT-008 缺文件 | null 与 "not json" | 均 null | ✅ PASS |
| UT-009 精确指针优先 | 双指针 A/B，sessionId=A | task-a，source=session | ✅ PASS |
| UT-010 refuse-to-guess | 双指针无 sessionId | null/"none" | ✅ PASS |
| UT-011 单文件兜底 | 仅 X.json 无 sessionId | task-c/"session-fallback" | ✅ PASS |
| UT-012 legacy 与空态 | 仅 .current-task / 全空 | task-d/"legacy"；null | ✅ PASS |
| UT-013 always 必过 | 派发最小集（无 gates.json） | 含 require:"always" 的 code-review | ✅ PASS |
| UT-014 whenGrade 命中 | grade=complex vs light，node api | complex→required=true；light→false | ✅ PASS |
| UT-015 whenPaths × diff | diffFiles=["services/circle/x.ts"] vs ["src/x.ts"] | 命中→required+trigger；否则 false | ✅ PASS |
| UT-016 缺失推导最小集 | loadGatesNodes("/nonexistent","complex",["unit","api"]) | code-review+unit+api 三节点 | ✅ PASS |
| UT-017 gate-command 映射 | 一条 unit pass 事件（pnpm test · 8.2s） | status=pass，summary 含命令 | ✅ PASS |
| UT-018 external verdict 映射 | lifecycle external-verdict(approved) | status=pass，summary 含"Circle 通过" | ✅ PASS |
| UT-019 分级推导 | 无/design.md/+verification-contract.json | light→complex→high | ✅ PASS |
| UT-020 阶段缺失检测 | high 任务处于 implement；缺 design.md 等 | missing 含 plan 段 design.md；未来段 acceptance-matrix 不报 | ✅ PASS |
| UT-021 卡住判定 | before.json mtime 回拨 20min + fail 事件 → stalled=true；mtime 刷新 → false | 符合 | ✅ PASS |
| UT-022 PRD 待确认 | 真实临时目录含 prd.md，prdConfirmed=false | critical/prd-confirm | ✅ PASS |
| UT-023 熔断阈值 | count=3 vs count=2（阈值 3） | 有/无 critical circuit-breaker | ✅ PASS |
| UT-024 新增失败 | diff newFailed=2 + hardFail≥1 | critical/baseline-regression | ✅ PASS |
| UT-025 连败与卡住 | 连续 3 次 fail；stalled=true | 两条 warning 项均出现 | ✅ PASS |
| UT-026 安心态 | 无介入项且有活动 | 单条 ok/all-clear，标题含"无需介入" | ✅ PASS |

执行命令与原始输出：`node --test "test/unit/*.test.mjs"` → `# tests 25 / pass 25 / fail 0`（08-24 首跑；UT-027…029 追加后 08-25 复跑 28/28；UT-030 追加后 GUI 回归轮 29/29，fail 0）。

## ③ 测试过程问题记录（Issue Log）

|#|现象|根因与定位|修复（文件:行为）|状态|
|---|---|---|---|---|
|1|UT-020 首跑断言失败：期望 verify 段报 acceptance-matrix.md 缺失|测试预期违反了自身规则——PRD R4 明确"缺失只对已越过/正处于段生效"，而用例构造的任务停在 implement 段|修正 `test/unit/status-source-fs.test.mjs` UT-020 断言：改为断言 plan 段 design.md 缺失 + 断言未来段不报；被测代码无需改动|✅ 已解决|
|2|UT-022/023 抛 `The "path" argument must be of type string. Received undefined`|fixture 把 `...over` 整体展开到 synthesizeAttention 参数上，二次覆盖了已合并的 taskMeta（丢失 dir）|重写 `attentionFixture` 为 `{taskMeta: tmOver={}, ...rest}` 解构合并，taskMeta 不再被覆盖|✅ 已解决|
|3|UT-014/017 找不到节点：`Cannot read properties of undefined (reading 'required')`|chain 返回对象字段名为 `nodeId`（对齐 PRD R1 契约），测试误用 `n.id` 过滤|统一改为 `n.nodeId`（status-source.test.mjs 三处）|✅ 已解决|
|4|`node --test test/unit/` 目录形式在 node v22 报 MODULE_NOT_FOUND|node 22 的 --test 对目录参数解析为入口模块|evidence-plan.json 与 package.json scripts 改用 glob 形式 `test/unit/*.test.mjs`（node 内建 glob）|✅ 已解决|
|5|08-25 GUI 首验：PRD 已确认仍报待确认|`gate_prd_confirm.py --confirm` 落记 ISO 时间戳而非布尔；`lib/status-route.js` 内联复制了一份 meta 解析（`=== true` 严格判定），与 `readTaskMeta` 双实现漂移，首修只改了 status-source.js 一处|删除 status-route.js 内联解析，统一 `readTaskMeta(taskMetaRaw ?? "")`（truthy 判定 + null/坏 JSON 降级）；沉淀 spec `dsh-plugin/status-data-contract.md`；UT-030/IT-015 回归|✅ 已解决|
|6|baseline 卡「通过」恒显 0|diff.json（baseline.py 产出）不携带 `passed` 字段，`Number(diff.passed ?? 0) || 0` 把 unknown 伪造为 0，违反「缺失=unknown」协议|`summarizeBaselineDiff` 缺失即返回 `null`；panel.jsx `BaselineCards` null 渲染 `—`；UT-007 补断言|✅ 已解决|

> 备注：Issue #1 属测试预期错误而非产品缺陷；#4 同时修正了 after 快照首采时的假失败（见集成报告关联说明）。
