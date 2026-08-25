# Design: trellis workflow view tab + status pill

## Architecture

```
dsh-trellis 包（单包双半侧）
├─ lib/index.js            宿主半侧（现有 + 扩展）
│   ├─ 现有：skills provider / commands / workflow-state section
│   ├─ 新增：gate/baseline/rollbacks 解析器（纯函数，可单测）+ 统一任务解析
│   └─ 新增：ctx.webServer prefix 路由 /trellis-card
├─ src-client/             浏览器半侧源码（esbuild 源）
│   ├─ pill.jsx            StatusPill   → slot: conversation.session.header.actions
│   ├─ panel.jsx           WorkflowPanel → slot: conversation.view（"trellis workflow" 标签页）
│   └─ store.js            模块级共享 poller（单一数据源喂两个组件）
├─ lib/client.js           构建产物（提交进仓库），lazy-CJS factory 格式
└─ scripts/build-client.mjs  esbuild 包装构建
```

一个 Cordis 配置行同时被 Node 侧（宿主 apply）与浏览器侧（client apply）加载；
两侧通过同源 HTTP 通信，无 Typert remote。

## 会话 ↔ 任务绑定

上游契约（`.trellis/scripts/common/active_task.py`，锚点见 research §8）：
context_key 命中的 `sessions/<key>.json` 即"当前会话的任务"，`TRELLIS_CONTEXT_ID`
env 是官方认可的第三方覆盖入口；task.py 无身份时 degraded（不写指针）。

```
写侧（定稿）：技能与 /trellis-status 输出指引模型以
      TRELLIS_CONTEXT_ID="$DSH_SESSION_ID" 前缀调 task.py
      （shellEnv 注入路线已否决：键类型锁死 DSH_* 前缀，见 research §8）
      └─ task.py start/switch → 原生写 sessions/<sessionId>.json
      插件自身命令调脚本时 execFileAsync env 直接带该变量
读侧：浏览器带 cwd+sessionId(+可选 taskId 手选) → 端点解析链：
      ⓪ ?taskId= 手动选择             (source="manual"；非法/不存在静默落入下链)
      ① sessions/<sessionId>.json 精确命中 (source="session")
      ② 恰好一个仍有效的指针          (source="session-fallback"；有效=任务目录
         还在——归档即移走 tasks/archive/，指针自动失效。多个指针只剩一个
         有效时同样命中，容错归档后的陈旧指针)
      ③ .trellis/.current-task       (source="legacy")
      ④ 无                            (task=null，胶囊灰色"No task")
一致性：面包屑 section 复用同一 resolve 函数（agent/created 时捕获 header.id）
任务选择器：面板头部 <select> 只列未归档任务（listActiveTasks，tasks/ 直接
      子目录、跳过 archive/），切换即写 sessionStorage["trellis-card:taskId:
      <sessionId>] 并立即拉取；刷新页面恢复选择；胶囊随共享 store 同步跟随。
```

- 多窗口：两窗口 context_key 不同 → 各自指针文件 → 各自正确；②层兜底仅在
  "恰好一个有效指针"时生效，与上游 refuse-to-guess 契约一致。
- shellEnv 若限制键名前缀：写侧降级为技能/命令输出指引模型显式带
  `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID"`（DSH 已内置注入该变量）。
- 本插件自己的 `/trellis-*` 命令调 Python 脚本时，由 execFileAsync 的 env 参数
  直接带上 TRELLIS_CONTEXT_ID（invocation agent 会话 id 可得），不依赖 bash env。

## 验证链（节点 + 条件路由）

桥文件：`.trellis/gates.json`（项目级声明；schema 由插件提供，缺失时按分级+evidence-plan 推导最小集）。
评估全在宿主侧规则引擎：

```
required(node) = require:"always"
              ∨ whenGrade ∋ 任务分级（轻量=无design.md / 复杂=有 / 高风险=有verification-contract.json）
              ∨ whenPaths ∩ git diff --name-only <task.base_branch>…HEAD ≠ ∅
status(node) = gate-command → gate-result.jsonl 最新 commandId 结果
             = review|external → lifecycle-events 对应 verdict 事件
             = 无记录 → ⚪必过未开始；not_applicable(理由) → ⊘；非 required → 灰显
```

