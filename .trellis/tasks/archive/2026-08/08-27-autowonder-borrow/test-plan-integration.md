# Integration Test Plan: AutoWonder 借鉴落地

框架：JS 集成用例落在 `test/api/*.test.mjs`（node --test，起真实 route handler + 临时 Trellis 目录）；Python 集成用例落在 `workflows/ai-native-harness-dev/tests/test_evidence_posterior.py` 的 CLI 端到端方法（unittest + tempfile 完整项目布局）。无浏览器 E2E（状态卡无新交互面，新 attention 条目走既有通用渲染——not_applicable 理由：零新 UI 契约）。

## IT-001 /api/status 端到端产出 subagent-stall [US-001 AC1/AC5]

- 端点：GET `http://127.0.0.1:<ephemeral>/trellis-card/api/status?cwd=<tmp>&sessionId=<sid>`
- 环境：local（node --test 进程内）
- 步骤：
  1. 临时目录建 `.trellis/workflow.md` + task 目录（task.json status=in_progress）
  2. liveProvider 桩：read() 返回 available:true + subagents=[{seq:7,status:"running",startedMs:Date.now()-20*60000,inPreview:"实现滞留检测"}]，agentStatus:"running"
  3. 请求端点，断言: `payload.attention` 存在 `kind==="subagent-stall"` 条目；`payload.live` 其余字段原样
  4. 同一 payload 二次 append（模拟重复轮询同数据）→ 断言: 无重复条目
- 判据：attention 条目存在且唯一；live 隔离契约（US-001 AC4）由既有 api 用例回归

## IT-002 live 关闭时零侵入 [US-001 AC4]

- 步骤：
  1. getConfig 返回 `{liveExecution:false}`
  2. 断言: payload 无 `live` 键 → 自然无 subagent-stall 条目
- 判据：`"live" in payload === false`

## IT-003 /api/status 端到端产出 rework-loop [US-002 AC1]

- 步骤：
  1. 临时 task 目录写 lifecycle-events.jsonl：7 行 dispatch（implement/check 交替，schema:1/kind/role/status 齐全）
  2. 请求端点，断言: attention 含 rework-loop；prd-confirm 等既有条目同请求共存不受排挤
- 判据：kind 存在 + 既有条目仍在

## IT-004 evidence_posterior CLI 端到端 [US-003 AC1/AC4/AC5]

- 脚本：`python3 scripts/evidence_posterior.py --task <tmp-task> --task-root <tmp>`
- 步骤：
  1. make_project 布局（抄 test_report_store.py 手法）：gate-result.jsonl 3 行（gate=unit pass/pass/fail，evidence 数组含 ".trellis/spec/guides/x.md"）
  2. 运行 CLI，断言: exit 0；attribution.json byGate["unit"] = n3/p2/f1；byEvidence 含该 spec 路径键
  3. 再跑一次（幂等重跑），断言: attribution.json 重写成功且数值不变
- 判据：returncode 0 + 数值断言

## 覆盖矩阵

| AC | 用例 |
|---|---|
| US-001 AC1/AC4/AC5 | IT-001/002 |
| US-002 AC1 | IT-003 |
| US-003 AC1/AC4/AC5 | IT-004（AC4 缺文件分支已在 UT-013，AC5 只读在 UT-016，端到端复核） |
| US-004/005/006 | not_applicable：纯文档协议，无运行时行为可集成验证；US-005 AC2 由 Step 11 全量回归保证 |
