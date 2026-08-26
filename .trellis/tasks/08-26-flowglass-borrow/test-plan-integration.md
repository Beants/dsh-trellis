# Integration Test Plan — Flowglass 借鉴五项

> 级别声明：本文件含 Integration 级（真实 HTTP 路由 + stub 服务面）与 Manual 级（浏览器 UI，理由：本项目 e2e-environment.md 未声明 Web UI 自动化路线，无浏览器驱动基建；纯渲染/交互断言无法在 node --test 内成立）。
> 环境：`local`。API 级用例 BASE_URL = `http://127.0.0.1:<dsh端口>` 不可依赖（路由挂在 dsh 进程内），**实际执行形态为进程内 handler 直调**（沿用 `test/api/status-route.test.mjs` 既有模式：`createStatusRouteHandler` + stub Request/Response 风格），下文端点写法保留真实路径语义。

## 涉及范围（Affected Surface）

- 接口：`GET /trellis-card/api/status?cwd=<绝对路径>&sessionId=<id>&taskId=<可选>`（进程内直调 handler）；`GET /trellis-card/api/artifact?cwd=&task=&name=`（既有，只读复用）
- 页面（Manual）：DSH Web → 会话 → 「trellis workflow」标签页（`conversation.view` slot，id `trellis-workflow`）
- 控件（Manual）：进度轨道下方「实时执行」条；验证链 chip（class `tc-chip`）；详情侧栏（class 前缀 trellis rail）；任务头部「续作草稿」按钮；rail 左缘拖拽条；rail 内容框「复制」按钮
- 无 DB 表；无异步任务

## 场景与用例

### 场景 I1：/api/status live 段（进程内 handler 直调）

- **IT-001** live 正常合并：stub liveProvider 返回 `{available:true, agentStatus:"running", subagents:[{seq:2,name:"subagent",kind:"trellis",status:"running",steps:7,currentTool:"bash",preview:"正在跑测试",startedMs:1,durMs:null}], degraded:[]}`，指向有 `.trellis/` 的 fixture 工作区
  步骤: 1. 构造 handler（`createStatusRouteHandler({mountPath:"/trellis-card",getConfig:()=>({stallMinutes:15,circuitBreakerThreshold:3,liveExecution:true}),liveProvider:stub})`）；2. 直调 `handler(new Request("http://x/trellis-card/api/status?cwd=<fixture绝对路径>&sessionId=s1"))`。
  断言: 响应 200；JSON path `$.live.available === true`；`$.live.subagents[0].steps === 7`；`$.live.agentStatus === "running"`；既有键（`phases`、`attention` 等）仍存在。（来源 US-001 AC1/AC5）
- **IT-002** provider 抛错隔离：stub read 抛 `new Error("boom")`
  断言: 200；`$.live.available === false`；`$.live.parseError` 含 "boom"；`$.phases` 不受影响。（来源 US-001 AC3、NFR Reliability）
- **IT-003** liveExecution=false：getConfig 返回 `liveExecution:false`
  断言: 200；响应 JSON **不含** `live` 键（`Object.prototype.hasOwnProperty` 为 false）。（来源 design §6 回滚开关）
- **IT-004** attention 追加与计数：stub 返回 retries=[{turn:1,step:0,retry:1,maxRetries:3,code:"429"}]（未落定）+ interrupted=[{turn:2,step:1,preview:"部分"}]
  断言: `$.attention` 含 `kind:"llm-retry"` 与 `kind:"generation-interrupted"` 各一条；面板胶囊计数来源字段（`attentionCount` 或既有等价键）较无 live 时 +2；`agent-running` 类条目不计入。（来源 US-003 AC1/AC3）

### 场景 I2：bundle 冒烟（构建产物）

- **IT-005** throwing-require 降级：`node scripts/build-client.mjs` 后，以注入 `factory:(require)=>{require(){throw new Error("no prim")}}` 的 `window.__ModuleLoader__` 加载 `lib/client.js`
  步骤: 1. `node scripts/build-client.mjs`；2. node 脚本设 global.window.__ModuleLoader__ 后 `import("./lib/client.js")`。
  断言: 不抛异常；`module.exports.apply` 为 function。（来源 US-005 AC3）
- **IT-006** 正常 require 形态：同上但 require 返回 `{MarkdownText:()=>null}` stub
  断言: `md-renderer` 的 `getMarkdownText()`（经导出面或行为探针）解析到 stub 非 null。（来源 US-005 AC1）⚠️人工审核：`getMarkdownText` 未从 bundle 导出时，以「apply 后设置全局标记」探针替代，实现时定。

### 场景 M：Manual（浏览器，dsh web 实例）

> 理由：无浏览器自动化基建；以下为 `npm test` 之外的人工验收清单，执行时逐项截图/记录到任务目录。

- **IT-101 (Manual)** 实时执行条渲染：真实会话派发一个 subagent（prompt 含 trellis）后打开「trellis workflow」标签页
  断言: 进度轨道下方出现实时执行条；trellis 条目带徽章；运行中条目有 spinner 与走针耗时。（US-001 AC6）
- **IT-102 (Manual)** rail 打开与拖宽：点击任一验证链 chip；拖 rail 左缘到 ~500px；关掉重开
  断言: 节点输出在右侧 rail 打开（原内联展开不再出现）；宽度记忆生效（重开 ~500px）。（US-004 AC1/AC3）
- **IT-103 (Manual)** 复制：点击 rail 内容框「复制」，粘贴到任意编辑器
  断言: 粘贴内容 = 该框完整原始文本。（US-004 AC4）
- **IT-104 (Manual)** Markdown 预览：rail 打开某 prd.md（artifact 槽）
  断言: 表格/代码块按 Markdown 渲染；「切回原文」可见；复制得到原始 Markdown。（US-005 AC1/AC2）
- **IT-105 (Manual)** 草稿注入：点击任务头部「续作草稿」
  断言: 当前会话输入框出现续作提示词草稿（未发送）；归档任务下文案为「征求同意」语义。（US-006 AC1/AC2）
- **IT-106 (Manual)** 降级路径：临时在 `~/.dsh/settings.yaml` 设 `dsh-trellis.liveExecution:false`
  断言: 面板实时条消失、其余功能不变；恢复 true 后实时条回归（热生效）。（US-001 AC7 + design §6）

## 覆盖矩阵（AC → 用例）补充

| AC | 用例 |
|---|---|
| US-001 AC6/AC7 | IT-101、IT-106 |
| US-004 AC1/AC2/AC3/AC6 | IT-102（AC6 滑入不重播目测）+ UT-022/023 |
| US-005 AC1/AC2/AC4 | IT-004/104、IT-005 |
| US-006 AC3/AC4/AC5 | Manual 步骤并入 IT-105（拔线/禁 clipboard 场景按需） |

## 既有回归

- 既有 `test/api/status-route.test.mjs`、`test/api/archive-view.test.mjs`、`test/api/settings-route.test.mjs` 全量保持绿（payload 旧键零变更的守门）。
