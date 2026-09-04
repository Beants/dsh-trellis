# dsh 0.1.2-rc.1 宿主升级兼容性检查 Requirements Specification

## 1. Overview (概述)

宿主 `@deepseek-ai/dsh` 发布 `0.1.2-rc.1`（dist-tag `latest`/`next`；当前实例运行 `0.1.1-rc.2`）。本任务拉取新版全量依赖树（523 包，223 个 `@deepseek-ai/*`）与本插件 dsh-trellis 的全部宿主契约触点逐项对照，产出兼容性结论；发现 1 个功能级破坏点与 1 个死引用，按最小修复范围实施（D-001）。

对照基线：旧树 = 当前 npx 缓存 `/Users/xu/.npm/_npx/b86ed90107c62dab/node_modules`（0.1.1-rc.2 实装）；新树 = `/tmp/dsh-compat/newroot`（0.1.2-rc.1，`--ignore-scripts` 全量安装）。原始证据矩阵见 `research/host-012-rc1-diff.md`。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 兼容性结论（已完成，证据落盘）
**As a** 插件维护者, **I want to** 知道宿主升 0.1.2-rc.1 后插件哪些能力存活、哪些破坏, **So that** 升级宿主前心里有数、修复有靶子

**Acceptance Criteria:**
- [x] 插件全部宿主契约触点被枚举并与新旧两版逐项对照（`research/host-012-rc1-diff.md` 矩阵，含 file:line 锚点）
- [x] 每项结论带证据等级：`[已验证]`（双树源码 diff/grep）或 `[推测]`（未实机验证项显式标注）

### US-002: live 读侧 tier-1 双形状兼容（待批准后实施）
**As a** 面板用户, **I want to** 宿主 0.1.2-rc.1 下 /trellis-card 实时执行区照常工作, **So that** 面板不降级成空壳

背景：新版 `dsh-session` 删除了 `Session.events` getter（旧 `dsh-session/lib/index.js:1401`），改为 `snapshotEvents(fromSeq?, toSeqExclusive?)` 方法（新 `:1342`）。插件 tier-1 读 `snap.events`（`lib/session-log.js:552-554`）将永远 miss。tier-2 `readFrom(sid, MAIN_WINDOW)`（`lib/session-log.js:561-563`）把窗口值 2000 误作 `fromSeq`（服务签名 `readFrom(id, fromSeq, signal)`，新旧同形）——短会话返回空集或 `SessionPersistenceNotFoundError`，该缺陷先前被 tier-1 命中掩盖。

**Acceptance Criteria:**
- [x] **Given** session 快照对象有 `snapshotEvents()` 方法（0.1.2-rc.1 形状）, **When** tier-1 读取, **Then** 经方法取事件数组成功（UT-011b）
- [x] **Given** session 快照对象只有 `.events` 属性（0.1.1-rc.2 形状）, **When** tier-1 读取, **Then** 照旧工作（向后兼容，不引入宿主版本探测）（UT-011b）
- [x] **Given** tier-1 miss 且走到 tier-2, **When** 构造 `readFrom` 参数, **Then** 传 `fromSeq = 0`（全量读，窗口上限由下游 `tail(events, window)` 裁剪——`readFrom` 语义是起点 seq 不是条数，三个可用性域保持不变，D-002）（UT-011 改断言）
- [x] **Given** 三层全部失败, **When** live 段产出, **Then** 维持既有 `{available:false}` 降级，不抛错（现状回归保持，UT-012 通过）

### US-003: `dsh.client.inject` 死引用更新（待批准后实施）
**As a** 插件维护者, **I want to** `package.json` 的 `dsh.client.inject` 只引用新版存在的模块 id, **So that** 声明与真实加载图一致、不误导后续维护

背景：`@deepseek-ai/dsh-client-runtime` 停版于 0.1.1-rc.2，新版拆解为 `dsh-client-ui-renderer`（slots 服务）、`dsh-api-session-controller`（sessions）、`dsh-api-workspace-controller`（workspaces）等。新版 `dsh-client-modules/lib/client.js:265-268` 对 inject 里解析不到的包**静默跳过**（不崩）；客户端半边靠 cordis 响应式 inject 等到 `slots`/`settingsScope` 服务后激活（两者在新 shell 均为核心模块）。上游 `dsh-client-ui-cordis` 已同样完成迁移（inject 列表删 runtime、增 renderer/session）。

**Acceptance Criteria:**
- [x] `package.json` `dsh.client.inject` = `["@deepseek-ai/dsh-client-ui-renderer", "@deepseek-ai/dsh-client-ui-settings"]`，每个 id 在 0.1.2-rc.1 新树中实际存在（UT-014a/b 守卫；实机 boot graph 行确认两 id 均解析为图节点且 `dsh-trellis` 排序其后）
- [x] `README.md` 中如涉及该声明同步更新（以实际提及为准）——README 零提及，无需改动；同步落在 `scripts/build-client.mjs` externals 与 `.trellis/spec/dsh-plugin/client-bundle-contract.md`（IT-003 + UT-014c 守卫）

### US-004: 回归与实机验证（待批准后实施）
**As a** 后续维护者, **I want to** 修复有测试与实机证据, **So that** 宿主升级时不必重新人肉排查

