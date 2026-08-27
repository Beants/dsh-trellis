/**
 * DetailRail — the right-side floating detail rail (US-004/005/006,
 * 08-26-flowglass-borrow).
 *
 * Renders absolutely inside the panel container (position:relative on the
 * panel root): opening the rail never reflows the page content, so scroll
 * positions stay put. Width is drag-resizable via the left-edge handle
 * (pointer capture, clamp 280–720, persisted to localStorage under
 * dsh-trellis.railWidth). First-open slide-in comes from the .tc-rail-in
 * class — the parent mounts this component with key={freshKey} that only
 * changes on closed→open transitions, so 5s poll re-renders never replay the
 * animation.
 *
 * Content slots (`content` prop):
 *   {type:"verify",    node}   verification-chain node output
 *   {type:"subagent",  entry}  live SubagentEntry (stepsPreview pre-fetched host-side)
 *   {type:"artifact",  name}   task artifact → /api/artifact → MarkdownText/plain
 *   {type:"draft",     text}   resume-draft full text (final degrade, US-006)
 *   {type:"task"}              task content: AC checklist + Goal + journals
 *                              (08-27-task-card-content US-004; task and
 *                              workspaceSessions arrive as rail props)
 *
 * Every content box carries a 复制 button with double degradation
 * (rail-utils.js copyText). Visual layer: theme.js tokens only (AC14).
 */
import React from "react";
import { RADIUS, SPACE, FONT, tc, statusTint } from "./theme.js";
import { getMarkdownText } from "./md-renderer.js";
import {
  clampWidth,
  copyText,
  readStoredWidth,
  writeStoredWidth,
} from "./rail-utils.js";

// re-exported for the panel / tests (pure helpers live in the react-free
// rail-utils.js so node --test can load them)
export { clampWidth, copyText, readStoredWidth, writeStoredWidth };

const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** Artifact endpoint URL (same route the round-7 text link uses). */
const artifactUrl = (cwd, taskId, name) =>
  `/trellis-card/api/artifact?${new URLSearchParams({ cwd, task: taskId, name }).toString()}`;

// ---------------------------------------------------------------------------
// Copy button + section box
// ---------------------------------------------------------------------------

const COPY_NOTE = {
  clipboard: "已复制",
  selected: "已选中，按 ⌘C 复制",
  failed: "复制不可用",
};

function CopyButton({ text }) {
  const [note, setNote] = React.useState(null);
  const timerRef = React.useRef(null);
  React.useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );
  const onCopy = async () => {
    const result = await copyText(text ?? "");
    setNote(COPY_NOTE[result] ?? null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setNote(null), 2600);
    if (timerRef.current && typeof timerRef.current.unref === "function") {
      timerRef.current.unref();
    }
  };
  return React.createElement(
    "span",
    {
      style: { display: "inline-flex", alignItems: "center", gap: SPACE.xs, flex: "none" },
    },
    React.createElement(
      "button",
      {
        type: "button",
        onClick: onCopy,
        title: "复制完整原始文本",
        style: {
          fontSize: FONT.micro,
          color: tc.text2,
          background: "transparent",
          border: `1px solid ${tc.hairline}`,
          borderRadius: RADIUS.sm,
          padding: `0 ${SPACE.sm}px`,
          height: 18,
          lineHeight: "18px",
          cursor: "pointer",
        },
      },
      "复制",
    ),
    note
      ? React.createElement(
          "span",
          { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
          note,
        )
      : null,
  );
}

/** One content box: label + copy button + body. `raw` is the copy source. */
function SectionBox({ label, raw, meta, children }) {
  return React.createElement(
    "div",
    {
      style: {
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.md,
        background: tc.surface2,
        padding: SPACE.md,
        minWidth: 0,
      },
    },
    React.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.sm } },
      React.createElement(
        "span",
        {
          style: {
            flex: 1,
            minWidth: 0,
            fontSize: FONT.body,
            fontWeight: 600,
            color: tc.text2,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          },
        },
        label,
      ),
      meta ?? null,
      raw != null ? React.createElement(CopyButton, { text: raw }) : null,
    ),
    children,
  );
}

