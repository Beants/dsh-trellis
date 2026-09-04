# Client Bundle Contract — 浏览器半构建链与 wrapper 形状契约

> 2026-08-25/26 由 `trellis-status-card` 任务实现沉淀：DSH web shell 只认
> "lazy-CJS factory" bundle 形状；官方 clientBundle 构建预设未发布，本仓库用
> esbuild + banner/footer 自行复刻。宿主侧证据：`dsh-web` shell 的模块加载器
> （`window.__ModuleLoader__.load({id, factory})`）；同构官方用法：
> `@deepseek-ai/dsh-agent-instructions` 之外的官方 client 插件 bundle 头部。
> 调研全记录在任务归档前位于 `.trellis/tasks/<task>/research/dsh-client-plugin-api.md`。

## Scenario: 修改浏览器半代码并产出 lib/client.js

### 1. Scope / Trigger

改 `src-client/` 任何文件、调整构建脚本 `scripts/build-client.mjs`、或排查
「插件装了但浏览器半不出现/报模块加载错误」时。

### 2. Signatures

```js
// scripts/build-client.mjs —— 唯一构建入口
await build({
  entryPoints: ["src-client/index.js"],
  outfile: "lib/client.js",
  bundle: true, format: "cjs", platform: "browser",
  jsx: "automatic", target: ["chrome120"],
  external: ["react", "react/jsx-runtime",
             "@deepseek-ai/dsh-client-ui-renderer",
             "@deepseek-ai/dsh-client-ui-renderer/client",
             "@deepseek-ai/dsh-client-ui-settings",
             "@deepseek-ai/dsh-client-ui-settings/client",
             "@deepseek-ai/dsh-client-ui-primitives"],
  banner: { js: 'window.__ModuleLoader__.load({\n\tid: "dsh-trellis",\n\tfactory: (require) => {\n\t\tvar module = { exports: {} };' },
  footer: { js: '\t\treturn module.exports;\n\t}\n});' },
})

// package.json —— 浏览器半声明（三处缺一不可；primitives 为 peer，宿主已提供）
"exports": { "./client": "./lib/client.js" }
"peerDependencies": { "@deepseek-ai/dsh-client-ui-primitives": "*" }
"dsh": { "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-ui-renderer",
                                                    "@deepseek-ai/dsh-client-ui-settings"] } }
```

> **2026-09-04 更新（09-04-dsh-012-rc1-compat）**：`@deepseek-ai/dsh-client-runtime`
> 于宿主 0.1.2-rc.1 停版拆解（slots → `dsh-client-ui-renderer`、sessions →
> `dsh-api-session-controller`、workspaces → `dsh-api-workspace-controller`）。
> 新版 `dsh-client-modules` 对 `dsh.client.inject` 里解析不到的模块 id **静默
> 跳过**（不崩也不排序）——死 id 是无声的谎言，靠 UT-014 系列漂移守卫钉住。

### 3. Contracts

- **wrapper 形状**：产物必须是
  `window.__ModuleLoader__.load({ id, factory: (require) => {…; return module.exports; } })`。
  esbuild CJS 输出自带 `module.exports`，banner 定义 module、footer return——
  不要手写 bundle，也不要改用 ESM format。
- **`id` 必须等于包名**（`dsh-trellis`）。宿主按 id 对账模块，不一致则加载失败。
- **external 白名单 = unified base + 声明的注入服务**：`react`（含 jsx-runtime）
  与 inject 声明的服务模块（现为 ui-renderer / ui-settings）。向 `src-client/`
  新增任何 import 前，先确认目标在白名单内；否则要么走 require 注入服务，
  要么放弃该依赖。**零新 npm 运行时依赖进 bundle** 是硬约束。
- **`dsh.client.inject` 数组必须覆盖 factory 里 require 的所有服务**；
  inject 少声明一个，运行时该 require 就拿不到服务。
- **`@deepseek-ai/dsh-client-ui-primitives`（MarkdownText）是 external +
  peerDependencies 双声明**（08-26-flowglass-borrow 沉淀）：宿主已提供，绝不
  内联进 bundle。src-client 只允许经 `src-client/md-renderer.js` 的 guarded
  require（函数体内 `require(...)` + try/catch 缓存 null）触碰它——静态
  import 会在宿主缺包时让 factory 首跑即抛、整个标签页消失。改后必跑
  `node scripts/smoke-client.mjs throw|stub` 双模式冒烟（IT-005/006）。
  该包不进 `dependencies`、不进 `dsh.client.inject`（它经 CJS require 解析，
  不是注入服务）。
- **产物 `lib/client.js` 提交进 VCS**（安装即用，用户不需要 esbuild）；
  esbuild 只进 `devDependencies`。改 `src-client/` 后必须重跑
  `npm run build:client` 并把产物一并提交——产物与源码漂移是隐性 bug 源。
- **源码在 `src-client/`（人写的），产物在 `lib/client.js`（机器生成的）**；
  永远不要直接编辑 `lib/client.js`。

### 4. Validation & Error Matrix

| 条件 | 症状 / 处理 |
|---|---|
| external 漏配（依赖被打进 bundle） | bundle 体积暴涨；react 双实例引发 hooks 报错。检查 external 列表 |
| `id` 与包名不一致 | web shell 报模块不匹配 / 浏览器半静默不注册 |
| `dsh.client.inject` 少声明服务 | require 到 undefined，控制台 TypeError |
| 只改了 `src-client/` 没重建 | 浏览器半行为与源码不符。跑 `npm run build:client` |
| `exports["./client"]` 缺失 | 宿主不发现浏览器半，`/plugins` 不下发 |
| `format` 不是 cjs / wrapper 手误 | `__ModuleLoader__.load` 拿不到 exports |

### 5. Good/Base/Bad Cases

- **Good**：`src-client/index.js` 只 import react（服务经 ctx 取，不静态
  import 注入模块）；构建后
  `lib/client.js` 头两行是 `window.__ModuleLoader__.load({ id: "dsh-trellis", …`；
  package.json 三处声明（exports / dsh.client.platform / dsh.client.inject）齐备。
- **Base**：新增一个只依赖已有服务的组件文件——无需改构建配置，重建即可。
- **Bad**：`npm install lodash` 并在 `src-client/` 里 import——违反零运行时依赖
  硬约束；或直接编辑 `lib/client.js` 打补丁。

### 6. Tests Required

- UT（`test/unit/`）：断言 `lib/client.js` 产物头部包含精确 wrapper 三行
  （id 值、factory 签名）且 footer 有 `return module.exports;`——防手改产物。
- UT：package.json 解析断言 `exports["./client"]`、`dsh.client.inject` 存在且
  inject ⊇ src-client 实际 require 的服务名（静态扫描 import）。
- 集成（`test/api/`）：`/plugins` 下发的 bundle 内容与磁盘 `lib/client.js`
  一致（未 stale）。

### 7. Wrong vs Correct

#### Wrong

```js
// 手写 lib/client.js 或让 esbuild 产出纯 ESM
export default function MyPanel() { … }   // web shell 不认 ESM
```

```js
// 给浏览器半加运行时依赖
import clsx from "clsx";                  // 会被打进 bundle，违反 external 白名单
```

#### Correct

```js
// src-client/index.js —— 只依赖 unified base；服务经 cordis ctx 注入取得
export function apply(ctx) { ctx.slots.inject("conversation.view", () => …) }
// esbuild CJS + banner/footer 包成 factory
```
