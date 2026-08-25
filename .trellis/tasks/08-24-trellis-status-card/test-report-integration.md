# 集成测试报告 — trellis-status-card

## ① 总结（Summary）

- **本轮结论：通过。** `node --test test/api/*.test.mjs` 15/15 通过（08-24 首轮 IT-001…IT-007 7/7；08-25 mount 前缀 404 修复后追加 IT-008…IT-014；GUI 首验回归轮追加 IT-015，全量复跑通过）；人工清单 M-1…M-4 中 M-3 已验证（启动图含 bundle），M-1/M-2/M-4 需重启 profile 后在浏览器确认，标记 **PENDING-MANUAL**（不阻塞代码层放行）。
- 端点语义（400/非 Trellis/完整载荷）、零写入只读性、gates.json 条件路由与收件箱联动均按方案验证。
- mount 前缀分发回归（IT-010…IT-014）已闭合：线上 `curl /trellis-card/api/status` 200（见 Issue #5）。
- 关键风险：浏览器半侧的 slot 渲染（M-1）依赖运行中的 dsh web 重启后观察，属本报告唯一未闭合项。
- **建议放行：是**（集成脚本层），附 PENDING-MANUAL 清单。

## ② 逐用例结果表

| 用例 | 实际输入 | 实际输出/证据 | 结果 |
| --- | --- | --- | --- |
| IT-001 缺 cwd | `parseStatusQuery(new URLSearchParams(""))` | 抛 StatusQueryError statusCode=400 | ✅ PASS |
| IT-002 相对 cwd | `?cwd=relative/path` | 400 | ✅ PASS |
| IT-003 非 Trellis 目录 | 空临时目录 | 200 `{trellis:false}`，无多余字段 | ✅ PASS |
| IT-004 完整载荷 | 夹具：S1.json→08-24-demo、gate-result 2 行、diff.json、rollbacks count=1、lifecycle 空 | trellis=true；task.id/source=session ✓；phase.step∈{implement,check} ✓；attention 含 baseline-regression 且无 ok 项 ✓；activity 时间倒序 ✓；chain 含 code-review ✓；rollbacks.count=1 ✓ | ✅ PASS |
| IT-005 只读性 | 调用前后递归快照对比 | 字节级一致（端点零写入） | ✅ PASS |
| IT-006 whenPaths 路由 | gates.json circle-review whenPaths=["svc/**"]；diffFiles=["svc/a.ts"] vs ["src/x.ts"] | 命中：required=true+pending-required+trigger；未命中：required=false | ✅ PASS |
| IT-007 verdict 转绿联动 | 追加 external-verdict(approved) 前后对比 | 前：attention 含 chain-missing(Circle)；后：circle status=pass 且该项消失（代码评审项仍在——always 必过无 verdict，符合设计） | ✅ PASS |
| IT-008 prd_confirmed=false | task.json meta.prd_confirmed=false 夹具 | phase.missing 含 meta.prd_confirmed；attention 含 prd-confirm critical | ✅ PASS |
| IT-009 chain 截断/产物行 | gates.json 14 节点 + prd.md 落盘 | chain.length ≤12；activity 含 📄 行且新→旧 | ✅ PASS |
| IT-010 完整前缀 URL 命中 | mock req url=`/trellis-card/api/status?cwd=<abs>&sessionId=S1` | 200；task.id=08-24-demo（dsh webServer 实际形态） | ✅ PASS |
| IT-011 裸路径命中 | mock req url=`/api/status?cwd=<abs>` | 200；trellis=true | ✅ PASS |
| IT-012 未知子路径 404 | `/trellis-card/`、`/trellis-card`、`/trellis-card/api/other` | 均 404 + `{error:"not found"}` | ✅ PASS |
| IT-013 非法 query 400 | `?cwd=relative/path` | 400；error 含 "absolute" | ✅ PASS |
| IT-014 非 Trellis cwd | 完整前缀 URL + 空临时目录 | 200；body 恰为 `{"trellis":false}` | ✅ PASS |
| IT-015 prd_confirmed ISO 时间戳 | task.json meta.prd_confirmed=`"2026-08-25T03:17:09+00:00"`（gate_prd_confirm.py 契约形态） | phase.missing 无 meta.prd_confirmed；attention 无 prd-confirm 项 | ✅ PASS |

执行命令：`node --test "test/api/*.test.mjs"` → `# tests 15 / pass 15 / fail 0`（08-25 GUI 回归轮复跑；`npm test` 全量 44/44 = unit 29 + api 15，fail 0）。

