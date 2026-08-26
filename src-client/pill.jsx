/**
 * Status pill — registered into conversation.session.header.actions.
 * Visual layer shares the panel's design tokens (src-client/theme.js);
 * no raw color literals here (PRD R9 / AC14).
 */
import React from "react";
import { useStore, useSessionFacts, usePolling } from "./hooks.js";
import { RADIUS, FONT, tc, statusTint } from "./theme.js";

/** Health → statusTint kind (grey degrades to the neutral tint). */
const HEALTH_TINT = {
  green: "ok",
  red: "critical",
  yellow: "warn",
  grey: "neutral",
};

function healthOf(data) {
  if (!data || data.trellis === false) return "grey";
  if (data.task == null) return "grey"; // no bound task → grey "No task" state
  const critical = (data.attention ?? []).some((a) => a.severity === "critical");
  const warning = (data.attention ?? []).some((a) => a.severity === "warning");
  if (critical) return "red";
  if (warning) return "yellow";
  return "green";
}

function phaseLabel(data) {
  // pillLabel = compound 阶段·子状态 word (R4① / AC15, e.g. 执行·检查);
  // the plain-label fallback keeps stale payloads (pre-realign host)
  // rendering correctly.
  return data?.phase?.pillLabel ?? data?.phase?.label ?? null;
}

function pendingCount(data) {
  // ⚠N counts items that NEED intervention (critical + warning) — the
  // design.md §4 counting rule (08-26-flowglass-borrow): llm-retry and
  // generation-interrupted are warning-tier and count; info items
  // (agent-running, phase-map-drift) are informational and do NOT.
  return (data?.attention ?? []).filter(
    (a) => a.severity === "critical" || a.severity === "warning",
  ).length;
}

export function StatusPill(props) {
  const { sessionId, cwd } = useSessionFacts(props);
  usePolling({ cwd, sessionId });
  const snap = useStore();
  const data = cwd ? snap.data : null;

  if (!cwd) return null; // not a readable session context
  // fetch failure: keep the last good payload but turn the dot grey
  const failed = Boolean(snap.failed);
  if (data && data.trellis === false) return null; // non-Trellis workspace: invisible

  const health = failed ? "grey" : healthOf(data);
  const label = failed ? "—" : phaseLabel(data) ?? (data ? "无活动任务" : "…");
  const count = pendingCount(data);

  const dotTint = statusTint(HEALTH_TINT[health] ?? "neutral");
  const badgeTint = statusTint(health === "red" ? "critical" : "warn");

  return React.createElement(
    "button",
    {
      type: "button",
      title: `Trellis 工作流状态${count ? ` · ${count} 项待介入` : ""}`,
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: RADIUS.pill,
        border: `1px solid ${tc.hairline}`,
        background: tc.surface,
        color: tc.text2,
        font: "inherit",
        fontSize: 11.5,
        cursor: "default",
        opacity: failed ? 0.55 : 1, // failed fetch → reduced emphasis
      },
    },
    React.createElement("span", {
      "data-trellis-health": health,
      style: {
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: dotTint.fg,
        flex: "none",
      },
    }),
    React.createElement("span", { style: { whiteSpace: "nowrap" } }, label),
    count > 0
      ? React.createElement(
          "span",
          {
            style: {
              fontSize: FONT.micro,
              fontWeight: 600,
              borderRadius: RADIUS.pill,
              padding: "0 6px",
              color: badgeTint.fg,
              background: badgeTint.bg,
              flex: "none",
            },
          },
          `⚠${count}`,
        )
      : null,
  );
}
