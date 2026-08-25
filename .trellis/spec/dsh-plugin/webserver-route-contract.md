# WebServer Route Contract — dsh-trellis 插件的 HTTP 端点契约

> 2026-08-25 由 `trellis-status-card` 任务的两次真实 404 事故沉淀：
> ① 注册时机竞态（路由静默丢失）；② prefix 语义误判（handler 永久 404）。
> 宿主侧证据：`dsh-host-webserver/lib/index.js` `handle()`（路由选择只用 pathname，
> 原始 `req` 直通 handler）、`match()` 边界 `=== prefix || startsWith(prefix + "/")`；
> 官方插件同构用法：`dsh-client-connection/lib/index.js`（`ctx.effect(() => ctx.webServer.register(route), label)`）。

## Scenario: 注册并实现一个插件 HTTP 端点

### 1. Scope / Trigger

插件需要向浏览器半（或外部工具）暴露 HTTP API 时。含新端点开发与 404 排查。

### 2. Signatures

```js
// 注册（lib/index.js 内）——必须响应式，不可在 apply 时直接探测
ctx.inject(["webServer"], (webCtx) => {
  webCtx.effect(() => webCtx.webServer.register({
    kind: "prefix",            // 或 "exact"
    path: "/trellis-card",     // 注册前缀；不要带尾斜杠
    handler: (req, res) => { /* 见 §3 */ },
  }), "dsh-trellis: <route label>");
});

// handler 工厂契约（lib/status-route.js）
createStatusRouteHandler({ mountPath, ...routeConfig }) → async (req, res) => void
```

### 3. Contracts

- **`req.url` 是完整原始 URL，含注册前缀**。prefix/exact 的 `kind` 只决定路由选择，
  宿主**不剥前缀**。handler 必须自己剥 `mountPath`。
- **剥离边界必须与宿主 `match()` 完全一致**：
  `pathname === mountPath || pathname.startsWith(mountPath + "/")`。
  用 `startsWith(mountPath)` 会在 `/trellis-cardfoo` 上产生假命中。
- **注册必须走 `ctx.inject(["webServer"], …)` + `webCtx.effect`**。headless profile
  永不提供 webServer 服务；apply 时同步 try/catch 探测会与 boot 顺序竞态——服务
  未就绪时路由被**静默跳过**，之后永远 404。
- **客户端 fetch 必须用完整带前缀路径**（`src-client/store.js` ↔ handler 两侧约定一致）。
- 响应统一 JSON：`content-type: application/json`，body `{"error": "<msg>"}`。

### 4. Validation & Error Matrix

| 条件 | 响应 |
|---|---|
| `req.url` 不可解析 | 400 `{"error":"bad url"}` |
| 剥前缀后子路径未知 | 404 `{"error":"not found"}` |
| query `cwd` 缺失或非绝对路径 | 400 `{"error":"cwd must be an absolute path"}` |
| handler 内部异常 | 500 `{"error": <message>}` |
| `cwd` 非 Trellis 工作区 | 200 `{"trellis":false}`（正常空态，非错误） |

### 5. Good / Base / Bad Cases

- **Good**：`ctx.inject` + `effect` 注册；handler 用宿主同边界剥 `mountPath`；客户端
  fetch 完整前缀路径。既有回归：IT-010…IT-014。
- **Base**：`kind: "exact"` 单路径端点——无需剥前缀，其余契约不变。
- **Bad**（两型真实事故）：
  ① apply 时同步探测 `ctx.webServer`（race → 路由静默丢失）；
  ② handler 按裸子路径 `/api/status` 匹配而宿主传完整 URL（永久 404）。

### 6. Tests Required

- 带前缀完整 URL 命中 → 200（IT-010，宿主实际形态）。
- 裸子路径也命中 → 200（IT-011，兼容剥过前缀的调用方）。
- 前缀下未知子路径 → 404 JSON（IT-012，含 `mountPath` 本身与 `mountPath/`）。
- 非法 query → 400（IT-013）；非 Trellis cwd → 200 `{trellis:false}`（IT-014）。
- 上线后 `curl` 冒烟：宿主重启加载新服务端代码（**服务端代码无 HMR**，client bundle 才有）。

### 7. Wrong vs Correct

#### Wrong

```js
// ① apply 时同步探测 —— 与 boot 顺序竞态，路由可能静默丢失
if (config.statusCard && ctx.webServer) {
  ctx.webServer.register({ kind: "prefix", path: "/trellis-card", handler });
}

// ② handler 按裸子路径匹配 —— 宿主传的是完整 URL，永远 404
if (pathname !== "/api/status") { res.writeHead(404); /* … */ }
```

#### Correct

```js
// ① 响应式注册：webServer 服务就绪（或已就绪）时回调，随服务一并清理
ctx.inject(["webServer"], (webCtx) => {
  webCtx.effect(() => webCtx.webServer.register({
    kind: "prefix",
    path: "/trellis-card",
    handler: createStatusRouteHandler({ mountPath: "/trellis-card", ...config }),
  }), "dsh-trellis: status card route");
});

// ② handler 自剥前缀，边界与宿主 match() 逐字一致
const subPath = (p) =>
  p === mountPath ? "/" :
  p.startsWith(`${mountPath}/`) ? p.slice(mountPath.length) : p;
if (subPath(pathname) !== "/api/status") { res.writeHead(404); /* … */ }
```

## 排查 gotcha：404 是谁发的

宿主默认 404 是**空 body**；handler 内 404 带本插件 JSON 签名
（`{"error":"not found"}`）。对比 `curl /完全不存在路径` 与插件路径的响应体，即可
区分「路由没注册上」（空 body → 查 §3 注册契约）与「注册了但路径分发错」
（JSON body → 查 mountPath 剥离）。