const PRE_STYLE = {
  fontSize: FONT.body,
  color: tc.text,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  minWidth: 0,
  margin: 0,
  fontFamily: MONO_STACK,
  lineHeight: 1.55,
};

// ---------------------------------------------------------------------------
// Content slots
// ---------------------------------------------------------------------------

function VerifySlot({ node }) {
  const output = node?.output ?? null;
  return React.createElement(
    SectionBox,
    { label: node?.label ?? "验证节点", raw: output ? output.summary ?? "" : null },
    output
      ? React.createElement(
          React.Fragment,
          null,
          React.createElement("div", { style: PRE_STYLE }, output.summary ?? "（无输出）"),
          React.createElement(
            "div",
            {
              style: {
                marginTop: SPACE.xs,
                fontSize: FONT.micro,
                color: tc.text3,
                fontVariantNumeric: "tabular-nums",
              },
            },
            output.ts ? `${output.ts} · ` : "",
            output.source ?? "",
          ),
        )
      : React.createElement(
          "div",
          { style: { ...PRE_STYLE, color: tc.text3 } },
          "该节点暂无输出。",
        ),
  );
}

const SUB_STATUS_MARK = { running: "◐", done: "✓", error: "✗" };

function formatStepsPreview(steps) {
  return (steps ?? [])
    .map(
      (s) =>
        `${s.tool ?? "?"}${s.argPreview ? ` ${s.argPreview}` : ""} [${s.status ?? "?"}${
          s.durMs != null ? ` ${Math.round(s.durMs)}ms` : ""
        }]`,
    )
    .join("\n");
}

function SubagentSlot({ entry }) {
  const running = entry?.status === "running";
  const statusTintOf = statusTint(
    entry?.status === "error" ? "critical" : entry?.status === "done" ? "ok" : "info",
  );
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.md, flexWrap: "wrap" } },
      React.createElement(
        "span",
        { style: { fontSize: FONT.title, fontWeight: 600, color: tc.text, fontFamily: MONO_STACK } },
        entry?.name ?? "subagent",
      ),
      entry?.kind === "trellis"
        ? React.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                borderRadius: RADIUS.pill,
                padding: "1px 8px",
                color: statusTint("info").fg,
                background: statusTint("info").bg,
                border: `1px solid ${statusTint("info").border}`,
              },
            },
            "trellis",
          )
        : null,
      React.createElement(
        "span",
        {
          style: {
            fontSize: FONT.micro,
            borderRadius: RADIUS.pill,
            padding: "1px 8px",
            color: statusTintOf.fg,
            background: statusTintOf.bg,
            border: `1px solid ${statusTintOf.border}`,
          },
        },
        `${SUB_STATUS_MARK[entry?.status] ?? "·"} ${entry?.status ?? "?"}${
          running ? "（进行中）" : ""
        }`,
      ),
    ),
    React.createElement(
      SectionBox,
      { label: "任务传入", raw: entry?.inPreview ?? null },
      React.createElement(
        "div",
        { style: PRE_STYLE },
        entry?.inPreview ?? "（无传入摘要）",
      ),
    ),
    React.createElement(
      SectionBox,
      {
        label: `步骤流${entry?.steps != null ? ` · ${entry.steps} 步` : ""}`,
        raw: formatStepsPreview(entry?.stepsPreview),
      },
      entry?.stepsPreview?.length
        ? React.createElement(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
            entry.stepsPreview.map((s, i) =>
              React.createElement(
                "div",
                {
                  key: i,
                  style: {
                    display: "flex",
                    alignItems: "baseline",
                    gap: SPACE.sm,
                    fontSize: FONT.body,
                    color: tc.text,
                    minWidth: 0,
                  },
                },
                React.createElement(
                  "span",
                  {
                    style: {
                      fontFamily: MONO_STACK,
                      fontSize: 11.5,
                      color: s.status === "error" ? statusTint("critical").fg : tc.text2,
                      flex: "none",
                    },
                  },
                  `${SUB_STATUS_MARK[s.status] ?? "·"} ${s.tool ?? "?"}`,
                ),
                React.createElement(
                  "span",
                  {
                    style: {
                      color: tc.text3,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      minWidth: 0,
                      flex: 1,
                    },
                  },
                  s.argPreview ?? "",
                ),
                React.createElement(
                  "span",
                  {
                    style: {
                      fontSize: FONT.micro,
                      color: tc.text3,
                      fontVariantNumeric: "tabular-nums",
                      flex: "none",
                    },
                  },
                  s.durMs != null ? `${Math.round(s.durMs)}ms` : s.status === "running" ? "…" : "—",
                ),
              ),
            ),
          )
        : React.createElement(
            "div",
            { style: { ...PRE_STYLE, color: tc.text3 } },
            "子会话步骤流不可读（降级）。",
          ),
    ),
    React.createElement(
      SectionBox,
      { label: "结果摘要", raw: entry?.resultPreview ?? null },
      React.createElement(
        "div",
        { style: PRE_STYLE },
        entry?.resultPreview ??
          (running ? "仍在运行…" : entry?.status === "error" ? "（调用失败）" : "（无结果文本）"),
      ),
    ),
  );
}

