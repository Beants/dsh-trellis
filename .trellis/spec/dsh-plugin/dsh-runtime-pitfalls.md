# DSH 宿主运行时 Pitfalls（外部同类实现沉淀）

> **来源**：以下事实蒸馏自同类插件 [QianziTech/dsh-trellis-dashboard](https://github.com/QianziTech/dsh-trellis-dashboard)（MIT，v0.1.0）的 `.trellis/spec/dsh-plugin/pitfalls.md`、`host-half.md` 与 `lib/index.js` 源码注释。事实性结论按其测试守护与源码交叉核对收录；**每条显式标注验证状态**——「外部验证」= 来源仓库的测试/源码背书、本仓库未复验；「本仓库已复验」= 我们的代码已按此行事。
>
> **为何收录**：08-27 起的遥测（`08-27-usage-telemetry`）与写入口（`08-27-set-current-task-endpoint`）任务将首次触碰这些 API 面，先固化事实防重踩。

## 1. 会话身份字段：`exec.agent.sessionId` 运行时为 null

- **现象**：事件回调里 `exec.agent.sessionId` 恒为 null（声明存在、运行时不可用），拿它做会话隔离全部失效。
- **规则**：会话身份用 `exec.agent.id`（来源仓库实测等于 DSH 会话 id）。
- **适用性**：`08-27-usage-telemetry` 的 `fs/observed` / `tools/result` 订阅记录必须用它打 per-session 戳。
- **验证状态**：外部验证（其 `test/host.test.js` usage 隔离用例守护）。本仓库首个消费者落地时须复验并回填本文。

## 2. `fs.writeText` 必须显式传 sandboxPolicy

- **现象**：`ctx.fs.writeText(target, content)` 省略 policy 参数时回落 deployment 默认（无 workspaceRoot），工作区内写入被 **DENY**——读操作不需要、写操作必踩。
- **规则**：写工作区文件显式传 `{ mode: "workspace-write", workspaceRoot: <ws>, sessionId }`（与 bash/fs 工具层同语义）。
- **适用性**：`08-27-set-current-task-endpoint` 写会话指针时。注意：本仓库 host 半现状是 `node:fs` 直读（`lib/status-source.js:12`），不经 `ctx.fs`——本条只约束未来走 `ctx.fs` 的写入路径。
- **验证状态**：外部验证（其 `lib/index.js` writeText helper 注释 + host-half spec）。

## 3. `ctx.fs` 路径拼接：绝对段规则

- **现象**：自写 joinPath 对每段 `replace(/^\/+/, '')` 会把 `/mnt/…` 剥成相对路径，后续 `fs.resolve` 全挂。
- **规则**：绝对段（`/^[/\\]/`）必须 reset join 并保留前导 `/`。
- **适用性**：本仓库 host 半用 `node:path` + `node:fs`（真实路径语义，无此坑）；**仅当未来改走 `ctx.fs`**（如沙箱一致性要求）时适用。
- **验证状态**：外部验证（其 `test/host.test.js` 绝对 workspacePath 用例）。

## 4. `task.json.id` ≠ 任务目录名（指针特有事实）

- **现象**：任务目录是 `MM-DD-<slug>`，`task.json.id` 是 `<slug>`——两轨。
- **规则**：**会话指针 `current_task` 引用的是目录名**（`.trellis/tasks/<dir>`，取尾段 `split('/').pop()`），不是 json `id`。
- **适用性**：本仓库任务 id 命名空间已由 [status-data-contract.md](./status-data-contract.md) 覆盖（`meta.id || basename`）；本条补充的是**指针侧**事实——我们的当前任务判定链与 dsh-trellis-dashboard 的指针写入操作同一文件（`.trellis/.runtime/sessions/dsh_<sessionId>.json`），语义兼容。
- **验证状态**：id 双轨 = 本仓库已复验（status-data-contract）；指针引用目录名 = 外部验证（其判定链源码），与本仓库判定链读同一文件这一兼容性判断为源码级核对。

## 5. Markdown HTML 注释被渲染 —— 本仓库不适用

- **现象**（来源仓库）：自绘渲染器把 `<!-- … -->` 当段落渲染。
- **适用性**：**不适用**。本仓库浏览器半复用宿主 `@deepseek-ai/dsh-client-ui-primitives` 的 `MarkdownText` 原语（`src-client/md-renderer.js` 守护式懒解析，失败降级纯文本），没有自绘渲染器，注释处理归宿主原语。
- **验证状态**：本仓库已复验（md-renderer.js 的解析路径）。

## 6. 勾选框被 flex-wrap 挤到独立行 —— 条件适用

- **现象**（来源仓库）：容器 `flex-wrap:wrap` 时 checkbox 换行错位。
- **规则**：自绘勾选 UI 时 checkbox `flex-shrink:0` + 文字 `flex:1; min-width:0`。
- **适用性**：若 `08-27-task-card-content` 的 AC 清单走 MarkdownText 则不适用；**若自绘 AC 勾选行则必须遵守**。
- **验证状态**：外部验证（其 `test/client.test.js` md-taskbox 结构用例）。

## 7. 无 Host→Client 推送通道

- **现象**：发布插件的 client↔host 只有 HTTP 请求/响应（动态插件另有 `host.call` RPC，也无推送）。
- **规则**：client 侧数据新鲜度只能轮询；挂载时启动、卸载即停。
- **适用性**：本仓库面板即按此实现（`src-client/panel.jsx` 1s tick + fetch）。
- **验证状态**：本仓库已复验。

## 维护约定

- 每条「外部验证」条目在本仓库首次消费时（遥测/写入口任务）**必须实机复验**，复验后改标注并补充本仓库证据位置。
- 新增条目沿用四列结构：现象 / 规则 / 适用性 / 验证状态。
