# Implement — Flowglass 借鉴五项

> 顺序即依赖序：宿主半（步骤 1–5）先行且可独立验证，客户端半（步骤 6–10）依赖 payload 字段冻结，收尾（步骤 11–12）。
> 每步完成即跑该步的验证命令；全绿才进下一步。

## A. 宿主半

- [ ] **1. 新建 `lib/session-log.js`**：`parseSessionEvents` / `summarizeChild` / `createLiveProvider(rootCtx)`（三级降级 + count 缓存 + LRU16 + 窗口截断 2000/200 + 4KB 序列化 cap，全按 design.md §2–3）。纯函数不 import 任何宿主模块；provider 只依赖传入的 `getService(name)` 闭包。
  验证：`node --test test/unit/session-log.test.mjs`（步骤 2 一起跑）
- [ ] **2. 新建 `test/unit/session-log.test.mjs`**：伪造事件流断言——callId 配对（含 error/isError）、流式卡 turn:step 合并与 chunk 后置合并、step/end+turn/end 兜底中断、finish error 保留 failCode、llm/retry 链 + retry-started 回填、childId 正则、trellis kind 判定（prompt 含/不含 "trellis"）、空注入噪声过滤、count 缓存命中不重解析（provider 用 stub getService 计数调用）、三服务全缺 → available=false + degraded。
  验证：`node --test test/unit/session-log.test.mjs`
- [ ] **3. 改 `lib/status-source.js` stalled 精化**：`computeStatus` 链新增可选 `agentStatus`（默认 undefined），`:1290` 判定加 `&& agentStatus !== "running"`，抑制时产出 info 级 `kind:"agent-running"` 条目。扩 `test/unit/status-source.test.mjs`：running×unresolvedFailure×超时不 stalled 但有 agent-running 条目；idle/null 维持 stalled；agents 缺失（undefined）维持旧行为。
  验证：`node --test test/unit/status-source.test.mjs`
- [ ] **4. 改 `lib/status-route.js`**：`createStatusRouteHandler` 选项新增 `liveProvider`（可缺省）；handler 内 sessionId 非空且配置开 → `liveProvider.read(sessionId)` → merge `payload.live`、追加 `llm-retry`/`generation-interrupted` 条目（去重键 kind+turn:step，计入 ⚠N；agent-running 不计入）、agentStatus 传给 computeStatus。异常全隔离：live 抛错 → `live.available=false` + `parseError`，其余字段照旧。扩 `test/api/status-route.test.mjs`：stub provider 各形态 + provider 抛错 + liveExecution=false 时 payload 无 live 键 + 4KB 截断路径。
  验证：`node --test test/api/status-route.test.mjs`
- [ ] **5. 改 `lib/index.js` + `lib/settings.js`**：Config 增 `liveExecution`（default true，settings-tab 增开关）；`:517` ctx.inject 回调里构造 `getService=(n)=>{try{return rootCtx.get(n)}catch{return null}}` → `createLiveProvider` 传入 handler。
  验证：`node --test test/unit/settings-config.test.mjs && npm test`

## B. 客户端半（宿主半字段已冻结后动手）

- [ ] **6. 构建链接入 primitives**：`scripts/build-client.mjs` external 增 `"@deepseek-ai/dsh-client-ui-primitives"`；`package.json` peerDependencies 增该包（不进 dependencies）；新建 `src-client/md-renderer.js`（guarded require，缓存 null 降级）。
  验证：`node scripts/build-client.mjs && node -e "global.window={__ModuleLoader__:{load(m){try{m.factory(()=>{throw new Error('x')})}catch(e){throw e}}}}; import('./lib/client.js')" && git diff --stat lib/client.js`（throwing require 下 factory 不抛 = 降级路径成立）
- [ ] **7. 新建 `src-client/detail-rail.jsx`**：rail 容器（abs 定位/拖宽 clamp 280–720/localStorage 记忆/✕ 关闭/复制按钮双降级/首次滑入不重播）、三种内容槽（verify/subagent/artifact）+ `{type:"draft"}` 第四槽（草稿全文展示降级用）。纯辅助函数（clampWidth、copyText 降级序）抽到同文件导出。
  验证：`node --test test/unit/rail-helpers.test.mjs`（clampWidth 边界 + copyText 降级序 stub clipboard）
- [ ] **8. 新建 `src-client/live-strip.jsx` + panel 接线（live）**：LiveStrip 组件（agent 徽章/条目/计时走针/degraded 小字/trellis 徽章）；`panel.jsx` 在进度轨道下方挂载；store 透传 `payload.live`。
  验证：`node scripts/build-client.mjs`（构建通过 = 语法/引用完整）
- [ ] **9. 改 `panel.jsx`（rail 接线 + chip 行为切换）**：验证链 chip 点击从内联展开改为开 rail（删内联展开路径）；live 条目/产物徽章「预览」入口 → rail artifact 槽（fetch `/trellis-card/api/artifact?cwd=&task=&name=`，MarkdownText 渲染 + 原文切换 + 复制保留原文）。
  验证：`node scripts/build-client.mjs && npm test`
- [ ] **10. 新建 `src-client/draft.js` + 「续作草稿」按钮**：buildResumeDraft 两形态；任务头部按钮 → lazy `getSessions()` → setDraft，两级降级（剪贴板 → rail draft 槽）；`src-client/index.js` 构造 `getSessions` 传入面板 props。
  验证：`node --test test/unit/draft.test.mjs && node scripts/build-client.mjs && npm test`

## C. 收尾

- [ ] **11. 全量回归 + 手工 GUI 清单**：`npm test`；重启 `dsh web` 后按 test-plan-integration.md Manual 清单逐项过（live 条/rail 拖宽与记忆/复制/Markdown 预览/降级按钮/stall 精化可见性）。
  验证：`npm test` 全绿 + Manual 清单勾完
- [ ] **12. spec 沉淀**：`.trellis/spec/dsh-plugin/client-bundle-contract.md` 增 primitives external+peer 条目；`status-data-contract.md` 增 live 段契约与 agentStatus 语义。
  验证：`grep -l "dsh-client-ui-primitives" .trellis/spec/dsh-plugin/*.md`

## 风险文件与回滚点

| 文件 | 风险 | 回滚 |
|---|---|---|
| `lib/status-source.js` | stalled 语义变更影响既有面板判定 | 步骤 3 独立 commit；agentStatus 缺省 undefined 时行为字节级等同旧逻辑（测试断言） |
| `lib/status-route.js` | payload 结构变更破坏既有面板 | live 为纯新增键；旧字段零改动（api 测试断言既有键不变） |
| `lib/client.js`（构建产物） | bundle 崩溃导致整个标签页消失 | 步骤 6 的 throwing-require 冒烟是硬门禁；产物进 VCS 可直接 revert |
| `package.json` | peerDeps 声明漂移（契约三处同步） | 步骤 6 一并改齐 + 契约文档同步（步骤 12） |

## start 前检查

- [ ] implement.jsonl / check.jsonl 已按 spec/research manifest 整理（见任务目录）
- [ ] design.md §1 外部边界表无未命名项
- [ ] 测试方案两文件已 review
