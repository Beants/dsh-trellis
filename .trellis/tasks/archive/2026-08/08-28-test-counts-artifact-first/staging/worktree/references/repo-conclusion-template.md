# Repo Conclusion 模板（仓库结论五字段）

> 设计来源：AutoWonder `repo_conclusion` 表列
> （`purpose, key_business, upstreams, downstreams, summary_md`）——
> 原始证据见 `.trellis/tasks/08-27-autowonder-borrow/research/autowonder-notes.md` §6。
> 用途：spec-bootstrap 或新库理解结束时，把仓库认知按统一结构沉淀为 markdown，
> 使跨项目仓库认知可比较、可检索。本模板无 DB、无脚本约束。

## 字段定义

每个任务产出的仓库结论文件包含五个字段，每字段一句话说明 + 填写标准：

### purpose

- **写什么**：这个仓库存在的理由——它给谁解决什么核心问题（1–2 句）。
- **不写什么**：不写目录结构、构建命令、版本历史等"怎么跑"的细节。

### key_business

- **写什么**：仓库里真正的业务域/核心模块清单及其职责边界。
- **不写什么**：不罗列全部文件或每个函数；不写与核心问题无关的工具脚本。

### upstreams

- **写什么**：本仓库依赖的上游——数据源、服务、库、协议契约及关键假设。
- **不写什么**：不写完整依赖树；不写纯传递性依赖（import 了但没契约耦合的）。

### downstreams

- **写什么**：谁消费本仓库的产出——端点/UI/产物/下游服务的消费方式。
- **不写什么**：不写所有潜在消费者；只写有明确契约接口的消费方。

### summary

- **写什么**：一段综合判断——架构风格、约束、坑与新接手者最先要知道的事。
- **不写什么**:不复述上面四字段的清单；不包含凭证、内网地址或个人隐私。

## 填写示例

主题 = 本仓库（dsh-trellis），脱敏：

```markdown
## purpose
dsh-trellis 是一个开发工作流插件：把 Trellis 方法论（任务生命周期、spec 系统、
多代理派发协议）注入 DeepSeek Harness，使 AI 开发会话在结构化的门禁与证据链内工作。

## key_business
- `.trellis/workflow.md` + scripts/：任务生命周期 Phase 1–3 的可执行编排
  （planning → implement → check → finish）。
- lib/ + src-client/ + test/：DSH 插件运行时——`/api/status` 状态卡
  payload 合成（live attention、gate/evidence 聚合）、web 面板渲染。
- `.trellis/spec/`：团队共享工程规范（package 分层 + guides），AI 写码前注入。
- assets/skills/:上游 prepare-assets 再生成的 skill 渲染产物（本地不可手改）。

## upstreams
- DeepSeek Harness 运行时（session-log 格式、subagent 工具语义、web GUI boot 协议）。
- Trellis CLI 目录约定（`.trellis/{tasks,workflows,scripts}` 与 task.json schema）。
- 既有 gate-result / lifecycle-events / evidence-plan JSONL schema（append-only 事实源）。

## downstreams
- DSH Web GUI 状态卡面板：消费 `/api/status` JSON payload 的 attention/live/report 字段。
- 各平台 AI 主会话（Claude Code/codex/…）：读 workflow.md 与 spec 注入执行。
- marketplace 下游用户项目：经 trellis init/update 安装 workflow 模板。

## summary
本质是双面产物：一半是方法论文档（workflow.md / spec），一半是读这些文档的
JS 插件硬编码实现——两边靠固定字符串与约定路径耦合，改名字要同时改 spec 与
lib/ 才不断链。最大约束:状态卡是只读投影，绝不新增写路径;jsonl 事件 schema
append-only。已知坑：assets/ 本地改动会被再生成覆盖；Phase 标题是 phase-map
漂移检查的锚，勿随意重命名 `## Phase` heading。
```
