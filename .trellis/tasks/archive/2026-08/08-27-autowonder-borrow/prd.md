# PRD: AutoWonder 借鉴落地 — 插件滞留/环检测 + 工作流模板归因账本/采纳协议/handoff 语义

## 1. Overview

把 AutoWonder（aliyun/alibabacloud-landing-zone `ai-sdlc/auto-wonder`）源码分析得出的六个可借鉴机制落地到本仓库：两项进 dsh-trellis 插件（子代理滞留检测、dispatch 环检测），四项进 `ai-native-harness-dev` 工作流模板（证据归因账本、spec 两阶段采纳协议、handoff 三语义、repo-conclusion 模板）。全部为只读或新增文件，不改任何既有数据 schema，不新增写路径端点。

## 2. User Stories & Acceptance Criteria

### US-001: 子代理滞留检测（C1，插件）

**As a** 在状态卡上监视任务进度的用户, **I want to** 看到运行超时的子代理派发被标为待介入, **So that** 主会话有 stall 检测而子代理静默卡死时我仍能发现。

**Acceptance Criteria:**
- [ ] **When** `/api/status` 响应中 `live.subagents[]` 存在 `status === "running"` 且 `nowMs - startedMs ≥ stallMinutes×60000` 的条目, **Then** `attention[]` 追加一条 `{severity:"warning", kind:"subagent-stall"}` 条目，title 含运行分钟数与该次派发的 inPreview 摘要
- [ ] **Given** 同一子代理调用已收到 `tool/result`, **When** 结果状态为 `done` 或 `error`, **Then** 不产生 subagent-stall 条目
- [ ] **Given** `startedMs` 为 null（事件缺 time 字段）, **When** 计算滞留, **Then** 跳过该条目不产生误报
- [ ] **If** live 解析整体失败（`available:false`）, **Then** 无 subagent-stall 条目且其余 payload 不受影响（沿用既有隔离契约）
- [ ] **While** 同一 seq 的派发持续 running 且超过阈值, **The system shall** 在每次轮询中至多产生一条该 seq 对应的 subagent-stall 条目（kind+seq 去重）

### US-002: Dispatch 环检测（C2，插件）

**As a** 任务负责人, **I want to** implement↔check 派发打环或同角色连续 BLOCKED 时状态卡报警, **So that** 打环任务在恶化前触发 break-loop 介入而不是无限循环。

**Acceptance Criteria:**
- [ ] **Given** lifecycle-events.jsonl 的 dispatch 事件序列末尾出现两个角色严格交替且交替长度 ≥ 2×circuitBreakerThreshold, **When** 计算 attention, **Then** 产生 `{severity:"warning", kind:"rework-loop"}` 条目，action 指向 `trellis-break-loop` skill
- [ ] **Given** dispatch 序列末尾同角色连续 `BLOCKED` 次数 ≥ circuitBreakerThreshold, **When** 计算 attention, **Then** 产生 `{severity:"warning", kind:"dispatch-blocked-run"}` 条目
- [ ] **Given** dispatch 序列为 `implement → check → implement`（交替长度 3 < 2×3）, **When** 计算 attention, **Then** 不产生 rework-loop 条目
- [ ] **If** lifecycle-events.jsonl 缺失或无 dispatch 事件, **Then** 不产生任何环检测条目且 synthesizeAttention 其余规则输出不变
- [ ] **When** 用户介入后新 dispatch 打断环, **Then** 环检测条目消失（规则只看序列末尾后缀）

### US-003: 证据归因账本（B1，工作流模板 scripts）

**As a** 方法论维护者, **I want to** 每个任务结束时有按 gate/证据文件聚合的成功率后验统计, **So that** 哪条命令、哪个 spec 文件与失败相关可以用数据回答。

```mermaid
graph TB
    A[gate-result.jsonl 追加事件] --> B[evidence_posterior.py --task]
    B --> C{按 key 聚合}
    C --> D[byGate: gate id]
    C --> E[byEvidence: evidence token]
    D --> F[Beta α=pass+1 β=fail+1 后验]
    E --> F
    F --> G[attribution.json 落盘 task 目录]
    F --> H[--markdown 人读摘要]
    G --> I[report 消费者 / 产物直开端点]
```

**Acceptance Criteria:**
- [ ] **When** 运行 `python3 scripts/evidence_posterior.py --task <task-dir>`, **Then** 在该 task 目录写入 `attribution.json`，含 `schema:1`、`byGate` 与 `byEvidence` 两组键
- [ ] **Given** 某 gate id 有 3 pass / 1 fail, **When** 计算后验, **Then** α=4、β=2、`posteriorMean=4/6`、`ess=6`（单测断言具体数值）
- [ ] **Given** gate 事件带 `status:"warn"` 或 `"skipped"`, **When** 聚合, **Then** 计入独立计数字段，不进 pass/fail（后验只由 pass/fail 驱动）
- [ ] **If** gate-result.jsonl 缺失或为空, **Then** 脚本 exit 0 且写出空聚合的 attribution.json（不报错，不伪造数据）
- [ ] **While** 脚本运行, **The system shall** 只读 gate-result.jsonl 且写入新文件 attribution.json，绝不修改既有任何 jsonl
- [ ] **When** 以 `--markdown` 运行, **Then** stdout 输出每 gate 一行的人读表格，不写文件

