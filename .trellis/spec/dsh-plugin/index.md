# dsh-plugin Layer — 本仓库即插件

> **范围**：`dsh-trellis` 本身是一个 DSH client plugin（`lib/index.js` 为宿主半、`src-client/` + `lib/client.js` 为浏览器半）。本层收录插件与 DSH 宿主之间的**可执行契约**（签名、载荷、边界行为、错误矩阵）。

## 文件

| 文件 | 用途 | AI 何时读 |
|---|---|---|
| [webserver-route-contract.md](./webserver-route-contract.md) | `ctx.webServer` 路由注册语义：prefix 直通完整 URL、响应式注入、错误矩阵 | 给插件新增/修改任何 HTTP 端点时；排查插件路由 404 时 |
| [status-data-contract.md](./status-data-contract.md) | 状态卡证据文件契约：`readTaskMeta` truthy 判定、diff 缺失字段=unknown；任务 id 命名空间（`meta.id \|\| basename`）与手动选择容错 | 改 `lib/status-source.js`/`status-route.js`/`src-client/` 任何读 `.trellis/` 证据或产出任务 id 的代码时 |
| [client-bundle-contract.md](./client-bundle-contract.md) | 浏览器半构建链契约：lazy-CJS factory wrapper 形状、external 白名单（零新运行时依赖）、产物进 VCS、package.json 三处声明 | 改 `src-client/` 或 `scripts/build-client.mjs` 时；排查浏览器半不加载/双 React/产物漂移时 |
| [settings-namespace-contract.md](./settings-namespace-contract.md) | 配置热生效契约：`dsh-trellis` 设置命名空间注册、三层解析、字段生效时机矩阵、settingsScope + 设置标签页 | 改任何配置读取路径、`lib/settings.js`、或设置标签页时 |
| [dsh-runtime-pitfalls.md](./dsh-runtime-pitfalls.md) | DSH 宿主运行时坑位事实（外部同类实现沉淀）：会话身份字段、ctx.fs 写入 sandboxPolicy、路径拼接绝对段、指针引用目录名、渲染坑适用性、无推送通道 | 触碰 `ctx.fs` 写入、事件订阅（`fs/observed`/`tools/result`）、会话指针读写、或自绘勾选 UI **之前**；对应任务（遥测/写入口/任务卡）实现时逐条复验 |

## 背景资料

宿主 API 的调研记录（slot 键名、bundle wrapper 形状等）在任务归档前位于
`.trellis/tasks/<task>/research/dsh-client-plugin-api.md`；本层只沉淀**已验证且长期成立**
的契约，不复制调研过程。

### 已验证的宿主平台事实（2026-08-26 调研补充，尚未被本插件消费）

以下两条来自对 1264459640/dsh-trellis 同类实现的对比调研，证据在 DSH 依赖包本体，
影响未来路线选择，先记事实防丢失：

- **DSH 有 cooperative waterfalls**：`@deepseek-ai/dsh-agent` README 列出
  `agent/pre-step`（每步消息批的 reject/enter 决策，可注入 user-role 消息）、
  `agent/request-error`、`agent/turn-stopping`；官方 `dsh-agent-instructions`
  插件即用 `ctx.on("agent/pre-step", …)` 注入 workspace context。**"DSH 没有
  hook"是过时论断**（README 的 hook 等价表已于 2026-08-26 修正）。
- **注入路线决策（08-26-pre-step-eval 调研定稿，2026-08-26）**：
  `agent/pre-step` 手动注入的消息必被持久化为 `user/message` 会话事件
  （dsh-agent-loop :554），插件侧不做历史去重则**逐轮累积**（官方
  agent-instructions 按 sameContextPayload 去重=按内容版本累积）。DSH 另有
  原生第三路线 `systemPrompt.context()`：durable user-role snapshot，
  `RuntimeContextProjection` 仅在内容变化时物化、自动按内容去重，是「会变的
  状态」的第一类原语。结论：**维持 prompt-section 单路线，不实现
  injectMode**；若未来迁移（触发条件与 split 蓝图见归档任务
  08-26-pre-step-eval 的 research/pre-step-injection.md），首选 context()
  而非 pre-step。注意 `includeRuntimeContext: false`（默认 true）会整体关闭
  context 注入——section 无此全局开关，可靠性占优。
- **`WEB_SETTINGS_NAMESPACES` 白名单在本版 DSH 不存在**（2026-08-26 全 harness
  grep 验证为空；系同类项目针对旧版 rc.6 的 `--patch-harness` 方案所描述的坑）。
  本版 apiproxy `settings.describe` 端点下发**全部**已注册命名空间，第三方插件
  的 Web 设置页走原生 `settingsScope` 服务即可，无需补丁——本插件设置标签页
  （08-26-settings-hot-reload）即按此实现，契约见
  [settings-namespace-contract.md](./settings-namespace-contract.md)。
- **`ctx.skills` provider 是 cwd 敏感且按 (scope, cwd) 缓存**（2026-09-02 实装
  验证，`@deepseek-ai/dsh-skill/lib/types/index.d.ts`）：`SkillProvider.list/get`
  收到的 `SkillLookupOptions.cwd` 即工作区选择器（官方注释 "cwd selects
  workspace-sensitive skills"）；registry 缓存已完成目录，`registerProvider`
  工厂收到的 `control.invalidate()` 清缓存并广播 `skills/change`。本插件
  bundled skills 据此门控（cwd 有 `.trellis/` 目录才供给，cwd 缺省视为非特定
  查询照常供给），`/trellis-init` 成功后调用 invalidate 防止空目录缓存滞留。

### 本仓库资产边界（08-26-trellis-git-guard 任务沉淀）

- **`assets/`（skills + scaffold）是 `trellis init --dsh` 的上游渲染产物**，
  `scripts/prepare-assets.mjs` 再生成时会整体覆盖——**任何插件自有行为不得
  落在 assets/ 内**（改了就丢）。插件侧定制一律落 `lib/`（自有代码）；
  真正属于上游技能模板的改动走 Trellis 上游仓库的 PR，再随 prepare-assets
  同步回来。git 护栏（/trellis-status 尾部段）即按此边界落在
  `lib/git-guard.js` 而非 finish-work 技能文件。