- diff 来源：`git diff --name-only <base_branch>…HEAD`（task.json 的 base_branch 字段；
  execFile git，失败时 chain 全部标 `detail:"diff 不可用"` 降级为只显示声明节点）。
- 必过未开始/失败的节点自动生成收件箱 critical 项——"强制走 circle 审核"由此落地：
  不是 UI 装饰，而是与介入收件箱联动的门禁。
- 外部节点（circle 等）完成状态 v1 记录方式：lifecycle verdict 事件（模型代记或用户
  确认后由 AI 追加）；webhook 回写留待后续。

## 阶段缺失检测与节点输出映射

**阶段模型**（2026-08-25 对齐修正：轨道从自造的五段改为 workflow.md Phase Index 的三段；
原「激活/检查」降级为段内子状态，信息不丢）：

| 阶段 | 判定 | 子状态 | 必备产物 | 分级加码 |
| --- | --- | --- | --- | --- |
| 规划 (Phase 1) | status=planning | 待确认 PRD / PRD 已确认 | prd.md + meta.prd_confirmed + baseline/before.json（1.4 激活产物） | 复杂/high: design.md、implement.md、两份 test-plan、acceptance-matrix.md；high 另加 verification-contract.json |
| 执行 (Phase 2) | status=in_progress 且无 finish 信号 | 实现中 / 质量检查（check 相 gate 事件或 after.json 存在） | baseline/after.json + diff.json + test-report-unit.md | complex/high 另加 test-report-integration.md |
| 收尾 (Phase 3) | in_progress + finish 相 gate/lifecycle 信号；或 completed | 收尾中 / 已完成 | （无——3.3 spec 更新与 3.4 commit 是仓库动作） | — |

acceptance-matrix.md 归规划段依据：workflow.md「规划产物」清单明确收录（复杂/高风险
在规划期物化）；此前挂在「验证」段属于 PRD 早期误置。

缺失只对「已越过或正处于该段」生效——未开始的未来段不报缺失。

**声明层**（2026-08-25 R10 增补，AC16）：上表的三段结构/判定/产物归组不再硬编码——
`.trellis/phase-map.json`（模板 `assets/phase-map.default.json`）声明 status→段位映射、
段位产物归组、分级缩放与子状态文案，文件存在即整体替换内置默认（不合并，沿用
gates.json 模式）；workflow.md 的 `## Phase N: Title` 标题由 `derivePhaseSegments`
运行时解析，供段位 label 兜底与漂移检测——标题集合与 segments id 集合不一致时收件箱
出 info 项「phase-map-drift」。无 map 文件时行为与 AC15 三段逻辑逐字节一致。

**PRD 确认后修订告警**（2026-08-25 AC17 增补）：`prd.md` mtime 晚于
`meta.prd_confirmed` 的 ISO 时间戳超 60 秒（偏移守卫容忍文件系统时间戳粒度）→ 收件箱
warning「prd-revised」。`readTaskMeta` 新增 `prdConfirmedAt` 透传原始时间戳；
`prdConfirmed` 布尔语义不动（truthy 契约承重）。布尔 `true` 旧形态无时间戳可比 →
`prdConfirmedAt` 为 null，规则静默降级不报（宁可漏报不可误报）。卡片只读：只提示
复核，不重置 task.json 任何状态。

**当前段步骤条**（2026-08-25 R11 增补，AC18）：步骤结构解析自 workflow.md `#### X.Y`
标题（`parseWorkflowSteps`，id/label/optional 标注/所属段）；锚点语义声明进 phase-map
各段 `steps[]`（结构跟随 workflow、语义跟随 map：workflow 未声明的 map 行丢弃，
map 未声明的 workflow 行渲染 pending——锚点缺失是可见的 map gap，不静默）。三类锚点：
artifact/artifact2（任务目录产物）、gatePhase（gate-result.jsonl 事件 phase 值）、
taskField（task.json 字段非空，3.4→commit）；`track:false` 无锚点步骤显示「？」态
不判定完成——诚实的不可观测。当前步 = 推断位（最高已达成步骤之后的第一个 tracked
步骤，跳过 untracked），标题里注明非事实。

