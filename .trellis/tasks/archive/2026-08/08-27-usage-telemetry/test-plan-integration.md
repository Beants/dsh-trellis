# Integration Test Plan — 08-27-usage-telemetry

覆盖矩阵：

| 用例 | 覆盖 | 分级 |
|---|---|---|
| IT-001 | US-002 AC1：会话 A/B 各发事件 → 各自 /trellis-card 响应只含本会话记录（进程内真实路由 handler 驱动，fake webServer 捕获） | must |
| IT-002 | US-002 AC4 / 只读不变量：全量测试跑完后 git status 无 .trellis/ 内新文件；grep 断言 lib/ 新增代码零 writeText/writeFileSync 调用点 | must |
| IT-003 | US-003 AC3：npm run build:client 后 lib/client.js 含 usage 区块标识（class/字符串 grep），产物提交进 VCS | must |
| IT-004 | US-004 AC2：settings 热更新（cfg.watch 触发）翻 usageTelemetry → 下一次请求 usage 段为空（不重启） | should |
| IT-005 | 既有回归：219 项既有测试全绿 + /trellis-card 既有字段（task/phase/evidence 链）语义不变 | must |

要点：

- IT-001 复用 test/api 既有 fake ctx + handler 捕获模式（参见 status-route.test.mjs 的组装方式）。
- IT-002 的「零写入点」是本任务最重要的安全网——只读投影不变量，等价于来源仓库 coupling.test.js 的写点计数手法（借其检测思路，署名来源）。
- 空态文案断言（US-003 AC2）放 IT-003 一起做产物级 grep。
