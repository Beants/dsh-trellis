# dsh 0.1.1-rc.2 → 0.1.2-rc.1 宿主契约对照原始证据

- 旧树（0.1.1-rc.2 实装）：`/Users/xu/.npm/_npx/b86ed90107c62dab/node_modules/@deepseek-ai`
- 新树（0.1.2-rc.1，npm 全量安装 523 包）：`/tmp/dsh-compat/newroot/node_modules/@deepseek-ai`
- 两份 dsh tarball 与独立 npm cache：`/tmp/dsh-compat/`（old/new 目录）
- 方法：逐契约 grep + 关键文件 diff；未实机启动新宿主（实机项在 PRD US-004）。

## 版本事实

- npm dist-tags：`latest` = `next` = `0.1.2-rc.1`（0.1.2 线另有 alpha.2–alpha.5）。
- 关键包新旧版本：dsh-skill / dsh-commands / dsh-settings / dsh-settings-file / dsh-agent-loop / dsh-agent / dsh-agent-instructions / dsh-session-projection / dsh-client-ui-settings / dsh-client-modules 均 `0.1.1-rc.2 → 0.1.2-rc.1`；cordis `4.0.1 → 4.0.2`；schemastery `3.18.x → 3.18.2`。
- 新树消失的包（old-only）：**dsh-client-runtime**、dsh-deepseek-llm-api-extensions、dsh-host-apiproxy、dsh-tool-subagent-report、dsh-win32-process。
- 新树新增（节选）：dsh-acp-app、dsh-api-session-controller、dsh-api-workspace-controller、dsh-client-ui-approval/chat/schedule/session、dsh-hook-protocol、dsh-hooks-claude-code、dsh-hooks-codex、dsh-sdk-app/minimal/jsonrpc-server/protocol、dsh-webhook、dsh-webhook-github、dsh-util-*。
- `@deepseek-ai/dsh-client-runtime` npm 最后版本：`0.1.1-rc.2`（无 0.1.2-rc.1）。
- dsh package.json 新增 `dsh.configTrees`（agent-presets roster 扫描）；`config/` 顶层目录从 tarball 消失。

## 破坏点 #1：Session.events getter 删除（live 读侧 tier-1）

- 旧 `dsh-session/lib/index.js:1401`：`get events() { this.eventsSnapshot ??= Object.freeze([...this.log]); return this.eventsSnapshot; }`
- 新 `dsh-session/lib/index.js:1342`：`snapshotEvents(fromSeq = SessionLogOffset(0), toSeqExclusive = this.seq)`（带缓存的全量/切片读取）；新文件 `get events(` 出现 0 次。
- 插件 `lib/session-log.js:552-554`：`sessions.get(sid)` 后 `Array.isArray(snap.events)` 判定 → 新宿主下永远 false。
- 连带：`dsh-tools/lib/invariant.js` 同步把 `session.events` 改成 `session.snapshotEvents()`（佐证 API 迁移是全局性的）。
- tier-2 掩蔽缺陷（先前已存在）：`dsh-session-persistence` `readFrom(id, fromSeq, signal)`（旧 :931 / 新 :1094 签名不变），插件传 `MAIN_WINDOW=2000` 当 fromSeq；短会话得空集，seek 后端可能 `SessionPersistenceNotFoundError`（新 readFromCore `loadStoredFrom` 分支）。旧宿主 tier-1 总命中所以从未暴露。
- `Session.header` 仍在（新 :1315 `this.header = ...`）；`agents.get(id)` 仍在（新 dsh-agent :689）。

## 破坏点 #2：dsh.client.inject 死引用（无害但过期）

