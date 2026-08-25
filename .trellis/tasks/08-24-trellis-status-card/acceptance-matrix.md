# Acceptance Matrix — trellis-status-card

需求到验证的映射（PRD AC1–AC10）。证据等级标注：`[已验证]` 命令可复跑；`[待目检]` 需浏览器人工确认。

| AC | 需求 | 证据 | 状态 |
|---|---|---|---|
| AC1 | 胶囊 `[● 阶段词]` 与 task.json/指针一致；事件后 ≤5s 刷新 | 阶段推导 UT-019/UT-020、完整载荷 IT-004；线上 `curl /trellis-card/api/status` 返回 `phase.step=check` 与 task.json `status` 一致 `[已验证]`；胶囊渲染与 ≤5s 轮询刷新 `[待目检]` | ⏳ GUI 目检 |
| AC2 | 标签页三段式；收件箱规则出项；安心态；活动流倒序 | 规则引擎 UT-022（PRD critical）/UT-023（熔断）/UT-024（新增失败）/UT-025（连败+卡住 warning）/UT-026（安心态）/UT-029（三类事件倒序合并）；线上载荷 attention 三条 critical 均带 evidence `[已验证]`；三段式渲染 `[待目检]` | ⏳ GUI 目检 |
| AC3 | 非 Trellis 工作区：胶囊不出现、空态、无报错 | IT-003/IT-014；线上 `curl ...?cwd=/tmp` → `{"trellis":false}` [200] `[已验证]`；GUI 空态 `[待目检]` | ⏳ GUI 目检 |
| AC4 | `node --test` 通过；build 产物以 `window.__ModuleLoader__.load({` 开头 | 44 tests pass（UT 29 + IT 15，0 fail；08-25 GUI 回归轮复跑）；`npm run build:client` → `head -c 40 lib/client.js` 前缀匹配 PASS `[已验证]` | ✅ |
| AC5 | 重启 profile 后 bundle 进启动图、功能正常；`/trellis-status` 与面包屑不受影响 | 服务端 HTML 含 `dsh-trellis/client.js?rev=…`；宿主重启（PID 25979→52857）后端点 200；`ctx.commands.register("trellis-status")` 与 `injectWorkflowState` 分支未被本次改动触碰 `[已验证]` | ✅ |
| AC6 | curl 三连：非法 cwd→400；非 Trellis→`{"trellis":false}`；合法→完整 JSON | 线上实测：`cwd=relative/path`→`{"error":"cwd must be an absolute path"}`[400]；`cwd=/tmp`→`{"trellis":false}`[200]；合法 cwd→`[activity, attention, baseline, chain, gates, phase, recentEvents, rollbacks, task, trellis]` `[已验证]`（另 IT-001/002/003/013/014） | ✅ |
| AC7 | 会话↔任务绑定互不串扰；无绑定为灰态 | UT-009（精确指针优先）/UT-010（双指针 refuse-to-guess）/UT-011/UT-012；线上 `sessionId` 命中 → `task.source="session"` `[已验证]`；双窗口 GUI 互扰 `[待目检]` | ⏳ GUI 目检 |
| AC8 | 卡住检测：mtime 回拨 20 分钟 + 未解决失败 → 🟡 疑似卡住 | UT-021（卡住判定）/UT-025（warning 出项）；线上 `minutesIdle=71` 且无未解决失败 → `stalled:false`（负向路径）`[已验证]` | ✅ |
| AC9 | whenPaths/whenGrade 路由；gates.json 缺失按分级推导最小集 | UT-014/015/016/017、IT-006/IT-007；线上（本仓库无 gates.json）→ 派生 code-review+unit+api 且无报错 `[已验证]`；chip 点击展开 `[待目检]` | ⏳ GUI 目检 |
| AC10 | 阶段缺失 ⚠ 汇总；节点 chip 展开输出摘要 | UT-020、IT-008；线上实测：置位前 `phase.missing=[{artifact:"meta.prd_confirmed"}]`，置位后清空；gate 落记后 `unit`/`api` chip output 含命令/结果/耗时 `[已验证]`；点击展开交互 `[待目检]` | ⏳ GUI 目检 |

## 关键修复回归（实现期缺陷，非 PRD 显式 AC）

| 缺陷 | 回归证据 |
|---|---|
| dsh webServer prefix 路由把含前缀的完整 URL 直通 handler，handler 按裸 `/api/status` 匹配导致永久 404 | IT-010（带前缀命中）/IT-011（裸路径兼容）/IT-012（未知子路径 404）；线上端点重启后 200 |
| `gate_prd_confirm.py --confirm` 落记 ISO 时间戳，被 `status-route.js` 内联复制的 `=== true` 判定打回待确认（双实现漂移）；baseline `passed` 缺失字段被伪造为 0 | UT-030（truthy 三形态）/UT-007 扩展（缺失→null）/IT-015（端到端）；spec 沉淀 `dsh-plugin/status-data-contract.md` |
| 人话时间线仅显 UTC 时分，跨天事件不可辨（08-25 用户反馈） | 客户端 `formatTimelineTs` 本地时区 `MM-DD HH:MM`，解析失败兜底原切片（无自动化用例，随 M-1 目检） |

## 待目检清单（浏览器刷新 http://127.0.0.1:3080 后逐项确认）

1. 胶囊显示 `[● 检查]`（AC1）
2. trellis workflow 标签页三段式渲染；验证链 chips **全绿**：code-review ✅ / unit ✅ / api ✅（评审 verdict 已落记）（AC2/AC9）
3. 收件箱安形态「✓ 无需介入，AI 正在推进」（PRD 已确认、链路全绿）（AC2）
4. 点击 chip 展开输出摘要（AC10）
5. 人话时间线每行带 `MM-DD HH:MM` 日期（本地时区，08-25 新增；UTC 门禁 05:55Z 应显示为 13:55）
6. baseline「通过」显示 `—`（passed=unknown），收件箱无 prd-confirm 项
