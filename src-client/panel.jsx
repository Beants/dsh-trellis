/**
 * "trellis workflow" view tab — registered into conversation.view, rendered
 * when the user activates it. Pure display: every conclusion was computed
 * host-side and arrives via the shared poller store.
 *
 * Visual layer (PRD R9 / AC14): every color, radius, spacing and font-size
 * flows from src-client/theme.js (`tc` / `statusTint` / RADIUS / SPACE /
 * FONT). Raw color literals are FORBIDDEN in this file — the hex/rgb grep
 * in AC14 must stay empty. ensureStyles() injects the enhancement layer
 * (hover/focus/pulse/scrollbar) once; the core look is inline so a CSP that
 * blocks <style> injection still gets a fully-designed card.
 */
import React from "react";
import { useStore, useSessionFacts, usePolling } from "./hooks.js";
import { setTaskId, refreshNow, fetchArchivePage, setCurrentTask } from "./store.js";
import { RADIUS, SPACE, FONT, tc, statusTint, ensureStyles } from "./theme.js";
import { LiveStrip } from "./live-strip.jsx";
import { UsageBlock } from "./usage-block.jsx";
import { DetailRail } from "./detail-rail.jsx";
import { buildResumeDraft } from "./draft.js";
import { copyText } from "./rail-utils.js";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Task status → Chinese label + statusTint kind (hero dot & status pill). */
const TASK_STATUS = {
  in_progress: { label: "进行中", kind: "info" },
  planning: { label: "规划中", kind: "info" },
  completed: { label: "已完成", kind: "ok" },
};

/**
 * Timeline stamps render in the viewer's LOCAL timezone. Evidence files
 * store UTC ISO strings ("2026-08-25T05:55:22Z") — slicing the raw string
 * showed UTC clock, which reads wrong on a local dashboard and hides the
 * date entirely (events from 08-24 and 08-25 rendered identically).
 * dateLabel powers the per-day dividers (今天/昨天/MM-DD); timeLabel powers
 * the per-row HH:MM. Unparseable ts yields no date (no divider, no
 * grouping) and timeLabel falls back to the legacy raw slice.
 */
const pad2 = (n) => String(n).padStart(2, "0");

function parseLocal(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

const sameLocalDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

function dateLabel(ts) {
  const d = parseLocal(ts);
  if (!d) return null;
  const now = new Date();
  if (sameLocalDay(d, now)) return "今天";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameLocalDay(d, yesterday)) return "昨天";
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function timeLabel(ts) {
  const d = parseLocal(ts);
  if (!d) return String(ts).replace(/^.*T/, "").slice(0, 5);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Card shell: surface + hairline + radius; header = title + optional meta. */
function Card({ title, meta, children }) {
  return React.createElement(
    "section",
    {
      style: {
        background: tc.surface,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.lg,
        padding: SPACE.lg,
        marginBottom: SPACE.lg,
      },
    },
    title
      ? React.createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: SPACE.sm,
              marginBottom: SPACE.md,
            },
          },
          typeof title === "string"
            ? React.createElement(
                "div",
                { style: { fontSize: FONT.body, fontWeight: 600, color: tc.text2 } },
                title,
              )
            : title,
          meta != null
            ? React.createElement(
                "div",
                { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
                meta,
              )
            : null,
        )
      : null,
    children,
  );
}

/** Centered muted state for loading / non-Trellis / no-cwd. */
function EmptyState({ children }) {
  return React.createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        padding: SPACE.xl,
        color: tc.text3,
        fontSize: FONT.body,
        textAlign: "center",
      },
    },
    children,
  );
}

// ---------------------------------------------------------------------------
// Header hero: eyebrow + task picker + status + refresh
// ---------------------------------------------------------------------------

/**
 * Task picker — borderless "title-style" select (.tc-titleselect): the task
 * id IS the display, styled like the card heading it sits beside. Lists
 * un-archived tasks; the archived history loads ON DEMAND (08-26
 * archive-on-demand): the 5s payload only carries `archiveTotal` (a dir
 * count) to gate the「加载归档…」entry, and the listing itself comes from
 * GET /api/archive in 10-entry pages («再加载 10 条» sentinel at the bottom).
 * value = current task id. onChange persists to sessionStorage via the store
 * and triggers an immediate fetch so the pill + panel update within the
 * click (not after the 5 s poll); sentinel entries (archive load/more) run
 * the archive fetch instead and never switch tasks — the controlled select
 * snaps its display back to the current task id on the state re-render.
 *
 * Cold-start stance: when the current task is an archived one the host marks
 * `task.source === "manual-archive"`; if its option isn't loaded yet, an
 * ENABLED `<id> · 归档` placeholder keeps the read-only history view honest
 * (re-selectable, not the stale「已不在清单」row). Any other id that appears
 * in neither list keeps the legacy disabled stale placeholder.
 */

/** Sentinel option values. Contain ":" — outside the SAFE_TASK_ID charset the
 * host enforces for task ids, so a real option can never collide (compared
 * with === in onChange, never by prefix). */
const ARCHIVE_LOAD_SENTINEL = "archive:load";
const ARCHIVE_MORE_SENTINEL = "archive:more";
const ARCHIVE_PAGE_SIZE = 10;

/** Merge a fetched page into the loaded month groups: new (older) months
 * append at the end, same-month entries append behind the loaded ones, ids
 * already present are deduped (offset windows can drift when tasks are
 * archived mid-browse — dedupe keeps the list honest). */
function mergeArchiveGroups(existing, incoming) {
  const merged = existing.map((g) => ({ month: g.month, tasks: g.tasks.slice() }));
  const byMonth = new Map(merged.map((g) => [g.month, g]));
  for (const group of incoming) {
    const hit = byMonth.get(group.month);
    if (hit) {
      const seen = new Set(hit.tasks.map((t) => t.id));
      for (const t of group.tasks) if (!seen.has(t.id)) hit.tasks.push(t);
    } else {
      const fresh = { month: group.month, tasks: group.tasks.slice() };
      merged.push(fresh);
      byMonth.set(fresh.month, fresh);
    }
  }
  return merged;
}

