# Archive monthly fold view in task selector

## Goal

状态卡任务选择器补上「历史回顾」维度：归档任务（`.trellis/tasks/archive/
<yyyy-mm>/`）按月分组、折叠展示在选择器尾部；选中即查看该任务的冻结终态
（completed 状态、门禁/基线证据）。含宿主侧归档清单下发与手动选择解析的
归档可达性。

## Background（已查证事实）

- `listActiveTasks`（lib/status-source.js:233）只扫 `.trellis/tasks/` 且
  明确跳过 `archive/`；payload 的 `tasks` 字段随每个成功响应（含 no-task
  分支）下发供选择器冷启动。
- `resolveActiveTask` 手动 taskId 路径（:285）两阶段：basename 直读 →
  未归档目录按 meta.id 扫描；**归档目录不可达**——选择器若列出归档任务，
  选中后会静默回落到会话指针链（显示错任务）。
- 本仓库归档布局（task.py archive 实测）：`.trellis/tasks/archive/2026-08/
  08-24-trellis-status-card/`，task.json status=completed。
- 选择器（src-client/panel.jsx TaskPicker）为原生 `<select>`，options 来自
  `tasks` prop；原生 optgroup 可直接用于月分组，零新依赖。
- id 命名空间契约（status-data-contract.md）：`meta.id || basename`，
  选择器 value 与解析必须同一空间。

## Requirements

### R1 宿主侧归档清单

- 新函数 `listArchivedTasks(cwd)`（lib/status-source.js）：
  - 扫 `.trellis/tasks/archive/<yyyy-mm>/<task>/task.json`；
  - 返回 `[{month:"yyyy-mm", tasks:[{id,status}], truncatedCount?:number}]`，
    月份倒序（新→旧）、月内 id 倒序（新→旧）；
  - id 沿用 `meta.id || basename`（与 listActiveTasks 同一空间）；
  - 容错：无 archive 目录 → `[]`；非 `yyyy-mm` 形状的目录/坏 task.json
    静默跳过（与 listActiveTasks 同标准：至少有 status 或 id）；
  - 上限（防长轮询膨胀）：最近 12 个月、每月 ≤50 条，超出记
    `truncatedCount`（诚实披露，不静默截断）。

### R2 payload 下发

- `/api/status` 成功响应新增 `archive` 字段（结构同 R1），**任务分支与
  no-task 分支都带**（与 `tasks` 同理：选择器冷启动需要）。

### R3 手动选择解析可达归档

- `resolveActiveTask` 手动 taskId 增加第三阶段：归档月目录按 meta.id 或
  basename 匹配（安全 basename 约束不变）；
- 优先级：未归档匹配 > 归档匹配（同名 id 时现役任务优先）；
- 归档任务被选中时 `source:"manual"`，只读查看语义（状态卡本就只读，
  无写入路径）。

### R4 选择器 UI

- TaskPicker 在未归档 options 之后按月追加 `<optgroup label="归档 · yyyy-mm">`；
  归档 option 标签带 status 角标（如 `✓`，completed）；
- 当前选中归档任务时 select 正常回显（value 在 options 中存在即成立）；
- 切换语义与现役任务一致（sessionStorage 持久化 + 手动刷新按钮共用）。

## Non-goals

- 不做归档任务的「恢复/重新打开」写操作。
- 不做归档搜索/分页 UI（上限披露足够；需要时再迭代）。
- 不动 task.py 归档布局（上游契约）。

## Acceptance Criteria

- [ ] UT：listArchivedTasks 分组/排序/容错（无目录、坏 json、非月目录、
      超限 truncatedCount）。
- [ ] UT/IT：payload 含 archive（任务与 no-task 两分支）；手动 taskId 命中
      归档任务（meta.id 与 basename 两形态）；未归档优先于归档同名。
- [ ] 全量 unit + api 套件全绿；bundle 重建（若客户端变更）。
