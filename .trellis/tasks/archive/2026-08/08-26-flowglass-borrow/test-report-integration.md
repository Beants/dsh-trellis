# 集成测试报告 — flowglass-borrow（IT-001 ~ IT-006 + Manual IT-101 ~ IT-106）

## ① 总结（Summary）

**结论：自动化部分通过；手工 GUI 清单（IT-101~106）待用户执行。** 进程内 handler 直调套件 `node --test test/api/*.test.mjs` 59/59 通过、0 失败（含本任务 IT-001..004·live 四例与 IT-003 契约更新）；bundle 冒烟 `node scripts/smoke-client.mjs throw|stub` 双模 OK（IT-005/006）；既有 api 套件零回归。**放行建议：自动化证据充分；IT-101~106 为纯浏览器行为（本仓库无浏览器自动化基建，test-plan-integration.md 已声明 Manual + 理由），需用户在重启 dsh web 后逐项确认——这是本任务唯一未闭环项。**

## ② 逐用例结果表

| 用例 | 路线 | 实际输入 → 观察结果 | 状态 |
|---|---|---|---|
| IT-001 | 进程内直调 | stub liveProvider（running+1 子代理）+ fixture cwd → 200；`$.live.available===true`、`subagents[0].steps===7`、`agentStatus==="running"`；既有键 `phases`/`attention` 仍在 | ✓ |
| IT-002 | 进程内直调 | provider 抛 `Error("boom")` → 200；`live.available===false`、`parseError` 含 boom；`$.phases` 不受影响 | ✓ |
| IT-003 | 进程内直调 | `liveExecution:false` → 200；响应 JSON 无 `live` 键（hasOwnProperty false） | ✓ |
| IT-004 | 进程内直调 | retries 未落定链 + interrupted → attention 各 +1 条、⚠N +2、agent-running 不计入；链收敛为最新一条（重试 2/3） | ✓ |
| IT-005 | bundle 冒烟 | `smoke-client.mjs throw`（敌意 require）→ factory 不抛，`apply` 为函数 | ✓ |
| IT-006 | bundle 冒烟 | `smoke-client.mjs stub`（`{MarkdownText}` stub）→ guarded require 解析到 stub 非 null | ✓ |
| IT-101~106 | Manual | **待执行**：实时执行条渲染 / rail 打开·拖宽·记忆 / 复制 / Markdown 预览 / 续作草稿 / liveExecution 热开关。前置：重启 dsh web + 刷新浏览器；清单见 test-plan-integration.md 场景 M | ⏳ 待人工 |

（IT-003 契约断言随 settings 迁移更新：`settings.section` 在产物、旧 `settings.plugins.tab` 字符串不得残留。）

## ③ 测试过程问题记录（Issue Log）

| # | 问题 | 根因与修复 |
|---|---|---|
| 1 | check 轮发现 live-strip.jsx `useNow()` 位于条件 return 之后——live 段在 5s 轮询间翻转 available 会导致 React hooks 数量变化崩溃 | Rules-of-Hooks 违规。修复：钩子上提到早退 return 之前（src-client/live-strip.jsx）。复跑 api 59/59 绿 |
| 2 | settings 迁移 settings.section 后 IT-003 断言旧 slot 名失败（settings-route.test.mjs:282） | 契约断言滞后。修复：断言改 `settings.section` + 新增旧字符串反向断言；spec 文档同步 | 
| 3 | 无其他问题 | — |
