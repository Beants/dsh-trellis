# Integration Test Plan — 08-27-task-card-content

| 用例 | 覆盖 | 分级 |
|---|---|---|
| IT-101 | /trellis-card 响应含 workspaceSessions 与当前任务 ac 字段（fixture 工作区驱动真实 handler） | must |
| IT-102 | 归档任务列表接口（若有）带 sessions 字段且 stale 指针无孤儿条目 | must |
| IT-103 | 只读不变量：grep lib/task-content.js 零 writeText/writeFileSync；全量测试后 .trellis/ 无新文件 | must |
| IT-104 | build:client 后 lib/client.js 含 AC 区与 journal 区标识（grep class 名）；产物进 VCS | must |
| IT-105 | 既有回归：全量测试全绿；判定链相关测试不动 | must |
