# Status Data Contract — 状态卡片消费的证据文件字段契约

> 2026-08-25 由 GUI 首验回归沉淀：用户按 `gate_prd_confirm.py` 契约确认 PRD（落盘
> ISO 时间戳）后，卡片仍显示 🔴 待确认——严格 `=== true` 不认时间戳形态，且该
> 判断在两个模块里重复实现、只修了一处；baseline 卡 `passed` 显示 0 是把缺失
> 字段伪造成了 0。本契约约束**消费方**对证据文件字段形态的假设。

## Scenario: 读取 task.json / baseline/diff.json 渲染状态

### 1. Scope / Trigger

任何读取 `.trellis/tasks/<task>/{task.json, baseline/diff.json}` 的代码
（`lib/status-source.js`、`lib/status-route.js`、`src-client/`）。

### 2. Signatures

```js
// task.json meta 的唯一解析入口（单一事实源；调用方不得内联复制）
readTaskMeta(taskJsonRaw /* string|null|undefined */) →
  { id, status, baseBranch, prdConfirmed /* boolean */, rollbacks /* null|{phase,count} } }

summarizeBaselineDiff(diffRaw /* string|null */) →
  null | { passed /* number|null */, existingFailed, fixed, newFailed, newFailedCommands }
```

### 3. Contracts

- `meta.prd_confirmed` 有两种合法形态：布尔 `true`（旧约定）与 **ISO 时间戳字符串**
  （`gate_prd_confirm.py --confirm` 的落盘形态）。判定必须是 **truthy**
  （`Boolean(meta.prd_confirmed)`），绝不能写 `=== true`。
- task.json meta 解析只允许 `readTaskMeta` 一个实现。`status-route.js` 曾内联复制
  一份（含 rollbacks 解析），两处独立漂移正是本次回归根因之一。
- `baseline/diff.json`（baseline.py 产出）**不携带 `passed` 计数**。缺失字段的语义是
  unknown（`null`），绝不伪造 0——对齐 `guides/baseline-and-gate-result-protocol.md`
  的「缺失 = unknown，绝不伪造 0」。UI 侧 `null` 渲染为 `—`。
- 非字符串 / 损坏 JSON / JSON `null` 输入一律安全降级为默认值
  （`prdConfirmed:false`、`rollbacks:null`），不抛错。

### 4. Validation & Error Matrix

| task.json 输入 | `readTaskMeta().prdConfirmed` |
|---|---|
| `meta.prd_confirmed: true` | `true`（旧布尔约定） |
| `meta.prd_confirmed: "2026-08-25T03:17:09+00:00"` | `true`（脚本契约形态） |
| `meta.prd_confirmed: false` / 字段缺失 | `false` |
| 文件缺失 / 非法 JSON / JSON `null` | `false`（`rollbacks:null`，不抛错） |

| diff.json 输入 | `summarizeBaselineDiff().passed` |
|---|---|
| 无 `passed` 字段（baseline.py 实际产出形态） | `null`（unknown） |
| `passed: 41` | `41` |

### 5. Good / Base / Bad Cases

- **Good**：`readTaskMeta` 单一实现 + truthy 判定；`passed` 缺失即 `null`。
- **Base**：携带 `passed` 的 diff 变体 → 数字直传（`Number() || 0` 仅对存在的值）。
- **Bad**（三型真实事故）：`=== true`（时间戳被打回待确认）；`Number(diff.passed ?? 0)`
  （unknown 变伪造 0）；调用方内联复制 meta 解析（双实现漂移）。

### 6. Tests Required

- UT-030：prd_confirmed 三形态（true / ISO 时间戳 / 缺失·false）→ truthy 判定。
- UT-007 内补充断言：diff 无 `passed` 字段 → `passed === null`（unknown 语义）。
- IT-015：ISO 时间戳夹具 → `phase.missing` 不含 `meta.prd_confirmed` 且 attention
  无 `prd-confirm` 项（端到端防回归）。

### 7. Wrong vs Correct

```js
// Wrong —— 两个真实事故形态
prdConfirmed: meta.prd_confirmed === true        // ISO 时间戳被误判为「未确认」
passed: Number(diff.passed ?? 0) || 0            // 缺失 = 伪造 0，违反 unknown 语义

// Correct
prdConfirmed: Boolean(meta.prd_confirmed)        // truthy：布尔与时间戳都认
const passedRaw = diff.passed == null ? null : Number(diff.passed) || 0;
```

## Scenario: 任务身份命名空间与手动选择（R8 任务选择器）

> 2026-08-25 由任务选择器首验回归沉淀：`listActiveTasks` 用目录名
> （`08-24-foo`）当 id，`readTaskAt` 用 task.json 的 `id`（`foo`）——两套命名
> 空间在真实项目（目录名 ≠ json id）里导致 `<select>` 值永远匹配不到选项，
> 常年显示「已不在清单」占位。实现 agent 的测试夹具目录名==id，所以没暴露。

### 1. Scope / Trigger

任何产出/消费「任务 id」的代码：`lib/status-source.js`（`listActiveTasks`、
`resolveActiveTask`）、`lib/status-route.js`（`taskId` 参数）、`src-client/`
（选择器 value/option）。凡是把任务 id 放进 API 响应或 UI 的场景都触发。

### 2. Signatures

```js
listActiveTasks(cwd) → [{ id /* meta.id || 目录名 */, status }]   // 未归档清单
resolveActiveTask(cwd, sessionId, taskId?) →
  { id, dir, status, source /* "manual"|"session"|"session-fallback"|"legacy" */ } | null
```

### 3. Contracts

- **任务 id 唯一推导式**：`meta.id || basename`。目录名与 task.json `id`
  是两个不同的东西（真实项目常见 `08-24-foo/` 目录 + `"id": "foo"`）；
  所有 id 出口必须用同一推导式，任何新出口（列表、响应、UI option）都要
  与既有出口同空间。
