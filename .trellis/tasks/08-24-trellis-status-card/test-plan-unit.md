# 单元测试方案 — trellis-status-card

> 依据 `.trellis/contracts/test-design.md`。全部用例为 **Unit 级**：纯函数、无网络、无真实服务器；文件系统依赖以字符串输入或临时目录注入。
> 来源需求映射见各用例 `来源` 字段（AC 编号对应 `prd.md` Acceptance Criteria）。
> 自动化方式统一为 **API-Script**（node:test 脚本，从项目根目录 `node --test test/unit/` 执行）。

## 测试场景集合

| 场景 | 覆盖用例 | 对应模块 |
| --- | --- | --- |
| S1 gate-result.jsonl 解析与汇总 | UT-001…UT-004 | `lib/status-source.js` parseGateResultJsonl / summarizeGates |
| S2 回退熔断状态读取 | UT-005…UT-006 | readRollbacks |
| S3 baseline diff 计数汇总 | UT-007…UT-008 | summarizeBaseline |
| S4 会话→任务解析链 | UT-009…UT-012 | resolveActiveTask |
| S5 验证链必过性判定 | UT-013…UT-016 | evaluateChain |
| S6 验证链节点输出映射 | UT-017…UT-018 | chainNodeOutput |
| S7 阶段推导与缺失检测 | UT-019…UT-021 | derivePhase |
| S8 介入收件箱规则引擎 | UT-022…UT-026 | synthesizeAttention |
| S9 协议字段与活动流合并（08-24 晚间修复轮追加） | UT-027…UT-029 | parseGateResultJsonl / verdict 映射 / buildActivity |
| S10 prd_confirmed 形态契约（08-25 GUI 首验回归追加） | UT-030 | readTaskMeta / summarizeBaselineDiff（UT-007 扩展断言） |

## 用例

### UT-001 坏行容忍
- 来源：AC4（解析器）
- 步骤：输入含 `[合法事件, "not json", {"schema":"x"}, 合法事件]` 的四行字符串 → 返回长度 2 的合法数组，无抛错。
- 判据：`events.length === 2` 且两元素 `status` 为合法枚举。

### UT-002 字段规范化
- 来源：AC4
- 步骤：输入缺省 `phase/hard/new_failures` 的事件行 → 输出补默认值 `phase="check"`、`hard=false`、`new_failures=0`。

### UT-003 汇总计数
- 来源：AC2/AC4
- 步骤：5 条混合 status（3 pass、1 fail(hard)、1 warn）→ `{pass:3, fail:1, warn:1, skipped:0, hardFailures:1}`，`lastTs` 取最大 ts。

### UT-004 尾部截取
- 来源：AC2
- 步骤：12 条事件 + limit=20 → recentEvents 保持新→旧顺序且 ≤20；limit=5 时只留最新 5 条。

### UT-005 正常读取 rollbacks
- 来源：AC7
- 步骤：task.json 含 `meta.rollbacks={phase:"implement",count:2}` → 读出 `{phase:"implement",count:2}`。

### UT-006 无 rollbacks 字段
- 步骤：task.json 无 meta.rollbacks → 返回 null（不抛错）。

### UT-007 四计数
- 来源：AC2
- 步骤：diff.json `{passed:41, existingFailed:3, fixed:2, newFailed:[…2 项]}` → `{passed:41, existingFailed:3, fixed:2, newFailed:2}`。
- 补充（08-25 GUI 回归轮）：diff.json **无 `passed` 字段**（baseline.py 实际产出形态）→ `passed=null`（缺失=unknown，不伪造 0）。

### UT-008 缺文件
- 步骤：diff.json 不存在 → baseline=null。

### UT-009 精确会话指针优先
- 来源：AC7/R1
- 步骤：临时目录造 `.trellis/.runtime/sessions/A.json`(→taskA) 与 `B.json`(→taskB)，sessionId=A → 返回 taskA，source="session"。

### UT-010 双指针且无身份 refuse-to-guess
- 步骤：同上但 sessionId 缺省 → task=null，source="none"（不猜）。

### UT-011 单文件兜底
- 步骤：sessions 目录仅一个 X.json(→taskC)，无 sessionId → taskC，source="session-fallback"。