### US-004: Spec 两阶段采纳协议（B2，工作流模板 references + workflow.md 3.3）

**As a** 团队 spec 的守门人, **I want to** update-spec 产出的 spec 变更先进 staging 待审区、人工采纳后才生效, **So that** AI 写入的规范不会未经 review 直接变成团队共享约定。

```mermaid
graph TB
    A[Phase 3.3 update-spec 产出变更] --> B[写 .trellis/spec/.staging/ 带 status:pending frontmatter]
    B --> C{人工 review}
    C -->|采纳| D[移入正式 spec 路径 + sha256 指纹记入 task.json meta.specAdoptions]
    C -->|拒绝| E[标记 status:rejected 留档]
    D --> F[后续任务: 已采纳文件 hash ≠ 指纹 → 提示重新 review]
```

**Acceptance Criteria:**
- [ ] **When** Phase 3.3 按 workflow.md 修订执行, **Then** spec 变更先写 `.trellis/spec/.staging/` 下带 `status: pending` frontmatter 的文件而非直接覆盖正式 spec
- [ ] **Given** staging 文件影响范围跨层（package spec → guides）, **When** 采纳, **Then** 协议要求显式确认该提升（lifecycle human-gate anchor=other + summary 注明）
- [ ] **When** 采纳落地, **Then** 文件内容 sha256 与目标路径记入 `task.json meta.specAdoptions[]`
- [ ] **If** 后续发现已采纳正式文件 hash 与指纹不符, **Then** 协议规定将其视为未审变更，须重新 review（协议文档承载规则，本任务不改脚本）
- [ ] **While** staging 文件存在, **The system shall** 保持 `.trellis/spec/.staging/` 不被 trellis update 模板刷新触碰（spec 为团队拥有，模板更新不覆盖 spec —— 既有事实）

### US-005: Handoff 三语义（B3，workflow.md Phase 2）

**As a** 多代理协作的主会话协调者, **I want to** worker 交接带显式下一棒声明、重复上限与兜底人, **So that** 任务不会在代理间打乒乓或悬空无人认领。

**Acceptance Criteria:**
- [ ] **When** workflow.md Phase 2 派发段落修订后, **Then** 包含三项成文语义：(1) worker 交接文本必须显式声明下一棒角色或 HUMAN；(2) 同角色对往返 ≥ 上限（默认 3）必须升级真人；(3) 目标 agent 缺失/派发失败必须落到具体兜底人（assignee → 指定 operator → 仓库 owner），禁止悬空
- [ ] **If** 修订只改文字不改任何脚本, **Then** 全部测试相对 baseline/before.json 不新增失败（基线预存 pyunit 3 失败：test_workflow_runtime 交付断言 vs 0fd65e7 硬化，与本任务无关）

### US-006: repo-conclusion 结构化模板（B4，工作流模板 references）

**As a** 使用 spec-bootstrap 理解新代码库的开发者, **I want to** 仓库结论按统一结构（purpose/key_business/upstreams/downstreams/summary）沉淀, **So that** 跨项目仓库认知可比较、可检索。

**Acceptance Criteria:**
- [ ] **When** 模板文档加入 references/, **Then** 包含五字段结构定义、字段填写标准（每字段一句"写什么/不写什么"）与一个填写示例
- [ ] **Given** workflow.md 规范系统段新增指针, **When** 读者按指针打开, **Then** 能从该段一次跳转到模板文档

## 3. Non-Functional Requirements

| 维度 | 要求 |
|---|---|
| Performance | US-001/002 新增计算均为 O(k)，k ≤ live.subagents 上限 20 / dispatch 事件数；`/api/status` 响应体积增量 ≤ 1KB（新 attention 条目 ≤3 条典型值）；evidence_posterior.py 单次运行 < 200ms（事件 ≤ 500 条） |
| Reliability | attention 新规则永不抛异常破坏 payload（纯函数 + 安全输入）；evidence_posterior.py 对损坏 jsonl 行跳过并记 `skippedLines` 计数，exit 0；坏参数 exit 2 |
| Security | 不新增端点；attribution.json 经既有产物直开端点读取，受既有 2MB 与路径遏制约束；无凭证、无外部调用 |
| Observability | 每个新 attention 条目带 evidence 字符串说明数据来源；attribution.json 含 generatedAt 与事件计数 |

## 4. Constraints & Boundaries