### 人工检查清单（Manual）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| M-1 | 重启 profile → 会话头部胶囊 + 「trellis workflow」第三标签渲染与切换 | ⏳ PENDING-MANUAL |
| M-2 | 非 Trellis 工作区不可见 + 控制台无错 | ⏳ PENDING-MANUAL |
| M-3 | 启动图含 dsh-trellis client bundle | ✅ 已验证（构建产物 wrapper 格式核对 + factory require 冒烟执行成功） |
| M-4 | 双窗口绑定互不串扰 | ⏳ PENDING-MANUAL |

## ③ 测试过程问题记录（Issue Log）

|#|现象|根因与定位|修复|状态|
|---|---|---|---|---|
|1|IT-005 首跑抛 `require is not defined`|测试文件是 ESM（type:module），却用了 `require("node:fs")` 内联调用|改为顶部 ESM import（readdirSync/readFileSync）并 perl 替换两处内联调用（status-route.test.mjs:5, 100/101 区域）|✅ 已解决|
|2|IT-007 首跑断言失败：verdict 后 chain-missing 仍存在|断言过宽——「代码评审」require:"always" 且无 verdict 事件，其 chain-missing 属正确行为|收窄断言为仅断言 Circle 相关项消失（status-route.test.mjs:158 区域）|✅ 已解决|
|3|after 快照首采记录 `[api] ERR_TEST_FAILURE`|evidence-plan.json 命令用目录形式 `node --test test/api/`，node22 不接受|改 glob 形式（同单元报告 Issue #4），before/after 均重采，diff 显示 new_failures=0、blocking=False|✅ 已解决|
|4|M-1 首验「标签页空白」+ 线上 `GET /trellis-card/api/status` → 404|**三层叠加**：①宿主侧软探测竞态——插件 apply 早于 webServer 服务就绪，`ctx.webServer` 访问抛错被 try/catch 吞掉，路由永不注册；②浏览器侧 `useSession()` 无 selector 调用——`useSyncExternalStoreWithSelector` 在 React 订阅提交阶段对 `undefined` selector 抛 TypeError，逃逸组件 try/catch，命中框架 SlotErrorBoundary → 条目被 abdicate → 渲染为空 `div[data-slot-error]`（即"空白"）；③store 原地变异——`getSnapshot()` 恒返回同一引用，uSES 永不重渲染，即使有数据也会冻结在"加载中…"|①改官方内建模式 `ctx.inject(["webServer"], cb)` 响应式注册（dsh-client-connection 同款，服务晚到自动补注册）；②hooks 全部带防御性 selector（主路径 `useSessions(s => s.byId[id].cwd)`，与官方 chat 条目同源）；③store 改不可变快照（commit 替换引用）；另接线 TrellisBoundary——今后任何渲染错误显示诊断框而非空白|✅ 已解决（代码层；待重启 web profile 后复验）|
|5|Issue #4 修复（响应式注册）并重启 host 后，线上端点**仍然 404**|注册已生效但 handler 判路径用裸子路径：dsh-host-webserver `handle()`（lib/index.js L183–186）只用 pathname **选路**，把原始 `req`（完整 URL，含注册前缀 `/trellis-card`）原样交给 handler——前缀不剥离。handler 却只匹配 `pathname === "/api/status"`，永不命中|`createStatusRouteHandler` 接受 `mountPath`（默认 `/trellis-card`，尾斜杠归一），自行剥前缀；同时保留裸 `/api/status` 匹配（若运行时改为剥前缀亦不破）。`lib/index.js` 注册处显式传 `mountPath:"/trellis-card"`。回归测试 IT-010…IT-014 覆盖全前缀/裸路径/未知子路径/400/非 Trellis 五态|✅ 已解决（线上 curl `/trellis-card/api/status` 200 实测；契约已补录 research/dsh-client-plugin-api.md §5）|
|6|08-25 GUI 首验：PRD 经脚本确认后卡片仍报待确认；baseline「通过」恒显 0|双实现漂移——`status-route.js` 内联复制 meta 解析用 `=== true`，不认 `gate_prd_confirm.py` 落记的 ISO 时间戳；`summarizeBaselineDiff` 把缺失的 `passed` 伪造为 0|meta 解析统一 `readTaskMeta`（truthy 判定）；`passed` 缺失即 null、UI 渲染 `—`；人话时间线改本地时区 `MM-DD HH:MM`（纯客户端 display，无自动化用例，随 M-1 目检）；UT-030/UT-007 扩展/IT-015 回归，spec 沉淀 `dsh-plugin/status-data-contract.md`|✅ 已解决|

> 关联：本任务目录 `.trellis/tasks/08-24-trellis-status-card/` 自身即端点数据源夹具（gate-result/lifecycle/baseline 均由工作流脚本真实产出），后续 M-1 手工验收时卡片应直接显示本报告所录事件。
