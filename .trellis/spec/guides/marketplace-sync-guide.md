# Marketplace ↔ 本项目同步工作指南

> **何时读**：任何触及模板域的改动动工前；marketplace 仓库回填时；双仓 drift 审计时；
> 任务交付 checklist 出现 baseline 域阻塞项时。
>
> **范围声明**：本指南描述 dsh-trellis（消费方）与 ai-native-trellis/marketplace
> （registry 源）的双仓协作，只对 dsh-trellis 仓库有意义——**它是 guides/ 下唯一的
> local-only 文件，预期不出现在 marketplace specs 镜像中**（对账审计时见 §2 白名单）。

## 0. 一句话规则（2026-08-27，Xu 定）

**模板域改动 marketplace-first**：先改 marketplace 仓库
（`/Users/xu/Documents/Projects/ai-native-trellis/marketplace`），测试绿后同步回本项目
`.trellis/`。本项目 `.trellis/` 模板域是安装产物，不是源。直接改本地再"回流"只在做
半截时被发现（08-25 硬化即同步到一半的实证），双仓 drift 因此产生。

## 1. 域划分

改动动工前先判定归属，四类：

| 域 | 内容 | 是否同步 marketplace |
|---|---|---|
| **模板域** | `workflows/ai-native-harness-dev/{scripts,tests,references,workflow.md,README.md}`；`specs/ai-native-harness-dev/guides/*`；`agents/{review,verify}.md` | ✅ 必须双向一致 |
| **registry 专有** | `manifest.json`、根 `index.json`、`contracts/`、`bin/`、`docs/`、可选角色 `builder/teacher.md` | ❌ 只在 marketplace |
| **Trellis 内核/运行态** | `.trellis/agents/{check,implement}.md`、`.trellis/scripts/`、`config.yaml`、`.runtime/`、`workspace/`、`tasks/` | ❌ 只在本地 |
| **npm 插件域** | `lib/`、`src-client/`、`assets/`、根 `scripts/`、`test/`、`.trellis/spec/dsh-plugin/` | ❌ 随 npm 包分发 |

**新 script 进模板域必须同步登记 `manifest.json` assets**（安装器按白名单复制，漏登记 =
装出去的运行时缺文件）。

## 2. 反向对账（审计命令）

```bash
MP=/Users/xu/Documents/Projects/ai-native-trellis/marketplace
LT=.trellis
diff -rq $MP/workflows/ai-native-harness-dev $LT/workflows/ai-native-harness-dev | grep -v __pycache__
diff -rq $MP/specs/ai-native-harness-dev/guides $LT/spec/guides | grep -v __pycache__
```

**合法残留**（预期差异，出现其他即 drift 未清零）：

- marketplace 侧独有：`contracts/`、`manifest.json`、`workflow.md`（安装目标映射；本地对应物是 `.trellis/workflow.md`，用 `cmp` 验内容一致）
- 本地侧独有：`guides/marketplace-sync-guide.md`（本文件，local-only 声明）

## 3. 同步流程（七步）

1. **对账**（§2 命令）建立基线，逐差异判定方向（§4）。
2. **marketplace 侧实现**：新文件/修改落 registry 源；新 script 登记 manifest。
3. **marketplace 测试**：`cd $MP/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests`。预期 = 本地同构（当前水位 144 ran / 3 known，见 §5）。**同构本身就是验收信号**：已知失败三元组随硬化的 delivery_checklist 走，两边"同样的 3 个"= 对齐，不是新问题。
4. **同步回本地**：`cp` 模板域文件到 `.trellis/` 对应路径。
5. **本地回归**：`npm test`（当前水位 216/216）+ pyunit discover（同构 144/3）。
6. **marketplace 提交**（见 §6 提交卫生）。
7. **复跑 §2 对账**：只剩合法残留才收工。

## 4. 合并方向判定（drift 文件的裁决法）

共有的 drift 文件不是"谁新用谁"，逐文件拿 diff 证据判三类：