**Acceptance Criteria:**
- [x] `npm test` 全绿：存量 324 + 新增 4（UT-011b 双形状、UT-014a/b/c 声明守卫）= 328/328；IT-003 为更新非新增
- [x] 实机冒烟（0.1.2-rc.1 隔离实例，端口 3090，DSH_HOME=/tmp/dsh-compat/dsh-home，插件 symlink 挂载，不动 3080）：①插件完整激活（status 路由工作 ⇒ `skills`/`commands` 服务解析成功，否则插件停在 waiting）；②`/trellis-card/api/status?cwd=<trellis-ws>` 返回完整 trellis 投影、非 trellis 工作区返回 `{trellis:false}`（门控保持）；③boot graph 解析出新 inject 两 id 且图序正确（renderer/settings 在 dsh-trellis 前）；④客户端 bundle 经 combo URL `/plugins/??dsh-trellis/client.js&rev=…` 下发 160,338 字节、wrapper 形状被接受；⑤boot log 零 error。live 段 tier-1 的新形状由签名保真的单测覆盖（实例无活动会话，未跑 agent）

## 3. Non-Functional Requirements (非功能性需求)

- 兼容修复不得引入对任一宿主版本的硬编码探测；形状自适应（能力检测）优先。
- 修改面收敛在：`lib/session-log.js`、`package.json`、`scripts/build-client.mjs`（externals 与 inject 同步，US-003 契约要求三声明一致）、`src-client/index.js`（仅一条过期注释）、`README.md`（实际零提及，未改）、`test/unit/` 与 `test/api/`（IT-003 锚点更新）、`.trellis/spec/dsh-plugin/client-bundle-contract.md`（契约同步）；其余文件零改动。
- 保持零运行时新增依赖（peer cordis `^4.0.1` 满足新宿主 4.0.2；schemastery `^3.18.1` 与新宿主 3.18.2 共存无冲突）。

## 4. Constraints & Boundaries (技术约束与边界)

- spec 硬约束：插件自有行为只落 `lib/`（`assets/` 是上游渲染产物）；测试用 node:test 风格。
- 实机冒烟遵守 dsh 实例 runbook：同工作区禁起第二实例、/tmp 副本或新端口验证、构建后验证落盘字节。
- 本任务不做：bundled skills 与 trellis CLI 的漂移重同步（既有独立遗留项）、采用新版 hooks/webhook 能力、升级当前运行实例。

## 5. Data Model (数据模型摘要)

兼容性结论矩阵（详证 `research/host-012-rc1-diff.md`）：

| 触点 | 插件侧锚点 | 0.1.2-rc.1 结论 |
|---|---|---|
| skills.registerProvider / list(options.cwd) / get / invalidate / rank 600 | `lib/index.js:206-244,506-509` | [已验证] 契约逐字一致 |
| commands.register（input.hint、rawInput、agent.session、success/error） | `lib/index.js:646-680` | [已验证] 一致（仅行号漂移） |
| settings.register(ns, schema, {base})→{get,watch} | `lib/settings.js:58-70` | [已验证] 一致；ns 校验小写连字符，`dsh-trellis` 通过 |
| systemPrompt.section({name, order, text}) | `lib/index.js:550-556` | [已验证] 一致（新增 getSectionOrder 为加法） |
| webServer.register({kind:"prefix"})→disposer，handler(req,res) | `lib/index.js:572-644` | [已验证] 一致（dsh-host-webserver） |
| 事件 agent/created、fs/observed、tools/result 载荷形状 | `lib/index.js:528-557` | [已验证] 不变（fs invariant 逐字节相同） |
| sessions.get→`.events` / readFrom / readSession / agents.get | `lib/session-log.js:552-572,613` | **[已验证] `.events` getter 已删** → snapshotEvents()；readFrom 签名不变；services 均在 |
| Session 事件类型名（assistant/chunk、tool/*、turn/end、llm/retry* 等） | `lib/session-log.js` 全部解析种类 | [已验证] 新树全部在场 |
| dsh.client.inject 模块可解析性 | `package.json:12-19` | **[已验证] dsh-client-runtime 停版**；未知 id 静默跳过，不崩 |
| slots/settingsScope 服务与三个 slot 名 + props kit + ui-primitives MarkdownText | `src-client/index.js`、`lib/client.js` | [已验证] 新 shell 全部在场（slots→ui-renderer、settingsScope→ui-settings bind 区域逐字相同） |
| ModuleLoader lazy-CJS 注册门面 | `lib/client.js:1-3` | [已验证] 一致（新增 combo URL 服务方式为宿主内部事务） |

总体结论：**主链路兼容**（插件可加载、技能/命令/每轮注入/面板骨架可用）；破坏集中在 live 读侧 tier-1（功能降级）与 inject 死引用（无害）。

## 6. Decisions (已拍板决策)

- **D-001（修复范围，用户 2026-09-04 批准）**：采用最小修复——US-002 + US-003 + US-004，改动面收敛在 `lib/session-log.js`、`package.json`、`README.md`（如提及）、`test/unit/`；不做注释全面清理（"DSH has no hooks" 等表述留待后续任务）、不做 bundled skills 重同步、不升级当前运行实例。
- **D-002（tier-2 语义，技术决策）**：tier-2 改 `readFrom(sid, 0)` 而非删除 tier-2。理由：`readFrom(id, fromSeq, signal)` 的第二参是起始 seq；传 0 语义正确（自始全量），窗口上限本就由 `deriveWithCache` 的 `tail(events, window)` 在内存裁剪（`lib/session-log.js:539,586`）；保留 persistence 可用性域，diff 最小。
