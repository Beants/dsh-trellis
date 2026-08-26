/**
 * Unit tests for src-client/draft.js (UT-020/UT-021, 08-26-flowglass-borrow).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildResumeDraft } from "../../src-client/draft.js";

test("UT-020 活动任务草稿：含 id / trellis-continue / task.py current 字面", () => {
  const text = buildResumeDraft({
    id: "08-26-x",
    title: "T",
    status: "in_progress",
    archived: false,
  });
  assert.ok(text.includes("继续 Trellis 任务 08-26-x"), text);
  assert.ok(text.includes("trellis-continue"));
  assert.ok(text.includes("task.py current"));
  assert.ok(text.includes("prd.md/design.md/implement.md"));
});

test("UT-021 归档任务草稿：征求同意语义，不含 trellis-continue", () => {
  const text = buildResumeDraft({
    id: "08-20-old",
    title: "旧任务",
    status: "completed",
    archived: true,
    dir: ".trellis/tasks/archive/2026-08/08-20-old",
  });
  assert.ok(text.includes("归档任务"));
  assert.ok(text.includes("创建 Trellis 任务前先征求我同意"));
  assert.ok(!text.includes("trellis-continue"));
  assert.ok(text.includes(".trellis/tasks/archive/2026-08/08-20-old/prd.md"));
  // dir omitted → archive default path
  const fallback = buildResumeDraft({ id: "z", title: "Z", archived: true });
  assert.ok(fallback.includes(".trellis/tasks/archive/z/prd.md"));
});