| 情形 | 判定动作 | 本 session 实例 |
|---|---|---|
| 一侧是另一侧的**功能超集**（新 API/新分支覆盖旧实现） | 超集侧覆盖 | gate_result.py：本地 `allowed_gates` 动态集 ⊃ marketplace 旧 `choices` 硬编码 |
| 双侧各有**互斥增量** | 择基线 + 移植对方增量 | test_evidence_runtime.py：本地为基，吸收 marketplace 7-gate 循环 |
| 一侧内容已被**结构性替代**（描述旧方案的段落） | 新方案侧覆盖，旧段落不保留 | protocol 文档：marketplace"封闭枚举"注记 → 本地"动态合法集"段；但 enum 表四行（默认词汇表事实）仍要补回 |

判定证据用行级 diff + 功能锚点（`def`/参数签名/注释日期），不要凭记忆断言哪边新。

## 5. 基线 diff 噪声裁定方法论

`baseline.py diff` 的 new_failures 是 **stderr 行级差集**，不是测试失败判定。已知噪声源：

- 点进度行（`....` 长度随测试总数变化：126→139→144）
- 临时目录路径（`/tmp/tmpXXXXXXXX` 每跑必变，new/resolved 成对镜像出现）
- **预期错误输出**：测 CLI 参数校验的用例自身打印 `error: ... must be >= 1`（这正是断言内容）

**硬判据**（三步，缺一不可）：

1. `unittest discover | grep "^FAIL:"` 的**失败标识符清单** before/after 逐一相同；
2. 退出码不变；
3. 新增测试数能解释点行长度差。

裁定后三件套落盘（不可只做不说）：

```text
diff.json     → blocking:false + adjudication 段（保留原始 raw 清单）
lifecycle     → human-gate anchor=other 记录裁定依据
gate-result   → gate=baseline pass 硬事件，new_failures=0，summary 引用裁定
```

## 6. marketplace 提交卫生

- `git add -A` 前看 `git status --short`：**IDE 本地配置不得入库**（`.qoder/` 已 gitignore；同类还有 `.idea/`、`.vscode/` 个人配置）。误入用 `git rm --cached <f>` + amend。
- 提交信息：`feat:`/`fix:` + 中文要点列表，多文件时列 bullet（实例：`0ddb250`）。
- 一次提交 = 一个语义单元（回填同步 ≠ 新功能，分开提交）。

## 7. 已知结构性缺口（2026-08-27 记录，待后续任务）

1. **planning 硬校验死区 → 已修复（2026-08-27 下午落地）**：
   `delivery_checklist` 曾要求 `before.captured_task_status === "planning"`，
   但 mid-task 到达的修复类任务（如"补齐"指令）快照必然摄于激活后。**现行规则**：
   当 `captured_task_status === "in_progress"` 且 diff 干净（`new_failures` 空 +
   `blocking:false`）且 lifecycle 留有人审 human-gate 事件时，该项从阻塞降为
   WARN 复核（三条全机检，缺任一仍阻塞）；回归测试见
   `test_delivery_downgrades_midtask_before_with_adjudication` 等三例。
   protocol 文档"快照溯源字段"段同步记录了该降级路径与双哈希写入方语义。
2. **快照溯源字段已自动化**（2026-08-27 起）：`workspace_sha256` /
   `captured_task_status` 由 baseline.py 自动写入。**旧 journal 里"手工回填
   before.json"的做法已作废**——读到旧记录时以本指南为准。

## 8. 验收清单（同步任务收工前逐项勾）

- [ ] §2 对账只剩合法残留
- [ ] marketplace 与本地 pyunit 同构（同 ran 数、同已知失败集）
- [ ] 新 script 已登记 manifest.json
- [ ] marketplace commit 无 IDE/本地配置污染
- [ ] 若本任务动过 baseline 域：本任务自己的快照字段自动出现（狗粮链路）
