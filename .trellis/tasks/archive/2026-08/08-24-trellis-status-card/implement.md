# Implement: Trellis status pill + floating card

## 前置

- [ ] 0.1 读 [research/dsh-client-plugin-api.md](research/dsh-client-plugin-api.md) 与本文件。
- [ ] 0.2 从 `$N/dsh-client-runtime/lib/types/client/` 确认 session kit 取当前
      workspace cwd 的确切 hook 名；从 `$N/dsh-client-ui-trajectory/lib/client.js`
      抽取 `conversation.view` 条目的真实注册形状（id/label/order/激活契约）；
      顺带确认头部组件能否触达视图环激活状态（决定胶囊点击行为）。

## 宿主半侧

- [ ] 1.1 `lib/status-source.js`（新文件，纯函数）：`parseGateResultJsonl(raw)`
      （容忍坏行、schema 字段过滤）、`summarizeGates(events)`、
      `readRollbacks(taskJson)`、`summarizeBaseline(diffJson)`。
- [ ] 1.2 `lib/index.js`：把 `resolveActiveTaskSync` 扩展为统一解析函数
      `resolveActiveTask(cwd, sessionId)`（精确 session 文件 → 恰好一个文件 →
      legacy → null，返回 source 层级）；面包屑 section 与状态端点共用；
      agent/created 时同时捕获 `header.cwd` 与 `header.id`。
- [ ] 1.3 路由注册：软探测 `webServer` 服务后
      `register({kind:'prefix', path:'/trellis-card', handler})`；
      `/api/status` 分发 + 参数校验（cwd+sessionId）+ JSON 输出。Config 增加
      `statusCard` 开关。
- [ ] 1.4 会话绑定写侧（定稿）：trellis-start / trellis-continue 技能与
      `/trellis-status` 输出加指引行——以 `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID"`
      前缀调 task.py；插件命令 execFileAsync env 直接带该变量。
      ~~shellEnv 注入~~已否决（键类型锁死 DSH_*，见 research §8）。
- [ ] 1.5 单测 `test/status-source.test.mjs` + `test/status-route.test.mjs`
      （node:test + 内存 mock req/res）：坏行容忍、400 语义、非 Trellis 目录、
      解析链四层优先级与多指针 refuse-to-guess。
- [ ] 1.6 验证链引擎：gates.json schema + 默认模板（assets/）；分级推导；
      `git diff --name-only base…HEAD` whenPaths 匹配；状态映射（gate-command/
      review/external）；required 缺失→收件箱 critical 联动；单测覆盖
      （AC9 全分支）。
- [ ] 1.7 阶段缺失检测：阶段×必备产物表（按分级缩放，见 design.md）→
      phase.missing[]；节点输出映射（gate-command/review/external →
      chain[].output 摘要）；单测覆盖缺失判定与输出映射。

## 浏览器半侧

- [ ] 2.1 `package.json`：devDependencies 加 esbuild；scripts 加 `build:client`；
      exports 加 `"./client"`；顶层加 `"dsh": {"client": {...}}`。
- [ ] 2.2 `scripts/build-client.mjs`：esbuild 打包 + loader wrapper banner/footer；
      externals: react, react/jsx-runtime, @deepseek-ai/dsh-client-runtime/client。
- [ ] 2.3 `src-client/store.js`：模块级单一 poller + pub/sub（cwd+sessionId 请求
      /trellis-card/api/status，5s，页面不可见暂停）。
- [ ] 2.4 `src-client/pill.jsx`：header.actions 迷你胶囊（圆点/任务短 id；点击
      切视图视步骤 0.2 结论）。
- [ ] 2.5 `src-client/panel.jsx`：conversation.view 完整面板——头部（任务 id/
      阶段/绑定来源）、门禁列表 ≤20 条 + 小计、baseline 四计数卡、熔断警示条、
      无任务态引导。
- [ ] 2.6 `src-client/index.js`：apply/inject 导出 + slots 注册（见 design.md）。
- [ ] 2.7 构建并自检产物格式（头行 `window.__ModuleLoader__.load({`）。

## 集成验证

> 前提说明：本仓库 `.trellis/` 是 stock 脚手架（无 ai-native-harness-dev 运行时），
> 不会产出 gate-result.jsonl / baseline / meta.rollbacks。完整证据链验证需在
> **装有定制 workflow 的临时项目**中进行（用 marketplace 一键安装器初始化
> `/tmp/trellis-card-dogfood/`，`--source` 指向本地 marketplace 路径）。

- [ ] 3.1 `dsh --profile web --dump-config` 确认 dsh-trellis 行在列。
- [ ] 3.2 重启 profile web → 刷新页面 → 控制台无错；胶囊出现在会话头部；视图环
      出现「trellis workflow」第三标签，激活后面板各区块正确渲染、来回切换正常。
      （本仓库 = 验证空态与绑定链路。）
- [ ] 3.3 AC6 curl 三连：正常 cwd / 非法 cwd(400) / 非 Trellis 目录。
- [ ] 3.4 手工 append 一条 fail gate 事件到当前任务 gate-result.jsonl → ≤5s 圆点
      变红且面板列表出现该事件 → 删除该行恢复。（用临时 task 目录做，避免污染
      真实任务。）
- [ ] 3.5 绑定链路：bash 里 `TRELLIS_CONTEXT_ID=$DSH_SESSION_ID python3
      .trellis/scripts/task.py start <taskA>` → sessions/<id>.json 出现且胶囊
      指向 taskA；再造第二个指针文件验证精确匹配优先于 single-file 兜底。
      （临时目录做，完成后清理。）
- [ ] 3.6 回归：`/trellis-status` 命令、面包屑注入文本不变。
- [ ] 3.7 （可选，若 dev:web watcher 在跑）改一行 pill 文案 → 观察无刷新热重载。

## 收尾

- [ ] 4.1 README「特性」表与配置节更新（statusCard 键、浏览器半侧说明）。
- [ ] 4.2 trellis-check 全量校验（lint/typecheck 不适用则记录理由；node --test 必跑）。

## 风险与回退点

| 风险 | 缓解 | 回退 |
| --- | --- | --- |
| loader wrapper 形状不符导致 bundle 不被加载 | 对照官方 bundle 逐字段核对；启动图验证 | 移除 exports["./client"] 即回到纯宿主插件 |
| conversation.view 条目契约与预期不符 | 实现前抽 ui-trajectory 真实注册样例（步骤 0.2） | 降级回 shell.overlay 卡片方案（契约已验证） |
| session kit hook 名不对 | 步骤 0.2 查 d.ts | 以 workspace 服务 API 兜底或轮询不带 cwd 的聚合端点 |
| esbuild JSX 自动运行时与外壳 React 版本差异 | external 化 react，不用内置 runtime 特性 | 改 `jsx=transform` 经典运行时 |

## start 前检查

- [x] prd.md 收敛（无未决 Open Questions）
- [x] design.md / implement.md 就绪
- [ ] 用户明确批准最终规划摘要后才执行 `task.py start`
