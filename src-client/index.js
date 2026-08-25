/**
 * dsh-trellis browser half — apply(ctx) registers the pill and the
 * "trellis workflow" view tab. Built by scripts/build-client.mjs into
 * lib/client.js (lazy-CJS factory bundle consumed by the DSH web shell).
 */
import React from "react";
import { StatusPill } from "./pill.jsx";
import { WorkflowPanel } from "./panel.jsx";
import { TrellisBoundary, DebugBox } from "./boundary.jsx";

export const inject = ["slots"];

export function apply(ctx) {
  // R12 直开二次升级: the workspaces service (provided by the SAME
  // dsh-client-runtime package that hands us ctx.slots — zero new deps)
  // carries openPath, the native open-in-editor channel the in-chat Edit
  // chip uses (openFile → openPath → RPC host.openPath → open/explorer/
  // xdg-open). Captured ONCE here; defensive null when ctx.get is missing,
  // the service isn't mounted yet, or the API drifts — the panel then
  // degrades artifact badges to the /api/artifact text link.
  const workspaces =
    typeof ctx?.get === "function"
      ? (() => {
          try {
            return ctx.get("workspaces");
          } catch {
            return null;
          }
        })()
      : null;

  // Full view, rendered beside「对话」「轨迹」(trajectory uses order 10)
  ctx.slots.inject("conversation.view", () =>
    ctx.slots.register(
      {
        name: "conversation.view",
        id: "trellis-workflow",
        order: 20,
        label: () => "trellis workflow",
      },
      function PanelSeat(props) {
        // The framework hands session-scoped entries a standard kit
        // (sessionId, useSession, useSessions, …). When it is missing — an
        // unexpected seat — show visible diagnostics instead of nothing.
        const hasKit = typeof props?.sessionId === "string";
        return React.createElement(
          TrellisBoundary,
          null,
          hasKit
            ? React.createElement(WorkflowPanel, { ...props, workspaces })
            : React.createElement(DebugBox, { props }),
        );
      },
    ),
  );

  // Glanceable status light in the session header action row.
  ctx.slots.inject("conversation.session.header.actions", () =>
    ctx.slots.register(
      { name: "conversation.session.header.actions", id: "trellis-pill" },
      function PillSeat(props) {
        return React.createElement(
          TrellisBoundary,
          null,
          React.createElement(StatusPill, props),
        );
      },
    ),
  );
}