❌ 禁止：
- 修改 gate-result.jsonl / lifecycle-events.jsonl 既有 schema（evidence-id 单一事实源硬化教训）
- 插件新增任何写路径端点或改状态卡只读定位
- 改动 `assets/skills/`（上游渲染产物，prepare-assets.mjs 再生成会覆盖本地改动）
- attribution 计算进 JS 侧（后验归 marketplace python 域，插件只读展示）
- 引入新 npm / pip 依赖

✅ 允许（钉死的选择）：
- 插件侧改动限 `lib/session-log.js`、`lib/status-source.js`、`lib/status-route.js` + 对应 test
- 子代理滞留阈值复用 `stallMinutes` 配置（默认 15 分钟），不新增配置字段
- 环检测阈值复用 `circuitBreakerThreshold`（默认 3）；rework-loop 判据 = 双角色严格交替后缀长度 ≥ 2×阈值
- 后验先验 Beta(1,1)；byEvidence 只聚合 evidence 数组里的非空字符串 token
- 工作流模板新文件限 `workflows/ai-native-harness-dev/{scripts/evidence_posterior.py, tests/test_evidence_posterior.py, references/spec-staging-adoption.md, references/repo-conclusion-template.md}` + `.trellis/workflow.md` 文字修订 + `.trellis/spec/guides/attribution-protocol.md`（含 index.md 挂载）
- 测试：JS 用 `node --test`（test/unit、test/api），Python 用 stdlib `unittest`（既有约定）

## 5. Data Model

本次无新建表或表结构变更（项目无 DB；全部为文件产物）。

| Entity | Key Fields | Notes |
|---|---|---|
| attribution.json（新文件，task 目录） | `schema:1`, `task`, `generatedAt`, `byGate{}`, `byEvidence{}`, `eventCount`, `skippedLines` | 每组键 → `{n, pass, fail, warn, skipped, posteriorMean, posteriorSd, ess, conservativeScore}`；conservativeScore = posteriorMean − posteriorSd |
| staging spec 文件（新约定） | frontmatter `status: pending\|adopted\|rejected`, `sourceTask`, `scope` | 路径 `.trellis/spec/.staging/`，采纳后移正式路径 |
| task.json meta.specAdoptions[]（新 meta 键） | `path`, `sha256`, `adoptedAt` | 既有 set-meta 通道可写，无 schema 冲突 |

### 5.1 新增字段来源

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| attention[].kind="subagent-stall" | `live.subagents[]` running 条目 `startedMs` 与轮询时刻差 | string(kind)+number(分钟，入 title) | 判断飞行中的子代理是否卡死需介入 | 状态卡「需要你介入」列表（AttentionItem 通用渲染，按 severity=warning） | evidence 字符串固定文案；不新增 UI 组件 |
| attention[].kind="rework-loop" | lifecycle-events.jsonl dispatch 角色序列后缀模式 | string(kind) | 触发 break-loop 介入决策 | 同上（severity=warning） | action 字段指向 trellis-break-loop |
| attention[].kind="dispatch-blocked-run" | lifecycle dispatch 同角色 BLOCKED 连续计数 | string(kind) | 判断 worker 是否反复卡在同点 | 同上（severity=warning） | 与 rework-loop 同时命中时两条都出（数据各表其事） |
| attribution.json | evidence_posterior.py 计算 | file(JSON) | 判断哪条命令/哪个 spec 文件与失败相关 | 产物直开端点 `/trellis-card/api/artifact?name=attribution.json`（text/plain 既有渲染） | 文件 ≤2MB 受既有 cap 约束 |

### 5.2 接口字段赋值逻辑

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| attention(subagent-stall) | GET /trellis-card/api/status | 出站 | `buildLiveAttentionItems(parse,{nowMs,stallMinutes})` 遍历 subagentCalls，running 且超阈值 → item；`appendLiveAttention` 映射 severity/kind/title/action/evidence，title=`子代理运行超 N 分钟：{inPreview}` | 仅 liveProvider 可用且 liveExecution 未关 | lib/session-log.js buildLiveAttentionItems（现状 L321-349）、lib/status-route.js appendLiveAttention（L608-639）——新增分支 |
| attention(rework-loop / dispatch-blocked-run) | GET /trellis-card/api/status | 出站 | `synthesizeAttention` 新增入参 lifecycleEvents，扫描 dispatch 子序列计算双角色交替后缀长度与同角色 BLOCKED 连续数，超阈 → 条目 | task 存在且 lifecycle-events.jsonl 可解析 | lib/status-source.js synthesizeAttention（L1568）——新增参数与规则；调用点 status-route.js computeStatus L283-299 |

## 6. Open Questions

无阻塞项。三个实现默认值已在 §4 钉死（子代理阈值复用 stallMinutes、环判据 2×circuitBreakerThreshold、先验 Beta(1,1)）；如需独立配置或改判据，属 v2 范围。
