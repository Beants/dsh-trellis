/**
 * dsh-trellis browser half — apply(ctx) registers the pill, the
 * "trellis workflow" view tab, and the Settings → Plugins tab. Built by
 * scripts/build-client.mjs into lib/client.js (lazy-CJS factory bundle
 * consumed by the DSH web shell).
 */
import React from "react";
import { StatusPill } from "./pill.jsx";
import { WorkflowPanel } from "./panel.jsx";
import { TrellisSettingsTab } from "./settings-tab.jsx";
import { TrellisBoundary, DebugBox } from "./boundary.jsx";

// US-005 probe surface: exporting the guarded resolver lets the build smoke
// (scripts/smoke-client.mjs, IT-006) verify both degrade paths against the
// committed artifact without a browser.
export { getMarkdownText } from "./md-renderer.js";

export const inject = ["slots", "settingsScope"];

/** Settings namespace served by the host half (lib/settings.js). */
const SETTINGS_NS = "dsh-trellis";

export function apply(ctx) {
  // Defensive service getter: a missing service, an unmounted-yet provider,
  // or API drift all degrade to null instead of throwing (same stance as the
  // workspaces capture below).
  const safeGet = (name) => {
    try {
      return typeof ctx?.get === "function" ? ctx.get(name) : null;
    } catch {
      return null;
    }
  };
  // R12 直开二次升级: the workspaces service carries openPath, the native
  // open-in-editor channel the in-chat Edit chip uses (openFile → openPath →
  // RPC host.openPath → open/explorer/xdg-open). Provider since dsh 0.1.2-rc.1
  // is @deepseek-ai/dsh-api-workspace-controller (the old monolithic
  // dsh-client-runtime was decomposed; slots now live in
  // dsh-client-ui-renderer — both core shell modules, zero new deps).
  // Captured ONCE here; defensive null when ctx.get is missing,
  // the service isn't mounted yet, or the API drifts — the panel then
  // degrades artifact badges to the /api/artifact text link.
  const workspaces = safeGet("workspaces");

  // US-006 (08-26-flowglass-borrow): sessions service accessor for the
  // resume-draft button. LAZY by design — the panel calls getSessions() on
  // each click, so a service that mounts after this plugin applies is still
  // found (unlike the one-shot workspaces capture above).
  const getSessions = () => safeGet("sessions");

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
            ? React.createElement(WorkflowPanel, { ...props, workspaces, getSessions })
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

  // Settings → Plugins tab (id must be unique within the settings.plugins.tab
  // slot; the framework renders one top-level tab per registered entry).
  // Data flows through the settingsScope service (provided by
  // dsh-client-ui-settings, declared in package.json dsh.client.inject): the
  // bound scope reads the dsh-trellis namespace mirror and writes via
  // revision-checked mutate. Defensive: if the service is absent in some
  // deployment, skip the tab — pill and view tab stay functional.
  const settingsScope =
    typeof ctx?.get === "function"
      ? (() => {
          try {
            return ctx.get("settingsScope");
          } catch {
            return null;
          }
        })()
      : null;
  if (settingsScope && typeof settingsScope.bind === "function") {
    const scope = settingsScope.bind({ namespace: SETTINGS_NS });
    // Top-level entry in the settings LEFT NAV (settings.section slot — the
    // same slot "general"(0) / "plugins"(15) / "agent-presets"(20) use), not
    // a nested tab under the 插件 group. The section seat receives composed
    // shell props ({ close, … }) which we ignore — TrellisSettingsTab is
    // self-contained via the bound scope.
    ctx.slots.inject("settings.section", () =>
      ctx.slots.register(
        {
          name: "settings.section",
          id: "dsh-trellis",
          order: 25,
          label: () => "Trellis 工作流",
        },
        function SettingsSeat() {
          return React.createElement(
            TrellisBoundary,
            null,
            React.createElement(TrellisSettingsTab, { scope }),
          );
        },
      ),
    );
  }
}