- **手动选择（taskId 查询参数）**：`SAFE_TASK_ID = /^[A-Za-z0-9._-]+$/`
  必须同时守护两条查找路径——目录名快路径与 `meta.id` 扫描兜底；非法或
  未命中一律**静默回退常规解析链**（不 400，容错优先）。
- **sessionStorage 键**：`trellis-card:taskId:<sessionId>`（按会话隔离，
  多窗口互不干扰）；清空语义 = `removeItem`，不是存 `"null"` 字符串。
- **兜底层②语义**：计数对象是**仍有效的指针**（`readTaskAt` 成功），
  非指针文件数——归档（目录移走）自动令指针失效。

### 4. Validation & Error Matrix

| taskId 输入 | 行为 |
|---|---|
| `foo`（= 某 task.json id，目录名 `08-24-foo`） | meta.id 扫描命中，`source:"manual"` |
| `08-24-foo`（目录名） | 快路径命中，`source:"manual"` |
| `../x`、`a/b`、`foo bar`、`""` | SAFE_TASK_ID 拦截 → 回退常规链 |
| 不存在的任务 | 回退常规链（静默，不 400） |

### 5. Good / Base / Bad Cases

- **Good**：id 全链路 `meta.id || basename`；切换即 `setTaskId`+`refreshNow()`。
- **Base**：目录名==json id 的项目（两推导式重合，不暴露差异）。
- **Bad**（真实事故）：清单用 `entry.name`、解析用 `meta.id` → 选择器值
  永远落空；测试夹具全用「目录名==id」形态掩盖差异。

### 6. Tests Required

- UT-038/039/040：夹具必须含**目录名 ≠ json id** 形态；手动解析双通道
  （meta.id / 目录名）各自命中。
- IT-023：`payload.tasks.some(t => t.id === payload.task.id)` ——
  id 空间一致性的端到端防回归断言（本次事故的回归守卫）。
- UT-034/035、IT-019：遍历串与未知 id 的静默回退。

### 7. Wrong vs Correct

```js
// Wrong —— 两套 id 空间（真实事故）
rows.push({ id: entry.name, ... });              // 清单：目录名
return { id: meta.id || ..., ... };              // 解析：json id → select 永不匹配

// Correct —— 同一推导式 + 双通道手动解析
rows.push({ id: meta.id || entry.name, ... });   // 与 readTaskAt 同空间
// 快路径目录名命中；未中再扫 tasks/* 比 meta.id（SAFE_TASK_ID 先行守护）
```

## Scenario: 卡片视觉令牌（theme.js 单一设计源）

> 2026-08-25 由 R9 视觉重做沉淀：三轮渐进式调样式都被用户判"丑"，根因是
> drawio 默认浅色板散落硬编码在 24 处 inline style、层级靠 opacity 平铺、
> 控件全是浏览器裸件。重做确立「单一设计令牌源 + 机械可验证的禁令」。

### 1. Scope / Trigger

任何改动 `src-client/panel.jsx` / `src-client/pill.jsx` 视觉的代码，或新增
卡片内嵌视图。改 `src-client/theme.js` 令牌本身也走本契约。

### 2. Signatures

```js
// src-client/theme.js —— 唯一允许出现色值字面量的文件
export const RADIUS = { sm:6, md:10, lg:14, pill:999 };
export const SPACE  = { xs:4, sm:8, md:12, lg:16, xl:24 };
export const FONT   = { micro:10.5, body:12.5, title:15 };
export const tc = buildTokens(detectTheme());     // 模块级单例，明暗两套
export function statusTint(kind) // ok|warn|critical|info|未知→neutral
  → { fg, bg, border }   // hex8：bg=hue1a, border=hue38, fg=hue
export function ensureStyles()  // 幂等 <style> 注入，仅 .tc- 前缀规则
```

### 3. Contracts

- **禁令（AC14，机械验证）**：`panel.jsx` 与 `pill.jsx` 内
  `grep -E '#[0-9a-fA-F]{3,8}|rgba?\('` 必须为空——色值只允许存在于
  `theme.js`。新组件照抄此规则。
- **令牌冻结时机**：主题在模块加载时探测一次（宿主 shell 先于插件设置
  背景色）；detectTheme 读 body→documentElement 背景亮度，alpha=0 穿透
  继续找，任何异常降级 light。
- **色彩只表达语义**（健康度/严重度/必过性）；层级由字号×字重×间距×
  灰阶（text/text2/text3）表达，禁止新代码用 opacity 平铺造层级。
- **hover/focus/动画 = 渐进增强**：核心视觉全在 inline style；`ensureStyles`
  注入的 `.tc-*` 规则被 CSP 拦截时卡片仍完整可读。hover 规则带
  `!important` 是因为静止态是 inline（级联里 inline 永远赢）——下划线用
  box-shadow 而非 border-color，同理。
- **行为守恒优先于视觉**：视觉重做不得改变任何既有行为/数据流；改样式
  前先过守恒清单（选择器 stale 占位、sessionStorage 键、刷新守卫、
  chip 展开与 trigger 显示、null→「—」不伪造 0……）。

### 4. Validation & Error Matrix

| 输入/场景 | 行为 |
|---|---|
| `statusTint("ok")` / warn / critical / info | 对应语义 tint |
| `statusTint(未知 kind)` | neutral 降级（surface2/hairline/text2） |
| body 背景透明 | 穿透读 documentElement |
| getComputedStyle 抛错 / 无 document | "light" 降级，不崩 |
| CSP 拦截 style 注入 | catch 静默，卡片保持 inline 视觉 |
| panel/pill 出现色值字面量 | AC14 失败——移入 theme.js 令牌 |

