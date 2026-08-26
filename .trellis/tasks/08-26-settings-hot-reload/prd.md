# Settings hot-reload: settings namespace + web settings tab

## Goal

把插件配置升级为 DSH 用户设置：宿主半注册 `dsh-trellis` 设置命名空间
（`~/.dsh/settings.yaml` 可覆盖、外部编辑热发布），浏览器半在
设置 → 插件 区新增「Trellis 工作流」标签页直接读写——免重启生效。

## Background（已查证事实，2026-08-26 于本机 DSH 依赖包源码验证）

- `ctx.settings` 服务（dsh-settings）：`register(ns, schema, {base})` 返回
  scope（get/watch/update）；解析层级 schema 默认 ← composition entry config
  （base）← 用户文档段；无 provider 时消费方回退 entry config。
- `dsh-settings-file` provider 默认 `watch: true`——外部编辑 YAML 后热发布，
  live 重载坏段保 last-good 不崩进程。本机 `~/.dsh/settings.yaml` 已存在
  （ui-onboarding、llm-pi-ai 等命名空间），provider 已挂载（dsh-base
  cordis.patch.yml 引用）。
- **本版 DSH 无 `WEB_SETTINGS_NAMESPACES` 白名单**（全 harness grep 为空）：
  apiproxy `settings.describe`（:3385）下发**全部**已注册命名空间——同类项目
  的 `--patch-harness` 补丁是旧版（rc.6）问题，不适用于本版。
- 客户端：`settingsScope` 服务（dsh-client-ui-settings client）提供
  `bind({namespace})` → `{getSnapshot, subscribe, set, unset}`（写经
  settings.mutate 带 expectedRevision 冲突保护）；`settings.plugins.tab`
  slot 注册即成为 Plugins 设置区顶层标签页（id 需在该 slot 内唯一）。
- 宿主半**无需 import `@deepseek-ai/dsh-settings`**（register 收纯字符串
  namespace，服务经 ctx 注入）——本地 node_modules 也无该包，避免新依赖。

## Requirements

### R1 宿主半：设置命名空间 + 生效配置

- 新模块 `lib/settings.js`：`createEffectiveConfig(ctx, config, schema)` →
  `{ get(), watch(cb) }`。
  - 注册走 `ctx.inject(["settings"], …)`（响应式，与 webServer 路由同模式）；
  - base = `schema(config ?? {})`（规范化默认值）；
  - register 抛错（如存储段非法）→ `ctx.logger.warn` + 回退 base，不崩；
  - 无 provider：get() 恒返回 base，watch 返回 no-op disposer。
- namespace 固定 `dsh-trellis`（kebab-case，与插件名一致）。
- `lib/index.js` 全部 config 读取改走 `cfg()`。

### R2 各字段的生效时机（live 语义矩阵）

| 字段 | 生效时机 | 实现 |
|---|---|---|
| pythonCommand | 每次命令调用 | handler 内 `cfg().pythonCommand` |
| stallMinutes / circuitBreakerThreshold | 每次状态请求 | `createStatusRouteHandler({getConfig})` 请求时读取 |
| statusCard | watch 即时挂/卸路由 | inject(webServer) 内 sync + cfg.watch |
| injectWorkflowState / workflowSectionOrder | 新会话（agent/created 时读取） | 文档化为「新会话生效」 |

### R3 路由配置 getter 化（向后兼容）

- `createStatusRouteHandler` 接受 `getConfig: () => config`（新）或旧的
  直接值形态（存量测试不动）；请求路径每次调用 `getConfig()` 取
  stallMinutes / circuitBreakerThreshold。

### R4 浏览器半：设置标签页

- `src-client/index.js`：inject 增 `settingsScope`；注册
  `settings.plugins.tab`（id `dsh-trellis`，label「Trellis 工作流」）。
- 新组件 `src-client/settings-tab.jsx`：
  - `useSyncExternalStore` 订阅 scope 快照
    （{status, value, base, user, revision, writable}）；
  - 六个字段全部可编辑（statusCard/injectWorkflowState 开关、
    stallMinutes/circuitBreakerThreshold/workflowSectionOrder 数字、
    pythonCommand 文本）；显示「已覆盖默认」标记 + 重置（unset）按钮；
  - 不可用态（provider 缺失/只读）：显示说明不渲染表单；
  - 写入走 scope.set/unset（即时写 + 结果反馈），错误不抛出边界。
- `package.json` `dsh.client.inject` 增 `@deepseek-ai/dsh-client-ui-settings`
  （settingsScope 服务的提供方）；**零新 npm 依赖、零 bundle 运行时依赖**
  （服务经 ctx 传入，src 不 import 该包）。
- 重建 `lib/client.js`（构建链不变）。

### R5 不破坏

- 现有 unit/api 套件全绿（存量 status-route 值形态调用不改动）；
- 面包屑注入输出、命令行为、R12 产物直开等既有能力不变；
- 无 settings provider 的部署（headless 等）行为与现状完全一致。

## Non-goals

- 不做 settings.yaml 的直接文件写入或 schema 外字段透传（一律走 ctx.settings）。
- 不做 injectWorkflowState/workflowSectionOrder 的存量会话热切换（需跟踪
  已注册 agent 的 disposer，收益不配复杂度）。
- 不做 locale 多语言（tab 与字段标签随包中文硬编码，与现有面板一致）。

## Acceptance Criteria

- [ ] UT：settings 模块层级解析（base 覆盖默认/user 覆盖 base）、无 provider
      回退、register 失败回退、watch 订阅/解除、no-op watch。
- [ ] UT/IT：路由 getConfig 活性——同一 handler 两次请求间变更 getter 返回值，
      响应行为（stall 判定/熔断阈值）随之变化；旧值形态构造的 handler 行为不变。
- [ ] UT：bundle 契约更新——dsh.client.inject 含 dsh-client-ui-settings，
      bundle 内 inject 数组含 settingsScope，wrapper 形状不变。
- [ ] IT：createEffectiveConfig + 路由端到端——fake scope 值变更后
      /api/status 响应变化（settings → 生效配置 → 路由全链路）。
- [ ] 全量 unit + api 套件全绿；`npm run build:client` 重建产物并提交。
