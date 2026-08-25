# Trellis status pill and floating card in DSH web

## Goal

让使用 dsh-trellis 插件的 DSH Web 用户，在当前会话页面内**一眼看到 Trellis 工作流状态**，无需开新标签页或跑命令：会话头部常驻一枚状态胶囊（当前任务 + 阶段 + 门禁红绿灯），点击展开一张浮层小卡片（最近门禁事件、baseline 三色、回退熔断计数）。插件形态交付，随 dsh-trellis 一起安装。

## Background（已查证事实）

- dsh-trellis 目前是纯宿主侧 Cordis 插件（`lib/index.js`），无浏览器半侧、无设置界面。
- DSH Web 支持第三方插件携带浏览器半侧：`exports["./client"]` 指向 lazy-CJS factory 格式 bundle（`window.__ModuleLoader__.load({id, factory})`）+ `package.json` 的 `"dsh": {"client": {...}}` 声明；Node 侧自动发现并经 `/plugins` 下发。官方 clientBundle 构建预设未发布，需自行复刻（esbuild 包一层 wrapper 即可，bundle 极小）。
- 可叠加的 UI 席位（list 型）：`conversation.session.header.actions`（会话标题旁按钮）、`shell.overlay`（全帧浮层）。`details` 列是 single 且被工具详情面板占用——不可用。
- 宿主半侧可用 `ctx.webServer.register({kind:'prefix', path, handler})` 在 dsh 进程内直接挂 HTTP 路由，默认仅绑 127.0.0.1。
- 状态数据全部落盘在项目 `.trellis/` 内：活动任务解析逻辑已存在于本仓库 `lib/index.js`；gate 事件在 `gate-result.jsonl`；熔断计数在 `task.json` 的 `meta.rollbacks`；baseline 三分类在 `baseline/diff.json`。
- 详细 API 契约与文件锚点见 [research/dsh-client-plugin-api.md](research/dsh-client-plugin-api.md)。

## Requirements

### R1 宿主半侧：状态端点
- 新增 prefix 路由 `/trellis-card/api/status?cwd=<绝对路径>&sessionId=<会话id>`，返回 JSON：
  `{ trellis, task:{id,status,source}, phase:{step,label,lastActivityAt,stalled, missing:[{step,artifact,hint}]}, chain:[{nodeId,label,required,trigger,status,output:{summary,ts,source}}] ≤12, attention:[…], activity:[…] ≤30, gates:{汇总}, recentEvents ≤20, baseline, rollbacks }`
  —— `phase` / `chain` / `attention` / `activity` 由宿主侧规则引擎计算；浏览器只渲染不推理。
- 任务解析链（与面包屑注入共用同一函数）：① `sessions/<sessionId>.json` 精确匹配 → ② 恰好一个 session 文件 → ③ legacy `.trellis/.current-task` → 无任务态；`source` 标明命中层级。
- 新增解析：lifecycle-events.jsonl（容忍坏行）、产物清单 mtime 扫描、attention 规则引擎（阈值可配：卡住分钟数默认 15、熔断阈值默认 3）。
- `cwd` 缺失/非绝对路径 → 400；目录无 `.trellis/workflow.md` → `{trellis:false}`；只读。
- Config 新增 `statusCard`(默认 true) 与 `stallMinutes`(15)、`circuitBreakerThreshold`(3)。

### R2 浏览器半侧：构建链
- 新增构建步骤产出 `lib/client.js`（提交进仓库，安装即用），格式严格复刻 lazy-CJS factory wrapper；依赖只允许 unified base（react）+ 注入服务（dsh-client-runtime），不引入新的 npm 运行时依赖到 bundle。
- `package.json` 增加 `exports["./client"]` 与 `"dsh": {"client": {"platform": "web", "inject": ["@deepseek-ai/dsh-client-runtime"]}}`。

### R3 状态胶囊（监督者一眼扫）
- 注册进 `conversation.session.header.actions`：`[● 阶段词 · ⚠N]`——圆点颜色=健康度（介入项含 critical→红 / 仅 warning→黄 / 全部正常→绿），阶段词=当前工作流阶段，⚠N=待介入计数（0 时省略）。
- 数据轮询约 5s（模块级单一 poller，胶囊与标签页共享），页面不可见时暂停；请求失败静默灰点。
- 点击行为：若能触达视图环激活状态则跳转 trellis workflow 页；否则纯展示。
- 非 Trellis 工作区不渲染任何东西。

