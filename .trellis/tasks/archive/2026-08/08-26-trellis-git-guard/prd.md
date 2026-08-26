# Git guardrails in /trellis-status output

## Goal

把「收尾前 git 护栏」带进 `/trellis-status`：命令输出常驻一段 git 状态护栏
（工作区干净度 + 最近提交），模型在归档/收尾前一眼对账，堵住「声称完成但改动
未提交」的虚报路径。灵感来自同类项目 1264459640/dsh-trellis 的
`lib/git.js`（checkGitCleanliness），落点按本项目架构重新设计。

## Background（已查证事实）

- finish-work 技能（上游渲染产物）已有 Step 2 脏检查 bail-out，但只过滤
  `.trellis/workspace/` 与 `.trellis/tasks/`，且仅在收尾时触发。
- `assets/skills/` 是 `trellis init --dsh` 的渲染产物，`scripts/prepare-assets.mjs`
  无 override/patch 机制——直改技能文件会在资产再生成时被上游覆盖。
  **护栏必须落在插件自有代码**（`lib/`）。
- 同类项目的护栏含两半：git 干净度检查 + 任务工具参数 `modifiedFiles` ×
  `git log --name-only` 交叉验证。后者依赖「任务工具持有声明参数」——
  本插件的任务状态由模型跑 Python `task.py` 维护，**没有声明文件的数据源**，
  交叉验证不适用（见 Non-goals）。
- `handleStatus`（`lib/index.js`）当前输出 = `get_context.py` 结果 + `BINDING_HINT`
  尾注；命令输出模式已有先例（BINDING_HINT），护栏段沿用同模式。

## Requirements

### R1 护栏段内容与触发

- `handleStatus` 成功路径输出尾部追加 `GIT_GUARD` 段：
  - 脏文件清单：`git status --porcelain` 解析（处理重命名 `R old -> new`、
    引号包裹路径、`core.quotepath=false`）；
  - 最近提交：`git log --oneline -n 5`（供模型对账任务工作 commit 是否存在）。
- 脏文件白名单过滤（防御性——正常 `/trellis-init` 已让项目 gitignore 这些）：
  `.trellis/.runtime/`、`__pycache__/`、`.pyc` 结尾。
- 无脏文件 → `✓ 工作区干净`；有脏文件 → `⚠ N 个未提交变更` + 列表 +
  指引一句（先走 workflow Phase 3.4 commit 再 finish-work）。

### R2 降级矩阵（护栏永不阻塞主输出）

| 条件 | 护栏段显示 | 主输出 |
|---|---|---|
| 非 git 仓库 / git ENOENT / exit 128 | `（非 git 仓库，git 护栏跳过）` | 正常 |
| 命令超时（默认 2000ms） | `（git 护栏超时，已跳过）` | 正常 |
| 输出解析异常 | 同超时降级 | 正常 |

护栏段的存在不得改变 `handleStatus` 的 success/error 语义。

### R3 实现结构

- 新模块 `lib/git-guard.js`：
  - 纯函数：`parsePorcelain(stdout)`、`filterGuardIgnored(entries)`（可单测）；
  - `collectGitGuard(cwd, timeoutMs = 2000)` →
    `{ kind: "ok", dirty: [{code,path}], recent: [..5] } | { kind: "skip", reason }`。
- `handleStatus` 用 `Promise.all` 并行跑 `get_context.py` 与护栏采集，
  不给命令增加串行时延（护栏超时上限独立于脚本的 60s）。

## Non-goals

- 不改上游 finish-work 技能模板（上游化属 Trellis 仓库的后续 PR；本仓库
  直改会被 prepare-assets 再生成覆盖）。
- 不做 `modifiedFiles` 声明 × git 历史交叉验证：本插件无声明数据源
  （对方架构里声明是 JS 工具参数）；dirty check + 最近提交展示已覆盖
  「虚报未提交」的威胁模型。

## Acceptance Criteria

- [ ] UT：porcelain 解析（普通/重命名/引号/CRLF）、白名单过滤、
      降级路径（非 git / 超时 / 异常）——纯函数与 collectGitGuard 的 stub 注入式测试。
- [ ] 现有 unit + api 套件全绿（回归）；`/trellis-status` 输出含护栏段
      （api 层用受控临时 git 仓库或 stub 断言）。
