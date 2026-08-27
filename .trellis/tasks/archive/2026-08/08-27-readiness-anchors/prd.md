# readiness 事件与锚点保真——1.5 门禁闭环

## Problem

2026-08-27 审计（session-e4facd09 三轮追问 + 本仓代码核验）确认：workflow 1.5「完成条件」是 Phase 1 的纸面清单——无执行入口、无留痕事件、面板锚点 `track:false`。且同批发现 3 个相邻锚点失真：

- **1.3 假完成**：锚点只查 `implement.jsonl` 文件存在，而 `task.py create` 即播种 `_example` 种子行（`common/task_store.py` L167-173），任务刚建 1.3 就亮 ✓，违背 workflow.md L654「仅 seed 不算就绪」。
- **2.1a 假未完成**：not_applicable 任务永无 `before.json`，execute 段 2.1a 永远 ○；1.4 已有 OR 兜底而 2.1a 无对称分支。
- **1.2 白挂**：`research/` 目录存在性可直接锚定（1.5 表格自己写着「research/ 有 artifact」），却保持 track:false。

脚本侧另有 2 个强度缺口：`evidence_activate.activate()` 不查 `meta.prd_confirmed`（未确认即可激活进 Phase 2）；「测试分级」行零机器校验。

归属切分：1.3/2.1a/1.2/1.5 显示与锚点词汇表在本仓 dsh-trellis；readiness 事件生产者、激活前置、gate 枚举、workflow.md 接线归 marketplace 正本（`ai-native-trellis/marketplace`），本仓 `.trellis/workflows/` 装副本同步（gitignored，重装即丢，故正本必须同改）。

## Goal

- 激活成功后，`gate-result.jsonl` 出现一条 `phase=plan, gate=readiness, status=pass` 事件；dsh-trellis 面板 1.5 步骤由「？」变 ✓。
- `prd_confirmed` 未落账时 `evidence_activate.py` 拒绝激活（退出码 2），不产生 status 翻转。
- 刚 create 的任务（仅种子 jsonl）面板 1.3 显示非 done；curate 后变 done。
- not_applicable 任务 execute 段 2.1a 经 baseline-skipped 事件显示 done。
- 两仓测试套件维持全绿（dsh-trellis 279+、marketplace 168+，新增用例计入）。

## Users / Stakeholders

- **AI 执行者**（本工作流的主要用户）：面板步骤状态可信，不再被假 ✓ 误导跳步。
- **人（评审/交付）**：1.5 通过与否有 append-only 事件可查，交付 checklist 不再是缺项的第一发现点。
- **dsh-trellis 面板消费方**（status-data-contract 冻结面的下游）：锚点维度扩展为纯增量，不破坏既有 payload。

## Acceptance Criteria

### US-1 dsh-trellis 锚点保真

- [ ] AC-1 `stepAnchorHit` 支持 `gateId`（精确匹配 gate 事件的 gate 字段）与可选 `gateStatus` 过滤维度；含单测（命中/不命中/状态过滤/与 ARRAY OR 组合）。
- [ ] AC-2 `stepAnchorHit` 支持 `jsonlRealEntries` 探针：目标 jsonl 存在且含 ≥1 条非 `_example` 非空行；含单测（种子文件不算/真实条目算/文件缺失不算）。
- [ ] AC-3 BUILTIN_PHASE_MAP：`1.5` 行由 `track:false` 改为 `evidence: {gatePhase:"plan", gateId:"readiness", gateStatus:"pass"}`。
- [ ] AC-4 BUILTIN_PHASE_MAP：`1.3` 行改用 `jsonlRealEntries`（implement.jsonl）；`2.1a` 行改 OR：`[{artifact:"baseline/before.json"}, {gateId:"baseline", gateStatus:"skipped"}]`；`1.2` 行改 `{artifact:"research"}`（保留 optional 渲染）。
- [ ] AC-5 既有 `test/unit/status-source.test.mjs` 全部通过，`phases/steps` payload 投影字段与取值域不回缩（status-data-contract 冻结面增量兼容）。

### US-2 marketplace 脚本硬化（正本 + 装副本同步）

- [ ] AC-6 新增 `scripts/readiness_check.py --task <dir>`：从正本事实实时重算 1.5 九项（prd 存在/用户确认/plan 契约/测试分级/激活态/before 或 skipped/design+implement（复杂）/research（推荐，仅 WARN）/jsonl 真实条目），append 一条 `phase=plan, gate=readiness` 事件（pass/fail 随重算结果），退出码 0=pass / 1=fail / 2=输入错误。
- [ ] AC-7 `evidence_activate.activate()` 前置 `meta.prd_confirmed` 检查：未确认 → 打印指引（`gate_prd_confirm.py --confirm`）并退出 2，不采快照不委托 start。
- [ ] AC-8 `gate_result.py` 的 `VALID_GATES` 增加 `"readiness"`，`DEFAULT_HARD_BY_GATE["readiness"]=False`（soft 语义：留痕与早暴露，不与 lint/test 同级熔断）；`workflow.md` 1.5 节补一行接线说明；本仓装副本与正本逐字节一致（diff 为空）。
- [ ] AC-9 marketplace 测试套件新增 readiness/precheck 用例并通过；dsh-trellis 侧 `npm test` 全绿。

## Non-Goals

- 不改 delivery_checklist 的 jsonl WARN 级强度（平台感知缺失是可解释宽松，另任务处理）。
- 不做 2.2b 条件锚点（适用性依赖 verification-contract 存在性，超 v1 词汇表，误报代价高于现状）。
- 不做 2.3 回滚嵌套 taskField、3.3 跨目录锚点（生产者缺失，另起任务）。
- 不改面板渲染组件（StepRow 五状态已够表达，仅数据侧变化）。
- 不在 marketplace 仓库做 git commit/推送（工作区外仓库，改动留待用户在该仓评审提交）。
- 不实现「测试分级」的机器校验生产者（readiness_check 先以 evidence-plan commands 覆盖度近似，分级字段生产者另立任务）。

## Constraints

- 锚点维度扩展必须保持纯函数可测（stepAnchorHit 不引入新 IO 形态——jsonlRealEntries 读文件与 artifact 探针同模型）。
- readiness 事件必须走 `gate_result.py` append-only 通道，不得另立文件。
- 装副本同步后 `git status` 不得出现 .trellis/workflows 变更（gitignored 验证点）。
- evidence-plan 命令须在 dsh-trellis 根可执行（跨仓命令用相对路径 `../ai-native-trellis/marketplace/...`）。
- marketplace 仓库写入在本会话工作区之外，每笔写入需沙箱审批（用户已知情）。