function ArtifactSlot({ name, cwd, taskId }) {
  const [state, setState] = React.useState({ status: "loading", body: null, error: null });
  const [rawMode, setRawMode] = React.useState(false);
  const MarkdownText = getMarkdownText();
  React.useEffect(() => {
    let alive = true;
    setState({ status: "loading", body: null, error: null });
    fetch(artifactUrl(cwd, taskId, name))
      .then(async (res) => {
        if (!res.ok) throw new Error(`status ${res.status}`);
        return res.text();
      })
      .then((body) => {
        if (alive) setState({ status: "ready", body, error: null });
      })
      .catch((error) => {
        if (alive) setState({ status: "error", body: null, error: error?.message ?? "fetch failed" });
      });
    return () => {
      alive = false;
    };
  }, [name, cwd, taskId]);

  const toggle = MarkdownText
    ? React.createElement(
        "button",
        {
          type: "button",
          onClick: () => setRawMode((v) => !v),
          style: {
            fontSize: FONT.micro,
            color: tc.text2,
            background: "transparent",
            border: `1px solid ${tc.hairline}`,
            borderRadius: RADIUS.sm,
            padding: `0 ${SPACE.sm}px`,
            height: 18,
            lineHeight: "18px",
            cursor: "pointer",
            flex: "none",
          },
        },
        rawMode ? "渲染" : "原文",
      )
    : null;

  let body;
  if (state.status === "loading") {
    body = React.createElement("div", { style: { ...PRE_STYLE, color: tc.text3 } }, "加载中…");
  } else if (state.status === "error") {
    body = React.createElement(
      "div",
      { style: { ...PRE_STYLE, color: statusTint("critical").fg } },
      `读取失败（${state.error}）。可直接打开 ${artifactUrl(cwd, taskId, name)}`,
    );
  } else if (!rawMode && MarkdownText) {
    // official renderer (flowglass-verified props: text + codeLabels)
    body = React.createElement(MarkdownText, {
      text: state.body,
      codeLabels: { copyLabel: "复制代码", copiedLabel: "已复制" },
    });
  } else {
    body = React.createElement("div", { style: PRE_STYLE }, state.body);
  }

  return React.createElement(
    SectionBox,
    {
      label: name,
      raw: state.body,
      // copy is ALWAYS the raw source, never rendered HTML (US-005 AC2)
      meta: toggle,
    },
    body,
  );
}

function DraftSlot({ text }) {
  return React.createElement(
    SectionBox,
    { label: "续作草稿全文", raw: text },
    React.createElement("div", { style: PRE_STYLE }, text),
  );
}

// ---------------------------------------------------------------------------
// Task content slot (08-27-task-card-content US-004): AC progress + Goal
// excerpt + journal snippets, all from the /api/status payload.
// ---------------------------------------------------------------------------

