# 集成测试方案 — trellis-status-card

> 依据 `.trellis/contracts/test-design.md`。本任务为浏览器插件 + 本地 HTTP 端点，无外部数据库；Integration 级 = 真实文件系统夹具上的 HTTP handler 调用（node:test 原生 req/res mock，不依赖运行中的 dsh 进程）。真实 GUI 验收（AC1/2/5 的浏览器部分）以人工检查清单执行并标注 `Manual`。
> 自动化方式：API-Script（`node --test test/api/`）。

## 测试场景集合

| 场景 | 覆盖用例 | 触及对象 |
| --- | --- | --- |
| S9 status 端点参数语义 | IT-001…IT-003 | GET `/trellis-card/api/status`（prefix route handler，直接函数调用） |
| S10 端点完整载荷 | IT-004…IT-005 | 同上 + `.trellis/tasks/<t>/` 夹具树 |
| S11 验证链端到端判定 | IT-006…IT-007 | gates.json + git diff（预置文件列表注入）+ gate-result 夹具 |
| S12 载荷形状守卫 | IT-008…IT-009 | task.json meta 解析 + chain 截断 + 活动流产物行 |
| S13 handler 分发回归（mount 前缀） | IT-010…IT-014 | `createStatusRouteHandler` mock req/res 分发：dsh webServer 以**完整 URL（含注册前缀）**调用 handler |
| S14 prd_confirmed ISO 时间戳契约（08-25 GUI 首验回归追加） | IT-015 | task.json meta 解析 → phase.missing / attention 联动 |

## 用例

### IT-001 缺 cwd → 400
- 来源：AC6
- 步骤：构造 `IncomingMessage`-like `{url:"/api/status"}` 与可收集的 `ServerResponse` mock → 调用 route handler → 断言 `statusCode=400` 且 body 含 `"error"`。

### IT-002 非法 cwd → 400
- 步骤：`?cwd=relative/path`（非绝对路径）→ 400。

### IT-003 非 Trellis 目录
- 来源：AC6
- 步骤：`cwd=<空临时目录>` → 200 且 `JSON.body.trellis===false`，无其他字段要求。

### IT-004 完整载荷（有活动任务）
- 来源：AC1/AC2
- 步骤：临时项目夹具——`.trellis/workflow.md`、`.runtime/sessions/S1.json→08-24-demo`、task.json(status=in_progress, meta.rollbacks.count=1)、gate-result.jsonl 3 行、baseline/diff.json、lifecycle-events.jsonl 2 行 → `?cwd=<tmp>&sessionId=S1` → 断言：`trellis=true`；`task.id="08-24-demo"` 且 `source="session"`；`phase.step="implement"`；`attention` 含 rollbacks warning 或安心态规则生效；`activity` 按时间倒序且 ≤30；`chain` 含默认推导节点。

### IT-005 只读性
- 步骤：同一夹具调用前后对临时目录做递归快照对比 → 字节级一致（端点零写入）。

### IT-006 whenPaths 命中必过
- 来源：AC9
- 步骤：gates.json 声明 `{"id":"circle-review","whenPaths":["svc/**"]}`，注入 diff 文件列表 `["svc/a.ts"]` → chain 中该节点 `required=true, status="pending-required"`；diff 列表改为 `["src/x.ts"]` → required=false（灰显）。

### IT-007 verdict 后转绿并联动收件箱
- 步骤：同 IT-006 必过状态下，lifecycle-events 追加 external-verdict(pass) → status="pass"；移除该事件 → 收件箱出现 circle critical 项。

### IT-008 prd_confirmed=false → phase.missing 报 meta.prd_confirmed
- 来源：AC2/AC10
- 步骤：task.json `meta.prd_confirmed=false` 夹具 → `phase.missing` 含 `{artifact:"meta.prd_confirmed"}`，且 attention 含 prd-confirm critical。

### IT-009 chain 截断与活动流产物行
- 来源：AC2（PRD R1：chain ≤12、activity ≤30）
- 步骤：gates.json 声明 14 个 always 节点 → `chain.length ≤ 12`；prd.md 等产物落盘 → activity 含 📄 产物行且整体新→旧排序。

### IT-010 带 mount 前缀的完整 URL 命中（dsh webServer 实际形态）
- 来源：AC6；回归 08-25 mount 前缀 404 bug（dsh-host-webserver `handle()` 仅用 pathname **选路**，把原始 `req`（完整 URL 含前缀）交给 handler）
- 步骤：`createStatusRouteHandler({mountPath:"/trellis-card"})` + mock req `{url:"/trellis-card/api/status?cwd=<abs>&sessionId=S1"}` → 200 且 `task.id` 正确。

### IT-011 裸 /api/status 也命中
- 步骤：同 handler，`{url:"/api/status?cwd=<abs>"}` → 200（兼容假设运行时会剥前缀的调用方）。

### IT-012 前缀下未知子路径 → 404
- 步骤：`/trellis-card/`、`/trellis-card`、`/trellis-card/api/other` → 均 404 + `{error:"not found"}` JSON。

### IT-013 非法 query → 400
- 步骤：`/trellis-card/api/status?cwd=relative/path` → 400，error 含 "absolute"。

### IT-014 非 Trellis cwd → 200 + {trellis:false}
- 来源：AC6
- 步骤：完整前缀 URL + 空临时目录 cwd → 200 且 body 恰为 `{"trellis":false}`。

### IT-015 prd_confirmed 为 ISO 时间戳 → 视为已确认（08-25 GUI 首验回归追加）
- 来源：AC2/AC10；spec `dsh-plugin/status-data-contract.md`
- 步骤：task.json `meta.prd_confirmed="2026-08-25T03:17:09+00:00"`（`gate_prd_confirm.py --confirm` 落盘形态）夹具 → `phase.missing` 不含 `meta.prd_confirmed`，且 attention 无 `prd-confirm` 项。

## 人工检查清单（Manual — 理由：需要运行中的 dsh web 与浏览器 GUI，v1 未配置浏览器自动化）

| 编号 | 步骤 | 对应 AC |
| --- | --- | --- |
| M-1 | 重启 profile web → 打开 127.0.0.1:3080 → Trellis 工作区会话头部出现胶囊、视图环第三标签「trellis workflow」；来回切换正常 | AC1/AC2/AC5 |
| M-2 | 非 Trellis 工作区新会话：胶囊不渲染、控制台无错 | AC3 |
| M-3 | 启动图含 dsh-trellis client bundle（DevTools Network /plugins） | AC5 |
| M-4 | 双窗口各绑不同 task，胶囊各自正确 | AC7 |

## 验证基线

命令：`node --test test/api/`；判据：全部 exit 0。M-1…M-4 逐项人工勾选记录进测试报告。
