# spec/skill 使用遥测进状态卡 Requirements Specification

## 1. Overview (概述)

host 半订阅 DSH 事件（`fs/observed`、`tools/result`），按会话有界记录 spec/skill 使用情况，经既有 `/trellis-card` 路由以新增 `usage` 段供数，浏览器半状态卡渲染对应区块。借鉴源：[QianziTech/dsh-trellis-dashboard](https://github.com/QianziTech/dsh-trellis-dashboard)（MIT，`lib/index.js` 订阅/过滤逻辑模式），代码级借用处保留来源署名。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: host 侧使用事件采集
**As a** 插件开发者, **I want to** host 半在内存中按会话记录 spec 文件读取与 skill 加载, **So that** 状态卡能展示「本会话真正读过哪些 spec / 加载过哪些技能」

```mermaid
graph TB
    A[DSH 事件总线] -->|fs/observed| B{兴趣路径过滤<br/>.trellis/spec/ .agents/skills/ .dsh/skills/}
    A -->|tools/result name=skill| C{arguments.name 提取}
    B -->|命中| D[打 exec.agent.id 戳<br/>unshift 环形缓冲 CAP=40]
    C -->|非空| D
    B -->|未命中| E[丢弃]
    D --> F[/trellis-card 响应 usage 段<br/>按请求 workspace+session 过滤]
```

**Acceptance Criteria:**
- [ ] **When** `fs/observed` 事件的 `target.displayPath` 命中 `.trellis/spec/`、`.agents/skills/`、`.dsh/skills/` 之一, **Then** 记录 `{path, rel, at, sessionId}` 进内存缓冲，缓冲超上限 40 条时丢最旧
- [ ] **When** `tools/result` 事件且 `exec.name === "skill"`, **Then** 记录 `{skill: arguments.name, at, sessionId}`
- [ ] **Given** 事件回调抛错或 actor/exec 缺字段, **When** 采集路径执行, **Then** 静默跳过该条记录，插件不崩溃（try/catch 包裹）
- [ ] **When** 实机验证 `exec.agent.id` 等于 DSH 会话 id, **Then** 把 `.trellis/spec/dsh-plugin/dsh-runtime-pitfalls.md` 第 1 条的验证状态从「外部验证」改标「本仓库已复验」并补证据位置

### US-002: usage 段进 /trellis-card 响应
**As a** 状态卡前端, **I want to** `/trellis-card` 响应携带按请求过滤的 usage 段, **So that** 每个会话只看到自己的使用记录

**Acceptance Criteria:**
- [ ] **Given** 会话 A 与会话 B 各有记录, **When** 会话 A 请求状态, **Then** 响应 usage 段只含 sessionId===A 的记录（跨会话零泄漏）
- [ ] **Given** 记录的 path 在工作区 W 内, **When** 工作区 W2（名字是 W 的前缀扩展，如 `ws` vs `ws-2`）请求状态, **Then** W 的记录不被计入 W2（路径边界规范化比较，非字符串前缀）
- [ ] **If** 缓冲为空（进程刚启动/无活动）, **Then** usage 段为 `{specReads: [], skillLoads: []}` 而非缺失字段
- [ ] **While** 插件运行, **The system shall** 不向 `.trellis/` 或任何文件系统路径写入（零 `fs.writeText`/`writeFileSync` 新增调用点）

### US-003: 状态卡 usage 区块
**As a** 状态卡用户, **I want to** 状态卡看到最近 spec 读取与 skill 加载列表, **So that** 直观确认本会话的工作流上下文加载情况

**Acceptance Criteria:**
- [ ] **When** usage 段非空, **Then** 状态卡渲染「spec / skill 使用」区块：spec 读取按相对路径列出、skill 加载按名称列出，各带时间
- [ ] **If** usage 段为空数组, **Then** 区块显示空态文案而非空白
- [ ] **When** `src-client/` 源码变更, **Then** `npm run build:client` 产物（`lib/client.js`）同步更新且提交进 VCS（client-bundle-contract）

### US-004: 配置开关
**As a** 用户, **I want to** 通过三层配置关闭遥测, **So that** 不需要时零开销

**Acceptance Criteria:**
- [ ] **Given** `usageTelemetry` 配置为 false, **When** 插件 apply, **Then** 不注册事件订阅，usage 恒为空段
- [ ] **When** 设置在 `~/.dsh/settings.yaml` 热更新, **Then** 开关对下一次请求生效（读路径走 `cfg.get()`，与 statusCard 字段同生命周期语义）

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 事件处理单条 < 1ms（正则 + unshift）；`/trellis-card` 响应新增段 < 5ms（40 条内存过滤）；状态卡区块渲染不新增网络请求（复用既有轮询）
- **Reliability**: 事件回调全部 try/catch；缓冲进程内存态、重启即清（可接受，与来源实现一致）
- **Security**: 记录不离开本机（仅既有同源 status 路由）；路径按工作区过滤防跨工作区泄漏
- **Observability**: usage 记录含 ISO 时间戳；空态显式

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 不向 `.trellis/` 写任何数据（只读投影不变量，零新写入点）
- ❌ 不新增运行时依赖（external 白名单不动，见 client-bundle-contract）
- ❌ 不改当前任务判定链与既有响应字段语义（status-data-contract 兼容）
- ❌ 不用 `exec.agent.sessionId`（运行时为 null，见 dsh-runtime-pitfalls 第 1 条）
- ✅ 会话身份用 `exec.agent.id`；兴趣过滤正则含三组目录；CAP=40
- ✅ 借用 dashboard 的过滤逻辑模式处加 `// borrowed from QianziTech/dsh-trellis-dashboard (MIT)` 署名注释
- ✅ 配置字段 `usageTelemetry` 默认 true，进 settings 命名空间 schema

## 5. Data Model (数据模型摘要)

内存态（无持久化实体；本次无新建表或表结构变更）：

| Entity | Key Fields | Notes |
|--------|-----------|-------|
| specReads[] | path, rel, at, sessionId | 环形缓冲 ≤40，进程内存 |
| skillLoads[] | skill, at, sessionId | 环形缓冲 ≤40，进程内存 |

### 5.1 New Field Provenance (新增字段来源说明)

| Field | Source | Data Type | Usage Scenario | Display Location | Notes |
|-------|--------|-----------|-----------------|-------------------|-------|
| usage.specReads | `fs/observed` 事件（host 内存） | array<{path,rel,at}> | 判断本会话是否真读过 spec（DO-NOT-skip 执行证据） | 状态卡新区块 | 非持久化，重启清空 |
| usage.skillLoads | `tools/result` 事件（host 内存） | array<{skill,at}> | 确认技能加载历史 | 状态卡新区块 | 同上 |

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

| Field | Interface | Direction | Assignment Logic | Trigger Condition | Source Reference |
|-------|-----------|-----------|-------------------|--------------------|-------------------|
| usage | GET /trellis-card（既有路由） | 出站 | 新增字段：内存缓冲按请求 workspacePath+sessionId 过滤后直出；空时显式空数组 | 始终执行（开关关时恒空段） | 新增接口段，无历史逻辑；路由注册见 lib/index.js:539 |

## 6. Open Questions (开放问题)

无——`exec.agent.id` 复验已内化为 US-001 AC4（实现时实机确认并回填 spec）。