### 5. Good / Base / Bad Cases

- **Good**：新组件全部经 `tc.*`/`statusTint` 取色；暗色宿主下文字仍 0.92 亮度。
- **Base**：无法探测主题（异常）→ light 套件，卡片仍完整。
- **Bad**（真实事故）：24 处硬编码浅色板在暗色宿主刺眼；opacity 平铺替代
  真排版层级；把 rgba(255,255,255,.03) 写进 panel.jsx（违反 AC14）。

### 6. Tests Required

- AC14 grep（机械）：`grep -nE '#[0-9a-fA-F]{3,8}|rgba?\(' src-client/panel.jsx
  src-client/pill.jsx` → 空。
- `npm test` 全绿（行为守恒由宿主侧 71 项测试 + 浏览器半侧人工验收覆盖）。
- bundle 重建后必须新于全部 src-client 源文件、wrapper 头完好。

### 7. Wrong vs Correct

```jsx
// Wrong —— 色值散落（重做前形态）
style={{ background: "#d5e8d4", borderColor: "#82b366", opacity: 0.7 }}

// Correct —— 令牌 + 语义 tint
const tint = statusTint(node.status);
style={{ background: tint.bg, borderColor: tint.border, color: tc.text2 }}
```

## Scenario: 阶段模型声明化（phase-map 与 workflow.md 解析）

> 2026-08-25 由五段轨道漂移事故沉淀：状态卡的阶段清单曾硬编码在 JS
> （`PHASE_ORDER`），workflow.md 演进后与面板错位——而同插件的面包屑注入侧
> 一直是动态解析 workflow-state 标签块的（零漂移）。修正哲学：**结构解析自
> workflow.md，语义声明于 phase-map.json，两者缺一不可，漂移必须可见**。

### 1. Scope / Trigger

任何改动阶段推导（derivePhase）、段位/步骤结构、产物归组、子状态规则的
代码；或 workflow.md 改动 Phase 结构后排查卡片错位时。

### 2. Signatures

```js
derivePhaseSegments(workflowMd)   // `## Phase N: Title` H2 → [{id,label,index}]
                                  // 兜底 Phase Index 块；零命中 → null
parseWorkflowSteps(workflowMd)    // `#### X.Y[a-z]? Title [meta]` → 步骤清单
loadPhaseMap(cwd)                 // .trellis/phase-map.json；缺/坏 → null
resolvePhaseModel()               // 文件 map ?? BUILTIN_PHASE_MAP（内置默认）
derivePhase({…})                  // → {step, subState, subLabel, pillLabel,
                                  //    steps[], missing[]}（payload 契约冻结）
deriveSteps({workflowSteps, mapSteps, activeSegment, …})
                                  // 结构遵循 workflow，语义遵循 map
```

### 3. Contracts

- **生效 map = 文件 ?? 内置**：`.trellis/phase-map.json` 存在即**全量替换**
  （非合并）；缺失时内置默认 = 三段模型，行为与 AC15 完全一致。
  随包模板 `assets/phase-map.default.json` 与内置逐字节等价。
- **步骤结构以 workflow.md 为准**：map 里 workflow 已删除的步骤行不复活；
  workflow 新增而 map 未声明的步骤渲染为 pending（可见的 map 缺口，
  不是静默 untracked）。
- **语义三要素进 map**：status→段位映射、产物归组（base/complex/high
  分级堆叠）、子状态表；步骤锚点七类（08-27 v1.1）：`artifact`(±artifact2) /
  `gatePhase` / `gateId`(±`gateStatus` 从属过滤，latest-wins) /
  `jsonlRealEntries`(≥1 条非 `_example` 真实行) / `taskField` / `taskExists` /
  `lifecycleKind`(±anchor/toStatus)；**无任何已识别维度的 evidence 对象不命中
  （不放宽——2026-08-26 前的 vacuous-true 是缺陷）**；`track:false` = 无锚点，
  显示「？」永不判 done/current——**不可观测就承认不可观测**。
- **漂移可见**：workflow.md 段位 id 集合 ≠ 生效 map 段位集合 → 收件箱
  `info:phase-map-drift`。宁可吵不可静默错位。
- **启发式须带注释**：finish 信号（gate phase:"finish" ∨ lifecycle
  transition 命中 /收尾|finish|phase 3/i）是保守推断——Phase 2→3 边界
  证据上不完全可观测，默认 execute；正则对摘要文本有已知低风险误报面，
  改动前先读内联注释。
- **payload 契约冻结**：step/subState/subLabel/pillLabel/steps/missing
  是浏览器半侧的消费接口；只加字段不删不改义。

### 4. Validation & Error Matrix

| 输入/场景 | 行为 |
|---|---|
| phase-map.json 缺失/损坏/无 segments | null → 内置默认，不抛错 |
| workflow.md 无 Phase H2 且无 Phase Index 块 | derivePhaseSegments → null，map 段位兜底 |
| 非拉丁段位标题（如中文） | id 退化为 `phase-<n>`，label 保留原文 |
| map 步骤行引用 workflow 已删步骤 | 丢弃（结构以 workflow 为准） |
| workflow 新步骤无 map 声明 | 渲染 pending（可见缺口） |
| 段位 >8 步 | 截断至 8（紧凑条设计上限） |
| awaiting-prd 子标签剥 PRD 后为空 | 回退裸段位名（防「规划·」悬垂分隔符） |

### 5. Good / Base / Bad Cases

- **Good**：workflow 加 `## Phase 4: Deploy` → 卡片自动出第四段 +
  info 漂移告警提醒同步 map。
- **Base**：无 phase-map.json 的项目 = 内置三段，与声明化前行为一致。
- **Bad**（真实事故）：JS 硬编码五段；acceptance-matrix 挂「验证」段
  （workflow.md:225 实为规划产物）；map∪workflow 并集渲染已删步骤。

