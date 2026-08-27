# Design — 08-27-usage-telemetry

## 架构决策

**独立模块 + liveProvider 同款注入模式**（对齐 08-26-flowglass-borrow 的 live execution 先例）：

1. **`lib/usage-telemetry.js`（新建）**：`createUsageTracker({ cap = 40 })` 返回
   `{ handleFsObserved(target, observation, actor), handleToolsResult(exec), usageFor(workspacePath, sessionId) }`。
   纯逻辑可单测：兴趣正则、`agentIdOf` 容错、环形截断、路径边界过滤（normSep + `ws + '/'` 前缀）。
   文件头加 `// Usage tracking pattern borrowed from QianziTech/dsh-trellis-dashboard (MIT)`。
2. **`lib/index.js`**：apply 内 `cfg.get().usageTelemetry` 为真时
   `ctx.on("fs/observed", ...)` / `ctx.on("tools/result", ...)` 接 tracker；
   tracker 经 `createStatusRouteHandler({ ..., usageTracker })` 注入——与 liveProvider
   完全同生命周期（路由挂载时读取，开关热生效按请求判断）。
3. **`lib/status-route.js`**：响应组装处加 `usage: usageTracker ? usageTracker.usageFor(ws, sessionId) : { specReads: [], skillLoads: [] }`。
   **不动 `lib/status-source.js`**（它是同步 fs 投影，事件态内存数据归路由层）。
4. **`lib/settings.js`**：Config schema 增 `usageTelemetry: boolean = true`；
   settings-namespace-contract 的字段生效矩阵同步补一行（读时机=每次请求）。
5. **`src-client/`**：状态卡新区块「spec / skill 使用」（panel.jsx section），
   空态文案；`npm run build:client` 重建 `lib/client.js` 并随代码一起提交（产物进 VCS）。

## 关键事实引用

- 会话身份：`exec.agent.id`（pitfalls 第 1 条；`sessionId` 字段运行时 null）
- 兴趣路径：`/\.trellis[\\/]spec[\\/]|\.agents[\\/]skills[\\/]|\.dsh[\\/]skills[\\/]/`
- 借鉴源码参考：`/tmp/dtd/lib/index.js`（不存在时 `git clone --depth 1 https://github.com/QianziTech/dsh-trellis-dashboard /tmp/dtd`）

## US-001 AC4（exec.agent.id 实机复验）的归属

子代理无法触发真实 DSH 事件总线（它自身会话的事件不走本插件实例）。实现时：
代码按 `exec.agent.id` 落地 + 单测覆盖；**实机复验由主会话在 composition 重启后做**，
回填 dsh-runtime-pitfalls.md 第 1 条验证状态。此 AC 在 check 阶段标
`pending-real-machine`，不阻塞本任务归档（归档报告注明）。

## 不变量守护

- `lib/` 全域零新增 `writeText`/`writeFileSync`（IT-002 grep 断言）
- 既有 219 测试全绿；/trellis-card 既有字段不动
