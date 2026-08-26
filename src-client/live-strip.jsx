/**
 * LiveStrip — the「实时执行」strip under the progress track (US-001 AC6,
 * 08-26-flowglass-borrow). Renders only when payload.live?.available is
 * true; a null / available=false / absent `live` section renders NOTHING
 * (US-001 AC7) — including when liveExecution:false omits the key entirely.
 *
 * Durations tick CLIENT-side (Date.now() - startedMs, 1s interval that keeps
 * running between polls) so a running subagent's clock never freezes for 5s.
 * Entry click → the detail rail (type:"subagent") via onOpenSubagent.
 */
import React from "react";
import { RADIUS, SPACE, FONT, tc, statusTint } from "./theme.js";

const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** "3分12秒" / "45秒" — duration label from milliseconds. */
function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const total = Math.floor(ms / 1000);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m${String(s).padStart(2, "0")}s`;
}

/** 1s ticker, active only while something is running (interval cleaned up). */
function useNow(active) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const AGENT_LABEL = { running: "运行中", idle: "空闲" };

export function LiveStrip({ live, onOpenSubagent }) {
  // Hooks must run unconditionally: `live` can flip between available and
  // unavailable across 5s polls (degradation, liveExecution toggled) — an
  // early return before useNow would change the hook count between renders
  // and crash React ("rendered fewer hooks than expected").
  const entries = Array.isArray(live?.subagents) ? live.subagents : [];
  const anyRunning =
    live?.agentStatus === "running" || entries.some((s) => s.status === "running");
  const now = useNow(anyRunning);
  if (!live || live.available !== true) return null;

  const agentRunning = live.agentStatus === "running";
  const agentTint = statusTint(agentRunning ? "info" : "neutral");

  return React.createElement(
    "div",
    {
      style: {
        marginTop: SPACE.md,
        padding: `${SPACE.md}px ${SPACE.md}px ${SPACE.xs}px`,
        background: tc.surface2,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.md,
      },
    },
    // header: title + agent status badge
    React.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.sm } },
      React.createElement(
        "span",
        { style: { fontSize: FONT.body, fontWeight: 600, color: tc.text2 } },
        "实时执行",
      ),
      live.agentStatus
        ? React.createElement(
            "span",
            {
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: FONT.micro,
                borderRadius: RADIUS.pill,
                padding: "1px 8px",
                color: agentTint.fg,
                background: agentTint.bg,
                border: `1px solid ${agentTint.border}`,
              },
            },
            React.createElement("span", {
              className: agentRunning ? "tc-pulse" : undefined,
              style: {
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: agentRunning ? tc.accent : tc.text3,
                flex: "none",
              },
            }),
            `agent ${AGENT_LABEL[live.agentStatus] ?? live.agentStatus}`,
          )
        : null,
      live.lastActivityAt
        ? React.createElement(
            "span",
            {
              style: {
                marginLeft: "auto",
                fontSize: FONT.micro,
                color: tc.text3,
                fontVariantNumeric: "tabular-nums",
              },
            },
            `最近事件 ${fmtDur(now - live.lastActivityAt)}前`,
          )
        : null,
    ),
    // entries
    entries.length === 0
      ? React.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text3, padding: `${SPACE.xs}px 0 ${SPACE.md}px` } },
          live.agentStatus === "running" ? "agent 正在主会话推进…" : "暂无子代理调用。",
        )
      : React.createElement(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
          entries.map((entry) => {
            const running = entry.status === "running";
            const tint = statusTint(
              entry.status === "error" ? "critical" : entry.status === "done" ? "ok" : "info",
            );
            const dur = running
              ? entry.startedMs != null
                ? now - entry.startedMs
                : null
              : entry.durMs;
            return React.createElement(
              "button",
              {
                key: `${entry.seq}:${entry.startedMs ?? ""}`,
                type: "button",
                className: "tc-row-hover",
                onClick: () => onOpenSubagent && onOpenSubagent(entry),
                title: "点击在侧栏查看详情",
                style: {
                  display: "flex",
                  alignItems: "center",
                  gap: SPACE.sm,
                  padding: `5px ${SPACE.sm}px`,
                  borderRadius: RADIUS.sm,
                  background: "transparent",
                  border: `1px solid ${running ? tint.border : "transparent"}`,
                  color: tc.text,
                  font: "inherit",
                  fontSize: FONT.body,
                  textAlign: "left",
                  cursor: "pointer",
                  minWidth: 0,
                },
              },
              running
                ? React.createElement(
                    "span",
                    {
                      className: "tc-spin",
                      style: { color: tint.fg, fontSize: 11, flex: "none", lineHeight: 1 },
                    },
                    "◐",
                  )
                : React.createElement(
                    "span",
                    { style: { color: tint.fg, fontSize: 11, flex: "none", lineHeight: 1 } },
                    entry.status === "error" ? "✗" : "✓",
                  ),
              React.createElement(
                "span",
                { style: { fontFamily: MONO_STACK, fontSize: 11.5, color: tc.text2, flex: "none" } },
                entry.name ?? "?",
              ),
              entry.kind === "trellis"
                ? React.createElement(
                    "span",
                    {
                      style: {
                        fontSize: FONT.micro,
                        borderRadius: RADIUS.pill,
                        padding: "0 6px",
                        flex: "none",
                        color: tint.fg,
                        background: tint.bg,
                        border: `1px solid ${tint.border}`,
                      },
                    },
                    "trellis",
                  )
                : null,
              entry.steps != null
                ? React.createElement(
                    "span",
                    { style: { fontSize: FONT.micro, color: tc.text3, flex: "none" } },
                    `${entry.steps} 步`,
                  )
                : null,
              entry.currentTool
                ? React.createElement(
                    "span",
                    {
                      style: {
                        fontFamily: MONO_STACK,
                        fontSize: 11,
                        color: tc.text3,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        minWidth: 0,
                        flex: 1,
                      },
                    },
                    entry.currentTool,
                  )
                : React.createElement("span", { style: { flex: 1, minWidth: 0 } }),
              React.createElement(
                "span",
                {
                  style: {
                    fontSize: FONT.micro,
                    color: running ? tc.text2 : tc.text3,
                    fontVariantNumeric: "tabular-nums",
                    flex: "none",
                  },
                },
                fmtDur(dur),
              ),
            );
          }),
        ),
    // degraded one-liner (Observability: 实时数据降级：…)
    Array.isArray(live.degraded) && live.degraded.length > 0
      ? React.createElement(
          "div",
          {
            style: {
              fontSize: FONT.micro,
              color: tc.text3,
              padding: `${SPACE.xs}px 0 ${SPACE.md}px`,
            },
          },
          `实时数据降级：${live.degraded.join("、")}${
            live.parseError ? `（${live.parseError}）` : ""
          }`,
        )
      : null,
  );
}