### UT-012 legacy 兜底与空态
- 步骤：a) 仅 `.trellis/.current-task`→taskD → source="legacy"；b) 全部缺失 → null/"none"。

### UT-013 always 必过
- 来源：AC9/R7
- 步骤：node `{require:"always"}` → required=true 与分级无关。

### UT-014 whenGrade 分级命中
- 步骤：grade=complex、node `whenGrade:["complex","high"]` → true；grade=light → false。

### UT-015 whenPaths × diff 命中
- 步骤：node `whenPaths:["services/circle/**"]`，diff 文件列表含 `services/circle/a.ts`（minimatch 语义）→ true；仅 `src/x.ts` → false。

### UT-016 gates.json 缺失推导最小集
- 步骤：无 gates.json、分级=complex、evidence-plan 含 unit/api 命令 → 推导出 code-review+unit+api 三节点，不抛错。

### UT-017 gate-command 状态映射
- 来源：AC10
- 步骤：gate-result 有 commandId=unit 的 pass 行 → status="pass"，output.summary 含命令与耗时；只有 fail 行 → status="fail"。

### UT-018 review/external verdict 映射
- 步骤：lifecycle-events 含 `kind:"external-verdict"`(circle-review, verdict:"approved") → 该节点 status="pass"、output.summary 含 verdict；无记录 → "pending-required"。

### UT-019 分级推导
- 来源：R7
- 步骤：有 design.md→complex；再放 verification-contract.json→high；仅 prd.md→light。

### UT-020 阶段缺失检测
- 来源：AC10
- 步骤：status=in_progress（已越过激活）且 before.json 存在 → missing 不含激活段；删除 acceptance-matrix.md 且 grade=high → missing 含 `{step:"verify",artifact:"acceptance-matrix.md"}`；未越过的未来段不报缺失。

### UT-021 卡住判定
- 来源：AC8
- 步骤：lastActivityAt=now-20min 且存在未解决失败 → stalled=true；活动 2 分钟前 → false。

### UT-022 PRD 待确认 critical
- 来源：AC2
- 步骤：prd.md 存在且 meta.prd_confirmed=false → attention 含 `{severity:"critical", kind:"prd-confirm"}`。

### UT-023 熔断阈值触发
- 步骤：rollbacks.count=3、threshold=3 → critical 熔断项；count=2 → 无该项。

### UT-024 新增失败未解决
- 步骤：diff.newFailed=2 且 hardFailures≥1 → critical 项。

### UT-025 连败与卡住 warning
- 步骤：最近连续 fail=2 → warning「连败」；stalled=true → warning「疑似卡住」。

### UT-026 安心态
- 步骤：无任何介入项且有活动 → attention=[{severity:"ok", …安心态}]，非空数组。

### UT-027 canonical resolved_failures 字段（协议 schema）
- 来源：gate-result 协议字段口径（dashboard-evidence-contract）
- 步骤：gate-result 行带 `resolved_failures` 变体 → 汇总输出 canonical 字段名。

### UT-028 verdict 协议枚举大小写与 not_applicable
- 步骤：lifecycle external-verdict 的 verdict 取 approved/Approved/not_applicable → 状态映射一致且 not_applicable ⊘。

### UT-029 活动流合并三类事件新→旧
- 步骤：gate/lifecycle/产物落盘三类行混合 → 合并去重后按 ts 新→旧排序。

### UT-030 prd_confirmed 三形态 truthy 判定（08-25 GUI 首验回归追加）
- 来源：AC2/AC10；spec `dsh-plugin/status-data-contract.md`
- 步骤：meta.prd_confirmed 取 `true` / ISO 时间戳 `"2026-08-25T03:17:09+00:00"`（`gate_prd_confirm.py --confirm` 落盘形态）/ 缺失与 `false` → 前两者 `prdConfirmed=true`（truthy，禁写 `=== true`），后者 false；坏 JSON / JSON null 输入安全降级不抛错。

## 验证基线

命令：`node --test test/unit/`；判据：全部用例 exit 0。任何一条失败即该场景 FAIL，阻塞进入 2.2。