### 6. Tests Required

- UT-054…062：H2 解析 / Phase Index 兜底 / 坏输入 / map 加载 /
  **模板 ≡ 内置逐字节等价**（UT-060，模板漂移的回归守卫）/ 覆盖 /
  漂移开关。
- UT-047…053：三段子状态矩阵全路径（含 finish 启发式两变体）。
- UT-069…075 + IT-031…033：步骤解析 / 锚点矩阵 / 当前步推断 /
  结构遵循 workflow。
- IT-027/028：漂移触发与 map 覆盖端到端。

### 7. Wrong vs Correct

```js
// Wrong —— 结构硬编码 + 语义靠猜（漂移事故根源）
const PHASE_ORDER = ["plan","activate","implement","check","verify"];
const PHASE_REQUIREMENTS = { activate: () => ["baseline/before.json"], … };

// Correct —— 结构解析 + 语义声明 + 漂移可见
const segments = derivePhaseSegments(workflowMd);      // workflow 是结构事实源
const map = resolvePhaseModel(cwd);                    // 文件 ?? 内置
if (segmentIds(segments) ≠ segmentIds(map)) attention.push(drift);
```

## Scenario: 归档历史按需加载（任务选择器，08-26-archive-on-demand）

> 2026-08-26 由 archive-on-demand 任务沉淀：旧的「归档清单随每个 5s 轮询全量下发」
> （12 月 × 50 条 = 最多 600 次 task.json 读/次轮询）把按需才用的历史数据放进了
> 热路径。修正哲学：**轮询只带廉价的门控计数，清单本身按需分页拉取**。

### 1. Scope / Trigger

任何改动 `.trellis/tasks/archive/` 消费逻辑的代码：`countArchiveTotal`、
`listArchivedTasks`（分页版）、`/api/status` 的 `archiveTotal` 字段、
`/api/archive` 端点、`resolveActiveTask` 的归档扫描阶段、或选择器的归档区渲染。

### 2. Signatures

```js
// lib/status-source.js
countArchiveTotal(cwd) → number          // 合法月目录下子目录计数和，0 次文件读
listArchivedTasks(cwd, {limit=10, offset=0}) →
  { total /* 验证后条目总数 */, groups: [{month, tasks:[{id,status,at}]}] }
  // at = 任务目录 mtime 的 ISO 串（stat 失败 → null）——条目唯一的时分来源
  // （task.json createdAt/completedAt 只有日期），既是展示时间戳也是排序键
  // （display=sort 不变量）。浏览器渲染本地时区「D日 HH:mm」（月份省略——
  // 组头「归档 · yyyy-mm」已带）；at null 回落 `${id} · 状态` 旧标签。

// lib/status-route.js
parseArchiveQuery(searchParams) → { cwd, limit, offset }   // limit∈[1,100] 默认10
                                                            // offset∈[0,5000] 默认0
GET /trellis-card/api/archive?cwd=&limit=&offset=
  → { total, limit, offset, groups }      // limit/offset 回显钳制后的值

// /api/status payload：archive 数组已移除；两分支均带 archiveTotal
// resolveActiveTask 手动路径第三阶段（未归档扫描之后）不变：
命中归档 → { id, dir, status, source: "manual-archive" }
```

### 3. Contracts

- **两套计数语义，不得混用**：`archiveTotal`（status payload）是 readdir 目录计数
  ——损坏 task.json 的目录也计入，只做「加载归档…」入口显隐门控；`total`
  （/api/archive 响应）是逐条读 task.json 验证后的总数——翻页终态
  「已加载全部 M 条」依赖它。坏目录项目里 total < archiveTotal 是预期。
- **月目录形状与排序键**：`archive/<yyyy-mm>/<task>/`（`ARCHIVE_MONTH` 正则）；
  月目录名倒序；月内排序键 = `at`（目录 mtime）倒序，dirname 倒序仅作平局
  tiebreak 与 `at` 缺失回退，**meta.id 永不作键**（无日期，历史事故）。
  **展示=排序不变量（2026-08-26 用户否决旧 dirname 契约）**：一旦展示
  分钟级时间戳，dirname（天级）排序就暴露非单调时间，被读作「未排序」
  ——展示的时间戳必须就是排序键。mtime 可被 touch，接受：touch 只会
  重排，不破坏语义。id 命名空间与 listActiveTasks 一致
  （`meta.id || basename`）。分页窗口 = 展平序上
  `[offset, offset+limit)` 切片后按月重组；offset ≥ total → `groups: []`、
  total 照常。测试夹具必须显式钉 mtime（utimesSync）——创建顺序的毫秒
  漂移会让 at-desc 断言抖动。
- **全量枚举只在按需调用发生**：total 必须 = 验证后总数，故无惰性停扫；成本
  = 归档总数次文件读，仅出现在用户显式点击时（轮询侧 0 次文件读）。旧
  ARCHIVE_MAX_MONTHS/ARCHIVE_MAX_PER_MONTH/truncatedCount 已删除——由
  offset/limit + total 显式披露取代，不得静默截断。
- **payload**：`archive` 数组不得回归 `/api/status`（两分支；IT 断言键不存在）；
  `archiveTotal` 与 `tasks` 同规则——任务分支与 no-task 分支都必须带。
- **分页参数宽进严出**：limit/offset 是优化旋钮不是安全边界——非数字/缺失取
  默认（10/0），数值钳制到 [1,100]/[0,5000]，小数 floor；钳制后的值在响应中
  原样回显。`cwd` 与 /api/status 同规约（绝对路径否则 400 同文案）。