**段位卡片改版**（2026-08-25 R11 二次改版，设计稿 `design/progress-cards.html` 已
确认）：「仅当前段的步骤条」升级为 **phases[] 全段卡片**——每段一张卡常显（三列
grid、轨道节点与卡片列位一一对齐、窄容器 <720px 单列降级），卡头=段名+状态徽章、
卡身=步骤五态列表、卡底=产物物证行（缺失就近红显且仅已到达段判缺失）；当前段
accent 顶线为全页唯一强调点。payload 契约变化：`phase.steps`（仅当前段）被顶层
`phases[]` 数组取代（每段 id/label/state/badge/note/steps/artifacts），`phase`
对象本体与胶囊零波及——`phase.steps` 未随任何发布上线，直接移除不构成破坏性变更。
锚点对全部段可评（active=execute 时规划卡照常亮 ✓），● 推断位仍只落在当前段，
段级 note 就近挂段（规划=PRD 待确认/确认后修订、执行=最近活动、收尾=commit 状态）。

**产物直开**（2026-08-25 R12 增补，AC19）：在场产物徽章渲染为 `<a target="_blank">`，
href 现场拼装 `/trellis-card/api/artifact?cwd=&task=&name=`（URLSearchParams 编码，name 用
完整相对路径）；内容由宿主侧新只读端点以 `text/plain; charset=utf-8` 返回（浏览器 file:// 链接
被 Chrome 拦截，同源端点才是可点开路径）。安全边界：name 防遍历（`..` 段/绝对路径/NUL 拒绝 +
resolve 包含校验）、限任务目录内已存在文件、>2MB 413；任务定位复用 resolveActiveTask manual
双通道但**必须命中请求 id**（未知 id 的 session 链兜底回退按 404 处理，绝不静默打开别的任务）。

**直开二次升级（DSH 原生通道）**（2026-08-25 用户指认 DSH 原生 Edit chip 行为后改向）：撤
`vscode://` 协议方案（依赖编辑器注册 + 浏览器确认框 + 与宿主体验割裂）。徽章 onClick 改调
`workspaces.openPath(绝对路径)`——证据链（installed dsh 包内验证）：对话内 Edit chip 的
openFile(path) → workspaces.openPath(abs) → RPC `host.openPath` → 宿主 openNativePath()
→ macOS `open` / win32 explorer / linux xdg-open，系统默认应用打开文件、零浏览器确认框、
尊重用户真实默认编辑器。服务来自 `dsh-client-runtime`（与 ctx.slots 同包，插件已 inject，
零新增依赖），apply(ctx) 时 `ctx.get("workspaces")` 防御性获取（try/catch + 判空）；onClick
用 **button**（openPath 是 RPC 调用无 URL 可拼），Promise reject 静默（v1 无 toast，title 已
带完整路径）。服务缺失（未挂载/未来 API 漂移/异形席位）→ 降级回 round-7 的 /api/artifact
文本链接（构造抽成 artifactHref()，两种渲染共享 pill 样式）。路径仍用 task.dirName（meta.id
≠ 目录名陷阱不变：id "trellis-status-card" / dir "08-24-trellis-status-card"）。

**节点输出来源映射**（chain[].output，点击 chip 展开）：

| kind | 输出内容 | 来源字段 |
| --- | --- | --- |
| gate-command | 命令 / status / duration_ms / new_failures / summary | gate-result.jsonl 最新匹配 commandId 行 |
| review | 评审结论 + findings 计数 + 时间 | lifecycle-events verdict 类事件 |
| external（circle 等） | verdict 内容 + 确认时间 + 来源人/AI | lifecycle-events external-verdict（v1：AI 代记） |

## 数据流与契约

### GET /trellis-card/api/status?cwd=<abs>

```jsonc
{
  "trellis": true,                    // cwd 下存在 .trellis/workflow.md
  "task": { "id": "08-24-foo", "status": "in_progress" },  // 复用 resolveActiveTaskSync
  "gates": { "total": 12, "pass": 9, "fail": 2, "warn": 1,
             "skipped": 0, "hardFailures": 1, "lastTs": "..." },
  "recentEvents": [                   // gate-result.jsonl 尾部 ≤5 条，新→旧
    { "ts": "...", "phase": "check", "gate": "unit-tests",
      "command": "pnpm test", "status": "fail", "duration_ms": 8213,
      "hard": true, "new_failures": 2 }
  ],
  "baseline": { "passed": 41, "existingFailed": 3, "fixed": 2, "newFailed": 2 }, // diff.json 存在时
  "rollbacks": { "phase": "implement", "count": 1 }        // task.json meta.rollbacks 存在时
}
```

