# Unit Test Plan — 08-27-set-current-task-endpoint

| 用例 | 覆盖 | 分级 |
|---|---|---|
| UT-201 | US-001 AC1：合法写入后指针形状正确（platform/last_seen_at/current_task/current_run）且回 `{ok:true,currentTaskId}` | must |
| UT-202 | US-001 AC1：既有指针含未知字段 `custom_x` → 写后保留 | must |
| UT-203 | US-001 AC2：损坏 JSON → 最小形状重写不抛 | must |
| UT-204 | US-001 AC3/AC4：taskId 非法字符/目录不存在/参数缺失 → 400 且零写入（指针文件不变） | must |
| UT-205 | US-001 AC5：allowTaskMutation=false → apply 后 POST 路由未注册（fake webServer 断言零注册） | must |
| UT-206 | US-001 AC5：cfg.watch 翻转 true → 路由注册；翻回 false → 注销 | must |
| UT-207 | US-002 AC1：写入后 usage/source 组装 currentTask=新 taskId（判定链闭环） | must |
| UT-208 | US-002 AC2：会话 A 写指针，会话 B 指针文件逐字节不变 | must |
| UT-209 | NFR：写入用 tmp+rename（源码断言 renameSync 调用存在；失败路径不留 tmp 残留——unlinked） | must |
| UT-210 | US-003 AC2：GET 响应含 `mutation.enabled` 与配置一致 | must |

要点：UT-201~204 直测 `lib/task-mutation.js`（tmpdir fixture）；UT-205+ 走 fake ctx + handler 捕获。
