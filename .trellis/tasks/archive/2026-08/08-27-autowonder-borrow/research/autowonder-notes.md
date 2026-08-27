# AutoWonder 源码调研笔记（已验证事实）

> 来源：aliyun/alibabacloud-landing-zone `ai-sdlc/auto-wonder`（v0.5.0）sparse clone 于 /tmp/alz，2026-08-27 分析。
> 本笔记只收「被本任务借鉴的机制」的原始证据，供 design/check 阶段对照。

## 1. 子代理/派发滞留补偿（→ US-001）

`src/main/java/com/aliyun/autowonder/dispatch/DispatchCompensationTask.java`：

- `@Scheduled(fixedDelayString = "${autowonder.dispatch.compensation.fixed-delay-ms:30000}")` 每 30s 扫四类卡死：
  - `PACKAGING_STUCK_MS = 5min`（容忍打包/OSS 延迟）
  - `UNACKNOWLEDGED_STUCK_MS = 2min`
  - `PAUSING_STUCK_MS = 2min`
  - `INFLIGHT_STUCK_MS = 60min`（ACKED/RUNNING 超时）
- 借鉴点：**按状态分类的时间阈值卡死扫描**。我们的对应物 = live.subagents running 条目的 startedMs 距今超过 stallMinutes（主会话 stall 已有 agentStatus 精化，子代理是空白）。

## 2. Handoff 打环熔断（→ US-002）

`DispatchService.hasReachedAutomaticHandoffLimit(tenantId, workitemId, sourceDispatchId, targetAgentId, maxRepeats)`：

- 取 workitem 全部 dispatch 行建 id→row 索引
- `resetBoundary` = sourceDispatchId 之前最近的 COMMENT_REWORK（人工返工重置计数边界）
- 统计 id ∈ (resetBoundary, sourceDispatchId] 且 agentId==target、且 handoff 父源 agentId==source 的重复次数
- `repeats >= maxRepeats` → 熔断
- 借鉴点：**环检测只看"末段窗口"，人工介入重置窗口**。我们简化为 jsonl 尾部后缀模式（无父子链可查——lifecycle dispatch 无 parent 字段，这是与 AW 的差异，勿照抄父源逻辑）。

## 3. 证据账本 + Beta 后验（→ US-003）

`evolution_evidence` 表列：`alpha, beta, posterior_mean, effective_sample_size, outcome, weight, idempotency_key, context_key, source_type, source_ref, dependency_group`

`BayesianActionPolicyLiteService`（evolution 包）：

```java
// One-posterior-standard-deviation upper bound is a compact Bayesian exploration rule:
explorationScore = posterior.mean() + Math.sqrt(posterior.variance());
```

- 借鉴点：**Beta(α,β) 计数后验，无需 ML 依赖**。AW 用 mean+1σ 做探索上界（选动作）；我们用 mean−1σ 做保守分（报告可信度）——方向相反，用途不同，公式同源。
- AW 每条证据带 `idempotency_key` 防重放——我们的对应物是 jsonl append-only + 聚合脚本幂等重跑（attribution.json 重写，数值不变）。

## 4. 记忆两阶段采纳（→ US-004）

`docs/mcp-memory-management.md`（关键语义）：

- 所有来源记忆一律 `PENDING → ADOPTED | REJECTED`；只有 ADOPTED 进入未来任务包
- scope 提升（AGENT→SQUAD→ORG）必须人工 review 执行：`POST /api/memories/{id}/review`
- 防偷换：幂等键命中"已采纳但内容不同"→ 拒绝 `MEMORY_ALREADY_REVIEWED (21006)`，不静默 upsert
- 借鉴点：**采纳指纹**。我们的对应物 = 采纳时记 sha256 入 task.json meta.specAdoptions；hash 漂移 = 未审变更。

## 5. Handoff 三语义（→ US-005）

`HandoffService` 类注释 + `SdlcDriver` 架空注释：

- SdlcDriver 注释原文："Dispatch completion no longer drives SDLC routing. SDLC is an agent-internal workflow/runbook... Any next owner is requested explicitly by the executor through TASK_HANDOFF"——**显式下一棒声明**
- HandoffService 注释：unresolved AGENT request → "assigned only to the workitem's configured human operator, so a completed digital-worker step cannot strand a workitem"；HUMAN 请求兜底链 "concrete numeric user id, then the workitem's assign-operator, then the tenant admin"——**不许晾死 + 兜底链**
- 配合 `hasReachedAutomaticHandoffLimit`——**重复上限**

## 6. repo_conclusion 结构（→ US-006）

`docs/autowonder-schema.sql` 表列：`purpose, key_business, upstreams, downstreams, summary_md, ai_session_id, version`（+ repo_id 外键、租户/审计标准列）

- 借鉴点：仓库认知五字段结构。我们落为 markdown 模板（无 DB）。

## 7. 我们侧已存在的等价物（避免重复建设）

| AW 机制 | 本仓库等价物 |
|---|---|
| 主任务 stall 扫描 | derivePhase stalled + agentStatus 精化（lib/status-source.js L1364-1391） |
| 回退熔断 | rollback_counter.py + circuit-breaker attention（scripts/ + status-source.js L1641） |
| 执行器在线降级链 | workflow 1.4/2.2b：agents 文件缺失 → trellis channel 派发失败 → 内联降级 |
| 执行日志诊断 | gate duration_ms/metrics + live durMs（已超额） |

## 8. 明确不抄的（含理由）

- WS 调度/Redis 在线表/checkpoint：多常驻执行器问题域，DSH 单会话无此痛点
- 任务包 capsule zip：trellis-before-dev 上下文注入已覆盖
- 贝叶斯决策全家桶（canary/trial arm/Thompson 采样）：平台规模才需要；v0 只取计数后验
- 61 表领域模型/钉钉集成/Squad 种子：平台功能非工程规范，marketplace 不收运行态
