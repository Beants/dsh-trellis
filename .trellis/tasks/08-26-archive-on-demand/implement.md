# Implement — 任务选择器归档按需加载

前置：`prd.md` + `design.md` + 两份测试方案已评审；status = in_progress 后开工。
DSH 平台 inline 模式：Phase 2.1 前加载 `trellis-before-dev`（读 dsh-plugin spec 索引），
主 session 直接实现。

## 有序 checklist

1. [ ] **host 纯函数**（`lib/status-source.js`）
   - 新增 `countArchiveTotal(cwd)`；重构 `listArchivedTasks(cwd, {limit=10, offset=0})`
     → `{total, groups}`（design §3.1：惰性停扫、dirname 排序键、容错不变）；
     删除 `ARCHIVE_MAX_MONTHS`/`ARCHIVE_MAX_PER_MONTH`/`truncatedCount`。
   - 验证：`node --test test/unit/archive-list.test.mjs`（步骤 3 重写后全绿）。
2. [ ] **host 路由**（`lib/status-route.js`）
   - `parseArchiveQuery`（design §3.2 钳制表）；handler subPath `"/api/archive"`；
     `computeStatus` 两分支 `archive` → `archiveTotal`。
   - 验证：`node --test test/api/archive-view.test.mjs`（步骤 4 重写后全绿）。
3. [ ] **单测重写**（`test/unit/archive-list.test.mjs`）
   - 保留 resolveActiveTask 归档解析/优先级/未知回落用例（被测对象未变）；
     listArchivedTasks 用例替换为 UT-001…007（见 test-plan-unit.md）。
   - 验证：`npm test` 全绿。
4. [ ] **API 测试重写**（`test/api/archive-view.test.mjs` → IT-001…006）。
   - 验证：`npm test` 全绿。
5. [ ] **client**（`src-client/store.js` + `src-client/panel.jsx`）
   - `fetchArchivePage` 助手；TaskPicker 状态机 + sentinel + 冷启动「· 归档」占位；
     两个调用点（主渲染 + 降级渲染）改传 `archiveTotal`/`taskSource`。
   - 自查：AC14 grep 为空（`grep -nE '#[0-9a-fA-F]{3,8}|rgba?\(' src-client/panel.jsx src-client/pill.jsx`）。
6. [ ] **bundle**：`npm run build:client`；验证 bundle mtime 新于全部 src-client 源文件、
   wrapper 头完好（`ls -la lib/client.js` + `head -5 lib/client.js`）。
7. [ ] **spec + README**：重写 `status-data-contract.md` 场景「归档任务按月折叠」
   → 按需契约；README status-card 段落同步。
8. [ ] **全量验证**：`npm test`（宿主全量）+ GUI 人工首验（test-plan-integration
   IT-007 清单，经 DSH Web GUI trellis workflow tab 实测下拉状态机）。
9. [ ] Phase 3.4 commit（单 commit，含全部产物与任务目录）。

## 风险文件 / 回滚点

- 高风险：`lib/status-source.js`（排序键回归 = 旧事故形态，UT-005 守卫）、
  `lib/status-route.js`（两分支 payload 形状，IT-003 守卫键不存在）。
- 回滚：单 commit revert；无持久化迁移。

## 验证命令汇总

```bash
npm test                                   # 全量宿主测试
node --test test/unit/archive-list.test.mjs
node --test test/api/archive-view.test.mjs
grep -nE '#[0-9a-fA-F]{3,8}|rgba?\(' src-client/panel.jsx src-client/pill.jsx   # 必须为空
npm run build:client
```