/**
 * SELF-DRAWN AC checkbox row. ROUTE DECISION (design 适用性判断): the AC
 * items arrive as STRUCTURED {done, text} data, not markdown source text,
 * so they are rendered as self-drawn rows — pitfalls §6 therefore APPLIES
 * and is honored: checkbox flexShrink:0 + text flex:1/minWidth:0, so no
 * flex-wrap can ever squeeze the box onto its own line. The journal
 * excerpts below are markdown SOURCE and go through the guarded host
 * MarkdownText path instead (pitfalls §5's not-applicable route).
 */
function AcRow({ item }) {
  const ok = statusTint("ok");
  return React.createElement(
    "div",
    {
      className: "tc-ac-row",
      style: {
        display: "flex",
        alignItems: "flex-start",
        gap: SPACE.sm,
        minWidth: 0,
      },
    },
    React.createElement(
      "span",
      {
        "aria-hidden": "true",
        style: {
          width: 13,
          height: 13,
          boxSizing: "border-box",
          borderRadius: 3,
          border: `1px solid ${item.done ? ok.border : tc.hairline}`,
          background: item.done ? ok.bg : "transparent",
          color: ok.fg,
          fontSize: 9,
          lineHeight: "11px",
          textAlign: "center",
          marginTop: 3,
          // pitfalls §6: the checkbox must never shrink or wrap away
          flexShrink: 0,
          flex: "none",
        },
      },
      item.done ? "✓" : "",
    ),
    React.createElement(
      "span",
      {
        style: {
          // pitfalls §6: the text takes the remaining space and wraps
          flex: 1,
          minWidth: 0,
          fontSize: FONT.body,
          lineHeight: 1.5,
          color: item.done ? tc.text2 : tc.text,
          textDecoration: item.done ? "line-through" : "none",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
        },
      },
      item.text,
    ),
  );
}

/** Markdown body via the guarded MarkdownText path, plain-text degrade. */
function MarkdownBody({ text }) {
  const MarkdownText = getMarkdownText();
  if (!text) {
    return React.createElement(
      "div",
      { style: { ...PRE_STYLE, color: tc.text3 } },
      "（空）",
    );
  }
  if (MarkdownText) {
    return React.createElement(MarkdownText, {
      text,
      codeLabels: { copyLabel: "复制代码", copiedLabel: "已复制" },
    });
  }
  return React.createElement("div", { style: PRE_STYLE }, text);
}

function TaskContentSlot({ task, workspaceSessions }) {
  const ac = task?.ac ?? [];
  const journals = workspaceSessions?.journals ?? [];
  return React.createElement(
    React.Fragment,
    null,
    task?.description
      ? React.createElement(
          SectionBox,
          { label: "目标（Goal 摘要）", raw: task.description },
          React.createElement("div", { style: PRE_STYLE }, task.description),
        )
      : null,
    React.createElement(
      SectionBox,
      {
        label: `验收进度 · ${task?.acDone ?? 0}/${task?.acTotal ?? 0}`,
        raw: ac.map((a) => `- [${a.done ? "x" : " "}] ${a.text}`).join("\n"),
      },
      ac.length > 0
        ? React.createElement(
            "div",
            {
              style: {
                display: "flex",
                flexDirection: "column",
                gap: SPACE.xs,
                minWidth: 0,
              },
            },
            ac.map((a, i) => React.createElement(AcRow, { key: i, item: a })),
          )
        : React.createElement(
            "div",
            { style: { ...PRE_STYLE, color: tc.text3 } },
            "prd.md 无验收清单（未解析到 checkbox 项）。",
          ),
    ),
    workspaceSessions == null
      ? React.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text3 } },
          "无 workspace journal（开发者目录缺失）。",
        )
      : React.createElement(
          React.Fragment,
          null,
          workspaceSessions.index
            ? React.createElement(
                SectionBox,
                { label: "workspace 索引", raw: workspaceSessions.index },
                React.createElement(MarkdownBody, { text: workspaceSessions.index }),
              )
            : null,
          journals.length === 0
            ? React.createElement(
                "div",
                { style: { fontSize: FONT.body, color: tc.text3 } },
                "暂无 journal 文件。",
              )
            : journals.map((j) =>
                React.createElement(
                  "div",
                  { key: j.file, className: "tc-journal-box" },
                  React.createElement(
                    SectionBox,
                    { label: `${j.file} · ${j.lineCount} 行`, raw: j.excerpt },
                    React.createElement(MarkdownBody, { text: j.excerpt }),
                  ),
                ),
              ),
        ),
  );
}

