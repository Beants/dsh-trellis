# 集成测试报告 (Integration Test Report) — 任务选择器归档按需加载

> 对应基线：`test-plan-integration.md`（IT-001…007）
> 执行环境：local，node --test（Node v22），`node --test test/api/archive-view.test.mjs`（createStatusRouteHandler + 假 res 形态）；IT-007 为 GUI 人工用例

## ① 总结（Summary）

- 结论: **有条件通过**（自动化 6/6 全绿；IT-007 人工首验 BLOCKED——依赖宿主重启加载新服务端代码 + 用户浏览器操作，非代码缺陷）
- 代码检查: 已由单元报告覆盖（同一变更集）；本轮无新增问题
- Integration: 6/6 automated passed（0 fail）；IT-007 ⏸ BLOCKED（0 fail）
- 测试过程问题: 1 个（阻塞 1 个 —— IT-007 的执行条件，非产品缺陷；已修复 0，转人工核验）
- 放行建议: 代码可提交；IT-007 转入「待人工核验清单」，宿主重启后在 GUI 完成首验
- 附：live 冒烟（127.0.0.1:3080）已确认运行中宿主仍为旧服务端代码——`/api/archive` 返回插件 JSON 签名 `{"error":"not found"}`（路由注册链路在、子路径未识别=旧代码），符合 webserver-route-contract 的「服务端代码无 HMR」预期；重启后自动加载新代码

## ② 逐用例结果表

| ID | Description | Result | Actual Input | Actual Output/Assertion Evidence |
|----|-------------|--------|--------------|----------------------------------|
| IT-001 | /api/archive 默认参数响应形状 | ✅ PASS | handler 直调 `GET /trellis-card/api/archive?cwd=<tmpdir>`（2 归档：done-task/older-task + live-task） | 200；`limit===10`、`offset===0`、`total===2`；月序 `["2026-08","2026-07"]`；`groups[0].tasks[0]={id:"done-task",status:"completed"}`；live-task 不在任何组（node:test ok 1） |
| IT-002 | 12 条归档两页翻页端到端 | ✅ PASS | `?cwd=` 与 `?cwd=&limit=10&offset=10`（12 任务夹具） | p1 `total===12`、页内 10 条；p2 `["t11","t12"]`；并集 12、交集 0；回显 `limit===10, offset===10`（ok 2） |
| IT-003 | /api/status 两分支 payload 契约 | ✅ PASS | `computeStatus({cwd,sessionId:"S1"})`（任务分支）；加写 S2 指针后 `sessionId:"no-such-session"`（no-task 分支）；删 archive/ 的空变体 | 两分支 `!("archive" in payload)` 且 `archiveTotal===2`；空变体 `archiveTotal===0`（ok 3） |
| IT-004 | /api/archive 非法 cwd 400 | ✅ PASS | `?cwd=relative/path`；缺 cwd | 均 400，`$.error === "cwd must be an absolute path"`（ok 4） |
| IT-005 | 归档任务选中端到端（行为保持） | ✅ PASS | `GET /api/status?cwd&sessionId=S1&taskId=done-task`（经 handler） | 200；`task={id:"done-task",status:"completed",source:"manual-archive"}`；`Array.isArray(phases)`；payload 无 `archive` 键、`archiveTotal===2`（ok 5） |
| IT-006 | limit 钳制回显端到端 | ✅ PASS | `?limit=500`；`?limit=abc` | `$.limit===100`（页内条目 ≤ total）；`$.limit===10`（ok 6） |
| IT-007 | 浏览器半侧状态机人工首验 + 机械门禁 | ⏸ BLOCKED | 计划输入：DSH Web GUI（127.0.0.1:3080）trellis workflow tab 下拉 `.tc-titleselect`，本仓库 `.trellis/tasks/archive/`（>10 条）为真实夹具 | 阻塞原因：宿主进程仍在运行旧服务端代码（live 冒烟：`/api/archive` → `{"error":"not found"}`，旧代码无该子路径）。恢复条件：重启 dsh 宿主 → 页面刷新 → 按 test-plan-integration.md IT-007 的 12 步清单执行。机械门禁部分**已执行**：AC14 grep 空（exit 1 无匹配）；`npm run build:client` 产物 80.9kb、新于全部 src-client 源文件、wrapper 头三行完好（`window.__ModuleLoader__.load({ id: "dsh-trellis" …`） |

覆盖行：PASS 6 + FAIL 0 + BLOCKED 1 = 7（= test-plan-integration.md 用例总数）。

## ③ 测试过程问题记录（Issue Log）

| # | 关联用例 | 问题现象（实际观察） | 是否阻塞 | 临时处置 | 根因 | 解决过程及代码修改 | 修复状态 |
|---|----------|---------------------|----------|----------|------|-------------------|----------|
| 1 | IT-007 | live 冒烟 `curl http://127.0.0.1:3080/trellis-card/api/archive?cwd=<repo>` 返回 `{"error":"not found"}`——插件路由分发层在（JSON 签名），但运行中宿主不识别新子路径 | 是（仅 IT-007） | IT-007 标 BLOCKED；自动化 6 用例经 createStatusRouteHandler 直调新代码全部通过，不受影响 | 运行环境（非产品代码）：dsh 宿主进程启动早于本次服务端代码修改，服务端无 HMR（webserver-route-contract §6 明示「宿主重启加载新服务端代码」） | 无代码修改（预期行为）。恢复动作：重启 dsh 宿主 → 浏览器刷新 → 执行 IT-007 12 步人工清单 | 未修复（非缺陷，转人工核验） |

### 待人工核验清单

| 项 | 原因 | 现场位置 | 恢复条件 |
|----|------|----------|----------|
| IT-007（12 步下拉状态机首验） | 需重启后的 GUI + 用户浏览器交互，无法在本 session 内自动化 | test-plan-integration.md IT-007 步骤 1-12；机械门禁两项已完成 | 重启 dsh 宿主（加载新 lib/*.js）→ 刷新页面 → 逐步行清单；重点断言：默认无归档分组且轮询响应无 `archive` 键、「加载归档…」→ ≤10 条月分组、「再加载 10 条（已加载 N/M）」、加载尽「已加载全部 M 条」、断网重试路径、冷启动 `<id> · 归档` 占位 |

### 结案附记（2026-08-26，归档后补录）

IT-007 的核心路径已通过**真实 GUI live 验证闭合**（computer-use 驱动，非自动化回归）：

- 宿主重启后用户实测发现一处真缺陷：valueless select 死点击（受控
  select value 空时 DOM 默认选中第一个 option = sentinel，点击 0→0 不派发
  change，fetch 永不发起）。修复见 commit `30766ba`（占位首项 + 展示行
  value 防撞值），根因与教训已沉淀至 spec。
- 修复后在运行中的 GUI 上全链路复验：占位项守住默认选中 → 点击
  「加载归档…」→「归档 · 2026-08」六条归档任务全部渲染 → 终态
  「已加载全部 6 条」。即清单重点断言中的第 2-4 组已当场验证通过。
- 未在本次闭合的子项：断网重试路径（步骤 11-12）、翻页（本仓库归档
  仅 6 条 < 10，无第二页可翻）。两者由单元/接口测试的降级与分页契约
  （UT-002/004、IT-002）覆盖，GUI 层留待日常使用自然观察。