### R4 「trellis workflow」视图标签页（主界面 = 监督者驾驶舱）
注册进 `conversation.view`，标签名 `trellis workflow`；信息架构三段式，为"更少注意力"设计：

- **① 进度轨道**：与 workflow.md Phase Index 严格对齐的**三段** stepper——规划（Phase 1）→ 执行（Phase 2）→ 收尾（Phase 3）；节点四态：✓完成（绿）/ ●进行中 / ○未开始 / **⚠缺失（红虚环——该段必备产物不存在）**。段内**子状态**随当前段显示：规划=待确认 PRD / PRD 已确认；执行=实现中 / 质量检查；收尾=收尾中 / 已完成。阶段判定（宿主侧）：`status=planning`→规划；`in_progress` 且存在 finish 相 gate/lifecycle 信号→收尾，否则执行（有 check 相 gate 事件或 after.json→质量检查，否则实现中）；`completed`→收尾·已完成。阶段必备产物按三段归组（分级缩放）：规划=prd.md（复杂/high 加 design.md+implement.md+两份测试方案；high 加 verification-contract.json）+ `meta.prd_confirmed` + `baseline/before.json`（1.4 激活产物）+ acceptance-matrix.md（复杂/high——规划期物化，对齐 workflow.md 规划产物清单）；执行=baseline/{after,diff}.json + test-report-unit.md（complex/high 另加 integration）；收尾=无必备产物（3.3 spec 更新与 3.4 commit 是仓库动作，非任务目录产物）。当前段高亮 + 一句话状态；轨道下方一行「⚠ 缺失产物」汇总（无则不显示）。「最近活动」取全部证据文件 mtime 最大值，停滞 >15 分钟且有未解决失败时标注「可能卡住」。
- **② 需要你介入（收件箱，规则引擎宿主侧计算）**：
  - 🔴 critical：PRD 待确认（`meta.prd_confirmed=false` 且 prd.md 存在）；熔断触发（`meta.rollbacks.count ≥ 阈值`，默认 3）；新增失败未解决（diff.json `newFailed>0` 且 hard fail 存在）
  - 🟡 warning：连续失败 ≥3；疑似卡住（无活动 >15 分钟且有未解决失败）；证据滞后（执行·质量检查 或 收尾段证据文件落盘晚于最近一次门禁 >1 分钟——最近门禁未覆盖最新变更，重跑门禁后消除）；**PRD 确认后修订**（`prd.md` mtime 晚于 `meta.prd_confirmed` 时间戳——确认可能已过时；布尔 `true` 旧形态无时间戳可比较，静默降级不报；卡片只读不重置确认，只提示复核）
  - 🟢 全部正常：显式安心态「✓ 无需介入，AI 正在推进（最近活动 N 分钟前）」——空收件箱必须可见地"说没事"
  - 每条含：严重度、一句话标题、建议动作（打开哪个文件/执行什么）、证据来源
- **③ 它做了什么（活动流，合并时间线，新→旧 ≤30 条）**：lifecycle-events.jsonl（阶段切换/评审结论）+ gate-result.jsonl（命令结果）+ 关键产物落盘（prd/report/baseline 的创建与更新），统一渲染成人话行：`14:32 ⚠ typecheck 失败（新增 2）→ 修复中`。
- **④ 折叠详情（可选展开）**：原始门禁表（≤20 条：图标/gate 名/命令/耗时/new_failures/HARD）与 baseline 四计数卡——保留调试视角但不占首屏。
- 无绑定任务 → 灰色引导态；非 Trellis 工作区不渲染。

### R5 兼容与不破坏
- 既有能力不变：技能提供方、`/trellis-*` 命令、每轮 workflow-state 注入行为照旧（面包屑仅改为使用统一解析函数，输出格式不变）。
- 未启用 web profile（headless 等）时宿主半侧不得因缺少 `webServer` 服务而崩溃（inject 声明按需拆分或软探测）；`shellEnv` 缺失时同样静默跳过。

