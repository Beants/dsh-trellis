# Design — 08-27-task-card-content

## 架构决策

1. **`lib/task-content.js`（新建）**：纯函数模块，可直测：
   - `parseAc(md)` → `[{done, text}]`：CRLF 容忍（`\r$` 剥离）、`- [ ]`/`- [x]`/`- [X]` 三态；跳过围栏代码块内行
   - `extractGoal(md)` → `string`：`## Goal` 段非空行拼接 ≤400；回退首个 `#` 标题 ≤200；再回退首个非空行
   - `readWorkspaceSessions(trellisRoot, developer)` → `{index, journals[]}|null`：开发者名 `path.basename()` 净化防穿越；index.md 前 1200；journal-N.md 按 N 降序取 3，各前 1500 + 行数
   - `reverseSessionLookup(sessionsDir, knownTaskIds)` → `Map<taskId, sessionId[]>`：只认 `dsh_*.json`，`current_task` 尾段匹配已知任务目录名（stale 忽略），JSON 损坏跳过，去重
   - 文件头 `// Parsing helpers borrowed from QianziTech/dsh-trellis-dashboard (MIT) — parseAc/snippet pattern`
2. **`lib/status-source.js`**：任务投影处消费——当前任务详情加 `ac`/`acDone`/`acTotal`/`description`；任务列表（含归档视图用的列表函数）各任务加 `sessions`；顶层响应加 `workspaceSessions`。读取用既有同步 readFileSync + existsSync 前置模式。
3. **`src-client/detail-rail.jsx`**：AC 区自绘勾选行（结构化数据非 markdown）——勾选框 `flex-shrink:0` + 文字 `flex:1;min-width:0`（pitfalls 第 6 条落地）；journal 摘要走既有 MarkdownText 守护式路径。panel.jsx 任务行加 sessions 徽标（有绑定会话时）。
4. **`lib/client.js`**：`npm run build:client` 重建进 VCS。

## 适用性判断记录（US-004 AC2）

AC 勾选行=自绘（结构化 `{done,text}`，非 markdown 源文本）→ pitfalls 第 6 条适用并遵守；
journal 摘要=markdown 源文本 → 走宿主 MarkdownText（pitfalls 第 5 条不适用路径）。
check.jsonl 记录此二选一判断。

## 不变量

- 零写入（lib/task-content.js 纯读；grep 断言无 writeText/writeFileSync）
- 既有 219+ 测试全绿；判定链不动（reverseSessionLookup 是只读反查，不参与 currentTask 解析）
