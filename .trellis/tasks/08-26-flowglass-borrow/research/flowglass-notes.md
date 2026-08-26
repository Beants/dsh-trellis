# Flowglass 源码调研笔记（2026-08-26）

来源：https://github.com/Iwctwbh/dsh-flowglass（MIT, v0.4.1），浅 clone 至 /tmp/dsh-flowglass 逐文件阅读。

## 已验证的宿主服务 API（借用的基础事实）

| 服务 | API | 证据 |
|---|---|---|
| sessions | `get(sid)` → `{events[], header}`（活会话内存快照，零 IO）；`list()` → header 数组（含 cwd） | shared/host.js:107-135 |
| sessionPersistence | `readFrom(sid, count)` → `{events[], meta}`（增量） | shared/host.js:117-127 |
| sessionQuery | `readSession(sid)` → `{events[], session}`（全量） | shared/host.js:129 |
| agents | `get(sid)` → `{status}`（"running"/其他）；sessions 服务缺失时以「日志条数增长」兜底判活 | plugins/flow/tool.js:294-303, 579-602 |
| sessions（client 半） | `fork({sessionId, atSeq, increaseTitle})`、`open(childId)`、`provideInfo(sid).props.inputActions.setDraft(text)` | flowglass/lib/client.js:2130-2165（branchFlowAt / putFlowContextIntoDraft） |
| MarkdownText | `@deepseek-ai/dsh-client-ui-primitives` 导出；flowglass bundle 头部 `require` + peerDeps 声明 | flowglass/lib/client.js:7-8, 143-148 |

## 事件流解析口径（plugins/flow/tool.js parseItems，1-251 行）

- `tool/call` + `tool/result` 按 callId 配对；result 的 `message.content[]` 里找首个 `toolCallId` 块；`data.error` 或首块 `isError` → error。
- 流式助手卡：`assistant/chunk` 按 `turn:step` 键建草稿（首 chunk seq 为稳定键）；chunk 文本扫描结束后合并一次（防 O(n²)）；`assistant/message` 原位落定。
- 中断：step/end（或 turn/end）已到但无最终 message → 落定 interrupted；`finish` 块 `reason.kind==="error"` 保留 failCode/failMsg。
- 重试：`llm/retry`（retry/maxRetries/delayMs/failure.code）按 turn:step 追加；`llm/retry-started` 按 retryId 回填 startedAt。
- 子会话 id：resultText 正则 `/subagent\s+([0-9a-f]{8}-[0-9a-f-]{27,})/i`。
- 噪声：`user/message` source.kind!=="user" 且空内容 = 上下文注入占位，跳过。

## UI 模式（plugins/toolbox/client.js）

- 详情 rail：右侧浮层（不插内容流防滚动跳跃）、左缘拖拽调宽 + localStorage 记忆、内容框标题行复制按钮、首开滑入动画不重播（freshSeq 手法）。
- Markdown：默认 MarkdownText portal 渲染、可切原文、复制保留原文、无 renderer 降级纯文本。
- 面板轮询：`data-autorefresh=2000` 每 2s 静默重拉；读缓存「count 不变即命中」。

## 不借鉴三项（结论 + 理由）

1. 宿主拼 HTML + 通用壳架构——本项目数据源是 .trellis/ 文件，React 面板路线不变。
2. `localStorage['dsh.sessions.current']` Storage.setItem 补丁桥——本项目经 slot props 拿 sessionId，无此痛点。
3. 导航区 DOM 注入 + MutationObserver——slot 注入已解决入口。

## 其他参考

- smoke 测试模式：mock ctx 真实求值插件实现、断言 HTML/state 契约（smoke/*.cjs）；本项目适配为 node --test + 伪造事件流。
- 许可证：flowglass MIT，与本项目 AGPL-3.0-only 单向兼容（MIT 代码并入 AGPL 项目合法）。