### R6 会话 ↔ 任务绑定（写侧）
- 技能与 `/trellis-status` 输出指引模型以 `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID"` 前缀调用 task.py（DSH 已内置把该变量注入每次 bash 调用，实测验证；上游 `active_task.py` 官方认可的覆盖入口）。shellEnv 直接注入已否决——其键类型锁死 `DSH_*` 前缀。
- 插件自身 `/trellis-*` 命令调 Python 脚本时由 execFileAsync env 直接带上该变量，不依赖 bash 约定。
- 面包屑 prompt section 改用与端点相同的解析函数（agent 自身会话 id 在 agent/created 时可得），保证胶囊与每轮注入永远指向同一任务。

### R8 任务选择器与解析容错（用户 2026-08-25 增补）
- **未归档任务清单**：宿主侧 `listActiveTasks(cwd)` 扫描 `.trellis/tasks/*/task.json`（跳过 `archive/` 子目录），返回 `[{id,status}]`，in_progress 优先、其余按目录名倒序；task.json 读不出的目录静默跳过。清单随 status 响应以 `tasks` 字段下发（无任务态也下发，供选择器冷启动）。
- **手动选择**：`/trellis-card/api/status` 新增可选 `taskId` 参数——命中 `.trellis/tasks/<taskId>` 时以 `task.source="manual"` 强制解析该任务；参数非法（含路径分隔符/遍历）或任务不存在时**静默回退到常规解析链**（不 400，容错优先）。`resolveBaseBranch` 同步使用该覆盖，避免 diff 基线错位。
- **解析链容错**：session 指针指向已归档（目录已移走）任务时视为失效指针；兜底层「恰好一个 session 文件」改为「恰好一个**仍有效**的指针」——多个指针里只剩一个有效时同样兜底，其余情况照旧。
- **浏览器半侧**：面板头部加任务 `<select>`（选项=`tasks` 清单，含状态标记），当前值=`task.id`；切换即写 `sessionStorage["trellis-card:taskId:<sessionId>"]` 并立刻触发一次拉取（不等 5s 轮询）；页面刷新后从 sessionStorage 恢复选择。胶囊与面板共享同一 poller，切换后胶囊同步跟随。
- **手动刷新**：任务选择器旁一枚轻量 ↻ 按钮 + 「N 秒前更新」新鲜度标签（取最近一次**成功**拉取时间，每秒重渲染，页面隐藏期间照常走秒——诚实呈现"这屏数据多旧"）；点击即拉取。价值定位：请求失败灰点后的显式重试入口、后台切回的即时刷新，与 5s 轮询互补。fetch 增加在途守卫，按钮与轮询并发不竞态；刷新的是数据不是代码（宿主侧更新仍需重启 profile）。

### R7 验证链视图（节点 + 条件路由，workflow 定义的一等公民）
- **声明清单桥**：新增项目级 `.trellis/gates.json`（插件提供 schema 校验 + 默认模板；文件缺失时引擎按任务分级 + evidence-plan 推导最小集，不硬编码 circle 等项目节点）：
  ```jsonc
  { "nodes": [
    {"id":"code-review","label":"代码评审","kind":"review","require":"always"},
    {"id":"unit","label":"单元测试","kind":"gate-command","commandId":"unit","require":"always"},
    {"id":"api","label":"API 测试","kind":"gate-command","commandId":"api","whenGrade":["complex","high"]},
    {"id":"e2e","label":"端到端测试","kind":"gate-command","commandId":"e2e","whenGrade":["high"]},
    {"id":"circle-review","label":"Circle 审核","kind":"external",
     "whenPaths":["services/circle/**","packages/circle-*/**"],
     "recordVia":"lifecycle"} ] }
  ```