- **sentinel 选择器值**：`archive:load` / `archive:more` 含 `:`——在
  SAFE_TASK_ID 字符域之外，真实任务 option 不可能碰撞；onChange 以全等比较
  分流，sentinel 只触发拉取、绝不 setTaskId；受控 select 的显示值随重渲染回落
  到当前任务。
- **valueless select 必须有占位首项（死点击教训，2026-08-26 首验回归）**：
  受控 select 的 value 匹配不到任何 option 时，DOM 默认选中**第一个
  option**——no-task 分支 + 零未归档任务时第一项恰是「加载归档…」sentinel，
  点击它选中态 0→0 **不派发 change 事件**，fetch 永不发起（a11y 树实证：
  唯一 menu item 标记 `(selected)`）。修复：无 currentTaskId 时头部插入禁用
  占位 `<option value="">选择任务…</option>`，sentinel 永不被预选中；
  「已加载全部 M 条」「无归档任务」等纯展示行的 value 不得用 `""`（与占位项
  撞值），用 `archive:done`/`archive:empty` 等哨兵域值。
- **浏览器侧状态机本地化**：未加载/加载中/已加载/失败/空/全部加载是组件本地
  state——不进共享 store、不进 sessionStorage，刷新回到未加载是预期产品行为；
  拉取失败保留已加载分组、入口转「加载失败，点击重试」；in-flight 守卫防并发。
- **解析优先级不变**：手动 taskId 的匹配顺序 = basename 直读 → 未归档 meta.id
  扫描 → 归档扫描。同名 id 未归档恒胜归档；选中归档任务（含冷启动，此时
  下拉渲染**可选中**的 `<id> · 归档` 占位而非「已不在清单」）不依赖归档清单
  是否已加载。`source:"manual-archive"` 是只读历史查看的语义标记。

### 4. Validation & Error Matrix

| 条件 | 行为 |
|---|---|
| 无 archive 目录 | `archiveTotal: 0`、`{total:0, groups:[]}`，payload 照常 |
| 坏 task.json / 无 id+status | listArchivedTasks 跳过（total 不计）；countArchiveTotal 照计 |
| archiveTotal>0 但全部损坏 | 入口显示 → 拉取后 `total:0` → 「无归档任务」禁用行 |
| limit=0 / 500 / abc / 2.9 | 1 / 100 / 10（默认）/ floor 钳制，回显钳制值 |
| offset=-5 / 6000 / ≥total | 0 / 5000 / 空窗口（total 不变） |
| cwd 相对路径 / 缺失 | 400 `"cwd must be an absolute path"` |
| 拉取失败（网络/500/坏 JSON） | 已加载分组保留，入口/翻页行转「加载失败，点击重试」 |

### 5. Tests Required

- UT（archive-list.test.mjs）：分页窗口/跨月重组/offset 无重漏/total 窗口无关/
  越界空窗/dirname 排序键/容错空态/countArchiveTotal 门控语义/parseArchiveQuery
  默认·钳制·400；resolveActiveTask 归档解析（meta.id 与 basename 两形态）/
  同名优先级/未知回落（行为不变守卫）。
- IT（archive-view.test.mjs）：/api/archive 默认与翻页形状与回显、status 两分支
  无 archive 键 + archiveTotal、空归档 0、cwd 400、limit 钳制回显、归档任务
  端到端选中（source=manual-archive）。

### 6. Wrong vs Correct

```js
// Wrong —— 历史数据进轮询热路径（旧形态）
const archive = listArchivedTasks(cwd);   // 每 5s 最多 600 次文件读
payload.archive = archive;                // 全量序列化随轮询下发

// Correct —— 轮询只带门控计数，清单按需分页
payload.archiveTotal = countArchiveTotal(cwd);        // readdir 计数，0 次文件读
// 用户点击「加载归档…」：
const { total, groups } = listArchivedTasks(cwd, { limit, offset });  // 仅此时枚举
```

## Scenario: lifecycle 事件顶层专有字段归一（parser 单一归一点）

> 2026-08-26 由「⚠ 代码评审 未通过 ↳ Plan review: APPROVED」自相矛盾卡片沉淀：
> `lifecycle_log.py` 按 protocol 把 verdict/mode 写在**顶层**（lifecycle-events-
> protocol.md：`data` 只是可选自由扩展字段），插件 `parseLifecycleEvents` 却只
> 取 `data` 子对象——verdict 在解析时被丢弃，`evaluateChain` 读
> `payload.verdict === undefined` 落入 fail 终支，APPROVED 渲染成失败。与
> `prd_confirmed === true` 事故同类：**消费方对生产者形状的假设必须对齐
> protocol 文档，而不是对齐「自己习惯喂的测试夹具形状」**——原 UT-018/028
> 全部只喂 `data` 形状，规范形状零覆盖，回归静默漏网。

### 1. Scope / Trigger

任何消费 `lifecycle-events.jsonl` 的代码：`parseLifecycleEvents`（唯一 parser）、
`evaluateChain` review 分支、`derivePhase` 的 finish 信号
（`payload.toStatus`）、`buildActivity` 的兜底文案（`payload.verdict`）。

### 2. Contracts

- **parser 是唯一归一点**：协议顶层专有字段（`verdict` / `mode` / `node` /
  `gate` / `fromStatus` / `toStatus`）hoist 进 `payload`；`data`（若为 object）
  覆盖顶层值——data 里的 tag/verdict 更 specific，胜出。
- **下游只读 `event.payload.*`**：evaluateChain / derivePhase / buildActivity
  不得另行读原始顶层字段（防双实现漂移；新消费字段一律先加进 hoist 清单）。
- **测试必须覆盖协议规范形状**（顶层字段、无 data）；只喂 `data` 形状的用例
  不构成回归守卫。

### 3. Validation & Error Matrix

