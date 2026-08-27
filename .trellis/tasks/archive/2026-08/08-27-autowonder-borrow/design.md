# Design: AutoWonder 借鉴落地

## 1. 插件侧（dsh-trellis）

### 1.1 C1 子代理滞留（session-log.js）

`buildLiveAttentionItems(parse, opts = {})` 加可选第二参 `{ nowMs, stallMinutes = 15 }`：

- 遍历 `parse.subagentCalls`（非 live.subagents——函数入参是 parse 结果，与 retries/interrupted 同源）
- 条件：`status === "running" && startedMs != null && nowMs - startedMs >= stallMinutes * 60000`
- 产出 item：`{ kind:"subagent-stall", turn:null, step:seq, minutes, inPreview, childId }`
- `nowMs` 缺省（undefined/非有限数）→ 整段跳过（向后兼容：现有单测不传 opts 行为不变）
- 去重天然成立：subagentCalls 每 seq 一条 entry

`appendLiveAttention(payload, live, opts)` 加第三参 `{ nowMs, stallMinutes }` 透传；kind 映射新增分支：
`subagent-stall` → `{ severity:"warning", kind:"subagent-stall", turn:null, step:item.step, title:`子代理运行超 ${minutes} 分钟${inPreview ? `：${inPreview}` : ""}`, action:"确认子代理是否仍在推进；无响应则介入或中断", evidence:"会话日志 tool/call startedMs" }`

调用点 `status-route.js` handler：`appendLiveAttention(payload, live, { nowMs: Date.now(), stallMinutes: cfg.stallMinutes })`（cfg 已在该作用域解构）。

**错误路径**：buildLiveAttentionItems 是纯函数，输入来自已 try/catch 的 live.read，无新增 IO——无需额外隔离。

### 1.2 C2 dispatch 环检测（status-source.js）

`synthesizeAttention` 签名加 `lifecycleEvents = []`（默认空数组，既有调用/单测不传则规则静默）。调用点 `computeStatus` 把已解析的 lifecycleEvents 传入。

新规则（放在 circuit-breaker 规则之后、stalled 之前，均为 warning）：

```
dispatches = lifecycleEvents.filter(kind==="dispatch")  // jsonl 顺序即时间序
// 规则 A: 同角色连续 BLOCKED
从尾向前扫，统计最长同 role 且 status==="BLOCKED" 后缀 run；run >= circuitBreakerThreshold
  → kind:"dispatch-blocked-run"，title 含角色名与连续次数
// 规则 B: 双角色严格交替
从尾向前扫，找最长后缀满足 role 严格交替（a,b,a,b,...）且只含两个不同角色；
suffixLen >= 2 * circuitBreakerThreshold 且交替真实往返（首尾角色不同保证整环）
  → kind:"rework-loop"，title 含两角色与往返数，action 指向 trellis-break-loop
```

- BLOCKED 后缀里 status 混有非 BLOCKED 即断开（连续定义）
- 交替后缀中每个元素 status 任意（DONE 也算一棒——环的是派发结构，不是结果）
- 两规则独立判定，可同时命中
- 无 dispatch 事件 → 两条规则零输出，其余 attention 分支不动

**数据流**：`/api/status` → computeStatus(已解析 lifecycleEvents) → synthesizeAttention → attention[] → 既有 AttentionItem 通用渲染（severity=warning，无 kind 白名单，已核实 panel.jsx L1299）。

### 1.3 不做的事（显式）

- 不加 UI 组件/不重build客户端：新 kind 走通用渲染
- 不改 Config schema：阈值复用 stallMinutes / circuitBreakerThreshold

## 2. 工作流模板侧

### 2.1 B1 evidence_posterior.py

新文件 `scripts/evidence_posterior.py`，与 gate_result.py 同居 scripts/（import task_resolver 同款路径处理）。CLI：

```
--task <task-dir-or-id> [--task-root <path>] [--markdown] [--min-events N(默认1)]
```

核心（纯函数便于单测）：

```python
def aggregate(events) -> dict[str, GateStat]      # 按 gate 分组 {n,pass,fail,warn,skipped}
def posterior(stat) -> {posteriorMean, posteriorSd, ess, conservativeScore}
    # α = pass+1, β = fail+1; mean = α/(α+β); sd = sqrt(αβ/((α+β)²(α+β+1)))
    # ess = α+β; conservativeScore = mean - sd
def evidence_tokens(events) -> dict[str, GateStat]  # evidence[] 非空字符串 token 聚合，同一统计
```

- 读 gate-result.jsonl：逐行 json.loads，损坏行跳过计数 `skippedLines`，不入聚合
- 事件计入条件：status ∈ {pass,fail,warn,skipped}（normalizeGateEvent 语义对齐：非白名单 status 的行跳过并计入 skippedLines——与 JS 侧 normalizeGateEvent 丢行行为一致）
- 写 attribution.json：原子写（tmp+rename，抄 report_store.py 手法）；`--markdown` 只打 stdout 不写文件
- gate-result.jsonl 缺失 → 视为空事件列表，exit 0 写空 attribution.json
- exit 2：task 解析失败 / --min-events 非正整数
- `--min-events`：n < N 的键过滤出 byGate/byEvidence（噪声抑制，默认 1 = 不过滤）

### 2.2 B2 spec-staging-adoption.md（references/ 新文档）

协议内容四块：(1) staging 目录布局与 frontmatter（status/sourceTask/scope）；(2) 采纳/拒绝动作定义（人工 review → git mv + status 改 adopted；拒绝留档）；(3) 指纹记录（sha256 → task.json meta.specAdoptions，经 `task.py set-meta`）；(4) 提升/重审规则（跨层提升 human-gate；hash 漂移 → 视为未审）。不写脚本——协议由 workflow.md 3.3 的文字修订约束 AI 行为。

### 2.3 B3 workflow.md Phase 2 修订（纯文字）

在 2.1 实现节的子代理派发说明处插入「交接三语义」小节：显式下一棒声明 / 同角色对往返上限（默认 3，对齐 circuitBreakerThreshold）/ 兜底链（目标 agent 缺失或派发失败 → assignee → 指定 operator → 仓库 owner，禁止悬空）。与 2.2b 的 agents 降级链衔接（那管"派发失败→内联"，本节管"交接目标→人"）。

### 2.4 B4 repo-conclusion-template.md（references/ 新文档）

五字段（purpose/key_business/upstreams/downstreams/summary）定义 + 每字段写/不写标准 + 一个脱敏示例（用本仓库自身）。workflow.md「规范系统（Spec System）」段加一行指针。

### 2.5 归因协议文档（.trellis/spec/guides/attribution-protocol.md）

attribution.json 的 schema、生成时机（Phase 3.4 交付 checklist 前跑一次）、消费方式（产物直开 / report 消费者）。挂载到 spec/guides/index.md。

## 3. 事务边界与回滚

- 全部改动无事务；回滚 = git revert 单 commit
- attribution.json 属 task 目录产物，随 task 归档，不参与升级冲突（`.template-hashes.json` 不涉）
- staging 目录是纯约定目录，`.trellis/spec/` 团队拥有语义已由 trellis-extension-points.md:92 覆盖，无升级冲突面

## 4. 外部边界清单

| 边界 | 交互 |
|---|---|
| DSH webServer | 既有 /trellis-card 前缀路由，无新路由 |
| DSH host services (sessions/sessionPersistence/sessionQuery/agents) | 只读，经既有 liveProvider，无新服务依赖 |
| Trellis CLI (trellis update) | staging 目录不在模板管辖范围，零交互 |
| 浏览器 panel | 通用 AttentionItem 渲染，无新契约 |
