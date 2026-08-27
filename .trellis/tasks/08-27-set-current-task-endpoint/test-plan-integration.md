# Integration Test Plan — 08-27-set-current-task-endpoint

| 用例 | 覆盖 | 分级 |
|---|---|---|
| IT-201 | 开关开：POST 真实 HTTP 契约（fake req/res 驱动 handler）全流程 200/400/500 矩阵 | must |
| IT-202 | C 只读不变量升级：grep 断言 lib/ 内 `.trellis/` 写入路径仅存在于 task-mutation.js 单点 | must |
| IT-203 | US-003 AC1/AC3：build 产物含按钮逻辑与错误反馈；开关关时产物不含盲点按钮（mutation.enabled 门控） | must |
| IT-204 | 既有回归：全量测试全绿；GET 既有字段语义不变 | must |