- **必过性判定（宿主侧）**：`require:"always"` ∨ `whenGrade` 命中任务分级（轻量/复杂/高风险，从 prd.md+design.md+verification-contract 存在性推导）∨ `whenPaths` ∩ `git diff --name-only <task.base_branch>…HEAD` 非空 → **required**；否则非本次要求（UI 灰显）。
- **状态判定**：`gate-command` ← gate-result.jsonl 中该 commandId 最新结果；`review`/`external` ← lifecycle-events 对应 verdict 事件；无记录 → ⚪必过未开始；not_applicable 带理由 → ⊘。
- **UI**：进度轨道下新增验证链 chips 行，每个节点一枚，**点击 chip 在下方展开该节点的输出摘要**（不弹窗）：`gate-command`→最新执行记录（命令/结果/耗时/new_failures/summary）；`review`→lifecycle 评审结论；`external`→对应 verdict 内容与时间。示例：`代码评审 ✓ · 单元测试 ✓ · API ● 进行中 · Circle 审核 🔴 必过·未开始（触发：services/circle/**）· E2E ⊘ 不适用（纯配置变更）`——required 且未通过/失败时同步进收件箱 critical。
- 插件随包分发 gates schema 与默认模板；marketplace 后续可把项目节点（circle 等）固化进各自模板。