错误语义：`cwd` 缺失 / 非绝对路径 → `400 {"error":"..."}`；非 Trellis 目录 →
`200 {"trellis": false}`（前端据此不渲染）。端点纯只读；解析器全部为纯函数
（输入文件内容字符串），路由 handler 只做 IO 与参数校验——保证 node:test 可测。

安全姿态：服务器默认绑 127.0.0.1；端点仅读 `cwd` 指向目录下的 `.trellis/**`
固定文件名集合，不接受任意路径拼接；不做写操作。风险接受为本地开发工具。

### 轮询协议（浏览器半侧）

- pill 挂载时以框架 session kit 取当前 workspace cwd，`setInterval` 5s 拉取；
  `document.visibilityState !== 'visible'` 时跳过 fetch。
- 失败静默：保持上次成功状态、圆点转灰；连续失败不清空 UI。
- 非 Trellis 工作区：组件渲染 null（不占头部空间）。

## Slot 注册（浏览器 apply）

```js
export function apply(ctx) {
  // 主界面：与「对话」「轨迹」平级的完整视图（ui-trajectory 同款席位）
  ctx.slots.inject("conversation.view",
    () => ctx.slots.register(
      { name: "conversation.view", id: "trellis-workflow", label: "trellis workflow" },
      WorkflowPanel));
  // 迷你状态灯
  ctx.slots.inject("conversation.session.header.actions",
    () => ctx.slots.register({ name: "conversation.session.header.actions", id: "trellis-pill" }, StatusPill));
}
```

- 两组件消费模块级 store 的同一份轮询数据，单一 poller，避免重复请求。
- `conversation.view` 条目的确切字段（id/label/order/激活契约）以 ui-trajectory
  构建产物中的真实注册代码为准（实现步骤 0.2 提取）。
- 胶囊点击切换视图：实现期探测头部组件能否触达视图环激活状态（chat store）；
  可达则接线"点胶囊跳 trellis workflow 页"，不可达则 v1 纯展示并记录结论。

## 构建链（P0 风险集中点）

- `scripts/build-client.mjs`：esbuild（devDependency）bundle
  `src-client/index.jsx` → `lib/client.js`，`--format=cjs --jsx=automatic`，
  banner/footer 生成官方 loader wrapper：

  ```
  banner: window.__ModuleLoader__.load({ id: "dsh-trellis", factory: (require) => {
  footer: return module.exports; } });
  ```

  esbuild CJS 输出本身定义 `module.exports`，与官方 bundle 的 factory 体结构一致。
- 外部依赖：react（unified base）、@deepseek-ai/dsh-client-runtime/client
  （inject 注入）标记 external，require 原样保留。
- 产物提交进仓库（插件从 git 安装时无需构建步骤）；`pnpm build:client` 供开发，
  配合 dsh 的 HMR watcher 可热重载。
- 校验方式：产物头几行必须是 `window.__ModuleLoader__.load({`；启动图出现本包
  且页面控制台无模块解析错误。

## 兼容性

- headless profile 无 `webServer`：宿主 apply 改为软探测
  （`ctx.scope.hasService?.("webServer")` 或 try-inject 子 fiber），缺失则只
  跳过路由注册并 console 提示，不影响 skills/commands/section。
- Config schema 只增不改：旧 patch 配置继续有效（新增键走默认值）。
- DSH 版本漂移：slot 键名与注册形状来自当前安装版（0.1.1-rc.2），升级若破坏
  以"胶囊消失但不报错"为退化目标（inject 回调异常由 cordis fiber 隔离）。

## 权衡记录

- **轮询 vs SSE 推送**：选轮询。数据是本地文件读取，5s 粒度足够；SSE 需要宿主
  半侧维护连接表，复杂度不成比例。
- **浮层卡片 vs 视图标签页**：最终选标签页（用户决策）。卡片受 300px 宽限制且
  遮挡内容；标签页整区渲染、可承载后续 dashboard 扩展；代价是切回对话页时状态
  不可见——由保留的头部迷你胶囊补足。
- **提交构建产物 vs 安装后构建**：提交产物。`dsh plugin add git+...` 不保证
  目标机有构建环境；产物小且可 review。
