/**
 * UsageBlock — the「spec / skill 使用」card (08-27-usage-telemetry US-003).
 * Renders the host-side in-memory usage section: recent spec reads (relative
 * path) and skill loads (name), each with its timestamp. Empty arrays render
 * explicit empty-state copy, never a blank card (US-003 AC2).
 *
 * Data rides the existing /api/status poll (usage section) — no extra
 * network request (NFR: 复用既有轮询).
 */
import React from "react";
import { RADIUS, SPACE, FONT, tc } from "./theme.js";

const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** "HH:MM" in the viewer's local timezone; unparseable → raw slice fallback. */
function fmtTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).replace(/^.*T/, "").slice(0, 5);
  const pad2 = (n) => String(n).padStart(2, "0");
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function UsageRow({ children, time }) {
  return React.createElement(
    "div",
    {
      className: "tc-usage-row",
      style: {
        display: "flex",
        alignItems: "center",
        gap: SPACE.sm,
        padding: `3px 0`,
        fontSize: FONT.body,
        color: tc.text,
        minWidth: 0,
      },
    },
    children,
    React.createElement(
      "span",
      {
        style: {
          marginLeft: "auto",
          fontSize: FONT.micro,
          color: tc.text3,
          fontVariantNumeric: "tabular-nums",
          flex: "none",
        },
      },
      fmtTime(time),
    ),
  );
}

/** One labeled list (specs or skills) with its own empty-state line. */
function UsageList({ label, emptyText, children, isEmpty }) {
  return React.createElement(
    "div",
    { style: { minWidth: 0, flex: "1 1 260px" } },
    React.createElement(
      "div",
      { style: { fontSize: FONT.micro, color: tc.text3, marginBottom: SPACE.xs } },
      label,
    ),
    isEmpty
      ? React.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text3 } },
          emptyText,
        )
      : React.createElement(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 2 } },
          children,
        ),
  );
}

/**
 * @param {{usage: {specReads?: Array<{rel?: string, path?: string, at?: string}>,
 *                 skillLoads?: Array<{skill?: string, at?: string}>} | null}} props
 */
export function UsageBlock({ usage }) {
  const specReads = Array.isArray(usage?.specReads) ? usage.specReads : [];
  const skillLoads = Array.isArray(usage?.skillLoads) ? usage.skillLoads : [];
  return React.createElement(
    "section",
    {
      className: "tc-usage",
      style: {
        background: tc.surface,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.lg,
        padding: SPACE.lg,
        marginBottom: SPACE.lg,
      },
    },
    React.createElement(
      "div",
      {
        style: {
          fontSize: FONT.body,
          fontWeight: 600,
          color: tc.text2,
          marginBottom: SPACE.md,
        },
      },
      "spec / skill 使用",
    ),
    React.createElement(
      "div",
      { style: { display: "flex", flexWrap: "wrap", gap: SPACE.lg } },
      React.createElement(
        UsageList,
        { label: "本会话读取的 spec", emptyText: "本会话尚未读取任何 spec", isEmpty: specReads.length === 0 },
        specReads.map((r, i) =>
          React.createElement(
            UsageRow,
            { key: `spec:${i}:${r.rel ?? r.path ?? ""}`, time: r.at },
            React.createElement(
              "span",
              {
                style: {
                  fontFamily: MONO_STACK,
                  fontSize: 11.5,
                  color: tc.text2,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                },
                title: r.path ?? r.rel ?? "",
              },
              r.rel ?? r.path ?? "?",
            ),
          ),
        ),
      ),
      React.createElement(
        UsageList,
        { label: "本会话加载的技能", emptyText: "本会话尚未加载任何技能", isEmpty: skillLoads.length === 0 },
        skillLoads.map((s, i) =>
          React.createElement(
            UsageRow,
            { key: `skill:${i}:${s.skill ?? ""}`, time: s.at },
            React.createElement(
              "span",
              {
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
              s.skill ?? "?",
            ),
          ),
        ),
      ),
    ),
  );
}