// ---------------------------------------------------------------------------
// Rail shell
// ---------------------------------------------------------------------------

function railTitle(content) {
  if (!content) return "";
  if (content.type === "verify") return content.node?.label ?? "验证节点";
  if (content.type === "subagent") return "子代理详情";
  if (content.type === "artifact") return "产物预览";
  if (content.type === "draft") return "续作草稿";
  if (content.type === "task") return "任务详情";
  return "详情";
}

export function DetailRail({ content, onClose, cwd, taskId, task, workspaceSessions }) {
  const [width, setWidth] = React.useState(readStoredWidth);
  const widthRef = React.useRef(width);
  const dragRef = React.useRef(null);

  const applyWidth = (next) => {
    widthRef.current = next;
    setWidth(next);
  };

  // flowglass 手法: pointer capture on the handle + document-level move/up
  // listeners are unnecessary — capture routes all moves to the handle.
  const onHandleDown = (e) => {
    dragRef.current = { startX: e.clientX, startW: widthRef.current };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // capture is best-effort
    }
    try {
      document.body.style.userSelect = "none";
    } catch {
      // non-browser
    }
  };
  const onHandleMove = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    applyWidth(clampWidth(drag.startW + (drag.startX - e.clientX)));
  };
  const onHandleUp = (e) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      if (typeof e.currentTarget.releasePointerCapture === "function") {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // already released
    }
    try {
      document.body.style.userSelect = "";
    } catch {
      // non-browser
    }
    writeStoredWidth(widthRef.current); // persist on release (US-004 AC3)
  };

  if (!content) return null;

  let slot = null;
  if (content.type === "verify") slot = React.createElement(VerifySlot, { node: content.node });
  else if (content.type === "subagent")
    slot = React.createElement(SubagentSlot, { entry: content.entry });
  else if (content.type === "artifact")
    slot = React.createElement(ArtifactSlot, { name: content.name, cwd, taskId });
  else if (content.type === "draft") slot = React.createElement(DraftSlot, { text: content.text });
  else if (content.type === "task")
    slot = React.createElement(TaskContentSlot, { task, workspaceSessions });

  return React.createElement(
    "div",
    {
      className: "tc-rail-in tc-scroll",
      style: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        width,
        boxSizing: "border-box",
        background: tc.surface,
        borderLeft: `1px solid ${tc.hairline}`,
        boxShadow: `0 0 24px ${tc.accentSoft}`,
        zIndex: 30,
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
      },
    },
    React.createElement("div", {
      title: "拖动调整宽度",
      onPointerDown: onHandleDown,
      onPointerMove: onHandleMove,
      onPointerUp: onHandleUp,
      onPointerCancel: onHandleUp,
      style: {
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width: 8,
        cursor: "col-resize",
        touchAction: "none",
        zIndex: 31,
      },
    }),
    React.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          gap: SPACE.sm,
          padding: `${SPACE.md}px ${SPACE.lg}px`,
          borderBottom: `1px solid ${tc.hairline}`,
          flex: "none",
        },
      },
      React.createElement(
        "span",
        {
          style: {
            flex: 1,
            minWidth: 0,
            fontSize: FONT.body,
            fontWeight: 600,
            color: tc.text,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          },
        },
        railTitle(content),
      ),
      React.createElement(
        "button",
        {
          type: "button",
          onClick: onClose,
          title: "关闭",
          "aria-label": "关闭详情侧栏",
          style: {
            flex: "none",
            width: 22,
            height: 22,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: "transparent",
            border: "none",
            borderRadius: RADIUS.sm,
            color: tc.text2,
            fontSize: 13,
            lineHeight: 1,
            cursor: "pointer",
          },
        },
        "✕",
      ),
    ),
    React.createElement(
      "div",
      {
        style: {
          padding: SPACE.md,
          display: "flex",
          flexDirection: "column",
          gap: SPACE.md,
          minWidth: 0,
        },
      },
      slot,
    ),
  );
}