### R9 视觉基线（用户 2026-08-25 二次反馈「还是丑，能不能有点设计感」）
- 全部卡片 UI 的颜色、圆角、间距、字号来自**单一设计令牌源**（新 `src-client/theme.js`）；令牌随宿主明暗主题自适应（运行时探测），组件内禁止散落硬编码色值。
- 色彩仅用于状态语义（健康度/严重度/必过性）；视觉层级由字号、字重、间距与灰阶表达，不再依赖 opacity 平铺。
- 任务切换器伪装为无边框「标题式」控件；进度轨道为带连接线的 stepper（当前段呼吸环）；时间线为竖轨 + 按天分组；门禁与基线明细默认折叠。
- 交互控件（任务切换、刷新、验证链 chip、折叠）具备 hover/focus 可见反馈；胶囊与面板视觉同源。
- 信息架构、数据流与全部既有行为不变——本轮为纯视觉层重做；宿主半侧（lib/**）零改动。

### R10 阶段模型声明化（用户 2026-08-25 架构增补：「对齐解析脚本，不用每次改 workflow 后重新设计」）
- **段位自动解析**：`derivePhaseSegments(cwd)` 运行时解析 workflow.md 的 `## Phase N: Title` H2 标题（含 Phase Index 块兜底），产出段位 id/label/顺序——workflow 增删段位自动跟随，零维护。
- **语义声明文件** `.trellis/phase-map.json`（插件随包发 schema + 默认模板；沿用 R7 gates.json 模式）：声明 status→段位映射、段位产物归组、分级缩放、子状态推导规则。文件缺失时引擎用内置默认（=当前三段逻辑）；存在时项目覆盖。
- **漂移检测**：workflow.md 实际 Phase 标题集合与生效 phase-map 段位集合不一致 → 收件箱 `info` 项「workflow 阶段结构与卡片 phase-map 不一致，请同步」——可见提醒，不静默错位。
- **payload 契约不变**：step/subState/subLabel/pillLabel/missing 照旧，仅推导内核换数据源；浏览器半侧零改动。
- 面包屑注入侧本就动态解析 workflow-state 标签块，无需改动；phase-map 只服务状态卡。

### R11 段位卡片：全段进度常显（用户 2026-08-25 增补「子进度」→ 同日改版「每段一张卡片」，设计稿 `design/progress-cards.html` 已确认）
- **步骤结构自动解析**：从 workflow.md `#### X.Y Title` 标题解析步骤清单（id/label/顺序/required·once 等标注）——workflow 步骤增删自动跟随，零维护。
- **步骤完成态三类证据锚点**（宿主侧规则）：①文件产物（1.1→prd.md、1.1b→两份 test-plan、1.3→implement.jsonl、1.4→baseline/before.json、2.2→test-report-unit.md）②gate 事件 phase 值（2.1→implement、2.1b/2.2→check）③task.json 字段（3.4→commit 非空）。锚点映射是**语义**，声明进 phase-map.json 各段 `steps[]`（R10 结构延伸；插件随默认模板）；无 phase-map 时用内置默认映射。
- **payload：`phases[]` 全段数组**（取代「仅当前段」的 phase.steps，字段只加不改）：每段 `{id, label, state(done|current|pending|missing), badge 文案, note(段级信息|null), steps[](同锚点五态), artifacts[]{name, present}}`。非当前段的步骤照常按锚点判定（锚点对全部段可评）；当前步 ● 推断只落在**当前段**。`phase` 对象本体（step/subState/pillLabel/missing）不变——胶囊与既有测试零波及。
- **段级 state 与 note**：state 由段位相对当前段位置推导（已完成段 done；当前段 current 或 missing——该段有缺失产物且已到达；未来段 pending）。note 挂段级信息：规划段=PRD 待确认（未确认）或 PRD 确认后有修订（复用 prd-revised 判定，就近展示）；执行段=最近活动 N 分钟前（+疑似卡住）；收尾段=commit 状态。产物物证行按段归组展示：存在 ✓ 绿、缺失（仅已到达段）红、未来段中性灰。
- **不可观测步骤**（无锚点：1.2 调研、2.3 回滚、3.2 调试复盘、3.3 spec 更新、3.5 收尾提醒）：显示但标「？」态，不判定完成与否；optional/on demand 且未触发 → ⊘ 灰显。
- **UI（设计稿已确认）**：轨道 stepper 三节点保留为概览，列位与下方卡片一一对齐；每节点正下方一张段位卡（三列 grid，窄容器 <720px 降级单列）：卡头=段名+状态徽章，卡身=步骤列表（状态点·步骤号·标题·尾注五态），卡底=产物物证徽章行。视觉权重分档：当前段 accent 顶线+微光（全页唯一强调点）、已完成段安静灰阶、未来段最淡但全步骤可见。token 化（AC14），动画仅当前段呼吸环。
- **与子状态一致性**：subState 推导（实现中/质量检查）与步骤锚点同源（check 锚点命中→质量检查），不另起炉灶。

### R12 产物直开（用户 2026-08-25 增补：「文件名加个超链接？让我直接打开文件」）
- **宿主侧只读文件端点**：`GET /trellis-card/api/artifact?cwd=<绝对路径>&task=<任务id>&name=<相对路径>`，返回文件内容 `text/plain; charset=utf-8`（浏览器新标签页内联可读，JSON/Markdown 均显示原文）。任务定位复用 `resolveActiveTask(cwd, "", task)` 的 manual 双通道（meta.id / 目录名）——与状态端点同一解析链，永不分歧。
- **安全边界**：`name` 必须是安全相对路径——无 `..` 段、不以 `/` 开头，且 `resolve(taskDir, name)` 后必须仍落在 taskDir 内（防遍历；允许 `baseline/before.json` 等合法子路径）；文件必须存在且为普通文件。任一不满足 → 400（参数非法）/404（任务或文件不存在）JSON 错误。允许读取任务目录内**任意已存在文件**（本机 127.0.0.1 只读服务、用户读自己的任务文件，无越权面——理由写在代码注释）。读大文件保护：超过 2MB 截断或 413（实现自选，注释说明）。
- **浏览器侧**：段位卡片产物徽章升级为 `<a target="_blank" rel="noopener">`，href 由 cwd + task.id + artifact.name 现场拼装（URLSearchParams 编码）；样式保持徽章外观 + hover 反馈（accent 色边框/下划线，走 theme 令牌）；title=完整文件名+「点击在新标签页打开」。缺失（present=false）徽章不可点。payload **零改动**——URL 拼装所需三要素（cwd/task.id/artifacts[].name）均已就位。
- 端点错误（404/400）在浏览器侧表现为新标签页显示 JSON 错误体——v1 可接受，不做前端错误页。
- **直开升级（用户 2026-08-25 反馈「用浏览器打开好像不太对；别处模型输出链接点开直接进 VSCode」）**：产物徽章链接改走**编辑器协议**——href 形如 `vscode://file/<绝对路径>`（macOS LaunchServices 注册的 handler 唤起 VSCode 并定位到文件；本机已注册 zcode/opencode/codex 等 scheme，VSCode 安装即注册 vscode）。浏览器点击 → 系统确认框 → 编辑器打开该文件。协议映射做成**可配置降级链**：`editorSchemes: ["vscode", "cursor", "zcode"]`（config 新增，默认如左），链接生成首个启用的 scheme；无编辑器/协议未注册时浏览器自身会显示「未找到应用」——此时 title 已提示完整路径，且**保留 `/api/artifact` 文本端点作兜底**（右键复制链接改 host 形态不可行，改为徽章 shift/长按？v1 不做——直接保留两链接方案见下）。**双链接方案（v1 定稿）**：徽章主链接=编辑器协议直达；`/api/artifact` 端点与文本渲染保留，作为无编辑器环境的兜底与调试通道（URL 直访仍可用）。Windows 上 VSCode 协议同为 `vscode://file/`，跨平台一致。
- **行号定位（增强）**：协议 URL 支持 `:<line>` 后缀（`vscode://file/path:42`）；v1 不传行号（产物无行级语义），预留。
- **直开二次升级（用户 2026-08-25 指认 DSH 原生 Edit chip 行为后改向）**：撤 `vscode://` 协议链接方案（依赖编辑器注册 + 浏览器确认框，且与宿主体验割裂）。改为复用 **DSH 原生通道**：徽章 onClick 调 `ctx.workspaces.openPath(绝对路径)`（`dsh-client-runtime` 注入服务，与 `ctx.slots` 同包提供——插件已 inject 该包，零新增依赖；RPC `host.openPath` → 宿主 `openNativePath` → macOS `open` / win32 / xdg-open，系统默认应用打开文件，与对话内 Edit chip 同链路同体验）。实现要点：①`openPath` 经 apply(ctx) 时 `ctx.get("workspaces")` 获取，防御性判空（服务缺失时降级为 /api/artifact 文本链接，不崩）；②onClick 用 button 而非 `<a href>`（无 URL 可拼，openPath 是 RPC 调用；保留 title 提示完整路径）；③失败（Promise reject）静默降级文本链接行为不变——v1 无错误 toast，title 已含路径。EDitor_SCHEMES 常量与 vscode:// 拼接代码删除。

## Acceptance Criteria

- [ ] AC1 在 Trellis 工作区打开 Web 会话：胶囊显示 `[● 阶段词]`，阶段与 task.json/指针一致；gate 事件或产物落盘后 ≤5s 胶囊刷新。
- [ ] AC2 「trellis workflow」标签页渲染三段式：进度轨道当前段正确；收件箱按规则出项（构造 `meta.prd_confirmed=false` 出 🔴 PRD 待确认；`meta.rollbacks.count=3` 出 🔴 熔断）；全部正常时显式显示绿色「无需介入」安心态；活动流按时间倒序合并三类事件。
- [ ] AC3 非 Trellis 工作区：胶囊不出现、标签页空态说明，控制台无报错。
- [ ] AC4 `node --test` 通过（解析器、attention 规则引擎、阶段推导、路由参数校验）；`pnpm build:client` 产物以 `window.__ModuleLoader__.load({` 开头。
- [ ] AC5 重启 profile 后 bundle 进启动图、胶囊与标签页正常；既有 `/trellis-status` 与面包屑注入不受影响。
- [ ] AC6 curl 三连：非法 cwd → 400；非 Trellis 目录 → `{"trellis":false}`；合法 cwd 返回含 phase/attention/activity 的完整 JSON。
- [ ] AC7 绑定链路：会话 A 绑定 taskA、窗口 B 绑定 taskB，两窗口胶囊与标签页各自正确；无绑定时灰色无任务态。
- [ ] AC8 卡住检测：把某证据文件 mtime 回拨 20 分钟且有未解决失败 → 收件箱出现 🟡 疑似卡住、活动流顶部时间不再更新。
- [ ] AC9 验证链：项目带 gates.json（含 whenPaths 指向某目录）→ 在该目录下制造改动后，chips 行该节点显示 required+🔴；gate-result 出现对应 pass → ✅；无匹配改动时该节点灰显非本次要求；gates.json 缺失时按分级推导最小集且不报错。
- [ ] AC10 阶段缺失与节点输出：删除（或临时改名）高风险任务的 verification-contract.json → 轨道「规划」段出现 ⚠ 缺失态且下方汇总列出该文件；点击「单元测试」chip → 展开显示最新一次执行的命令、结果、耗时与 new_failures。
- [ ] AC11 任务选择器：响应含 `tasks` 清单（archive/ 下任务不出现）；带 `taskId` 请求返回该任务且 `source:"manual"`；非法/不存在的 taskId 回退常规链；两个 session 指针其一失效（任务已归档）时兜底层仍能命中另一个；浏览器切换 select 后 5s 内胶囊与面板同切，刷新页面选择保留。
- [ ] AC12 验证链必过性与证据滞后：gates.json 缺失时，evidence-plan 内每个命令节点均为 required（unit 不得显示「非本次」）；检查/验证段证据文件落盘时间晚于最近一次门禁超 1 分钟 → 收件箱出现 🟡 证据滞后告警，门禁重跑后自动消除。
- [ ] AC13 手动刷新：↻ 点击后立即发起新拉取（不等轮询周期）；「N 秒前更新」随秒刷新且只计成功拉取；连续快速点击与轮询并发不产生竞态（在途守卫）；拉取失败后按钮仍可用作显式重试。
- [ ] AC14 视觉基线：`src-client/panel.jsx` 与 `src-client/pill.jsx` 内无设计令牌之外的色值字面量（`grep -E '#[0-9a-fA-F]{3,8}|rgba?\('` 为空，可机械验证）；`npm test` 全绿、`build:client` 产物头部格式不变且新于全部源文件。
- [ ] AC15 三段轨道与 workflow 对齐：`phase.step ∈ {plan, execute, finish}` 映射 workflow.md Phase Index（planning→plan；in_progress 无 finish 信号→execute；有 finish 相 gate 事件或 lifecycle 阶段转换→finish；completed→finish+已完成）；子状态 `phase.subState`（待确认 PRD/PRD 已确认、实现中/质量检查、收尾中/已完成）随当前段显示且进 payload；acceptance-matrix 缺失报在**规划**段；胶囊显示「阶段·子状态」复合词（如「执行·检查」，收尾完成态显示「已完成」）。
- [ ] AC16 阶段模型声明化：无 phase-map.json 时行为与 AC15 完全一致（内置默认）；带 phase-map.json 时按其映射推导（status 映射/产物归组/分级缩放可覆盖）；workflow.md 增加一个 `## Phase 4: X` 标题后段位自动出现第四段；workflow.md 段位与 phase-map 不一致时收件箱出现 info 漂移告警；payload 契约不变（既有测试除断言段位数者外零改动）。
- [ ] AC17 PRD 确认后修订告警：确认（ISO 时间戳形态）后修改 prd.md → 收件箱出现 🟡「PRD 确认后有修订」；确认晚于最后修改或未确认 → 无该项；布尔 `true` 旧形态 → 无该项（无时间戳可比较，静默降级）；不修改 task.json 任何状态（卡片只读）。
- [ ] AC18 段位卡片（全段常显）：payload 含 `phases[]` 全段数组，每段有 steps（锚点五态判定，**非当前段照常判定**——active=execute 时规划段步骤仍按锚点亮 ✓）、artifacts 物证行（缺失就近红显且仅已到达段判缺失）、段级 state/badge/note（规划段挂 PRD 待确认或确认后修订 note；执行段挂最近活动；收尾段挂 commit 状态）；当前步推断 ● 只落在当前段；subState 与锚点判定一致；`phase` 对象本体与既有测试零波及。UI 对齐设计稿 `design/progress-cards.html`：三列卡片、当前段 accent 顶线、窄容器单列降级、AC14 token 纪律保持。
- [ ] AC19 产物直开：curl 三连——合法请求（真实任务的 prd.md）→ 200 `text/plain` 且内容与磁盘一致（含 `baseline/before.json` 子路径）；`name=../package.json` → 400 且无文件内容泄露；不存在的任务/文件 → 404 JSON。浏览器侧产物徽章渲染为可点链接（present=true 时 target=_blank，缺失徽章不可点），href 正确编码；`npm test` 全绿、AC14 grep 保持为空、status 端点与既有 payload 零回归。

## Out of Scope

- 跨项目聚合 dashboard（甘特图、趋势线、多项目总览、spec 浏览器、workflow 漂移检测）——后续任务，本标签页为其预留扩展位。
- 独立 SPA / iframe 方案、Typert remote、settings 设置界面卡片。
- 任何写操作（推进任务状态、重置熔断计数等）。
- Windows/远程 SSH 场景的专门适配。

## Open Questions

（无 —— 产品决策已由用户确认：并入本仓库；形态为 trellis workflow 标签页 + 头部迷你胶囊。）