| 输入形状 | payload |
|---|---|
| 顶层 `verdict:"APPROVED"`，无 data | `{verdict:"APPROVED"}` → review 节点 pass |
| 顶层 `verdict` + `data:{node:"x",verdict:"REJECTED"}` | data 全胜 → 节点 x 得 REJECTED，其他节点不消费该事件 |
| 顶层 `fromStatus/toStatus` | hoist 进 payload（derivePhase finish 信号可用） |
| 无任何专有字段且无 data | `{}`（与旧行为一致，不破坏既有事件） |

### 4. Tests Required

- UT-076：规范形状（顶层 verdict、无 data）→ code-review 节点 **pass**（本
  事故的回归守卫）+ phase-transition 顶层字段 hoist。
- UT-077：data 覆盖语义——tagged 节点消费 data verdict，untagged 节点不受
  顶层字段污染（pending-required 而非假 pass）。

## Scenario: task.json.commit 的生产者与锚点豁免（2026-08-26 审计沉淀）

> 同期审计发现第 4 起同类事故（方向相反）：phase-map 的 3.4 锚点
> （`taskField: "commit"`）与 finish 卡注消费 `task.json.commit`，但**没有任何
> 生产者写它**（7/7 样本 null）——每个已归档任务的 3.4 永远 pending、永远挂着
> 误导性的「待 commit」，finish 注永远 fallback 到「任务目录无产物」。

### Contracts

- **生产者**：`task.py archive`（`common/task_store.py`）在写
  `status:"completed"` 的同一次 write 里，若 `commit` 为空则记录
  `git rev-parse HEAD`（best-effort：非 git 环境/失败 → 保持 null）。
- **消费侧豁免**：`stepAnchorHit` 对 `taskField:"commit"` 在
  `taskJson.status === "completed"` 时视为命中——归档在 workflow 定义上
  **跟随** commit 发生，归档事实本身就是 3.4 的可观测证据；豁免只作用于该
  锚点维度，同 step 其他 evidence 仍为合取。finish 注在 completed 且无 sha
  时显示「已提交（归档时未记录 sha）」，不得声称「无产物」。
- **审计矩阵**（其余边界已核对无恙）：gate-result.jsonl 字段对齐、
  diff.json（数组 + resolved_failures canonical 名 + passed 缺失=null）、
  evidence-plan.commands[].id、session 指针（path 形态 candidatesFor 兼容）、
  phase-map 模板 ≡ 内置、workflow 步骤解析 17/17、settings 键名、
  状态枚举 planning/in_progress/completed 全覆盖。
- **已知非缺陷缺口**：human-gate / dispatch / consult 三类 lifecycle 事件
  不进「最近动态」时间线（buildActivity 只渲染 phase-transition 与
  *-verdict）——展示增强项，非形状缺陷。

### Tests Required

- UT-078：completed+null → 3.4 done（豁免）；completed+sha → done（正常锚点）；
  in_progress+null → 非 done（豁免关闭）；finish 注三态文案。

## Scenario: lifecycle 事件的完整消费（时间线 + lifecycleKind 锚点，2026-08-26 调研增量）

> 上游调研（ai-native-trellis marketplace + 主仓库）结论：官方信任模型是
> 「agent 自觉 append，漏记无法事后校验」（lifecycle-events-protocol 已知
> 限制），方向是脚本中介自动化；report.json 的 lifecycle 投影
> （_rebuild_lifecycle）本机已同步。本插件的三层对齐：

### Contracts

- **时间线全覆盖**：buildActivity 渲染全部五类事件——phase-transition（➜）、
  *-verdict（🧾）、human-gate（👤）、dispatch（🤖）、consult（💬）。文案
  优先 summary，缺失时用 hoist 字段拼兜底（`人工确认 ${anchor}` /
  `派发 ${role} · ${status}` / `咨询 ${channel}`）。rail 颜色：👤/💬 info、
  🤖 accent。
- **锚点第五类 lifecycleKind**：stepAnchorHit 支持
  `evidence: { lifecycleKind, anchor?, toStatus? }`——匹配
  `parseLifecycleEvents` 归一后的事件（kind 相等 + 可选 payload.anchor
  收窄 human-gate + 可选 payload.toStatus 收窄 phase-transition）；同一条
  evidence 内其他维度合取。**evidence 为数组 = OR 语义**：任一子证据命中
  即 done——给旧锚点加新证据路径（如 hook 事件）而不破坏旧任务。对话型
  步骤（原 track:false「？」）在 agent/hook 落了对应事件后自动判 done。
  传参链：deriveSteps ← buildPhases ← computeStatus 的 lifecycleEvents。
- **内置 map 接线（2026-08-26）**：1.4 = OR[before.json 产物，
  human-gate(activation-approval)]（not_applicable evidence plan 的任务走
  事件路径）；3.5 = phase-transition(toStatus:completed)（after_archive
  钩子产出）——hook 已接线的项目归档即 done；未接线项目读作 pending
  （可见的接线提示，宁可吵原则）。真实数据对照：hook 后归档的
  flowglass-borrow 3.5=done，hook 前归档的 archive-on-demand 3.5=pending。
- **hoist 字段全集**：verdict / mode / node / gate / fromStatus / toStatus /
  anchor / role / status（dispatch 的 worker 交接状态，与 gate status 不同
  物）/ channel / topic。
