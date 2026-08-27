# DSH 运行时 pitfalls 知识吸收 + README 搭配章节 Requirements Specification

## 1. Overview (概述)

把同类插件 `QianziTech/dsh-trellis-dashboard`（MIT）沉淀的 DSH 宿主运行时踩坑结论吸收为本仓库 `.trellis/spec/dsh-plugin/` 的可执行契约，并在 README 增加「搭配 dsh-trellis-dashboard 使用」章节说明共存关系。纯文档任务，不改任何运行时代码。

## 2. User Stories & Acceptance Criteria (用户故事与验收标准)

### US-001: 运行时 pitfalls 沉淀为 spec
**As a** dsh-trellis 插件开发者, **I want to** 把外部同类插件验证过的 DSH 运行时硬事实（会话身份字段、sandboxPolicy 写入、路径拼接、task id 双轨、markdown 渲染坑、无推送通道）固化进 spec 层, **So that** 后续遥测（08-27-usage-telemetry）与写入口（08-27-set-current-task-endpoint）任务不必重新踩坑

**Acceptance Criteria:**
- [ ] **When** `.trellis/spec/dsh-plugin/dsh-runtime-pitfalls.md` 被读取, **Then** 它包含全部 7 条运行时事实，每条标注：现象 / 规则 / 对本仓库的适用性（含与既有契约的交叉引用）/ 验证状态（外部验证 vs 本仓库已复验）
- [ ] **Given** 本仓库已有 `status-data-contract.md` 覆盖任务 id 命名空间, **When** 写 task id 双轨条目时, **Then** 文档显式交叉引用该契约而非重复陈述，并补充「会话指针引用目录名」这一指针特有事实
- [ ] **If** 某条坑在本仓库尚未复验（如 markdown 渲染的注释/勾选框行为）, **Then** 该条目标注「外部验证，本仓库待复验」并指向对应的待办任务，不得冒充本仓库已验证事实
- [ ] **When** 文档完成, **Then** `.trellis/spec/dsh-plugin/index.md` 的文件表新增该文件行（含「AI 何时读」列）

### US-002: README 搭配章节
**As a** dsh-trellis 用户, **I want to** 在 README 看到与 dsh-trellis-dashboard 共存的说明（功能互补、slot/路由不冲突、安装命令）, **So that** 我能决定是否两个都装

**Acceptance Criteria:**
- [ ] **When** README 被读取, **Then** 「与 Trellis 上游的配合」章节之前存在「搭配 dsh-trellis-dashboard（社区插件）」章节，含：功能分工一句话、共存不冲突的技术依据（slot id 与 HTTP 路由各自独立）、安装命令、本仓库后续吸收计划（遥测/写入口）的说明
- [ ] **If** 共存声明中存在未实机验证的断言, **Then** 该断言标注「源码级验证，未实机联跑」而非直接断言已验证

## 3. Non-Functional Requirements (非功能性需求)

- **Performance**: 不适用（纯文档，无运行时路径）
- **Reliability**: `npm test` 与 `npm run check` 保持全绿（文档变更不得破坏任何测试）
- **Security**: 文档不得包含本机私有信息
- **Observability**: 外部来源事实逐条标注验证状态与来源（MIT 仓库名），可追溯

## 4. Constraints & Boundaries (技术约束与边界)

- ❌ 不修改 `lib/`、`src-client/`、`test/` 下任何运行时代码
- ❌ 不把外部仓库结论冒充为本仓库已验证事实——验证状态必须显式分层
- ❌ 不成段复制外部仓库版权内容——只沉淀事实性结论并注明来源
- ✅ spec 文件放 `.trellis/spec/dsh-plugin/`，命名 `dsh-runtime-pitfalls.md`
- ✅ README 章节放「与 Trellis 上游的配合」之前，篇幅 ≤ 25 行

## 5. Data Model (数据模型摘要)

本次无新建表或表结构变更，不涉及任何持久化实体。

### 5.1 New Field Provenance (新增字段来源说明)

不适用——本任务不新增任何展示型字段。

### 5.2 Interface Field Assignment Logic (接口字段赋值逻辑)

不适用——本任务不新增或修改任何接口。

## 6. Open Questions (开放问题)

无——范围在前序会话已收敛（外部仓库 pitfalls 全文与源码已逐条核对）。