function TaskPicker({ sessionId, cwd, tasks, archiveTotal, currentTaskId, taskSource, mutation }) {
  const activeList = tasks ?? [];
  const totalHint = archiveTotal ?? 0;
  // Component-local by design (refresh → 未加载): idle → (load) → ready,
  // ready → (more) → ready. `error` relabels the CURRENT entry as a retry —
  // a failed fetch never drops already-loaded groups; `busy` is the
  // in-flight guard against concurrent requests.
  const [arc, setArc] = React.useState({
    status: "idle",
    groups: [],
    loaded: 0,
    total: 0,
    busy: false,
    error: false,
  });

  const runArchiveFetch = (offset, isMore) => {
    if (!cwd || arc.busy) return;
    setArc((s) => ({ ...s, busy: true, error: false }));
    fetchArchivePage({ cwd, limit: ARCHIVE_PAGE_SIZE, offset })
      .then((payload) => {
        setArc((s) => {
          if (isMore) {
            const added = payload.groups.reduce((n, g) => n + g.tasks.length, 0);
            return {
              status: "ready",
              groups: mergeArchiveGroups(s.groups, payload.groups),
              loaded: Math.min(s.loaded + added, payload.total),
              total: payload.total,
              busy: false,
              error: false,
            };
          }
          return {
            status: "ready",
            groups: payload.groups,
            loaded: payload.groups.reduce((n, g) => n + g.tasks.length, 0),
            total: payload.total,
            busy: false,
            error: false,
          };
        });
      })
      .catch(() => {
        setArc((s) => ({ ...s, busy: false, error: true }));
      });
  };

  if (activeList.length === 0 && totalHint === 0 && arc.status !== "ready") return null;
  const inList =
    activeList.some((t) => t.id === currentTaskId) ||
    arc.groups.some((g) => g.tasks.some((t) => t.id === currentTaskId));
  const options = [];
  if (!currentTaskId) {
    // VALUELESS-SELECT GUARD (dead-click defect, 2026-08-26): a select whose
    // controlled value matches no option defaults its DOM selection to the
    // FIRST option. In the no-task branch with zero un-archived tasks that
    // first option IS the「加载归档…」sentinel — clicking it then changes
    // nothing, the browser fires no change event, and the fetch never starts.
    // A disabled placeholder occupying index 0 keeps the sentinel never
    // pre-selected, so clicking it always produces a real selection change.
    options.push(
      React.createElement(
        "option",
        { key: "__placeholder", value: "", disabled: true },
        "选择任务…",
      ),
    );
  }
  if (!inList && currentTaskId) {
    if (taskSource === "manual-archive") {
      // cold-start (or beyond-window) archived selection: enabled, honest
      options.push(
        React.createElement(
          "option",
          { key: "__archived-current", value: currentTaskId },
          `${currentTaskId} · 归档`,
        ),
      );
    } else {
      options.push(
        React.createElement(
          "option",
          { key: "__stale", value: currentTaskId, disabled: true },
          `${currentTaskId}（已不在清单）`,
        ),
      );
    }
  }
  for (const t of activeList) {
    const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
    // sessions badge (08-27-task-card-content US-003): how many dsh sessions
    // are bound to this task — surfaced only when non-empty.
    const sessBadge = t.sessions?.length ? ` · ⧉ ${t.sessions.length} 会话` : "";
    options.push(
      React.createElement(
        "option",
        { key: t.id, value: t.id },
        `${t.id}${sessBadge}${statusLabel ? ` · ${statusLabel}` : ""}`,
      ),
    );
  }
  // Archive section. Loaded state: per-month <optgroup> history (payload
  // order is months desc, dirnames desc within a month — same contract as
  // before) + progress disclosure; idle state: the on-demand entry gated by
  // archiveTotal. Native optgroup = free collapsing, zero deps.
  if (arc.status === "ready") {
    if (arc.total === 0) {
      // archiveTotal>0 but nothing valid survived validation — honest empty
      options.push(
        React.createElement(
          "option",
          { key: "__archive-empty", value: "archive:empty", disabled: true },
          "无归档任务",
        ),
      );
    } else {
      for (const group of arc.groups) {
        const children = [];
        for (const t of group.tasks) {
          // Archived entries carry `at` (task-dir mtime ISO, host-side).
          // Stamp = day + local HH:mm, month omitted — the optgroup header
          // (归档 · yyyy-mm) already carries it and same-month rows would
          // repeat it wholesale. The always-completed status suffix is
          // dropped (task.py archive hard-writes completed). No/invalid
          // `at` → legacy `${id} · status` label.
          const d = parseLocal(t.at);
          const stamp = d
            ? `${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
            : null;
          const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
          children.push(
            React.createElement(
              "option",
              { key: t.id, value: t.id },
              stamp ? `${t.id} · ${stamp}` : `${t.id}${statusLabel ? ` · ${statusLabel}` : ""}`,
            ),
          );
        }
        options.push(
          React.createElement(
            "optgroup",
            { key: `g-${group.month}`, label: `归档 · ${group.month}` },
            children,
          ),
        );
      }
      if (arc.loaded < arc.total) {
        const label = arc.busy
          ? "加载中…"
          : arc.error
            ? "加载失败，点击重试"
            : `再加载 ${ARCHIVE_PAGE_SIZE} 条（已加载 ${arc.loaded}/${arc.total}）`;
        options.push(
          React.createElement(
            "option",
            { key: "__archive-more", value: ARCHIVE_MORE_SENTINEL, disabled: arc.busy },
            label,
          ),
        );
      } else {
        options.push(
          React.createElement(
            "option",
            { key: "__archive-done", value: "archive:done", disabled: true },
            `已加载全部 ${arc.total} 条`,
          ),
        );
      }
    }
  } else if (totalHint > 0) {
    const label = arc.busy
      ? "加载中…"
      : arc.error
        ? "加载失败，点击重试"
        : "加载归档…";
    options.push(
      React.createElement(
        "option",
        { key: "__archive-load", value: ARCHIVE_LOAD_SENTINEL, disabled: arc.busy },
        label,
      ),
    );
  }
  return React.createElement(
    "span",
    { style: { display: "inline-flex", alignItems: "center", gap: SPACE.xs, minWidth: 0 } },
    React.createElement(
      "select",
      {
        className: "tc-titleselect",
        value: currentTaskId ?? "",
        onChange: (e) => {
          const value = e.target.value;
          // sentinels drive the archive fetch, never a task switch — the
          // controlled value re-render snaps the display back
          if (value === ARCHIVE_LOAD_SENTINEL) {
            runArchiveFetch(0, false);
            return;
          }
          if (value === ARCHIVE_MORE_SENTINEL) {
            runArchiveFetch(arc.loaded, true);
            return;
          }
          setTaskId(sessionId, value || null);
          refreshNow();
        },
        style: {
          fontSize: FONT.title,
          fontWeight: 600,
          color: tc.text,
          background: "transparent",
          border: "none",
          outline: "none",
          padding: "2px 0",
          appearance: "none",
          WebkitAppearance: "none",
          maxWidth: 260,
          cursor: "pointer",
        },
      },
      options,
    ),
    React.createElement(
      "span",
      { style: { fontSize: 10, color: tc.text3, flex: "none", pointerEvents: "none" } },
      "▾",
    ),
    //「设为当前任务」(08-27-set-current-task US-003): rendered ONLY when the
    // host payload's mutation.enabled says the write route is mounted — the
    // button can never blind-fire a POST into an unmounted (404) route.
    mutation?.enabled && sessionId && cwd && currentTaskId
      ? React.createElement(SetCurrentTaskButton, {
          key: "set-current",
          sessionId,
          cwd,
          taskId: currentTaskId,
        })
      : null,
  );
}

/**
 * SetCurrentTaskButton — POSTs /trellis-card/set-current-task for the task
 * currently chosen in the picker, binding it to THIS dsh session's pointer
 * (the equivalent of `task.py set_active_task`, without leaving the card).
 * Inline success/failure feedback — errors are never silent (US-003 AC3) —
 * and a successful bind triggers one immediate refresh so the card switches
 * within the click instead of waiting for the next poll tick.
 */
function SetCurrentTaskButton({ sessionId, cwd, taskId }) {
  const [feedback, setFeedback] = React.useState({ phase: "idle", message: "" });
  const busy = feedback.phase === "busy";
  const onClick = () => {
    if (busy) return;
    setFeedback({ phase: "busy", message: "" });
    setCurrentTask({ cwd, sessionId, taskId })
      .then(() => {
        setFeedback({ phase: "ok", message: "已设为当前任务" });
        refreshNow();
      })
      .catch((error) => {
        setFeedback({
          phase: "error",
          message: `设置失败：${error instanceof Error ? error.message : String(error)}`,
        });
      });
  };
  // Feedback auto-clears so the row settles back to a quiet state.
  React.useEffect(() => {
    if (feedback.phase === "idle" || feedback.phase === "busy") return;
    const id = setTimeout(() => setFeedback({ phase: "idle", message: "" }), 4000);
    return () => clearTimeout(id);
  }, [feedback]);
  const tint =
    feedback.phase === "ok"
      ? statusTint("ok")
      : feedback.phase === "error"
        ? statusTint("critical")
        : null;
  return React.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        flex: "none",
      },
    },
    React.createElement(
      "button",
      {
        type: "button",
        onClick,
        disabled: busy,
        title: "把该任务绑定到当前会话（写入会话指针）",
        style: {
          fontSize: FONT.micro,
          borderRadius: RADIUS.pill,
          padding: "1px 8px",
          color: tc.text2,
          background: "transparent",
          border: `1px solid ${tc.hairline}`,
          cursor: busy ? "default" : "pointer",
          whiteSpace: "nowrap",
        },
      },
      busy ? "设置中…" : "设为当前任务",
    ),
    feedback.message
      ? React.createElement(
          "span",
          {
            style: {
              fontSize: FONT.micro,
              color: tint ? tint.fg : tc.text3,
              whiteSpace: "nowrap",
            },
          },
          feedback.message,
        )
      : null,
  );
}

/**
 * RefreshControl — "↻" ghost icon button (.tc-iconbtn) + "N 秒前更新"
 * freshness label. Re-renders every second via a local interval so the
 * label stays honest. The label only counts successful fetches
 * (snap.updatedAt); a failed fetch preserves the old timestamp so the
 * label never lies (AC13). The button stays clickable even on failure —
 * explicit retry is the point.
 */
function RefreshControl({ snap }) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const updatedAt = snap?.updatedAt ?? null;
  let label = null;
  if (updatedAt != null) {
    const secs = Math.max(0, Math.floor((Date.now() - updatedAt) / 1000));
    if (secs < 60) {
      label = `${secs} 秒前更新`;
    } else if (secs < 3600) {
      label = `${Math.floor(secs / 60)} 分 ${secs % 60} 秒前更新`;
    } else {
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      label = `${h} 时 ${m} 分前更新`;
    }
  }
  return React.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        marginLeft: "auto",
        flex: "none",
      },
    },
    React.createElement(
      "button",
      {
        type: "button",
        className: "tc-iconbtn",
        onClick: () => refreshNow(),
        title: "立即刷新",
        // Inline ghost baseline: keeps the resting look even when the
        // enhancement stylesheet is blocked (hover then comes from .tc-iconbtn).
        style: {
          width: 26,
          height: 26,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 0,
          background: "transparent",
          border: `1px solid transparent`,
          borderRadius: RADIUS.pill,
          color: "inherit",
          font: "inherit",
          fontSize: FONT.body,
          cursor: "pointer",
        },
      },
      "↻",
    ),
    label
      ? React.createElement(
          "span",
          {
            style: {
              fontSize: FONT.micro,
              color: tc.text3,
              fontVariantNumeric: "tabular-nums",
              maxWidth: 120,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            },
          },
          label,
        )
      : null,
  );
}

// ---------------------------------------------------------------------------
// 进度 — stepper + missing strip + verification-chain chips
// ---------------------------------------------------------------------------

// Three-tier track aligned to workflow.md's Phase Index (PRD R4① / AC15,
// 2026-08-25 realign): 规划（Phase 1）→ 执行（Phase 2）→ 收尾（Phase 3）.
// The old five-segment track promoted artifact-inferred intermediates
// ("激活"/"检查") to top-level segments — they now live as execute-tier
// sub-states (subLabel under the current node).
const STEPS = [
  ["plan", "规划"],
  ["execute", "执行"],
  ["finish", "收尾"],
];

/**
 * Three-step stepper: 22px nodes joined by 2px connector lines (accent up to
 * the current node, ok tint into a done node, hairline after). The current
 * node carries a 6px inner accent dot, the tc-pulse breathing ring, and its
 * sub-state label (phase.subLabel) beneath the segment name. The done
 * sub-state (收尾·已完成) turns every node ✓ with no current node.
 * Connector segments stop 11px short of each node's center (they never
 * run under a node), so translucent node washes stay clean.
 */
function ProgressTrack({ phase }) {
  const currentIdx = STEPS.findIndex(([key]) => key === phase?.step);
  const allDone = phase?.subState === "done";
  const missingByStep = new Map((phase?.missing ?? []).map((m) => [m.step, m]));
  const okTint = statusTint("ok");
  const stateOf = (i) => {
    if (missingByStep.has(STEPS[i][0])) return "missing";
    if (allDone || i < currentIdx) return "done";
    if (i === currentIdx) return "active";
    return "pending";
  };
  const connectorInto = (i) => {
    const s = stateOf(i);
    if (s === "done") return okTint.fg;
    if (s === "active") return tc.accent;
    return tc.hairline;
  };
  return React.createElement(
    "div",
    { style: { display: "flex", alignItems: "flex-start" } },
    STEPS.map(([key, label], i) => {
      const state = stateOf(i);
      let nodeStyle;
      if (state === "missing") {
        const t = statusTint("critical");
        nodeStyle = { border: `2px dashed ${t.fg}`, background: "transparent", color: t.fg };
      } else if (state === "done") {
        nodeStyle = {
          border: `1px solid ${okTint.border}`,
          background: okTint.bg,
          color: okTint.fg,
        };
      } else if (state === "active") {
        nodeStyle = { border: `2px solid ${tc.accent}`, background: tc.surface, color: tc.accent };
      } else {
        nodeStyle = { border: `1px solid ${tc.hairline}`, background: "transparent" };
      }
      const labelStyle =
        state === "active"
          ? { color: tc.text, fontWeight: 600 }
          : state === "done" || state === "missing"
            ? { color: tc.text2, fontWeight: 400 }
            : { color: tc.text3, fontWeight: 400 };
      return React.createElement(
        "div",
        {
          key,
          style: {
            position: "relative",
            flex: "1 1 0",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
          },
        },
        i > 0
          ? React.createElement("span", {
              style: {
                position: "absolute",
                top: 10,
                left: 0,
                right: "50%",
                marginRight: 11,
                height: 2,
                background: connectorInto(i),
              },
            })
          : null,
        i < STEPS.length - 1
          ? React.createElement("span", {
              style: {
                position: "absolute",
                top: 10,
                left: "50%",
                marginLeft: 11,
                right: 0,
                height: 2,
                background: connectorInto(i + 1),
              },
            })
          : null,
        React.createElement(
          "span",
          {
            className: state === "active" ? "tc-pulse" : undefined,
            style: {
              width: 22,
              height: 22,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              fontWeight: 600,
              flex: "none",
              ...nodeStyle,
            },
          },
          state === "missing"
            ? "⚠"
            : state === "done"
              ? "✓"
              : state === "active"
                ? React.createElement("span", {
                    style: {
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: tc.accent,
                      display: "inline-block",
                    },
                  })
                : null,
        ),
        React.createElement(
          "span",
          { style: { fontSize: 11, textAlign: "center", ...labelStyle } },
          label,
        ),
        // sub-state rides under the CURRENT segment only (done collapses
        // the track — its 已完成 shows in the card meta line instead)
        state === "active" && phase?.subLabel
          ? React.createElement(
              "span",
              {
                style: {
                  fontSize: FONT.micro,
                  color: tc.text3,
                  textAlign: "center",
                  marginTop: -2,
                },
              },
              phase.subLabel,
            )
          : null,
      );
    }),
  );
}

/** Chain node status → statusTint kind (not-required is styled separately). */
const CHAIN_TINT = {
  pass: "ok",
  fail: "critical",
  warn: "warn",
  skipped: "neutral",
  "pending-required": "critical",
};

/**
 * ── 段位卡片（R11 redesign / AC18, design/progress-cards.html）─────────
 *
 * The round-5 single-strip (active segment only) is replaced by per-segment
 * cards showing ALL segments at once: an overview stepper whose grid columns
 * align 1:1 with the cards below, then one card per segment (head/badge +
 * note + steps + artifact evidence row). States arrive host-side via
 * phases[] — this layer only renders.
 */

/** Artifact display names (mock convention: basename kept short). */
const ART_SHORT = {
  "test-plan-unit.md": "test-plan-unit",
  "test-plan-integration.md": "test-plan-intg",
  "test-report-unit.md": "test-report-unit",
  "test-report-integration.md": "test-report-intg",
  "acceptance-matrix.md": "accept-matrix",
  "verification-contract.json": "verify-contract",
  "baseline/before.json": "before.json",
  "baseline/after.json": "after.json",
  "baseline/diff.json": "diff.json",
};

function artDisplayName(name) {
  return ART_SHORT[name] ?? String(name).split("/").pop();
}

/**
 * 产物直开 (R12 直开二次升级): present artifacts open in the user's OS
 * default editor through DSH's NATIVE channel — the same wiring the in-chat
 * "Edit <file>" chip uses: onClick → workspaces.openPath(abs) → RPC
 * host.openPath → host openNativePath → macOS `open` / win32 explorer /
 * linux xdg-open. No editor-protocol registration dependency, no browser
 * confirmation dialog, honors the user's actual default app.
 *
 * openPath is an RPC call, so the badge is a BUTTON (no href to build).
 * When the workspaces service is unavailable (not yet mounted / API drift /
 * unusual seat), degrade to the round-7 /api/artifact text link — the
 * construction lives in artifactHref() so both renderings share pill styles.
 */
function artifactHref(cwd, taskId, name) {
  return `/trellis-card/api/artifact?${new URLSearchParams({
    cwd,
    task: taskId,
    name,
  }).toString()}`;
}

/**
 * Overview stepper driven by phases[]: one grid column per segment so each
 * node column-aligns with its card below (the mock's core layout trick).
 * 26px nodes joined by 2px connector halves colored by the TARGET node's
 * state — ok into done, accent into current/missing, hairline after.
 * Connector segments stop 13px short of each node's center so translucent
 * node washes stay clean.
 */
function PhaseStepper({ phases }) {
  const n = phases.length;
  const okTint = statusTint("ok");
  const connectorInto = (i) => {
    const s = phases[i].state;
    if (s === "done") return okTint.fg;
    if (s === "current" || s === "missing") return tc.accent;
    return tc.hairline;
  };
  return React.createElement(
    "div",
    {
      style: {
        display: "grid",
        gridTemplateColumns: `repeat(${n}, 1fr)`,
        margin: `${SPACE.xs}px 0 ${SPACE.md}px`,
      },
    },
    phases.map((p, i) => {
      const state = p.state;
      let nodeStyle;
      if (state === "missing") {
        const t = statusTint("critical");
        nodeStyle = { border: `2px dashed ${t.fg}`, background: "transparent", color: t.fg };
      } else if (state === "done") {
        nodeStyle = { border: `2px solid ${okTint.fg}`, background: "transparent", color: okTint.fg };
      } else if (state === "current") {
        nodeStyle = { border: `2px solid ${tc.accent}`, background: tc.surface, color: tc.accent };
      } else {
        nodeStyle = { border: `1px solid ${tc.hairline}`, background: "transparent" };
      }
      const labelStyle =
        state === "current"
          ? { color: tc.text, fontWeight: 600 }
          : state === "done" || state === "missing"
            ? { color: tc.text2, fontWeight: 400 }
            : { color: tc.text3, fontWeight: 400 };
      return React.createElement(
        "div",
        {
          key: p.id,
          style: {
            position: "relative",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 5,
          },
        },
        i > 0
          ? React.createElement("span", {
              style: {
                position: "absolute",
                top: 12,
                left: 0,
                right: "50%",
                marginRight: 13,
                height: 2,
                background: connectorInto(i),
              },
            })
          : null,
        i < n - 1
          ? React.createElement("span", {
              style: {
                position: "absolute",
                top: 12,
                left: "50%",
                marginLeft: 13,
                right: 0,
                height: 2,
                background: connectorInto(i + 1),
              },
            })
          : null,
        React.createElement(
          "span",
          {
            className: state === "current" ? "tc-pulse" : undefined,
            style: {
              width: 26,
              height: 26,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              fontWeight: 600,
              flex: "none",
              ...nodeStyle,
            },
          },
          state === "missing"
            ? "⚠"
            : state === "done"
              ? "✓"
              : state === "current"
                ? React.createElement("span", {
                    style: {
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: tc.accent,
                      display: "inline-block",
                    },
                  })
                : null,
        ),
        React.createElement(
          "span",
          { style: { fontSize: 12, textAlign: "center", ...labelStyle } },
          p.label,
        ),
      );
    }),
  );
}

/**
 * One step row inside a segment card: state cell · mono step id · label ·
 * terse tag. Five states: done ✓ (ok dot) / current ● (accent dot + pulse,
 * inference not fact) / pending ○ (hollow) / untracked ？ (no anchor —
 * honest absence) / optional-not-done ⊘ (on demand, not triggered).
 */
function StepRow({ s }) {
  const done = s.state === "done";
  const current = s.state === "current";
  const untracked = s.state === "untracked";
  const optionalPending = s.optional && !done && !current && !untracked;
  const labelColor = current ? tc.text : done ? tc.text2 : tc.text3;
  const title = untracked
    ? (s.reason ?? "无锚点，不判定完成")
    : current
      ? "推断的当前步（锚点证据推断，非事实）"
      : undefined;
  return React.createElement(
    "div",
    {
      title,
      style: {
        display: "grid",
        gridTemplateColumns: "12px 34px 1fr auto",
        columnGap: 6,
        alignItems: "center",
        padding: "3px 6px",
        borderRadius: RADIUS.sm,
        fontSize: 12,
      },
    },
    untracked
      ? React.createElement(
          "span",
          { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
          "？",
        )
      : optionalPending
        ? React.createElement(
            "span",
            { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
            "⊘",
          )
        : React.createElement("span", {
            className: current ? "tc-pulse" : undefined,
            style: {
              width: 7,
              height: 7,
              borderRadius: "50%",
              justifySelf: "center",
              boxSizing: "border-box",
              ...(done
                ? { background: statusTint("ok").fg }
                : current
                  ? { background: tc.accent }
                  : { background: "transparent", border: `1px solid ${tc.hairline}` }),
            },
          }),
    React.createElement(
      "span",
      { style: { fontFamily: MONO_STACK, fontSize: 11, color: tc.text3 } },
      s.id,
    ),
    React.createElement(
      "span",
      {
        style: {
          color: labelColor,
          fontWeight: current ? 500 : 400,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        },
      },
      s.label,
    ),
    s.tag
      ? React.createElement(
          "span",
          { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
          s.tag,
        )
      : null,
  );
}

/**
 * One segment card (mock .pcard): head = segment name + state badge; note =
 * segment-level info (warn-colored for PRD 修订 / 疑似卡住 — the two note
 * strings our host emits with alarm semantics); body = step rows; bottom =
 * artifact evidence pills (present ok / missing-and-reached critical /
 * future-missing neutral dim). The ACTIVE segment (current or missing) is
 * the page's only emphasis point: 2px top bar + soft ring; done cards stay
 * quiet, future cards dimmest but fully visible.
 */
function PhaseCard({ p, cwd, taskDir, taskId, workspaces, onPreviewArtifact }) {
  const isCurrent = p.state === "current";
  const isMissing = p.state === "missing";
  const emphasized = isCurrent || isMissing;
  const reached = p.state !== "pending";
  const infoTint = statusTint("info");
  const warnTint = statusTint("warn");
  const okTint = statusTint("ok");
  const critTint = statusTint("critical");
  const badgeTint = isCurrent
    ? infoTint
    : isMissing
      ? warnTint
      : p.state === "done"
        ? okTint
        : { fg: tc.text3, bg: tc.surface2, border: tc.hairline };
  // Warn classification matches the two alarm-ish note strings the host
  // generates (PRD 确认后有修订… / …疑似卡住); everything else is neutral.
  const noteIsWarn = /修订|卡住/.test(String(p.note ?? ""));
  return React.createElement(
    "div",
    {
      style: {
        position: "relative",
        background: tc.surface,
        border: `1px solid ${isCurrent ? infoTint.border : isMissing ? warnTint.border : tc.hairline}`,
        borderRadius: RADIUS.md,
        padding: SPACE.md,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        ...(isCurrent ? { boxShadow: `0 0 0 1px ${tc.accentSoft}` } : {}),
      },
    },
    // inline styles cannot do ::before — the emphasized top bar is a real div
    emphasized
      ? React.createElement("span", {
          style: {
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 2,
            background: isMissing ? warnTint.fg : tc.accent,
          },
        })
      : null,
    React.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: 2 } },
      React.createElement(
        "span",
        { style: { fontSize: 13, fontWeight: 600, color: tc.text } },
        p.label,
      ),
      React.createElement(
        "span",
        {
          style: {
            marginLeft: "auto",
            borderRadius: RADIUS.pill,
            padding: "1px 8px",
            fontSize: FONT.micro,
            whiteSpace: "nowrap",
            flex: "none",
            color: badgeTint.fg,
            background: badgeTint.bg,
            border: `1px solid ${badgeTint.border}`,
          },
        },
        p.badge,
      ),
    ),
    React.createElement(
      "div",
      {
        title: noteIsWarn ? "prd.md mtime 晚于 meta.prd_confirmed 时间戳" : undefined,
        style: {
          fontSize: FONT.micro,
          color: noteIsWarn ? warnTint.fg : tc.text3,
          margin: "2px 0 8px",
          minHeight: 16, // rows align across cards even when a note is null
        },
      },
      p.note ?? "",
    ),
    React.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0 } },
      (p.steps ?? []).map((s) => React.createElement(StepRow, { key: s.id, s })),
    ),
    (p.artifacts ?? []).length > 0
      ? React.createElement(
          "div",
          {
            style: {
              marginTop: 10,
              paddingTop: 10,
              borderTop: `1px solid ${tc.hairline}`,
              display: "flex",
              flexWrap: "wrap",
              gap: 4,
              alignItems: "center",
            },
          },
          p.artifacts.map((a) => {
            // missing artifacts are alarming ONLY on reached segments; a
            // future segment's not-yet-written artifacts are neutral dim.
            const tint = a.present
              ? okTint
              : reached
                ? critTint
                : { fg: tc.text3, bg: "transparent", border: tc.hairline };
            const pillStyle = {
              fontFamily: MONO_STACK,
              fontSize: FONT.micro,
              borderRadius: RADIUS.pill,
              padding: "1px 8px",
              border: `1px solid ${tint.border}`,
              color: tint.fg,
              background: tint.bg,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              flex: "none",
              ...(a.present || reached ? {} : { opacity: 0.75 }),
            };
            const dot = React.createElement("span", {
              style: {
                width: 5,
                height: 5,
                borderRadius: "50%",
                background: "currentColor",
                opacity: 0.8,
                flex: "none",
              },
            });
            // 产物预览入口 (US-005, 08-26-flowglass-borrow): present artifacts
            // additionally carry a 预览 mini-button opening the detail rail's
            // artifact slot (official MarkdownText render + 原文 toggle + copy
            // of the raw source). Non-present artifacts get no preview.
            const previewBtn =
              a.present && onPreviewArtifact
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      title: `${a.name} · 在侧栏预览（Markdown 渲染 / 原文切换）`,
                      onClick: () => onPreviewArtifact(a.name),
                      style: {
                        fontFamily: MONO_STACK,
                        fontSize: 9.5,
                        lineHeight: "16px",
                        height: 16,
                        color: tc.text3,
                        background: "transparent",
                        border: `1px solid ${tc.hairline}`,
                        borderRadius: RADIUS.pill,
                        padding: "0 5px",
                        cursor: "pointer",
                        flex: "none",
                      },
                    },
                    "预览",
                  )
                : null;
            const withPreview = (element) =>
              previewBtn
                ? React.createElement(
                    "span",
                    {
                      key: a.name,
                      style: { display: "inline-flex", alignItems: "center", gap: 4, flex: "none" },
                    },
                    element,
                    previewBtn,
                  )
                : element;
            // 产物直开 (R12 直开二次升级): present artifacts open in the
            // user's OS-default editor via DSH's NATIVE channel — the same
            // openFile → workspaces.openPath → host.openPath RPC → `open`
            // chain the in-chat Edit chip uses. Button (not <a>): openPath
            // is an RPC call with no URL to build. Service unavailable →
            // degrade to the /api/artifact text link. Missing artifacts
            // stay non-clickable.
            if (a.present && cwd && taskDir) {
              const absolutePath = `${cwd}/.trellis/tasks/${taskDir}/${a.name}`;
              const title = `${a.name} · 点击在编辑器中打开（${absolutePath}）`;
              const openPath =
                workspaces && typeof workspaces.openPath === "function"
                  ? workspaces.openPath
                  : null;
              if (openPath) {
                return withPreview(React.createElement(
                  "button",
                  {
                    key: a.name,
                    type: "button",
                    className: "tc-art-link",
                    title,
                    onClick: () => {
                      try {
                        const p = openPath(absolutePath);
                        if (p && typeof p.catch === "function") p.catch(() => {});
                      } catch {
                        // silent degrade — title already carries the path
                      }
                    },
                    style: { ...pillStyle, textDecoration: "none", cursor: "pointer" },
                  },
                  dot,
                  artDisplayName(a.name),
                ));
              }
              // fallback: no workspaces service (or API drift) → round-7
              // text link to the host-side read-only endpoint
              return withPreview(React.createElement(
                "a",
                {
                  key: a.name,
                  href: artifactHref(cwd, taskId ?? taskDir, a.name),
                  target: "_blank",
                  rel: "noopener",
                  className: "tc-art-link",
                  title,
                  style: { ...pillStyle, textDecoration: "none", cursor: "pointer" },
                },
                dot,
                artDisplayName(a.name),
              ));
            }
            return React.createElement(
              "span",
              {
                key: a.name,
                title: a.present ? a.name : `${a.name} · 缺失`,
                style: { ...pillStyle, cursor: "default" },
              },
              dot,
              artDisplayName(a.name),
            );
          }),
        )
      : null,
  );
}

/**
 * The segment-card grid. Base column count is INLINE (CSP-safe); the
 * <720px single-column fallback lives in theme.js's .tc-phase-cols media
 * query (media queries cannot be expressed inline).
 */
function PhaseCards({ phases, cwd, taskDir, taskId, workspaces, onPreviewArtifact }) {
  return React.createElement(
    "div",
    {
      className: "tc-phase-cols",
      style: {
        display: "grid",
        gridTemplateColumns: `repeat(${phases.length}, 1fr)`,
        gap: SPACE.md,
      },
    },
    phases.map((p) =>
      React.createElement(PhaseCard, {
        key: p.id,
        p,
        cwd,
        taskDir,
        taskId,
        workspaces,
        onPreviewArtifact,
      }),
    ),
  );
}

/**
 * Verification-chain chip (PRD R7): pill with a leading 7px status dot.
 * Click opens the node's output in the right-side detail rail (US-004,
 * 08-26-flowglass-borrow — replaced the old inline expansion so long outputs
 * never stretch the page or move scroll positions). Not-required nodes
 * render muted (dashed hairline) and carry their explanation in the title
 * tooltip instead of inline text.
 *
 * 08-28-test-data-dashboard US-001: when the node output carries structured
 * `counts` the chip appends `passed/total passed` text plus a provenance
 * badge — parsed (green tone) = parsed from a report artifact, inline
 * (yellow tone) = runner self-reported. No metrics → no count text and no
 * badge (never a placeholder 0); legacy tasks render exactly as before.
 */
const PROVENANCE_TINT = { parsed: "ok", inline: "warn" };

function ChainChip({ node, onOpen }) {
  const notRequired = !node.required;
  const tint = statusTint(CHAIN_TINT[node.status] ?? "neutral");
  const chipStyle = notRequired
    ? { border: `1px dashed ${tc.hairline}`, background: "transparent", color: tc.text3 }
    : { border: `1px solid ${tint.border}`, background: tint.bg, color: tc.text };
  return React.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        flexWrap: "wrap",
      },
    },
    React.createElement(
      "button",
      {
        type: "button",
        className: `tc-chip${notRequired ? " is-muted" : ""}`,
        onClick: () => onOpen && onOpen(node),
        title: notRequired
          ? "非本次要求"
          : node.trigger
            ? `触发：${node.trigger}`
            : "点击在侧栏查看输出",
        style: {
          // font shorthand BEFORE fontSize — the shorthand resets size
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          borderRadius: RADIUS.pill,
          padding: "3px 10px",
          font: "inherit",
          fontSize: FONT.body,
          ...chipStyle,
        },
      },
      React.createElement("span", {
        style: {
          width: 7,
          height: 7,
          borderRadius: "50%",
          background: notRequired ? tc.text3 : tint.fg,
          flex: "none",
        },
      }),
      node.label,
      // US-001 count text: `195/195 passed` (tabular so columns of chips
      // align); hidden entirely without counts.
      node.output?.counts
        ? React.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                color: tc.text2,
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              },
            },
            `${node.output.counts.passed}/${node.output.counts.total} passed`,
          )
        : null,
      // US-001 provenance badge: parsed=green tone, inline=yellow tone;
      // unknown/absent provenance → nothing (AC-3).
      node.output?.provenance
        ? React.createElement(
            "span",
            {
              title:
                node.output.provenance === "parsed"
                  ? "计数解析自 report 产物（可信）"
                  : "计数为 runner 自报（未经产物解析验真）",
              style: {
                fontSize: FONT.micro,
                borderRadius: RADIUS.pill,
                padding: "0 6px",
                lineHeight: "16px",
                color: statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").fg,
                background: statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").bg,
                border: `1px solid ${
                  statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").border
                }`,
                whiteSpace: "nowrap",
                flex: "none",
              },
            },
            node.output.provenance,
          )
        : null,
    ),
    node.trigger
      ? React.createElement(
          "span",
          { style: { fontSize: FONT.micro, color: tc.text3 } },
          `触发：${node.trigger}`,
        )
      : null,
  );
}

// ---------------------------------------------------------------------------
// 测试统计卡 (08-28-test-data-dashboard US-003/006): report.json testStats +
// attribution.json posterior, from the route payload's testData section.
// Hidden ENTIRELY when testStats is absent/empty — no empty shells (AC-2).
// ---------------------------------------------------------------------------

/** Sum of addedCases values (US-004 净增汇总); null when the map is absent. */
function addedCasesTotal(addedCases) {
  if (!addedCases || typeof addedCases !== "object") return null;
  let sum = 0;
  let seen = false;
  for (const v of Object.values(addedCases)) {
    const n = Number(v);
    if (Number.isFinite(n)) {
      sum += n;
      seen = true;
    }
  }
  return seen ? sum : null;
}

/** US-004 summary line `🧪 N cases（净增 X）` for the current-task card. */
function TestSummaryLine({ testStats }) {
  const total = testStats?.totalCases;
  if (total == null) return null;
  const added = addedCasesTotal(testStats?.addedCases);
  return React.createElement(
    "div",
    {
      style: {
        fontSize: FONT.body,
        color: tc.text2,
        marginBottom: SPACE.md,
        fontVariantNumeric: "tabular-nums",
      },
    },
    `🧪 ${total} cases`,
    added != null ? `（净增 ${added}）` : "",
  );
}

function TestStatsCard({ testData }) {
  const testStats = testData?.testStats;
  if (!testStats || typeof testStats !== "object") return null;
  const bySuite = testStats.bySuite ?? {};
  const addedCases = testStats.addedCases ?? null;
  const caseTotals = testStats.caseTotals ?? {};
  const byGate = testData?.attribution?.byGate ?? null;
  const labelStyle = {
    fontSize: FONT.body,
    color: tc.text,
    fontVariantNumeric: "tabular-nums",
  };
  const rowStyle = {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE.sm,
    fontSize: FONT.body,
    color: tc.text2,
    fontVariantNumeric: "tabular-nums",
  };
  return React.createElement(
    Card,
    { title: "测试统计", meta: `共 ${testStats.totalCases ?? "?"} cases` },
    React.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
      testStats.totalCases != null
        ? React.createElement(
            "div",
            labelStyle,
            `totalCases：${testStats.totalCases}`,
          )
        : null,
      Object.keys(bySuite).length > 0
        ? React.createElement(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
            ...Object.entries(bySuite).map(([suite, n]) =>
              React.createElement("div", { key: suite, style: rowStyle }, [
                React.createElement("span", { key: "s" }, `${suite}`),
                React.createElement("span", { key: "n" }, `${n}`),
              ]),
            ),
          )
        : null,
      addedCases
        ? React.createElement(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
            ...Object.entries(addedCases).map(([suite, n]) =>
              React.createElement("div", { key: suite, style: rowStyle }, [
                React.createElement("span", { key: "s" }, `净增 ${suite}`),
                React.createElement("span", { key: "n" }, `${n}`),
              ]),
            ),
            React.createElement(
              "div",
              { style: { fontSize: FONT.micro, color: tc.text3 } },
              "净差语义：addedCases = caseTotals after − before（负数/0 表示净删或未增，见下方 before/after 对照）",
            ),
          )
        : null,
      Object.keys(caseTotals).length > 0
        ? React.createElement(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
            ...Object.entries(caseTotals).map(([suite, t]) =>
              React.createElement(
                "div",
                { key: suite, style: rowStyle },
                React.createElement("span", null, `${suite}`),
                React.createElement(
                  "span",
                  null,
                  `${t?.before ?? "?"} → ${t?.after ?? "?"}`,
                ),
              ),
            ),
          )
        : null,
    ),
    // US-006 (D6 → panel): attribution posterior per-gate mini table —
    // n/pass/fail/mean/conservative. Hidden when attribution.json absent
    // (most legacy tasks), same tolerance as the stats above.
    byGate
      ? React.createElement(
          "div",
          {
            style: {
              marginTop: SPACE.md,
              borderTop: `1px solid ${tc.hairline}`,
              paddingTop: SPACE.md,
            },
          },
          React.createElement(
            "div",
            {
              style: {
                fontSize: FONT.body,
                fontWeight: 600,
                color: tc.text2,
                marginBottom: SPACE.xs,
              },
            },
            "归因后验（证据强度）",
          ),
          React.createElement(
            "div",
            {
              style: {
                display: "grid",
                gridTemplateColumns: "minmax(64px, 1fr) repeat(5, minmax(44px, auto))",
                gap: `0 ${SPACE.sm}`,
                fontSize: FONT.micro,
                color: tc.text3,
                fontVariantNumeric: "tabular-nums",
              },
            },
            ...["gate", "n", "pass", "fail", "mean", "conservative"].flatMap((h) =>
              React.createElement("span", { key: h, style: { whiteSpace: "nowrap" } }, h),
            ),
            ...Object.entries(byGate).flatMap(([gate, g]) => {
              const fmt = (v) =>
                v == null
                  ? "—"
                  : typeof v === "number"
                    ? String(Math.round(v * 100) / 100)
                    : String(v);
              return [
                React.createElement(
                  "span",
                  { key: `${gate}-id`, style: { color: tc.text2, whiteSpace: "nowrap" } },
                  gate,
                ),
                React.createElement("span", { key: `${gate}-n` }, fmt(g?.n)),
                React.createElement("span", { key: `${gate}-pass` }, fmt(g?.pass)),
                React.createElement("span", { key: `${gate}-fail` }, fmt(g?.fail)),
                React.createElement("span", { key: `${gate}-mean` }, fmt(g?.posteriorMean)),
                React.createElement(
                  "span",
                  { key: `${gate}-cons` },
                  fmt(g?.conservativeScore),
                ),
              ];
            }),
          ),
        )
      : null,
  );
}

// ---------------------------------------------------------------------------
// findings / SQL 审核读侧 (08-31-findings-sqlreviews-readside US-001/002):
// report.json findings + lifecycle.sqlReviews projections, from the route
// payload's testData section. Hidden ENTIRELY when the projection is absent
// — no empty shells (same convention as TestStatsCard above). Pure text
// formatters live in ./findings-format.js (react-free, unit-testable).
// ---------------------------------------------------------------------------

// NOTE: plain import (NOT `export {…} from`) — a re-export does not bind the
// names into this module's scope, so local call sites below would throw
// ReferenceError at render time (caught by IT-004 GUI smoke, fixed 08-31).
import { formatFixRate, findingsSummaryLine } from "./findings-format.js";

/** US-001 summary line `🔎 N findings（P0/P1 未闭环 X）` for the task card. */
function FindingsSummaryLine({ findings }) {
  const line = findingsSummaryLine(findings);
  if (line == null) return null;
  return React.createElement(
    "div",
    {
      style: {
        fontSize: FONT.body,
        color: tc.text2,
        marginBottom: SPACE.md,
        fontVariantNumeric: "tabular-nums",
      },
    },
    line,
  );
}

/** Severity → statusTint kind for the bySeverity row's left pill. */
const FINDINGS_SEV_TINT = { P0: "critical", P1: "warn" };

function FindingsCard({ testData }) {
  const findings = testData?.findings;
  if (!findings || typeof findings !== "object") return null;
  const bySeverity = findings.bySeverity ?? {};
  const rowStyle = {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE.sm,
    fontSize: FONT.body,
    color: tc.text2,
    fontVariantNumeric: "tabular-nums",
  };
  const badge = (text, kind, title) => {
    const tint = statusTint(kind);
    return React.createElement(
      "span",
      {
        title,
        style: {
          fontSize: FONT.micro,
          borderRadius: RADIUS.pill,
          padding: "0 6px",
          lineHeight: "16px",
          color: tint.fg,
          background: tint.bg,
          border: `1px solid ${tint.border}`,
          whiteSpace: "nowrap",
          flex: "none",
        },
      },
      text,
    );
  };
  return React.createElement(
    Card,
    {
      title: "Findings",
      meta: React.createElement(
        "span",
        { style: { display: "inline-flex", gap: SPACE.xs, alignItems: "center" } },
        // openP0P1 badge: warn tint only on a POSITIVE count (0 = closed,
        // info tone; unknown → "?" like the rest of the card)
        badge(
          `未闭环 ${findings.openP0P1 ?? "?"}`,
          Number(findings.openP0P1) > 0 ? "warn" : "ok",
          "P0/P1 open findings（report.json findings.openP0P1）",
        ),
        // fix-rate badge: null → "unknown", never a fabricated 0% (D3)
        badge(
          `修复率 ${formatFixRate(findings.p0p1FixRate)}`,
          findings.p0p1FixRate == null ? "neutral" : "ok",
          "p0p1FixRate = fixed/(P0+P1 total − wont_fix)，分母 ≤0 时为 unknown",
        ),
      ),
    },
    React.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
      ...Object.entries(bySeverity).map(([sev, s]) =>
        React.createElement(
          "div",
          { key: sev, style: rowStyle },
          React.createElement(
            "span",
            {
              style: {
                color: statusTint(FINDINGS_SEV_TINT[sev] ?? "neutral").fg,
                fontWeight: 600,
              },
            },
            sev,
          ),
          React.createElement(
            "span",
            null,
            `total ${s?.total ?? "?"} · open ${s?.open ?? "?"} · fixed ${s?.fixed ?? "?"} · wont_fix ${s?.wont_fix ?? "?"}`,
          ),
        ),
      ),
    ),
  );
}

/**
 * US-002 SQL 审核双证据行: `ai N / human N · sign-off actors`. byMode.human
 * absent/0 → 提示态 (warn tint, "双证据未齐") — never masquerades as
 * covered; the enforcement judgment stays with gate_sql_review.py, the
 * read side only presents. actors absent → no name list (not fabricated).
 */
function SqlReviewLine({ sqlReviews }) {
  if (!sqlReviews || typeof sqlReviews !== "object") return null;
  const byMode = sqlReviews.byMode ?? {};
  const ai = byMode.ai ?? 0;
  const human = byMode.human ?? 0;
  const dual = Number(human) > 0;
  const tint = statusTint(dual ? "ok" : "warn");
  const actors = Array.isArray(sqlReviews.actors) ? sqlReviews.actors.join(", ") : null;
  return React.createElement(
    Card,
    { title: "SQL 审核", meta: dual ? "双证据齐备" : "双证据未齐" },
    React.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "baseline",
          gap: SPACE.sm,
          fontSize: FONT.body,
          color: dual ? tc.text2 : tint.fg,
          fontVariantNumeric: "tabular-nums",
        },
      },
      `ai ${ai} / human ${human}`,
      actors != null
        ? React.createElement(
            "span",
            { style: { fontSize: FONT.micro, color: tc.text3 } },
            `sign-off ${actors}`,
          )
        : null,
      dual
        ? null
        : React.createElement(
            "span",
            { style: { fontSize: FONT.micro, color: tint.fg } },
            "人工审核证据缺失（gate_sql_review 要求 ai+human 各 ≥1）",
          ),
    ),
  );
}

// ---------------------------------------------------------------------------
// 需要你介入 — attention inbox
// ---------------------------------------------------------------------------

const SEV_MARK = { critical: "⚠", warning: "⚠", info: "ℹ" };

// Attention kind tags (08-28-test-data-dashboard): short labels for the
// machine kinds the panel recognizes — the tag makes the rule that produced
// an item visible (e.g. the test-count provenance probe's WARN), instead of
// only prose. Unknown kinds render no tag.
const ATTENTION_KIND_LABELS = {
  "test-count-provenance": "测试计数来源",
  "baseline-regression": "基线回归",
  "evidence-stale": "证据滞后",
  "rework-loop": "派发打环",
  "dispatch-blocked-run": "子代理卡点",
  // 08-31 read-side probes (US-004)
  "findings-open-p0p1": "findings 未闭环",
  "coverage-unknown": "覆盖率未知",
};

function AttentionItem({ item }) {
  const tint = statusTint(item.severity === "warning" ? "warn" : item.severity);
  const mark = SEV_MARK[item.severity] ?? "ℹ";
  const kindLabel = ATTENTION_KIND_LABELS[item.kind] ?? null;
  return React.createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "flex-start",
        gap: SPACE.sm,
        background: tc.surface2,
        borderLeft: `3px solid ${tint.fg}`,
        borderRadius: RADIUS.md,
        padding: "10px 12px",
      },
    },
    React.createElement(
      "span",
      {
        style: {
          width: 22,
          height: 22,
          borderRadius: RADIUS.sm,
          background: tint.bg,
          border: `1px solid ${tint.border}`,
          color: tint.fg,
          fontSize: 11,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "none",
        },
      },
      mark,
    ),
    React.createElement(
      "div",
      { style: { minWidth: 0 } },
      kindLabel
        ? React.createElement(
            "span",
            {
              style: {
                display: "inline-block",
                fontSize: FONT.micro,
                color: tc.text3,
                border: `1px solid ${tc.hairline}`,
                borderRadius: RADIUS.pill,
                padding: "0 6px",
                lineHeight: "16px",
                marginBottom: SPACE.xs,
              },
            },
            kindLabel,
          )
        : null,
      React.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        item.title,
      ),
      item.action
        ? React.createElement(
            "div",
            { style: { fontSize: 12, color: tc.text3, marginTop: 2 } },
            `↳ ${item.action}`,
          )
        : null,
      item.evidence
        ? React.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.xs } },
            item.evidence,
          )
        : null,
    ),
  );
}

/**
 * Explicit all-clear card: an empty inbox must visibly say "nothing needs
 * you" (PRD R4②). The host's all-clear title embeds the idle minutes; the
 * parentheses suffix is split out so it renders as the muted meta line.
 */
function AllClearCard({ item, phase }) {
  const ok = statusTint("ok");
  const idle = phase?.minutesIdle ?? null;
  const main = String(item?.title ?? "无需介入，AI 正在推进")
    .replace(/^✓\s*/, "")
    .replace(/（最近活动[^）]*）\s*$/, "");
  return React.createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "center",
        gap: SPACE.md,
        background: ok.bg,
        border: `1px solid ${ok.border}`,
        borderRadius: RADIUS.md,
        padding: "10px 12px",
      },
    },
    React.createElement(
      "span",
      {
        style: {
          width: 22,
          height: 22,
          borderRadius: "50%",
          background: ok.fg,
          color: tc.surface,
          fontSize: 11,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "none",
        },
      },
      "✓",
    ),
    React.createElement(
      "div",
      { style: { minWidth: 0 } },
      React.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        main,
      ),
      idle != null
        ? React.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3, marginTop: 2 } },
            `最近活动 ${idle} 分钟前`,
          )
        : null,
    ),
  );
}

// ---------------------------------------------------------------------------
// 最近动态 — vertical-rail timeline with per-day grouping
// ---------------------------------------------------------------------------

/**
 * Rail dot per row class. Rows are classified by the host's stable icon
 * glyphs (buildActivity): ✓ gate pass, ⚠ gate fail/warn (the host reuses
 * ⚠ for warn — the browser cannot distinguish, so both read as critical),
 * ⊘ gate skipped, ➜ phase transition, 🧾 review verdict, 📄 artifact
 * (hollow dot). The emoji glyphs themselves are dropped from the text —
 * the colored rail dot replaces them.
 */
function railDotStyle(icon) {
  if (icon === "✓") return { background: statusTint("ok").fg };
  if (icon === "⚠") return { background: statusTint("critical").fg };
  if (icon === "➜") return { background: tc.accent };
  if (icon === "🧾") return { background: statusTint("info").fg };
  // lifecycle events (human-gate / dispatch / consult): info-wash family,
  // distinct glyphs on the text side — the rail reads "non-machine evidence"
  if (icon === "👤" || icon === "💬") return { background: statusTint("info").fg };
  if (icon === "🤖") return { background: tc.accent };
  return { border: `1px solid ${tc.hairline}`, background: "transparent" };
}

function Timeline({ rows }) {
  if (!rows.length) {
    return React.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "暂无记录。",
    );
  }
  // Newest-first render list; a divider is inserted wherever the LOCAL
  // date changes between consecutive rows. Date-less (unparseable ts)
  // rows render with the legacy raw time fallback and never trigger a
  // divider.
  const items = [];
  let knownDate = null;
  rows.forEach((row, i) => {
    const d = dateLabel(row.ts);
    if (d && knownDate && d !== knownDate) {
      items.push({ type: "divider", label: d, key: `d-${i}` });
    }
    if (d) knownDate = d;
    items.push({ type: "row", row, key: `r-${i}` });
  });
  return React.createElement(
    "div",
    null,
    items.map((item, idx) => {
      if (item.type === "divider") {
        return React.createElement(
          "div",
          {
            key: item.key,
            style: {
              display: "flex",
              alignItems: "center",
              gap: SPACE.sm,
              margin: `${SPACE.sm}px 0`,
            },
          },
          React.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: tc.text3,
                flex: "none",
              },
            },
            item.label,
          ),
          React.createElement("span", {
            style: { flex: 1, height: 1, background: tc.hairline },
          }),
        );
      }
      const prev = items[idx - 1];
      const next = items[idx + 1];
      const first = !prev || prev.type === "divider";
      const last = !next || next.type === "divider";
      return React.createElement(
        "div",
        {
          key: item.key,
          style: {
            display: "grid",
            gridTemplateColumns: "52px 18px 1fr",
            columnGap: SPACE.xs,
            alignItems: "start",
          },
        },
        React.createElement(
          "div",
          {
            style: {
              fontSize: FONT.micro,
              color: tc.text3,
              fontVariantNumeric: "tabular-nums",
              textAlign: "right",
              paddingTop: 3,
            },
          },
          timeLabel(item.row.ts),
        ),
        React.createElement(
          "div",
          { style: { position: "relative", minHeight: 19 } },
          React.createElement("span", {
            style: {
              position: "absolute",
              left: "calc(50% - 1px)",
              width: 2,
              top: first ? 10 : 0,
              bottom: last ? 10 : 0,
              background: tc.hairline,
            },
          }),
          React.createElement("span", {
            style: {
              position: "relative",
              display: "block",
              width: 7,
              height: 7,
              borderRadius: "50%",
              margin: "6px auto 0",
              boxSizing: "border-box",
              ...railDotStyle(item.row.icon),
            },
          }),
        ),
        React.createElement(
          "div",
          {
            style: {
              fontSize: FONT.body,
              color: tc.text,
              lineHeight: 1.55,
              minWidth: 0,
              paddingTop: 1,
            },
          },
          item.row.text,
        ),
      );
    }),
  );
}

// ---------------------------------------------------------------------------
// 门禁与基线 — collapsed details (gate table + baseline tiles)
// ---------------------------------------------------------------------------

const GATE_GLYPH = {
  pass: { glyph: "✓", kind: "ok" },
  fail: { glyph: "✗", kind: "critical" },
  warn: { glyph: "⚠", kind: "warn" },
  skipped: { glyph: "⊘", kind: "neutral" },
};

const GATE_COLS = "20px minmax(72px, 120px) 1fr 56px 76px 48px";
const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function GateTable({ events }) {
  if (!events.length) {
    return React.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "暂无门禁事件。",
    );
  }
  const header = ["", "gate", "命令", "耗时", "新增失败", "HARD"];
  return React.createElement(
    "div",
    null,
    React.createElement(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: GATE_COLS,
          columnGap: SPACE.sm,
          padding: `0 ${SPACE.sm}px ${SPACE.xs}px`,
          borderBottom: `1px solid ${tc.hairline}`,
        },
      },
      header.map((h, i) =>
        React.createElement(
          "div",
          {
            key: i,
            style: {
              fontSize: FONT.micro,
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: tc.text3,
              textAlign: i === 3 || i === 4 ? "right" : "left",
            },
          },
          h,
        ),
      ),
    ),
    events.map((ev, i) => {
      const g = GATE_GLYPH[ev.status] ?? { glyph: "·", kind: "neutral" };
      const tint = statusTint(g.kind);
      const crit = statusTint("critical");
      const failures = Number(ev.new_failures ?? 0);
      return React.createElement(
        "div",
        {
          key: i,
          className: "tc-row-hover",
          style: {
            display: "grid",
            gridTemplateColumns: GATE_COLS,
            columnGap: SPACE.sm,
            alignItems: "center",
            padding: `6px ${SPACE.sm}px`,
            borderRadius: RADIUS.sm,
          },
        },
        React.createElement(
          "span",
          {
            style: {
              fontSize: 11,
              fontWeight: 600,
              color: tint.fg,
              textAlign: "center",
            },
          },
          g.glyph,
        ),
        React.createElement(
          "div",
          {
            style: {
              fontSize: FONT.body,
              color: tc.text,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            },
          },
          ev.gate || "—",
        ),
        React.createElement(
          "div",
          {
            title: ev.command || undefined,
            style: {
              fontFamily: MONO_STACK,
              fontSize: 11.5,
              color: tc.text2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            },
          },
          ev.command || "—",
        ),
        React.createElement(
          "div",
          {
            style: {
              fontSize: 11,
              color: tc.text3,
              fontVariantNumeric: "tabular-nums",
              textAlign: "right",
            },
          },
          ev.duration_ms ? `${Math.round(ev.duration_ms / 100) / 10}s` : "—",
        ),
        React.createElement(
          "div",
          { style: { justifySelf: "end" } },
          failures > 0
            ? React.createElement(
                "span",
                {
                  style: {
                    fontSize: FONT.micro,
                    fontWeight: 600,
                    borderRadius: RADIUS.pill,
                    padding: "0 6px",
                    color: crit.fg,
                    background: crit.bg,
                    border: `1px solid ${crit.border}`,
                    fontVariantNumeric: "tabular-nums",
                  },
                },
                `+${failures}`,
              )
            : React.createElement(
                "span",
                { style: { fontSize: 11, color: tc.text3 } },
                "—",
              ),
        ),
        React.createElement(
          "div",
          { style: { justifySelf: "end" } },
          ev.hard
            ? React.createElement(
                "span",
                {
                  style: {
                    fontSize: FONT.micro,
                    color: tc.text3,
                    border: `1px solid ${tc.hairline}`,
                    borderRadius: RADIUS.pill,
                    padding: "0 5px",
                  },
                },
                "HARD",
              )
            : null,
        ),
      );
    }),
  );
}

/** Four baseline stat tiles inside a surface2 inset (null → 「—」, unknown). */
function BaselineTiles({ baseline }) {
  if (!baseline) return null;
  const crit = statusTint("critical");
  const tiles = [
    ["通过", baseline.passed, false],
    ["已知失败", baseline.existingFailed, false],
    ["已修复", baseline.fixed, false],
    ["新增失败", baseline.newFailed, true],
  ];
  return React.createElement(
    "div",
    {
      style: {
        background: tc.surface2,
        borderRadius: RADIUS.md,
        padding: SPACE.md,
        marginTop: SPACE.md,
      },
    },
    React.createElement(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: SPACE.sm,
        },
      },
      tiles.map(([label, value, alert]) =>
        React.createElement(
          "div",
          {
            key: label,
            style: {
              background: tc.surface,
              border: `1px solid ${alert && value > 0 ? crit.border : tc.hairline}`,
              borderRadius: RADIUS.sm,
              padding: `${SPACE.sm}px ${SPACE.xs}px`,
              textAlign: "center",
            },
          },
          React.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3 } },
            label,
          ),
          React.createElement(
            "div",
            {
              style: {
                fontSize: 16,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                color: value == null ? tc.text3 : tc.text,
                marginTop: 2,
              },
            },
            value == null ? "—" : String(value),
          ),
        ),
      ),
    ),
  );
}

/**
 * Collapsed-by-default details card: raw gate table + baseline tiles +
 * summary line. The card title doubles as the ghost toggle row (chevron +
 * label, tc-row-hover); content mounts only while open.
 */
function GateDetails({ events, gates, baseline }) {
  const [open, setOpen] = React.useState(false);
  return React.createElement(
    Card,
    {
      title: React.createElement(
        "button",
        {
          type: "button",
          className: "tc-row-hover",
          onClick: () => setOpen((v) => !v),
          style: {
            display: "inline-flex",
            alignItems: "center",
            gap: SPACE.xs,
            background: "transparent",
            border: "none",
            borderRadius: RADIUS.sm,
            padding: "4px 8px",
            marginLeft: -SPACE.sm, // optically align with the card padding box
            color: tc.text2,
            font: "inherit",
            fontSize: FONT.body,
            fontWeight: 600,
            cursor: "pointer",
          },
        },
        React.createElement(
          "span",
          { style: { fontSize: 10, flex: "none", color: tc.text3 } },
          open ? "▾" : "▸",
        ),
        "门禁与基线",
      ),
      meta: `门禁 ${gates.total ?? 0} 次`,
    },
    open
      ? React.createElement(
          React.Fragment,
          null,
          React.createElement(GateTable, { events }),
          React.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.sm } },
            `门禁汇总：${gates.total ?? 0} 次 · ✓${gates.pass ?? 0} ✗${gates.fail ?? 0} ⚠${gates.warn ?? 0} ⊘${gates.skipped ?? 0}` +
              (gates.hardFailures ? ` · HARD 失败 ${gates.hardFailures}` : ""),
          ),
          React.createElement(BaselineTiles, { baseline }),
        )
      : null,
  );
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export function WorkflowPanel(props) {
  const { sessionId, cwd } = useSessionFacts(props);
  usePolling({ cwd, sessionId });
  const snap = useStore();
  const data = cwd ? snap.data : null;

  // Enhancement stylesheet (hover/focus/pulse/scrollbar) — idempotent and
  // CSP-safe; inline styles carry the core look either way.
  React.useEffect(() => {
    ensureStyles();
  }, []);

  // ---- detail rail (US-004/005/006) ------------------------------------
  // Rail content lives in component state, NOT in the poll store — a 5s
  // payload refresh never closes the rail or disturbs its scroll. freshKey
  // only changes on closed→open transitions and is the rail element's React
  // key, so the first-open slide-in animation replays exactly once per open.
  const [rail, setRail] = React.useState(null);
  const [railFresh, setRailFresh] = React.useState(0);
  const railOpenRef = React.useRef(false);
  const openRail = React.useCallback((content) => {
    const wasOpen = railOpenRef.current;
    railOpenRef.current = true;
    if (!wasOpen) setRailFresh((n) => n + 1);
    setRail(content);
  }, []);
  const closeRail = React.useCallback(() => {
    railOpenRef.current = false;
    setRail(null);
  }, []);

  // resume-draft feedback note (「草稿已写入输入框」/「草稿已复制…」)
  const [draftNote, setDraftNote] = React.useState(null);
  const draftTimerRef = React.useRef(null);
  React.useEffect(
    () => () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    },
    [],
  );
  const flashDraftNote = React.useCallback((text) => {
    setDraftNote(text);
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => setDraftNote(null), 3500);
    if (draftTimerRef.current && typeof draftTimerRef.current.unref === "function") {
      draftTimerRef.current.unref();
    }
  }, []);

  if (!cwd) {
    return React.createElement(EmptyState, null, "当前会话没有可识别的工作区。");
  }
  if (!data) {
    return React.createElement(EmptyState, null, "加载中…");
  }
  if (data.trellis === false) {
    return React.createElement(
      EmptyState,
      null,
      "此工作区不是 Trellis 项目。运行 /trellis-init 初始化后这里会显示工作流状态。",
    );
  }
  // no bound task → grey guidance state (never a green all-clear)
  if (data.task === null) {
    const hint =
      (data.attention ?? []).find((a) => a.kind === "no-task")?.title ??
      "无活动任务 —— 描述你的开发任务即可开始";
    const info = statusTint("info");
    return React.createElement(
      "div",
      { style: { maxWidth: 860, margin: "0 auto", padding: `${SPACE.xl}px 8px` } },
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: SPACE.md,
            background: tc.surface,
            border: `1px solid ${tc.hairline}`,
            borderRadius: RADIUS.lg,
            padding: `${SPACE.xl}px ${SPACE.lg}px`,
            textAlign: "center",
          },
        },
        React.createElement(
          "span",
          {
            style: {
              width: 40,
              height: 40,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 16,
              color: info.fg,
              background: info.bg,
              border: `1px solid ${info.border}`,
              flex: "none",
            },
          },
          "◇",
        ),
        React.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text2 } },
          hint,
        ),
        React.createElement(TaskPicker, {
          sessionId,
          cwd,
          tasks: data.tasks ?? [],
          archiveTotal: data.archiveTotal ?? 0,
          currentTaskId: null,
          taskSource: null,
          mutation: data.mutation ?? null,
        }),
      ),
    );
  }

  const attention = data.attention ?? [];
  const hasRealItems = attention.some((a) => a.severity !== "ok");
  const chain = data.chain ?? [];
  const gates = data.gates ?? {};

  const taskStatus = TASK_STATUS[data.task.status];
  const st = statusTint(taskStatus?.kind ?? "neutral");
  const warnTint = statusTint("warn");
  const phase = data.phase ?? null;
  // R11 段位卡片 payload. A stale host (pre-phases shape) leaves this
  // undefined/null — the panel then falls back to the phase-driven stepper and
  // hides cards rather than crashing on the old contract. An empty array is the
  // no-task/edge shape: render the new stepper tree with no cards, NOT the old
  // track (falsy-vs-empty distinction).
  const phases = Array.isArray(data.phases) ? data.phases : null;

  // 续作草稿 (US-006): setDraft via the host channel → clipboard copy + note
  // → rail draft slot with the full text. Never sends anything itself.
  const onResumeDraft = async () => {
    const t = data.task;
    const archived = t.source === "manual-archive";
    const text = buildResumeDraft({
      id: t.id,
      title: t.dirName ?? t.id,
      status: t.status,
      archived,
      dir: archived ? `.trellis/tasks/archive/${t.dirName ?? t.id}` : null,
    });
    try {
      const sessions = typeof props.getSessions === "function" ? props.getSessions() : null;
      const info =
        sessions && typeof sessions.provideInfo === "function"
          ? sessions.provideInfo(sessionId)
          : null;
      const setDraft =
        info?.props?.inputActions &&
        typeof info.props.inputActions.setDraft === "function"
          ? info.props.inputActions.setDraft
          : null;
      if (setDraft) {
        setDraft(text);
        flashDraftNote("草稿已写入输入框");
        return;
      }
    } catch {
      // fall through to the clipboard degrade
    }
    const result = await copyText(text);
    if (result !== "failed") {
      flashDraftNote("草稿已复制，粘贴到输入框");
      return;
    }
    openRail({ type: "draft", text });
  };

  return React.createElement(
    "div",
    {
      className: "tc-scroll",
      style: {
        position: "relative", // anchor for the absolute detail rail (US-004)
        maxWidth: 860,
        margin: "0 auto",
        padding: `${SPACE.xl}px 8px`,
        overflowY: "auto",
        height: "100%",
      },
    },
    // Header hero: eyebrow + status dot + title-style picker + status pill
    React.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          flexWrap: "nowrap",
          gap: SPACE.md,
          borderBottom: `1px solid ${tc.hairline}`,
          paddingBottom: SPACE.lg,
          marginBottom: SPACE.lg,
        },
      },
      React.createElement(
        "div",
        { style: { minWidth: 0 } },
        React.createElement(
          "div",
          {
            style: {
              fontSize: FONT.micro,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: tc.text3,
            },
          },
          "TRELLIS WORKFLOW",
        ),
        React.createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: SPACE.sm,
              marginTop: SPACE.xs,
            },
          },
          React.createElement("span", {
            title: data.task.status ?? undefined,
            style: {
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: st.fg,
              flex: "none",
            },
          }),
          React.createElement(TaskPicker, {
            sessionId,
            cwd,
            tasks: data.tasks ?? [],
            archiveTotal: data.archiveTotal ?? 0,
            currentTaskId: data.task.id,
            taskSource: data.task.source,
            mutation: data.mutation ?? null,
          }),
          taskStatus
            ? React.createElement(
                "span",
                {
                  style: {
                    fontSize: FONT.micro,
                    borderRadius: RADIUS.pill,
                    padding: "1px 8px",
                    color: st.fg,
                    background: st.bg,
                    border: `1px solid ${st.border}`,
                    flex: "none",
                    whiteSpace: "nowrap",
                  },
                },
                taskStatus.label,
              )
            : null,
          data.task.source === "manual"
            ? React.createElement(
                "span",
                {
                  style: {
                    fontSize: FONT.micro,
                    borderRadius: RADIUS.pill,
                    padding: "1px 8px",
                    color: tc.text3,
                    border: `1px solid ${tc.hairline}`,
                    flex: "none",
                    whiteSpace: "nowrap",
                  },
                },
                "手动",
              )
            : null,
          // 任务详情 (08-27-task-card-content US-004): opens the rail's task
          // slot — AC checklist progress (self-drawn rows), Goal excerpt and
          // the developer's journal snippets. Read-only view.
          React.createElement(
            "button",
            {
              type: "button",
              className: "tc-chip",
              onClick: () => openRail({ type: "task" }),
              title: "在侧栏查看任务详情：验收进度 / Goal 摘要 / journal 摘录",
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                borderRadius: RADIUS.pill,
                padding: "3px 10px",
                font: "inherit",
                fontSize: FONT.body,
                border: `1px solid ${tc.hairline}`,
                background: "transparent",
                color: tc.text2,
                cursor: "pointer",
                flex: "none",
                whiteSpace: "nowrap",
              },
            },
            "任务详情",
          ),
          // 续作草稿 (US-006): write the resume context into the chat input
          // draft (host channel) with clipboard/rail degrades. Never sends.
          React.createElement(
            "button",
            {
              type: "button",
              className: "tc-chip",
              onClick: onResumeDraft,
              title: data.task.source === "manual-archive"
                ? "把归档任务的续作上下文写进输入框草稿（降级：复制到剪贴板）"
                : "把当前任务的续作上下文写进输入框草稿（降级：复制到剪贴板）",
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                borderRadius: RADIUS.pill,
                padding: "3px 10px",
                font: "inherit",
                fontSize: FONT.body,
                border: `1px solid ${tc.hairline}`,
                background: "transparent",
                color: tc.text2,
                cursor: "pointer",
                flex: "none",
                whiteSpace: "nowrap",
              },
            },
            "续作草稿",
          ),
          draftNote
            ? React.createElement(
                "span",
                { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
                draftNote,
              )
            : null,
        ),
      ),
      React.createElement(RefreshControl, { snap }),
    ),
    // 进度
    React.createElement(
      Card,
      {
        title: "进度",
        // Meta compound `${label}·${subLabel}` (e.g. 执行·质量检查); the
        // done sub-state collapses to 已完成 (AC15). Stale-payload fallback:
        // no subLabel → bare label.
        meta: phase
          ? React.createElement(
              "span",
              null,
              `${
                phase.subState === "done"
                  ? "已完成"
                  : phase.subLabel
                    ? `${phase.label}·${phase.subLabel}`
                    : phase.label
              } · 最近活动 ${phase.minutesIdle ?? "?"} 分钟前`,
              phase.stalled
                ? React.createElement(
                    "span",
                    { style: { color: warnTint.fg } },
                    " · 疑似卡住",
                  )
                : null,
            )
          : null,
      },
      // US-004 current-task summary line: `🧪 N cases（净增 X）` — only when
      // the current task's report.json testStats is present; X omitted when
      // addedCases is absent. Never a batch read (D4: current task only).
      React.createElement(TestSummaryLine, { testStats: data.testData?.testStats }),
      // 08-31 US-001: findings summary line — only when the current task's
      // report.json carries the findings projection; null → row hidden.
      React.createElement(FindingsSummaryLine, { findings: data.testData?.findings }),
      // 段位卡片形态：stepper 列位与下方卡片一一对齐 + 每段一张卡（全段
      // 进度常显）；旧 payload（无 phases）退回 phase 驱动的 stepper。
      // phases:[]（no-task 边界）走新分支但不渲染空 stepper/cards。
      phases
        ? React.createElement(
            React.Fragment,
            null,
            phases.length > 0 ? React.createElement(PhaseStepper, { phases }) : null,
            phases.length > 0
              ? React.createElement(PhaseCards, {
                  phases,
                  cwd,
                  // dirName (NOT task.id): the artifact file path needs the
                  // REAL directory name — meta.id often differs. Stale
                  // payloads without dirName fall back to the id.
                  taskDir: data.task.dirName ?? data.task.id,
                  taskId: data.task.id,
                  // workspaces service (R12 直开二次升级): captured once in
                  // apply(ctx) via ctx.get("workspaces"), threaded down for
                  // openPath; null → artifact badges degrade to /api/artifact.
                  workspaces: props.workspaces ?? null,
                  // 产物预览 (US-005): 预览 mini-button → rail artifact slot
                  onPreviewArtifact: (name) => openRail({ type: "artifact", name }),
                })
              : null,
          )
        : React.createElement(ProgressTrack, { phase }),
      chain.length > 0
        ? React.createElement(
            "div",
            {
              style: {
                display: "flex",
                flexWrap: "wrap",
                gap: SPACE.sm,
                alignItems: "flex-start",
                marginTop: SPACE.md,
              },
            },
            chain.map((node) =>
              // chip click opens the rail's verify slot (US-004 — the old
              // inline expansion path is gone)
              React.createElement(ChainChip, {
                key: node.nodeId,
                node,
                onOpen: (n) => openRail({ type: "verify", node: n }),
              }),
            ),
          )
        : null,
      // 实时执行条 (US-001): below the progress track, only when the host
      // reports live.available; entry click opens the rail's subagent slot.
      React.createElement(LiveStrip, {
        live: data.live ?? null,
        onOpenSubagent: (entry) => openRail({ type: "subagent", entry }),
      }),
    ),
    // 需要你介入
    React.createElement(
      Card,
      { title: "需要你介入" },
      React.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.sm } },
        hasRealItems
          ? attention
              .filter((a) => a.severity !== "ok")
              .map((a, i) => React.createElement(AttentionItem, { key: i, item: a }))
          : React.createElement(AllClearCard, {
              item: attention.find((a) => a.severity === "ok") ?? null,
              phase,
            }),
      ),
    ),
    // 最近动态
    React.createElement(
      Card,
      { title: "最近动态" },
      React.createElement(Timeline, { rows: data.activity ?? [] }),
    ),
    // 测试统计 + 归因后验 (08-28-test-data-dashboard US-003/006): rendered
    // only when the route sent a testData section; absent → no card at all.
    React.createElement(TestStatsCard, { testData: data.testData ?? null }),
    // 08-31 findings 卡 + SQL 双证据行 (US-001/002): rendered only when the
    // route sent the respective projection; absent → no card at all.
    React.createElement(FindingsCard, { testData: data.testData ?? null }),
    React.createElement(SqlReviewLine, { sqlReviews: data.testData?.sqlReviews ?? null }),
    // spec / skill 使用 (08-27-usage-telemetry US-003): in-memory per-session
    // usage section; renders only when the host sent one (trellis payloads),
    // with explicit empty states inside.
    data.usage
      ? React.createElement(UsageBlock, { usage: data.usage })
      : null,
    // 门禁与基线（默认折叠）
    React.createElement(GateDetails, {
      events: data.recentEvents ?? [],
      gates,
      baseline: data.baseline ?? null,
    }),
    // 详情侧栏 (US-004): absolute overlay inside this container; keyed by
    // railFresh so the slide-in animation only replays on a fresh open.
    rail
      ? React.createElement(DetailRail, {
          key: railFresh,
          content: rail,
          onClose: closeRail,
          cwd,
          taskId: data.task.id,
          // task content slot (08-27-task-card-content): the /api/status
          // task projection (ac/description) + workspace journal snippets.
          task: data.task,
          workspaceSessions: data.workspaceSessions ?? null,
        })
      : null,
  );
}
