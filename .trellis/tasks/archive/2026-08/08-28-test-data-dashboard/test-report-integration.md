# 集成测试报告 — 测试数据上板 (08-28-test-data-dashboard)

> Check Agent 复核版。执行器：Check Agent（DSH subagent）；命令：`node --test test/api/*.test.mjs`、`npm run build:client`、`npm test`、`python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests`、`git status --short` / `git diff --stat`。

## 一、总结

集成层与全量回归全部通过，**负面域声明（PRD §4 关键检查）实测成立**：

- `node --test test/api/*.test.mjs` → **95 pass / 0 fail**（新增 `test/api/status-test-data.test.mjs` 6 例：IT-001a..e + IT-002）。
- `npm test` → **303 pass / 0 fail**。
- `npm run build:client` → exit 0；`lib/client.js`（150.8kb）含标记 `test-count-provenance`（grep 命中）。
- `python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests` → **Ran 225 tests / OK (skipped=1)** — 模板域零影响。
- **负面域声明**：`git status --short` 仅 4 个插件域文件改动（lib/client.js、lib/status-route.js、lib/status-source.js、src-client/panel.jsx）+ 2 个新测试文件 + 1 个未跟踪任务目录 `.trellis/tasks/08-28-test-data-dashboard/`；`git diff --stat -- .trellis/` 为空（任务目录本身未跟踪，不在 diff 内）；`git diff` 中 **无任何 `.py` 文件**。✅ 模板域与 Python 均未触碰。

探针实现复核（matrix #7）：JS 侧 `synthesizeAttention` 三态（最新 pass 事件无 metrics → unknown；`inline` → 仅自报；`parsed` → covered）与静默条件（无/损坏 evidence-plan → catch 静默；无 test-like id → flagged 为空不出项）与 PRD US-005 mermaid 图逐分支一致。**交叉注释**：JS→Python 方向成立（status-source.js 探针注释明确指向 `delivery_checklist.py` artifact-first probe）；Python→JS 方向**无显式回指**（delivery_checklist.py:317 的探针注释只提 "same pattern as the lifecycle WARN probe above"，未提 JS 侧镜像）——见问题 #2，因 .trellis 不可改而记录不修。

旧任务行为（matrix #8）：Check Agent 以旧 schema 事件（完全无 metrics 键）直接调 `evaluateChain`，output 仅 `{summary, ts, source}`，无 `counts`/`provenance` 键，chip 纯增量渲染成立。

只读契约（matrix #9）：Check Agent 对三个真实归档任务的 report/attribution/gate-result 六文件快照 mtime（`stat -f %m`），自行调用 `computeStatus` 三次后 diff 比对 → **MTIMES UNCHANGED**。另发现 IT-001e 测试名实不符（只比内容未比 mtime），已在本域修复并回归（API 95/0、npm 303/0、build:client exit 0）。

## 二、逐用例表（含执行器注记）

| 用例 | 结果 | 断言要点（执行器注记） |
|------|------|----------------------|
| IT-001a 真实归档 test-counts-artifact-first | ✅ PASS | `totalCases==284`、`bySuite.unit==195`、runs 含 parsed、attribution 键省略（该任务 evidence_posterior 走 --markdown print-only 未落 attribution.json — 已裁决偏差 1）、chain 节点 counts `{195,195}`+parsed、探针 0 项、活动流行 `· 195/195 · parsed` |
| IT-001b 真实归档 pyunit-test-like | ✅ PASS | `totalCases==509`、`bySuite.pyunit==225`、runs 含 parsed |
| IT-001c 真实归档 metrics-provenance | ✅ PASS | `attribution.byGate` 含 unit/api/pyunit/baseline/readiness 五门禁 |
| IT-001d 对照组 tmp inline-only | ✅ PASS | WARN 项存在、severity warning、title 含 `unit`；无 report/attribution → `payload.testData === null`（UT-402 duality：外键恒在任务分支、内键条件省略） |
| IT-001e 只读契约 | ✅ PASS（修复后） | **原版仅比对内容**；Check Agent 已改为内容 + mtimeMs 双快照、覆盖三个归档任务六文件（report/attribution/gate-result）× 前后 `computeStatus` 调用 |
| IT-002 bundle 标记 | ✅ PASS | `测试统计`/`归因后验`/` passed`/`parsed`/`inline`/`净增`/`test-count-provenance` 七标记齐 |
| IT-002 build:client | ✅ PASS | exit 0，150.8kb；Check Agent 修复后再次重建仍 exit 0 |
| IT-002 npm test | ✅ PASS | 303 / 0 |
| IT-002 pyunit 回归 | ✅ PASS | Ran 225 / OK (skipped=1) — 模板域未触碰的实证 |
| IT-002 git 触及面 | ✅ PASS | 仅白名单 4 文件 + 新测试；`.trellis/` 除未跟踪任务目录外零改动；无 .py 改动 |

## 三、问题记录

| # | 级别 | 描述 | 状态 |
|---|------|------|------|
| 1 | 修复 | `test/api/status-test-data.test.mjs` IT-001e 测试名声称「快照 mtime」但只 `readFileSync` 比内容，mtime 契约无断言 | **已修复**：改为内容 + `statSync().mtimeMs` 双快照，覆盖 IT-001a/b/c 三归档任务的 report/attribution/gate-result 六文件；修复后 API 95/0、npm 303/0、build:client exit 0 复验通过 |
| 2 | 记录 | 探针交叉注释仅单向：status-source.js 明确指向 delivery_checklist.py 探针，但 Python 侧（delivery_checklist.py:317-323，前任务产物）未回指 JS 侧镜像，PRD US-005 AC-4 的「两侧注释互引」只成立一半 | **不修**：补 Python 注释需改 `.trellis/`（本任务 §4 禁改 + Check Agent 自修权限排除）；建议主会话在下一次模板域任务中补一行回指注释 |
| 3 | 记录 | IT-001 fixtures 横跨三个真实归档任务（test-plan-integration.md 原引单档案数字有误） | 已裁决偏差 1，测试文件头注释已如实记载，行为与文档一致 |
| 4 | 记录 | `.trellis/spec/guides/baseline-and-gate-result-protocol.md` 本地 commit 状态、pyunit/skill-tests parity 旧注 | 范围外（主会话处理 git；parity 注已登记） |
