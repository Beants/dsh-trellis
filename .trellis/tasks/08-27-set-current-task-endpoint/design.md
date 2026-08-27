# Design — 08-27-set-current-task-endpoint

## 架构决策

1. **路由层挂载**（`lib/index.js`）：既有 `syncRoute`（statusCard 开关）扩展为双路由同步——`allowTaskMutation=true` 时额外注册 `POST /trellis-card/set-current-task`（同款 prefix 挂载、cfg.watch 热挂载/卸载、webServer effect 清理）。关闭时路由不存在（404 语义）。
2. **处理器**（`lib/status-route.js`）：mount prefix 剥离后识别 `set-current-task` 子路径；读 body JSON；校验（参数齐 / taskId 匹配 `^[A-Za-z0-9._-]+$` / 任务目录存在）→ 400；通过后写指针。
3. **写入**（`lib/task-mutation.js` 新建，纯函数可测）：
   - 读既有指针 JSON（损坏 → 最小形状 `{platform:"dsh", current_run:null}` 重置）
   - 保留全部未知字段；set `platform:"dsh"`、`last_seen_at`、`current_task:".trellis/tasks/"+taskId`；缺 `current_run` 键补 null
   - 原子写：同目录 tmp 文件 + `renameSync`
   - `ctx.fs` 不用（本仓库 host 半统一 node:fs；pitfalls 第 2 条仅约束 ctx.fs 路线）
   - 文件头 `// Pointer write pattern borrowed from QianziTech/dsh-trellis-dashboard (MIT)`
4. **配置**（`lib/settings.js`）：`allowTaskMutation: boolean = false` 进 schema；settings-namespace-contract 矩阵补行（生效时机=路由挂载级，同 statusCard）。
5. **开关可见性**：`/trellis-card` GET 响应加 `mutation: { enabled: boolean }`（PRD 5.1），前端据此渲染按钮，杜绝盲点 404。
6. **前端**（`src-client/panel.jsx`）：任务行「设为当前任务」按钮（enabled 才渲染）→ POST → 行内成功/失败反馈 + 触发立即刷新；`lib/client.js` 重建进 VCS。
7. **C 不变量升级**：写点计数测试——`lib/` 全域 `writeFileSync|writeText` 调用点中，唯一允许的 `.trellis/` 写入路径必须经 `lib/task-mutation.js`（grep 断言集中单点）。

## 边界

- 不改判定链代码（写入后互通靠判定链既有第一优先=会话指针，测试断言闭环即可）
- sessionId 也过 `^[A-Za-z0-9._-]+$` 校验（文件名安全）
