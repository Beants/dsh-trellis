# Implement Plan — readiness 事件与锚点保真

执行顺序按依赖排列：先 marketplace（事件生产者），后 dsh-trellis（消费锚点），最后同步装副本并跑双仓验证。TDD：每个 AC 先写失败测试再实现。

## Step 1 — marketplace：gate 枚举扩展（AC-8 前半）

1. `workflows/ai-native-harness-dev/scripts/gate_result.py`：`VALID_GATES` 加 `"readiness"`；`DEFAULT_HARD_BY_GATE["readiness"] = False`。
2. 测试：现有 `tests/test_workflow_runtime.py` 补一条——`gate=readiness` 能落事件且 `hard=False`；未知 id 仍被拒（回归锚）。

## Step 2 — marketplace：activate() 前置 prd_confirmed（AC-7）

1. `evidence_activate.py`：加 `_prd_confirmed(task_dir) -> bool`（读 task.json meta，异常按 False）；`activate()` 在 status 检查后、plan 加载前调用，False → stderr 指引 + return 2。
2. 测试：tmp 仓库三路径——未确认（exit 2，task.json status 不变、无 before.json）；已确认（走通原路径）；meta 缺失（等同未确认）。

## Step 3 — marketplace：readiness_check.py（AC-6）

1. 新脚本：`--task <dir>`，按 design 判定矩阵重算，经 gate_result append 通道落事件（status=pass/fail，summary 列缺失项），exit 0/1/2。
2. 接线：`evidence_activate.activate()` 成功委托 `task.py start` 后调用 readiness_check（best-effort：其失败不回滚激活，只留 fail 事件）。
3. `workflow.md` 1.5 节补接线说明一行。
4. 测试：全绿矩阵 / 缺 prd_confirmed / 缺 design（复杂）/ 仅种子 jsonl / not_applicable（skipped 路径）。

## Step 4 — dsh-trellis：锚点词汇表 v1.1（AC-1/AC-2）

1. `lib/status-source.js` `stepAnchorHit`：加 `gateId`（latest-wins）+ `gateStatus`（gateId 从属）+ `jsonlRealEntries`（过滤式与 delivery_checklist 对齐）。
2. `test/unit/status-source.test.mjs` 新用例：四组（gateId 命中/不命中；gateStatus 过滤含 latest-wins；jsonlRealEntries 三态；ARRAY OR 组合）。

## Step 5 — dsh-trellis：map 行变更（AC-3/AC-4）

1. BUILTIN_PHASE_MAP 四行按 design 表改；1.5 行内注释说明事件生产者与「宁可吵」语义。
2. 新用例：构造含 readiness pass 事件的 gateEvents → deriveSteps 输出 1.5 done；仅种子 jsonl → 1.3 非 done；skipped 事件 → 2.1a done；research 目录 → 1.2 done 且 optional。

## Step 6 — 同步与双仓验证（AC-8 后半/AC-9）

1. marketplace 正本四文件 → 拷贝至本仓 `.trellis/workflows/ai-native-harness-dev/`（gate_result.py / evidence_activate.py / readiness_check.py / workflow.md）；`diff` 逐字节验证；`git status` 确认 .trellis/workflows 无新增跟踪变更。
2. 本仓 `npm test`；marketplace `python3 -m unittest discover -s tests`。
3. 手工冒烟：对本任务跑 readiness_check（应 fail——激活前）；激活流程走通后复跑（应 pass）。

## 边界与守护

- marketplace 写入在工作区外：每笔写操作走沙箱审批，失败即停并上报，不绕行。
- 不动 `delivery_checklist.py`（Non-Goal）。
- 提交策略：本仓单提交（含任务目录）；marketplace 留工作区改动不提交（Non-Goal）。