- 插件 `package.json:12-19`：`dsh.client.inject: ["@deepseek-ai/dsh-client-runtime", "@deepseek-ai/dsh-client-ui-settings"]`。
- 新 `dsh-client-modules/lib/client.js:265-268` arriveGraphRow：`for (const packageName of row.inject) { const dependency = this.graphRows.get(packageName); if (dependency !== void 0) await ... }` —— 未知 id **静默跳过**。
- 新客户端服务提供方（旧 dsh-client-runtime 单体拆解）：slots → `dsh-client-ui-renderer`（唯一 `super(ctx, "slots")`）；sessions → `dsh-api-session-controller`；workspaces → `dsh-api-workspace-controller`；settingsScope → `dsh-client-ui-settings`（不变）。
- 上游迁移样板：`dsh-client-ui-cordis` package.json inject 旧含 `dsh-client-runtime`，新为 `dsh-client-ui-renderer` + `dsh-client-ui-session` 等分解 id。
- 客户端半边激活不靠 inject 列表硬保证：dsh-cordis-client-runner 对 `inject: ["slots","settingsScope"]` 服务做响应式等待（waitingFor 机制），两个服务在新 shell 均核心加载。

## 逐契约通过项（证据要点）

- dsh-skill：`registerProvider`/`control.invalidate`（:147-178）、`BUNDLED_SKILL_RANK = 600`（:23）、`options.cwd` 语义注释（:221-270）、`modelInvocable/userInvocable` 计数相同——新旧逐字相同（diff 仅删除独立 invariant.js 文件）。
- dsh-commands：`rawInput` 构造（新 :103）、`input.hint` 校验（新 :149-155）、`agent.session` 生命周期、success/error 结果种类——一致。
- dsh-settings：`register(ns, schema, options)`（新 :281，ns 经 `parseSettingsNamespace` 小写连字符校验，`dsh-trellis` 合法）；`{base}` 选项与返回 `{get, watch}` 一致。
- dsh-system-prompt：`section(section)` 要求 `order` 有限数、`sections.insert(name, section)`——逐字相同；新增 `getSectionOrder/getContextOrder` 为加法。
- dsh-host-webserver：`register(route)`（exact/prefix 表，新 :176）、longest-prefix 匹配、`route.handler(req, res)`（新 :234）——一致。插件第二参数 label 本就被忽略，两版同。
- 事件：`agent/created` 载荷 `{agent}`（dsh-scope invariant 两版同 :10）；`fs/observed` 的 dsh-fs invariant.js **diff 逐字节相同**；`tools/result` 在 dsh-tools/dsh-scope invariant 均在场。
- Session 事件类型名在新树全部在场（files 计数对比）：assistant/chunk 12→13、assistant/message 19→21、user/message 24→27、tool/call 10→10、tool/result 18→17、turn/end 29→32、llm/retry 6→6、llm/retry-started 4→5。
- 客户端：slot 名 `conversation.view`/`conversation.session.header.actions`/`settings.section` 在新 client-ui 树分别 3/4/6 文件在场；conversation view props kit（`useSession`/`sessionId`）在场（新 ui-conversation client.js :13647+ QueueDock 解构）；`settingsScope.bind` 区域新旧逐字相同；`@deepseek-ai/dsh-client-ui-primitives` 仍由新 `dsh-web-frontend/dist/assets/index-Df-65__b.js` 提供（MarkdownText 在场，require 可解析）。
- ModuleLoader：`window.__ModuleLoader__.load({id, factory})` 注册门面、seed→loadCache→factories 三级 require、循环/缺表报错文案——结构一致；宿主服务方式从单包 `/plugins/<id>/client.js` 改为 combo URL（`/plugins/??<ids>&rev=`）+ immutable 缓存，属宿主内部机制，插件自注册契约不变。
- cordis 4.0.1→4.0.2：插件仅用基础面（on/inject/effect/logger/Service 形状），patch 级升级；本会话运行时同代验证无异常形状。

## 备注（非契约，信息级）

- 新增 dsh-hooks-claude-code / dsh-hooks-codex / dsh-hook-protocol / dsh-webhook*：宿主开始长 hooks 生态。插件 `lib/index.js:427-433` 注释"DSH has no hooks"的表述在未来版本可能需要重写（本任务不动）。
- 插件 peerDeps：cordis `^4.0.1`（4.0.2 满足）、dsh-client-ui-primitives `*`（非 npm 分发，浏览器侧 shell 提供，peer 声明仅为工具链提示）。
