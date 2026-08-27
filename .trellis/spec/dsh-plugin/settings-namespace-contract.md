# Settings Namespace Contract — dsh-trellis 配置热生效契约

> 2026-08-26 由 `08-26-settings-hot-reload` 任务沉淀：插件配置升级为 DSH 用户
> 设置（namespace `dsh-trellis`），宿主半注册 + 浏览器半设置标签页。
> 宿主侧证据：`dsh-settings` README（register/get/watch/update、层级解析、
> 无 provider 回退）、`dsh-settings-file` README（watch=true 默认、外部编辑
> 热发布、坏段保 last-good）、`dsh-host-apiproxy/lib/index.js:3385`
> （settings.describe 下发全部命名空间，无白名单）。

## Scenario: 读取/修改插件配置的生效路径

### 1. Scope / Trigger

任何读取或修改 dsh-trellis 插件配置（Config schema 声明的全部字段）的代码；排查
「改了 settings.yaml 不生效」「设置标签页不出现」时。

### 2. Signatures

```js
// lib/settings.js —— 唯一入口（调用方不得绕过直接读 plugin config）
createEffectiveConfig(ctx, config, schema) →
  { get: () => ResolvedConfig, watch: (cb: () => void) => () => void }

// lib/status-route.js —— 路由配置活性
createStatusRouteHandler({ mountPath, getConfig })   // getConfig: () => config
createStatusRouteHandler({ mountPath, stallMinutes, circuitBreakerThreshold })  // 旧值形态（测试兼容）
```

### 3. Contracts

- **层级**：schema 默认 ← entry config（`cordis.patch.yml` 的 `config:`，base）
  ← 用户文档（`~/.dsh/settings.yaml` 的 `dsh-trellis:` 段）。`get()` 永不
  返回 undefined（schema 规范化兜底）。
- **注册必须走 `ctx.inject(["settings"], …)`**（响应式）：settings 服务可能
  晚于本插件 apply 挂载；无 provider 的组合（headless）回调永不执行，
  `get()` 恒返回 base——与 webServer 路由同一模式（见
  webserver-route-contract.md）。
- **register 抛错（存储段被 schema 拒绝）必须 warn + 回退 base**，不得让
  崩溃传播到 apply。
- **宿主半不得 import `@deepseek-ai/dsh-settings`**：register 收纯字符串
  namespace，服务经 ctx 注入（项目 node_modules 亦无该包，import 会炸测试）。
- **字段生效时机矩阵**（改配置 ≠ 全部即时）：
  - `pythonCommand`：每次命令调用读 `cfg.get()` —— 即时；
  - `stallMinutes` / `circuitBreakerThreshold`：路由每请求读 `getConfig()` —— 即时；
  - `statusCard`：`cfg.watch` 驱动 register/dispose —— 即时挂卸；
  - `injectWorkflowState` / `workflowSectionOrder`：agent/created 时读取 ——
    **仅新会话**（不做已注册 agent 的 disposer 追踪，明确放弃）；
  - `usageTelemetry`（08-27-usage-telemetry）：事件订阅在 apply 时注册一次
    （false 时不注册）；`usage` 段每请求读 `cfg.get()` —— 关闭后下一次请求
    即空段（热生效），重开需重启才恢复采集。
  - `allowTaskMutation`（08-27-set-current-task-endpoint）：`cfg.watch` 驱动
    专用 POST 路由（`/trellis-card/set-current-task`）register/dispose ——
    路由挂载级生效，同 `statusCard` 同款生命周期；默认 **false**（零写入
    默认保持：关闭=路由不注册，404 语义非 403）。GET 响应的
    `mutation.enabled` 每请求读 `cfg.get()`，前端据此决定按钮渲染。
- **浏览器半**：设置标签页经 `settingsScope` 服务（由
  `@deepseek-ai/dsh-client-ui-settings` 提供，`package.json` 的
  `dsh.client.inject` 必须声明该包）；`bind({namespace:"dsh-trellis"})` 的
  scope 用 `useSyncExternalStore` 消费（getSnapshot/subscribe），写经
  `set/unset`（revision 冲突保护）。section 注册进 `settings.section` slot（设置左栏顶层分区，与
  general(0)/plugins(15)/agent-presets(20) 同列，order=25），id 必须在该 slot 内唯一（用
  `dsh-trellis`）。2026-08-26 前注册在 `settings.plugins.tab`（插件分组嵌套 tab），按用户决策迁移。
- **src-client 不得 import 任何 DSH client 包**（服务经 ctx 传入），bundle
  零新运行时依赖（client-bundle-contract.md 硬约束继续成立）。

### 4. Validation & Error Matrix

| 条件 | 行为 |
|---|---|
| 无 settings provider | `get()` 返回 base；`watch` 返回 no-op disposer |
| register 抛错 | `ctx.logger.warn` 一次；`get()` 返回 base |
| scope.get() 返回 undefined/null | 回退 base |
| `getConfig` 形态与旧值形态并存 | getConfig 优先；旧形态转为常量 getter（存量测试不改动） |
| settingsScope 服务缺失（浏览器半） | 跳过 tab 注册，pill/视图标签页不受影响 |
| 快照 mode ≠ "host" 或 status="unavailable" | tab 渲染「未挂载设置服务」说明，不出表单 |

### 5. Good/Base/Bad Cases

- **Good**：改 `~/.dsh/settings.yaml` 的 `dsh-trellis.stallMinutes` → 文件
  watcher 热发布 → scope.get() 变化 → 下次 /api/status 轮询即用新值。
- **Base**：headless profile（无 provider、无 webServer）——行为与本特性引入前
  完全一致（base 恒定、路由由 entry config 决定）。
- **Bad**：在 lib/index.js 里写 `config.statusCard`（绕过 cfg.get()，热生效
  断链）；或 `import { settingsNamespace } from "@deepseek-ai/dsh-settings"`
  （本地不可解析，测试全崩）。

### 6. Tests Required

- UT（`test/unit/settings-config.test.mjs`）：层级解析、无 provider 回退、
  register 失败回退、watch 订阅/解除、register 参数（ns/schema/base）。
- IT（`test/api/settings-route.test.mjs`）：scope 值变更后同一 handler 行为
  变化（getConfig 活性）；apply 级 statusCard 挂/卸（fake webServer + watch
  联动）；bundle 契约（dsh.client.inject 双包声明、wrapper 形状、
  settingsScope/settings.section 进产物，且旧 settings.plugins.tab 字符串不得再出现）。

### 7. Wrong vs Correct

#### Wrong

```js
// 组件一次性解构配置值（此后配置变更全部失明）
const { stallMinutes } = config;
const handler = createStatusRouteHandler({ stallMinutes });
```

#### Correct

```js
// 传递读取路径本身，请求时再取值
const cfg = createEffectiveConfig(ctx, config, Config);
const handler = createStatusRouteHandler({ getConfig: cfg.get });
```