- **生产者自动化（archive 侧，after_archive 钩子）**：不改 trellis 核心——
  证据生产走 `hooks.after_archive` 扩展点（task.py 原生：目录移动 + 自动提交
  后触发，`TASK_JSON_PATH` 指向归档后 task.json，cwd=repo_root，hook 失败仅
  WARN 不阻塞）。钩子 `archive_evidence.py`（marketplace workflow 层交付，
  项目 config.yaml 显式接线）在归档时刻补两份核心不写的证据：
  ① `task.json.commit` = work commit sha（HEAD subject 匹配
  `chore(task): archive` 前缀 → work=HEAD~1 且证据 amend 进该提交保树净；
  否则 work=HEAD、写文件并 WARN 树脏=--no-commit 路径；已有值不覆盖；
  非 git 环境跳过该字段）；
  ② `lifecycle-events.jsonl` 追加 phase-transition(in_progress→completed)
  顶层规范形状事件，summary 携带 short sha。已知边界：auto-commit 失败路径
  task.py return 1 在 hook 之前，钩子不跑——该路径本需人工介入 git，证据
  可事后手动补跑脚本。三路径 e2e 已验证（amend 折入 / --no-commit 脏树
  披露 / 非 git 只落事件）。

### Tests Required

- UT-080：lifecycleKind 命中 / anchor 过滤不命中 / 无事件不命中。
- UT-081：三类新事件的时间线渲染（summary 优先 + hoist 兜底文案）。
- UT-082：evidence 数组 OR 语义（双路径各自命中 / 双缺 / anchor 收窄）。
- UT-083：toStatus 收窄（激活转换不满足 completed；archive 事件满足）+
  内置 3.5 接线端到端。
- UT-084：assets/phase-map.default.json 剥 _comment 后 ≡ BUILTIN_PHASE_MAP
  deep-equal——补上 spec 早已声称却一直缺失的模板漂移守卫。

## Scenario: /api/status 的 live 段与判活精化（08-26-flowglass-borrow）

> 会话日志实时执行态搭既有 /api/status 便车（零新端点）。live 是**纯新增
> 键**：任一异常只污染 live 段内部，既有 payload 键零变更。

### Contracts

- **live 段形状**：`{available:boolean, degraded:string[], parseError?:string,
  agentStatus:"running"|"idle"|null, lastActivityAt:number?, subagents[]}`；
  `retries/interrupted/finalized` 是 route 内部消费的中间字段。序列化后
  ≤4KB（`capLiveSection` 逐级截 preview→砍至最近 5 条→删 stepsPreview，
  `degraded` 记 `"live-truncated"`）。
- **liveExecution:false（回滚开关）→ `live` 键整体不存在**（不是
  available=false）；面板按「无 live 段」渲染。非 Trellis 工作区、空
  sessionId 同样不产生 live 键。
- **agentStatus 语义（stalled 精化）**：`"running"` 抑制 stalled（改产 info
  级 `agent-running` 条目，不计 ⚠N）；`"idle"` 维持 stalled；`null`/undefined
  （agents 服务缺失）= 回退纯时间阈值，行为与改动前逐字节一致。传参链：
  route → computeStatus → derivePhase（可选参数，全程纯函数）。
- **⚠N 计数口径**：胶囊只数 `severity === "critical" || "warning"`——
  `llm-retry` / `generation-interrupted` 计入（warning 级），`agent-running`
  info 级不计入。追加去重键 = `kind+turn:step`；重试链取最新一条、重试
  成功（step 已落定 final message）不产出条目。
- **隔离**：liveProvider 读取/解析抛错 → `live.available=false` +
  `parseError` 一行摘要，响应仍 200，其余字段照旧；会话日志解析不阻塞
  `.trellis/` 证据主路径。
- **Security**：live 只读当前 sessionId 会话树（主会话 + 从结果文本
  `subagent <uuid>` 提取的子会话 id），不接受任意 sid 枚举；日志内容仅在
  dsh 进程内存处理。

### Tests Required

- UT-001…019（session-log / status-source.test.mjs）：callId 配对、流式卡
  合并、中断判定、重试链、childId 正则、trellis 判定、count 缓存、三级
  降级、cap 截断、agentStatus 三态 × stalled。
- IT-001·live…004·live（status-route.test.mjs）：live 合并/抛错隔离/
  liveExecution=false 无键/attention 追加与 +2 计数。

## Scenario: testData.findings / testData.sqlReviews / lifecycle payload actor（08-31 质量指标读侧）

> 2026-08-31 由 findings-sqlreviews-readside 任务沉淀：marketplace 6bad6b3 写侧
> 把 `findings` 视图与 `lifecycle.sqlReviews` 聚合写进 report.json，本插件读侧
> 接入。核心契约与上面 verdict 事故同族：**消费方逐字挂载 producer 投影，
> 绝不在 JS 侧复刻聚合**（Python/JS 双实现漂移是 PAYLOAD_HOIST 注释明言的
> 契约风险），**unknown 不伪装**（null 修复率 ≠ 0%，缺 actors ≠ 空名单）。

### 1. Scope / Trigger

任何消费 report.json `findings` / `lifecycle.sqlReviews` 投影、或
lifecycle-events.jsonl 顶层 `actor` 字段的代码：`loadTestData`
（status-route.js）、`synthesizeAttention` 探针、`parseLifecycleEvents`
hoist、`src-client/` findings/SQL 展示面。

### 2. Signatures

```js
// status-route.js loadTestData（唯一装载点，report.json 单次解析复用）
testData.findings    // 非空对象才挂；producer = findings_log.summarize
                     // {total, bySeverity{total,fixed,wont_fix,open},
                     //  openP0P1, p0p1FixRate}  p0p1FixRate=round(x,4)，分母≤0→null
testData.sqlReviews  // 非空对象才挂；producer = report_store lifecycle 聚合
                     // {total, byMode{ai,human}, actors?}  actors 仅非空才挂

// status-source.js PAYLOAD_HOIST_FIELDS += "actor"（时间线归责字段）
event.payload.actor  // 源事件顶层有才进；无 → 无键（不伪造空串）

// src-client/findings-format.js（react-free 纯函数，panel.jsx 再导出）
formatFixRate(0.5) → "50%"   formatFixRate(null) → "unknown"（绝不 "0%"）
findingsSummaryLine(f) → "🔎 N findings（P0/P1 未闭环 X）" | null
```

