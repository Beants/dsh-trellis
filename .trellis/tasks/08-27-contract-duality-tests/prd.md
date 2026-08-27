# C 测试方法论补齐：跨半契约对偶 + spec-consistency Requirements Specification

## 1. Overview (概述)

引入 dsh-trellis-dashboard（MIT）的「检测即规范」测试方法论残余两项：跨半契约对偶测试（浏览器半 bundle 的 fetch 面 ⊆ 宿主半注册路由面；宿主响应字段 ⊆/⊇ 前端消费面）与 spec-consistency 测试（spec 层 index 引用存在、无占位符残留）。只读测试任务，不改生产代码（发现违规时修测试或最小修复）。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 跨半契约对偶测试
**As a** 插件维护者, **I want to** 自动化检测「浏览器半 bundle 里出现的每个 fetch 路径都能被宿主半路由处理」与「前端消费的响应字段都在宿主载荷里」, **So that** 双半漂移在 CI 就被拦住而不是实机 404/undefined

**Acceptance Criteria:**
- [ ] **When** 测试扫描 `lib/client.js`（构建产物，非 src-client——对偶面必须以实发产物为准）中的 fetch/URL 字面量, **Then** 提取的每个 API 路径前缀（含查询参数形参化后）与 `lib/status-route.js` + `lib/index.js` 注册的路由/子路径集合对偶：bundle 面 ⊆ 宿主面，违例即测试失败并列出未覆盖路径
- [ ] **When** 测试比对「`src-client/` 里引用的响应字段（`data.*` 形态，静态可析部分）」与「`lib/status-route.js` 实际组装的载荷键」, **Then** 消费面 ⊆ 供给面；`{trellis:false}` 最小载荷分支显式豁免清单化（不是黑名单硬编码在断言里）
- [ ] **If** 动态拼接路径无法静态解析, **Then** 归入显式 ignore 清单并注明理由（可审计），不静默跳过
- [ ] **When** D4 的 set-current-task 落地后（本任务在其后执行）, **Then** POST 路由与 mutation.enabled 字段自动纳入对偶覆盖（测试对路由注册函数做断言而非硬编码清单）

### US-002: spec-consistency 测试
**As a** spec 维护者, **I want to** spec 层索引完整性与占位符检测自动化, **So that** 「index 登记了但文件不存在」「文件存在但没登记」「TBD/placeholder 残留」三类腐化被测试拦截

**Acceptance Criteria:**
- [ ] **When** 扫描 `.trellis/spec/**/index.md` 的 markdown 链接, **Then** 每个相对链接目标文件存在；且同目录层（含 guides）的 `.md` 文件（除 index 自身）都被某 index 引用——双向完整
- [ ] **When** 扫描 `.trellis/spec/**/*.md` 内容, **Then** `TBD`、`To be filled`、`<...>` 占位符出现即失败（豁免：代码围栏内的示例——按 ``` 状态机跳过）
- [ ] **If** 个别文件确需豁免, **Then** 豁免清单在测试文件头部常量声明并附理由注释

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 两套测试各 < 3s（纯静态扫描 + 正则，无网络无 IO 重计算）
- **Reliability**: 测试自身零 flake（无时间/随机依赖）；对 bundle 的正则容错 esbuild 转义形态（如 ASCII 转义的中文串）
- **Security**: 不适用（只读扫描）
- **Observability**: 失败输出逐条列出违规项（文件+行内容），非笼统 fail

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 不改 `lib/`、`src-client/` 生产代码（若对偶测试暴露真实缺口→修宿主/前端代码属于源任务范畴，本任务只报告并开 issue 级 TODO，或经主会话批准做最小修复）
- ❌ 不硬编码路由/字段清单（从注册函数与组装代码动态提取，否则测试会漂移成第二真相源）
- ✅ 新测试 `test/api/contract-duality.test.mjs` + `test/unit/spec-consistency.test.mjs`
- ✅ 方法论来源署名：测试文件头 `// Detection-as-spec approach borrowed from QianziTech/dsh-trellis-dashboard (MIT) — contract/coupling test ideas`
- ✅ 排在 D4 之后执行（覆盖其新增面）

## 5. Data Model (数据模型摘要)

本次无新建表或表结构变更，不涉及持久化实体。

### 5.1 New Field Provenance (新增字段来源说明)

不适用——纯测试任务，无展示字段。

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

不适用——不新增或修改接口。

## 6. Open Questions (开放问题)

无——`{trellis:false}` 豁免与动态拼接 ignore 清单的形态已在 US-001 AC3/AC2 钉死。
