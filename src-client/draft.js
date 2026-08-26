/**
 * Resume-draft text builder (US-006, 08-26-flowglass-borrow) — pure function,
 * no React/host deps, directly unit-testable.
 *
 * Two exact text forms (design.md §5):
 *  - active task   → trellis-continue guidance over .trellis/tasks/<id>/
 *  - archived task → read the archive, ASK BEFORE creating a follow-up task
 */
export function buildResumeDraft({ id, title, status, archived, dir } = {}) {
  const safe = (v) => String(v ?? "").trim();
  const idText = safe(id) || "unknown";
  const titleText = safe(title) || idText;

  if (archived) {
    const dirText = safe(dir) || `.trellis/tasks/archive/${idText}`;
    return (
      `基于归档任务 ${idText}（${titleText}）开新任务：读 ${dirText}/prd.md 与归档报告，` +
      `提炼后续需求；创建 Trellis 任务前先征求我同意。`
    );
  }
  return (
    `继续 Trellis 任务 ${idText}（${titleText}，${safe(status) || "in_progress"}）：` +
    `加载 trellis-continue，按 .trellis/tasks/${idText}/ 下 prd.md/design.md/implement.md ` +
    `与 .trellis/workflow.md 对应阶段继续；先运行 python3 .trellis/scripts/task.py current 确认状态。`
  );
}