### 3. Contracts

- **禁止直读 findings.jsonl 复刻 summarize()**——数据源 = report.json 投影；
  新鲜度取舍同 testStats（record-check/finish 时幂等全量重建）。
- **逐字挂载**：loadTestData 对两个投影不做字段裁剪/补默认；deepStrictEqual
  与 producer 输出一致（含 actors 键的在场/缺席语义）。
- **unknown 三不伪装**：`p0p1FixRate:null` → 面板 "unknown"（非 0%）；
  sqlReviews 无 `actors` → 不渲染名单（非空串）；覆盖率无
  `metrics.coverage.branches` 记录 → attention WARN `coverage-unknown`（非 0%）。
- **attention 探针**（US-004，WARN 级、镜像 delivery_checklist 的
  `_check_findings_closure` / `_check_coverage_threshold`，只呈现不判定）：
  `findings.openP0P1 > 0` → `findings-open-p0p1`；test-like 门禁已跑且无任何
  coverage.branches 记录 → `coverage-unknown`（非 test-like / 零门禁事件豁免，
  同 Python 侧口径）。探针输入 = computeStatus 喂的同一 loadTestData 结果，
  不二次读盘，synthesizeAttention 保持纯函数。
- **SQL 双证据语义**：`byMode.ai ≥1 && byMode.human ≥1` 为齐备；缺 human →
  面板提示态——门禁判定归 gate_sql_review.py，读侧只呈现。
- **时间线**：sql-review 事件进 buildActivity（summary 优先，`SQL 审核
  ${mode} · ${actor}` 兜底）；`actor` 是 human-gate/sql-review 通用归责字段，
  hoist 追加对既有 kind 纯增量。

### 4. Validation & Error Matrix

| 输入 | 行为 |
|---|---|
| report.json 缺失 / 畸形 JSON / 无对应键 | testData 无 findings/sqlReviews 键，不抛错 |
| findings 投影空对象 | 同上（非空对象才挂） |
| `p0p1FixRate: null` | 徽标 "unknown"，探针不涉足 |
| `openP0P1: 0` / findings 缺失 | 无 findings-open-p0p1 项 |
| lifecycle 事件顶层无 actor | payload 无 actor 键 |
| 面板数据缺键 | FindingsCard/SqlReviewLine/摘要行整体不渲染（no empty shells） |

### 5. Tests Required

- 08-31 任务 UT-001…012 / IT-001…003（test/unit/status-test-data.test.mjs、
  status-source.test.mjs、panel-findings-format.test.mjs、
  test/api/status-test-data.test.mjs 的 08-31 前缀段落）。

## Known Issues（有意不修，2026-08-27 审计沉淀）

- **task.json.commit 语义 = 归档时刻 HEAD**（after_archive 钩子），多提交
  任务里可能记到 artifacts/chore 提交而非主 feat 提交（flowglass-borrow：
  8f0e3a3 vs cb8ca86）。接受：归档时刻 HEAD 是唯一无歧义定义；两笔均为
  本任务提交；display 只取前 7 位。引入「归档时指定」复杂度不配收益。
- **anchor 类 lifecycle 事件（prd-confirm / triage-consent /
  commit-confirm）依赖 agent 自觉 append**（上游协议声明的信任模型），
  实际记录率低。时间线不显示未记录事件（by design）；delivery_checklist
  以 WARN 级提示（不阻塞）覆盖度。

## Scenario: 1.5 readiness 锚点与「不撒谎」校准（2026-08-27 审计沉淀）

> 三起锚点语义失真同批修复（08-27-readiness-anchors）：1.3 假完成
> （create 即播种 `_example`，文件存在 ≠ 已 curate）、2.1a 假未完成
> （not_applicable 任务无 before.json 且无 OR 兜底）、1.5 纸面清单无事件。
> 红灯阶段还暴露 stepAnchorHit 的 vacuous-true 潜伏缺陷（无识别维度
> 的 evidence 对象返回 true）。

- **gateId 必须精确匹配**：gatePhase 匹配任意同 phase 事件，用于 1.5 会
  被 plan 相任意事件误点亮；`{gatePhase:"plan", gateId:"readiness",
  gateStatus:"pass"}` 三重收窄。latest-wins：取该 gateId 最后一条事件判
  状态（与 evaluateChain 口径一致），旧 pass 不洗白新 fail。
- **readiness 事件的生产者在 marketplace workflow 层**：
  `readiness_check.py` 重算 1.5 九项 → append `phase=plan,
  gate=readiness`（soft，DEFAULT_HARD_BY_GATE=False——硬挡归
  evidence_activate 的 prd_confirmed 前置，事件只是证据投影）；
  `evidence_activate.py` 激活成功后自动接线（best-effort，不回滚）。
  未升级该 workflow 的项目 1.5 读 pending——「宁可吵」披露，同 3.5 先例。
- **jsonlRealEntries 过滤式与 delivery_checklist 逐字对齐**
  （`'"_example"' not in line`）：两侧口径漂移会造成面板与交付清单
  对同一任务说法不一。
- **map 行语义变更的涟漪是设计内披露**：1.3 修复后未 curate 的存量任务
  从 ✓ 退回 ○（修正撒谎，非回归）；1.2 锚 research/ 后 optional 保留 ⊘
  渲染。模板 `assets/phase-map.default.json` 与内置必须同步改——
  UT-084 守卫会拦截漏改。
- 测试锚点：UT-086（gateId 三重语义）/ UT-087（探针三态）/ UT-088
  （1.5 端到端）/ UT-089（map 四行）/ UT-090（字段集冻结）。
