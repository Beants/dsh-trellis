window.__ModuleLoader__.load({
	id: "dsh-trellis",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src-client/index.js
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  getMarkdownText: () => getMarkdownText,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react9 = __toESM(require("react"), 1);

// src-client/pill.jsx
var import_react2 = __toESM(require("react"), 1);

// src-client/hooks.js
var import_react = require("react");

// src-client/store.js
var snapshot = { data: null, failed: false, updatedAt: null };
function getSnapshot() {
  return snapshot;
}
var listeners = /* @__PURE__ */ new Set();
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function commit({ data, failed }) {
  const updatedAt = failed ? snapshot.updatedAt : Date.now();
  snapshot = { data, failed, updatedAt };
  for (const listener of listeners) listener();
}
var getCwd = () => null;
var getSessionId = () => null;
var getTaskIdOverride = () => null;
function storageKey(sessionId) {
  return `trellis-card:taskId:${sessionId}`;
}
function setTaskId(sessionId, taskId) {
  if (!sessionId) return;
  try {
    if (taskId) {
      sessionStorage.setItem(storageKey(sessionId), taskId);
    } else {
      sessionStorage.removeItem(storageKey(sessionId));
    }
  } catch {
  }
}
function refreshNow() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  fetchOnce();
}
async function fetchArchivePage({ cwd, limit = 10, offset = 0 }) {
  const params = new URLSearchParams({
    cwd,
    limit: String(limit),
    offset: String(offset)
  });
  const res = await fetch(`/trellis-card/api/archive?${params.toString()}`, {
    headers: { accept: "application/json" }
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const payload = await res.json();
  if (payload == null || typeof payload !== "object" || !Array.isArray(payload.groups) || typeof payload.total !== "number") {
    throw new Error("bad archive payload");
  }
  return payload;
}
async function setCurrentTask({ cwd, sessionId, taskId }) {
  const res = await fetch("/trellis-card/set-current-task", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ workspacePath: cwd, sessionId, taskId })
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
  }
  if (!res.ok || !payload || payload.ok !== true) {
    throw new Error(payload?.error || `status ${res.status}`);
  }
  return payload;
}
var inFlight = false;
async function fetchOnce() {
  if (inFlight) return;
  const cwd = getCwd();
  if (!cwd) return;
  inFlight = true;
  try {
    const params = new URLSearchParams({ cwd });
    const sessionId = getSessionId();
    if (sessionId) params.set("sessionId", sessionId);
    const taskIdOverride = getTaskIdOverride();
    if (taskIdOverride) params.set("taskId", taskIdOverride);
    const res = await fetch(`/trellis-card/api/status?${params.toString()}`, {
      headers: { accept: "application/json" }
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const payload = await res.json();
    commit({ data: payload.trellis === false ? { trellis: false } : payload, failed: false });
  } catch {
    commit({ data: snapshot.data, failed: true });
  } finally {
    inFlight = false;
  }
}
function startPolling({ getCwd: nextGetCwd, getSessionId: nextGetSessionId, intervalMs = 5e3 } = {}) {
  if (nextGetCwd) getCwd = nextGetCwd;
  if (nextGetSessionId) getSessionId = nextGetSessionId;
  getTaskIdOverride = () => {
    const sid = getSessionId();
    if (!sid) return null;
    try {
      return sessionStorage.getItem(storageKey(sid));
    } catch {
      return null;
    }
  };
  const state = { started: false };
  const tick = () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    fetchOnce();
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  return () => {
    clearInterval(timer);
  };
}

// src-client/hooks.js
function useStore() {
  return (0, import_react.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
}
var absentHook = () => null;
function useSessionFacts(props) {
  const sessionId = props?.sessionId ?? null;
  const useSession = typeof props?.useSession === "function" ? props.useSession : absentHook;
  const useSessions = typeof props?.useSessions === "function" ? props.useSessions : absentHook;
  let fromState = null;
  let fromList = null;
  try {
    fromState = useSession((s) => s && typeof s.cwd === "string" ? s.cwd : null);
  } catch {
    fromState = null;
  }
  try {
    fromList = useSessions((s) => {
      const record = s?.byId?.[sessionId];
      return record && typeof record.cwd === "string" ? record.cwd : null;
    });
  } catch {
    fromList = null;
  }
  return { sessionId, cwd: fromState ?? fromList ?? null };
}
function usePolling({ cwd, sessionId }) {
  const startedRef = (0, import_react.useRef)(false);
  (0, import_react.useEffect)(() => {
    if (!startedRef.current && cwd) {
      startPolling({
        getCwd: () => cwd,
        getSessionId: () => sessionId ?? ""
      });
      startedRef.current = true;
    }
  }, [cwd, sessionId]);
}

// src-client/theme.js
var RADIUS = { sm: 6, md: 10, lg: 14, pill: 999 };
var SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
var FONT = { micro: 10.5, body: 12.5, title: 15 };
function detectTheme() {
  try {
    if (typeof document === "undefined") return "light";
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s]+([\d.]+))?\)/.exec(String(bg ?? ""));
      if (!m) continue;
      if (m[4] != null && Number(m[4]) <= 0) continue;
      const luminance = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      return luminance < 0.5 ? "dark" : "light";
    }
  } catch {
  }
  return "light";
}
var THEME = detectTheme();
function buildTokens(theme) {
  if (theme === "dark") {
    return {
      surface: "rgba(255,255,255,0.03)",
      surface2: "rgba(255,255,255,0.07)",
      hairline: "rgba(255,255,255,0.09)",
      text: "rgba(255,255,255,0.92)",
      text2: "rgba(255,255,255,0.64)",
      text3: "rgba(255,255,255,0.42)",
      accent: "#7aa2ff",
      accentSoft: "#7aa2ff26"
    };
  }
  return {
    surface: "#ffffff",
    surface2: "#f5f6f8",
    hairline: "rgba(15,23,42,0.10)",
    text: "rgba(15,23,42,0.92)",
    text2: "rgba(15,23,42,0.62)",
    text3: "rgba(15,23,42,0.44)",
    accent: "#2563eb",
    accentSoft: "#2563eb1a"
  };
}
var tc = buildTokens(THEME);
var STATUS_HUES = {
  ok: { dark: "#34d399", light: "#059669" },
  warn: { dark: "#fbbf24", light: "#b45309" },
  critical: { dark: "#f87171", light: "#dc2626" },
  info: { dark: "#60a5fa", light: "#2563eb" }
};
function statusTint(kind) {
  const entry = STATUS_HUES[kind];
  if (!entry) return { fg: tc.text2, bg: tc.surface2, border: tc.hairline };
  const hue = THEME === "dark" ? entry.dark : entry.light;
  return { fg: hue, bg: `${hue}1a`, border: `${hue}38` };
}
function ensureStyles() {
  try {
    if (typeof document === "undefined") return;
    if (document.getElementById("trellis-card-css")) return;
    const style = document.createElement("style");
    style.id = "trellis-card-css";
    style.textContent = [
      ".tc-iconbtn{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;padding:0;background:transparent;border:1px solid transparent;border-radius:999px;color:inherit;font:inherit;font-size:12.5px;cursor:pointer;transition:background .15s,border-color .15s;}",
      `.tc-iconbtn:hover{background:${tc.surface2}!important;border-color:${tc.hairline}!important;}`,
      ".tc-titleselect{appearance:none;-webkit-appearance:none;background:transparent;border:none;outline:none;cursor:pointer;transition:box-shadow .15s;}",
      `.tc-titleselect:hover,.tc-titleselect:focus{box-shadow:0 1px 0 0 ${tc.hairline}!important;}`,
      ".tc-chip{cursor:pointer;transition:background .15s,border-color .15s,color .15s;}",
      `.tc-chip:not(.is-muted):hover{background:${tc.surface2}!important;}`,
      ".tc-chip.is-muted{cursor:default;}",
      ".tc-row-hover{transition:background .12s;}",
      `.tc-row-hover:hover{background:${tc.surface2}!important;}`,
      ".tc-pulse{animation:tc-pulse 2s infinite;}",
      `@keyframes tc-pulse{0%{box-shadow:0 0 0 0 ${tc.accent}40;}70%{box-shadow:0 0 0 8px ${tc.accent}00;}100%{box-shadow:0 0 0 0 ${tc.accent}00;}}`,
      `.tc-scroll{scrollbar-width:thin;scrollbar-color:${tc.hairline} transparent;}`,
      ".tc-scroll::-webkit-scrollbar{width:8px;height:8px;}",
      ".tc-scroll::-webkit-scrollbar-track{background:transparent;}",
      `.tc-scroll::-webkit-scrollbar-thumb{background:${tc.hairline};border-radius:999px;}`,
      // R11 segment cards (design/progress-cards.html): the base column
      // count stays INLINE (gridTemplateColumns) so a CSP that blocks this
      // stylesheet still renders columns — only the narrow-screen
      // single-column fallback lives here, because media queries cannot be
      // expressed inline. !important beats the inline column count.
      ".tc-phase-cols{display:grid;gap:12px;}",
      "@media(max-width:720px){.tc-phase-cols{grid-template-columns:1fr!important;}}",
      // 产物直开 links (R12/AC19): hover lifts the whole pill via a
      // brightness filter — theme-agnostic, introduces no extra color
      // literals, and the tinted border/background/glyph shift together.
      ".tc-art-link{transition:filter .15s;}",
      ".tc-art-link:hover{filter:brightness(1.15);}",
      // Detail rail (08-26-flowglass-borrow US-004): first-open slide-in.
      // The parent mounts DetailRail with key={freshKey} that only changes
      // on closed→open transitions, so the animation never replays on poll
      // re-renders. Enhancement-only — the rail is fully visible without it.
      ".tc-rail-in{animation:tc-rail-in .18s ease-out;}",
      "@keyframes tc-rail-in{from{transform:translateX(14px);opacity:0;}to{transform:translateX(0);opacity:1;}}",
      // LiveStrip running-entry spinner (US-006/IT-101 visual active state).
      ".tc-spin{display:inline-block;animation:tc-spin 1s linear infinite;}",
      "@keyframes tc-spin{to{transform:rotate(360deg);}}"
    ].join("\n");
    document.head.appendChild(style);
  } catch {
  }
}

// src-client/pill.jsx
var HEALTH_TINT = {
  green: "ok",
  red: "critical",
  yellow: "warn",
  grey: "neutral"
};
function healthOf(data) {
  if (!data || data.trellis === false) return "grey";
  if (data.task == null) return "grey";
  const critical = (data.attention ?? []).some((a) => a.severity === "critical");
  const warning = (data.attention ?? []).some((a) => a.severity === "warning");
  if (critical) return "red";
  if (warning) return "yellow";
  return "green";
}
function phaseLabel(data) {
  return data?.phase?.pillLabel ?? data?.phase?.label ?? null;
}
function pendingCount(data) {
  return (data?.attention ?? []).filter(
    (a) => a.severity === "critical" || a.severity === "warning"
  ).length;
}
function StatusPill(props) {
  const { sessionId, cwd } = useSessionFacts(props);
  usePolling({ cwd, sessionId });
  const snap = useStore();
  const data = cwd ? snap.data : null;
  if (!cwd) return null;
  const failed = Boolean(snap.failed);
  if (data && data.trellis === false) return null;
  const health = failed ? "grey" : healthOf(data);
  const label = failed ? "\u2014" : phaseLabel(data) ?? (data ? "\u65E0\u6D3B\u52A8\u4EFB\u52A1" : "\u2026");
  const count = pendingCount(data);
  const dotTint = statusTint(HEALTH_TINT[health] ?? "neutral");
  const badgeTint = statusTint(health === "red" ? "critical" : "warn");
  return import_react2.default.createElement(
    "button",
    {
      type: "button",
      title: `Trellis \u5DE5\u4F5C\u6D41\u72B6\u6001${count ? ` \xB7 ${count} \u9879\u5F85\u4ECB\u5165` : ""}`,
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
        opacity: failed ? 0.55 : 1
        // failed fetch → reduced emphasis
      }
    },
    import_react2.default.createElement("span", {
      "data-trellis-health": health,
      style: {
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: dotTint.fg,
        flex: "none"
      }
    }),
    import_react2.default.createElement("span", { style: { whiteSpace: "nowrap" } }, label),
    count > 0 ? import_react2.default.createElement(
      "span",
      {
        style: {
          fontSize: FONT.micro,
          fontWeight: 600,
          borderRadius: RADIUS.pill,
          padding: "0 6px",
          color: badgeTint.fg,
          background: badgeTint.bg,
          flex: "none"
        }
      },
      `\u26A0${count}`
    ) : null
  );
}

// src-client/panel.jsx
var import_react6 = __toESM(require("react"), 1);

// src-client/live-strip.jsx
var import_react3 = __toESM(require("react"), 1);
var MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "\u2014";
  const total = Math.floor(ms / 1e3);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m${String(s).padStart(2, "0")}s`;
}
function useNow(active) {
  const [now, setNow] = import_react3.default.useState(() => Date.now());
  import_react3.default.useEffect(() => {
    if (!active) return void 0;
    const id = setInterval(() => setNow(Date.now()), 1e3);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
var AGENT_LABEL = { running: "\u8FD0\u884C\u4E2D", idle: "\u7A7A\u95F2" };
function LiveStrip({ live, onOpenSubagent }) {
  const entries = Array.isArray(live?.subagents) ? live.subagents : [];
  const anyRunning = live?.agentStatus === "running" || entries.some((s) => s.status === "running");
  const now = useNow(anyRunning);
  if (!live || live.available !== true) return null;
  const agentRunning = live.agentStatus === "running";
  const agentTint = statusTint(agentRunning ? "info" : "neutral");
  return import_react3.default.createElement(
    "div",
    {
      style: {
        marginTop: SPACE.md,
        padding: `${SPACE.md}px ${SPACE.md}px ${SPACE.xs}px`,
        background: tc.surface2,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.md
      }
    },
    // header: title + agent status badge
    import_react3.default.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.sm } },
      import_react3.default.createElement(
        "span",
        { style: { fontSize: FONT.body, fontWeight: 600, color: tc.text2 } },
        "\u5B9E\u65F6\u6267\u884C"
      ),
      live.agentStatus ? import_react3.default.createElement(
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
            border: `1px solid ${agentTint.border}`
          }
        },
        import_react3.default.createElement("span", {
          className: agentRunning ? "tc-pulse" : void 0,
          style: {
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: agentRunning ? tc.accent : tc.text3,
            flex: "none"
          }
        }),
        `agent ${AGENT_LABEL[live.agentStatus] ?? live.agentStatus}`
      ) : null,
      live.lastActivityAt ? import_react3.default.createElement(
        "span",
        {
          style: {
            marginLeft: "auto",
            fontSize: FONT.micro,
            color: tc.text3,
            fontVariantNumeric: "tabular-nums"
          }
        },
        `\u6700\u8FD1\u4E8B\u4EF6 ${fmtDur(now - live.lastActivityAt)}\u524D`
      ) : null
    ),
    // entries
    entries.length === 0 ? import_react3.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3, padding: `${SPACE.xs}px 0 ${SPACE.md}px` } },
      live.agentStatus === "running" ? "agent \u6B63\u5728\u4E3B\u4F1A\u8BDD\u63A8\u8FDB\u2026" : "\u6682\u65E0\u5B50\u4EE3\u7406\u8C03\u7528\u3002"
    ) : import_react3.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
      entries.map((entry) => {
        const running = entry.status === "running";
        const tint = statusTint(
          entry.status === "error" ? "critical" : entry.status === "done" ? "ok" : "info"
        );
        const dur = running ? entry.startedMs != null ? now - entry.startedMs : null : entry.durMs;
        return import_react3.default.createElement(
          "button",
          {
            key: `${entry.seq}:${entry.startedMs ?? ""}`,
            type: "button",
            className: "tc-row-hover",
            onClick: () => onOpenSubagent && onOpenSubagent(entry),
            title: "\u70B9\u51FB\u5728\u4FA7\u680F\u67E5\u770B\u8BE6\u60C5",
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
              minWidth: 0
            }
          },
          running ? import_react3.default.createElement(
            "span",
            {
              className: "tc-spin",
              style: { color: tint.fg, fontSize: 11, flex: "none", lineHeight: 1 }
            },
            "\u25D0"
          ) : import_react3.default.createElement(
            "span",
            { style: { color: tint.fg, fontSize: 11, flex: "none", lineHeight: 1 } },
            entry.status === "error" ? "\u2717" : "\u2713"
          ),
          import_react3.default.createElement(
            "span",
            { style: { fontFamily: MONO_STACK, fontSize: 11.5, color: tc.text2, flex: "none" } },
            entry.name ?? "?"
          ),
          entry.kind === "trellis" ? import_react3.default.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                borderRadius: RADIUS.pill,
                padding: "0 6px",
                flex: "none",
                color: tint.fg,
                background: tint.bg,
                border: `1px solid ${tint.border}`
              }
            },
            "trellis"
          ) : null,
          entry.steps != null ? import_react3.default.createElement(
            "span",
            { style: { fontSize: FONT.micro, color: tc.text3, flex: "none" } },
            `${entry.steps} \u6B65`
          ) : null,
          entry.currentTool ? import_react3.default.createElement(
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
                flex: 1
              }
            },
            entry.currentTool
          ) : import_react3.default.createElement("span", { style: { flex: 1, minWidth: 0 } }),
          import_react3.default.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                color: running ? tc.text2 : tc.text3,
                fontVariantNumeric: "tabular-nums",
                flex: "none"
              }
            },
            fmtDur(dur)
          )
        );
      })
    ),
    // degraded one-liner (Observability: 实时数据降级：…)
    Array.isArray(live.degraded) && live.degraded.length > 0 ? import_react3.default.createElement(
      "div",
      {
        style: {
          fontSize: FONT.micro,
          color: tc.text3,
          padding: `${SPACE.xs}px 0 ${SPACE.md}px`
        }
      },
      `\u5B9E\u65F6\u6570\u636E\u964D\u7EA7\uFF1A${live.degraded.join("\u3001")}${live.parseError ? `\uFF08${live.parseError}\uFF09` : ""}`
    ) : null
  );
}

// src-client/usage-block.jsx
var import_react4 = __toESM(require("react"), 1);
var MONO_STACK2 = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
function fmtTime(ts) {
  if (!ts) return "\u2014";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).replace(/^.*T/, "").slice(0, 5);
  const pad22 = (n) => String(n).padStart(2, "0");
  return `${pad22(d.getHours())}:${pad22(d.getMinutes())}`;
}
function UsageRow({ children, time }) {
  return import_react4.default.createElement(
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
        minWidth: 0
      }
    },
    children,
    import_react4.default.createElement(
      "span",
      {
        style: {
          marginLeft: "auto",
          fontSize: FONT.micro,
          color: tc.text3,
          fontVariantNumeric: "tabular-nums",
          flex: "none"
        }
      },
      fmtTime(time)
    )
  );
}
function UsageList({ label, emptyText, children, isEmpty }) {
  return import_react4.default.createElement(
    "div",
    { style: { minWidth: 0, flex: "1 1 260px" } },
    import_react4.default.createElement(
      "div",
      { style: { fontSize: FONT.micro, color: tc.text3, marginBottom: SPACE.xs } },
      label
    ),
    isEmpty ? import_react4.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      emptyText
    ) : import_react4.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 2 } },
      children
    )
  );
}
function UsageBlock({ usage }) {
  const specReads = Array.isArray(usage?.specReads) ? usage.specReads : [];
  const skillLoads = Array.isArray(usage?.skillLoads) ? usage.skillLoads : [];
  return import_react4.default.createElement(
    "section",
    {
      className: "tc-usage",
      style: {
        background: tc.surface,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.lg,
        padding: SPACE.lg,
        marginBottom: SPACE.lg
      }
    },
    import_react4.default.createElement(
      "div",
      {
        style: {
          fontSize: FONT.body,
          fontWeight: 600,
          color: tc.text2,
          marginBottom: SPACE.md
        }
      },
      "spec / skill \u4F7F\u7528"
    ),
    import_react4.default.createElement(
      "div",
      { style: { display: "flex", flexWrap: "wrap", gap: SPACE.lg } },
      import_react4.default.createElement(
        UsageList,
        { label: "\u672C\u4F1A\u8BDD\u8BFB\u53D6\u7684 spec", emptyText: "\u672C\u4F1A\u8BDD\u5C1A\u672A\u8BFB\u53D6\u4EFB\u4F55 spec", isEmpty: specReads.length === 0 },
        specReads.map(
          (r, i) => import_react4.default.createElement(
            UsageRow,
            { key: `spec:${i}:${r.rel ?? r.path ?? ""}`, time: r.at },
            import_react4.default.createElement(
              "span",
              {
                style: {
                  fontFamily: MONO_STACK2,
                  fontSize: 11.5,
                  color: tc.text2,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0
                },
                title: r.path ?? r.rel ?? ""
              },
              r.rel ?? r.path ?? "?"
            )
          )
        )
      ),
      import_react4.default.createElement(
        UsageList,
        { label: "\u672C\u4F1A\u8BDD\u52A0\u8F7D\u7684\u6280\u80FD", emptyText: "\u672C\u4F1A\u8BDD\u5C1A\u672A\u52A0\u8F7D\u4EFB\u4F55\u6280\u80FD", isEmpty: skillLoads.length === 0 },
        skillLoads.map(
          (s, i) => import_react4.default.createElement(
            UsageRow,
            { key: `skill:${i}:${s.skill ?? ""}`, time: s.at },
            import_react4.default.createElement(
              "span",
              {
                style: {
                  fontFamily: MONO_STACK2,
                  fontSize: 11.5,
                  color: tc.text2,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0
                }
              },
              s.skill ?? "?"
            )
          )
        )
      )
    )
  );
}

// src-client/detail-rail.jsx
var import_react5 = __toESM(require("react"), 1);

// src-client/md-renderer.js
var cached;
function getMarkdownText() {
  if (cached !== void 0) return cached;
  cached = null;
  try {
    if (typeof require === "function") {
      const mod = require("@deepseek-ai/dsh-client-ui-primitives");
      if (mod && (typeof mod.MarkdownText === "function" || mod.MarkdownText && typeof mod.MarkdownText === "object")) {
        cached = mod.MarkdownText;
      }
    }
  } catch {
    cached = null;
  }
  return cached;
}

// src-client/rail-utils.js
var RAIL_WIDTH_KEY = "dsh-trellis.railWidth";
var RAIL_WIDTH_DEFAULT = 420;
var RAIL_WIDTH_MIN = 280;
var RAIL_WIDTH_MAX = 720;
function clampWidth(width) {
  const n = Number(width);
  if (!Number.isFinite(n)) return RAIL_WIDTH_DEFAULT;
  return Math.min(RAIL_WIDTH_MAX, Math.max(RAIL_WIDTH_MIN, Math.round(n)));
}
async function copyText(text) {
  const value = String(text ?? "");
  try {
    const clip = globalThis.navigator?.clipboard;
    if (clip && typeof clip.writeText === "function") {
      await clip.writeText(value);
      return "clipboard";
    }
  } catch {
  }
  try {
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      if (typeof ta.setSelectionRange === "function") {
        ta.setSelectionRange(0, ta.value.length);
      }
      const timer = setTimeout(() => {
        try {
          ta.remove();
        } catch {
        }
      }, 4e3);
      if (timer && typeof timer.unref === "function") timer.unref();
      return "selected";
    }
  } catch {
  }
  return "failed";
}
function readStoredWidth() {
  try {
    const raw = globalThis.localStorage?.getItem(RAIL_WIDTH_KEY);
    if (raw == null) return RAIL_WIDTH_DEFAULT;
    return clampWidth(Number(raw));
  } catch {
    return RAIL_WIDTH_DEFAULT;
  }
}
function writeStoredWidth(width) {
  try {
    globalThis.localStorage?.setItem(RAIL_WIDTH_KEY, String(clampWidth(width)));
  } catch {
  }
}

// src-client/detail-rail.jsx
var MONO_STACK3 = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
var artifactUrl = (cwd, taskId, name) => `/trellis-card/api/artifact?${new URLSearchParams({ cwd, task: taskId, name }).toString()}`;
var COPY_NOTE = {
  clipboard: "\u5DF2\u590D\u5236",
  selected: "\u5DF2\u9009\u4E2D\uFF0C\u6309 \u2318C \u590D\u5236",
  failed: "\u590D\u5236\u4E0D\u53EF\u7528"
};
function CopyButton({ text }) {
  const [note, setNote] = import_react5.default.useState(null);
  const timerRef = import_react5.default.useRef(null);
  import_react5.default.useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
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
  return import_react5.default.createElement(
    "span",
    {
      style: { display: "inline-flex", alignItems: "center", gap: SPACE.xs, flex: "none" }
    },
    import_react5.default.createElement(
      "button",
      {
        type: "button",
        onClick: onCopy,
        title: "\u590D\u5236\u5B8C\u6574\u539F\u59CB\u6587\u672C",
        style: {
          fontSize: FONT.micro,
          color: tc.text2,
          background: "transparent",
          border: `1px solid ${tc.hairline}`,
          borderRadius: RADIUS.sm,
          padding: `0 ${SPACE.sm}px`,
          height: 18,
          lineHeight: "18px",
          cursor: "pointer"
        }
      },
      "\u590D\u5236"
    ),
    note ? import_react5.default.createElement(
      "span",
      { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
      note
    ) : null
  );
}
function SectionBox({ label, raw, meta, children }) {
  return import_react5.default.createElement(
    "div",
    {
      style: {
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.md,
        background: tc.surface2,
        padding: SPACE.md,
        minWidth: 0
      }
    },
    import_react5.default.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.sm } },
      import_react5.default.createElement(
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
            whiteSpace: "nowrap"
          }
        },
        label
      ),
      meta ?? null,
      raw != null ? import_react5.default.createElement(CopyButton, { text: raw }) : null
    ),
    children
  );
}
var PRE_STYLE = {
  fontSize: FONT.body,
  color: tc.text,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  minWidth: 0,
  margin: 0,
  fontFamily: MONO_STACK3,
  lineHeight: 1.55
};
function VerifySlot({ node }) {
  const output = node?.output ?? null;
  return import_react5.default.createElement(
    SectionBox,
    { label: node?.label ?? "\u9A8C\u8BC1\u8282\u70B9", raw: output ? output.summary ?? "" : null },
    output ? import_react5.default.createElement(
      import_react5.default.Fragment,
      null,
      import_react5.default.createElement("div", { style: PRE_STYLE }, output.summary ?? "\uFF08\u65E0\u8F93\u51FA\uFF09"),
      import_react5.default.createElement(
        "div",
        {
          style: {
            marginTop: SPACE.xs,
            fontSize: FONT.micro,
            color: tc.text3,
            fontVariantNumeric: "tabular-nums"
          }
        },
        output.ts ? `${output.ts} \xB7 ` : "",
        output.source ?? ""
      )
    ) : import_react5.default.createElement(
      "div",
      { style: { ...PRE_STYLE, color: tc.text3 } },
      "\u8BE5\u8282\u70B9\u6682\u65E0\u8F93\u51FA\u3002"
    )
  );
}
var SUB_STATUS_MARK = { running: "\u25D0", done: "\u2713", error: "\u2717" };
function formatStepsPreview(steps) {
  return (steps ?? []).map(
    (s) => `${s.tool ?? "?"}${s.argPreview ? ` ${s.argPreview}` : ""} [${s.status ?? "?"}${s.durMs != null ? ` ${Math.round(s.durMs)}ms` : ""}]`
  ).join("\n");
}
function SubagentSlot({ entry }) {
  const running = entry?.status === "running";
  const statusTintOf = statusTint(
    entry?.status === "error" ? "critical" : entry?.status === "done" ? "ok" : "info"
  );
  return import_react5.default.createElement(
    import_react5.default.Fragment,
    null,
    import_react5.default.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: SPACE.md, flexWrap: "wrap" } },
      import_react5.default.createElement(
        "span",
        { style: { fontSize: FONT.title, fontWeight: 600, color: tc.text, fontFamily: MONO_STACK3 } },
        entry?.name ?? "subagent"
      ),
      entry?.kind === "trellis" ? import_react5.default.createElement(
        "span",
        {
          style: {
            fontSize: FONT.micro,
            borderRadius: RADIUS.pill,
            padding: "1px 8px",
            color: statusTint("info").fg,
            background: statusTint("info").bg,
            border: `1px solid ${statusTint("info").border}`
          }
        },
        "trellis"
      ) : null,
      import_react5.default.createElement(
        "span",
        {
          style: {
            fontSize: FONT.micro,
            borderRadius: RADIUS.pill,
            padding: "1px 8px",
            color: statusTintOf.fg,
            background: statusTintOf.bg,
            border: `1px solid ${statusTintOf.border}`
          }
        },
        `${SUB_STATUS_MARK[entry?.status] ?? "\xB7"} ${entry?.status ?? "?"}${running ? "\uFF08\u8FDB\u884C\u4E2D\uFF09" : ""}`
      )
    ),
    import_react5.default.createElement(
      SectionBox,
      { label: "\u4EFB\u52A1\u4F20\u5165", raw: entry?.inPreview ?? null },
      import_react5.default.createElement(
        "div",
        { style: PRE_STYLE },
        entry?.inPreview ?? "\uFF08\u65E0\u4F20\u5165\u6458\u8981\uFF09"
      )
    ),
    import_react5.default.createElement(
      SectionBox,
      {
        label: `\u6B65\u9AA4\u6D41${entry?.steps != null ? ` \xB7 ${entry.steps} \u6B65` : ""}`,
        raw: formatStepsPreview(entry?.stepsPreview)
      },
      entry?.stepsPreview?.length ? import_react5.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
        entry.stepsPreview.map(
          (s, i) => import_react5.default.createElement(
            "div",
            {
              key: i,
              style: {
                display: "flex",
                alignItems: "baseline",
                gap: SPACE.sm,
                fontSize: FONT.body,
                color: tc.text,
                minWidth: 0
              }
            },
            import_react5.default.createElement(
              "span",
              {
                style: {
                  fontFamily: MONO_STACK3,
                  fontSize: 11.5,
                  color: s.status === "error" ? statusTint("critical").fg : tc.text2,
                  flex: "none"
                }
              },
              `${SUB_STATUS_MARK[s.status] ?? "\xB7"} ${s.tool ?? "?"}`
            ),
            import_react5.default.createElement(
              "span",
              {
                style: {
                  color: tc.text3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                  flex: 1
                }
              },
              s.argPreview ?? ""
            ),
            import_react5.default.createElement(
              "span",
              {
                style: {
                  fontSize: FONT.micro,
                  color: tc.text3,
                  fontVariantNumeric: "tabular-nums",
                  flex: "none"
                }
              },
              s.durMs != null ? `${Math.round(s.durMs)}ms` : s.status === "running" ? "\u2026" : "\u2014"
            )
          )
        )
      ) : import_react5.default.createElement(
        "div",
        { style: { ...PRE_STYLE, color: tc.text3 } },
        "\u5B50\u4F1A\u8BDD\u6B65\u9AA4\u6D41\u4E0D\u53EF\u8BFB\uFF08\u964D\u7EA7\uFF09\u3002"
      )
    ),
    import_react5.default.createElement(
      SectionBox,
      { label: "\u7ED3\u679C\u6458\u8981", raw: entry?.resultPreview ?? null },
      import_react5.default.createElement(
        "div",
        { style: PRE_STYLE },
        entry?.resultPreview ?? (running ? "\u4ECD\u5728\u8FD0\u884C\u2026" : entry?.status === "error" ? "\uFF08\u8C03\u7528\u5931\u8D25\uFF09" : "\uFF08\u65E0\u7ED3\u679C\u6587\u672C\uFF09")
      )
    )
  );
}
function ArtifactSlot({ name, cwd, taskId }) {
  const [state, setState] = import_react5.default.useState({ status: "loading", body: null, error: null });
  const [rawMode, setRawMode] = import_react5.default.useState(false);
  const MarkdownText = getMarkdownText();
  import_react5.default.useEffect(() => {
    let alive = true;
    setState({ status: "loading", body: null, error: null });
    fetch(artifactUrl(cwd, taskId, name)).then(async (res) => {
      if (!res.ok) throw new Error(`status ${res.status}`);
      return res.text();
    }).then((body2) => {
      if (alive) setState({ status: "ready", body: body2, error: null });
    }).catch((error) => {
      if (alive) setState({ status: "error", body: null, error: error?.message ?? "fetch failed" });
    });
    return () => {
      alive = false;
    };
  }, [name, cwd, taskId]);
  const toggle = MarkdownText ? import_react5.default.createElement(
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
        flex: "none"
      }
    },
    rawMode ? "\u6E32\u67D3" : "\u539F\u6587"
  ) : null;
  let body;
  if (state.status === "loading") {
    body = import_react5.default.createElement("div", { style: { ...PRE_STYLE, color: tc.text3 } }, "\u52A0\u8F7D\u4E2D\u2026");
  } else if (state.status === "error") {
    body = import_react5.default.createElement(
      "div",
      { style: { ...PRE_STYLE, color: statusTint("critical").fg } },
      `\u8BFB\u53D6\u5931\u8D25\uFF08${state.error}\uFF09\u3002\u53EF\u76F4\u63A5\u6253\u5F00 ${artifactUrl(cwd, taskId, name)}`
    );
  } else if (!rawMode && MarkdownText) {
    body = import_react5.default.createElement(MarkdownText, {
      text: state.body,
      codeLabels: { copyLabel: "\u590D\u5236\u4EE3\u7801", copiedLabel: "\u5DF2\u590D\u5236" }
    });
  } else {
    body = import_react5.default.createElement("div", { style: PRE_STYLE }, state.body);
  }
  return import_react5.default.createElement(
    SectionBox,
    {
      label: name,
      raw: state.body,
      // copy is ALWAYS the raw source, never rendered HTML (US-005 AC2)
      meta: toggle
    },
    body
  );
}
function DraftSlot({ text }) {
  return import_react5.default.createElement(
    SectionBox,
    { label: "\u7EED\u4F5C\u8349\u7A3F\u5168\u6587", raw: text },
    import_react5.default.createElement("div", { style: PRE_STYLE }, text)
  );
}
function AcRow({ item }) {
  const ok = statusTint("ok");
  return import_react5.default.createElement(
    "div",
    {
      className: "tc-ac-row",
      style: {
        display: "flex",
        alignItems: "flex-start",
        gap: SPACE.sm,
        minWidth: 0
      }
    },
    import_react5.default.createElement(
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
          flex: "none"
        }
      },
      item.done ? "\u2713" : ""
    ),
    import_react5.default.createElement(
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
          wordBreak: "break-word"
        }
      },
      item.text
    )
  );
}
function MarkdownBody({ text }) {
  const MarkdownText = getMarkdownText();
  if (!text) {
    return import_react5.default.createElement(
      "div",
      { style: { ...PRE_STYLE, color: tc.text3 } },
      "\uFF08\u7A7A\uFF09"
    );
  }
  if (MarkdownText) {
    return import_react5.default.createElement(MarkdownText, {
      text,
      codeLabels: { copyLabel: "\u590D\u5236\u4EE3\u7801", copiedLabel: "\u5DF2\u590D\u5236" }
    });
  }
  return import_react5.default.createElement("div", { style: PRE_STYLE }, text);
}
function TaskContentSlot({ task, workspaceSessions }) {
  const ac = task?.ac ?? [];
  const journals = workspaceSessions?.journals ?? [];
  return import_react5.default.createElement(
    import_react5.default.Fragment,
    null,
    task?.description ? import_react5.default.createElement(
      SectionBox,
      { label: "\u76EE\u6807\uFF08Goal \u6458\u8981\uFF09", raw: task.description },
      import_react5.default.createElement("div", { style: PRE_STYLE }, task.description)
    ) : null,
    import_react5.default.createElement(
      SectionBox,
      {
        label: `\u9A8C\u6536\u8FDB\u5EA6 \xB7 ${task?.acDone ?? 0}/${task?.acTotal ?? 0}`,
        raw: ac.map((a) => `- [${a.done ? "x" : " "}] ${a.text}`).join("\n")
      },
      ac.length > 0 ? import_react5.default.createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: SPACE.xs,
            minWidth: 0
          }
        },
        ac.map((a, i) => import_react5.default.createElement(AcRow, { key: i, item: a }))
      ) : import_react5.default.createElement(
        "div",
        { style: { ...PRE_STYLE, color: tc.text3 } },
        "prd.md \u65E0\u9A8C\u6536\u6E05\u5355\uFF08\u672A\u89E3\u6790\u5230 checkbox \u9879\uFF09\u3002"
      )
    ),
    workspaceSessions == null ? import_react5.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "\u65E0 workspace journal\uFF08\u5F00\u53D1\u8005\u76EE\u5F55\u7F3A\u5931\uFF09\u3002"
    ) : import_react5.default.createElement(
      import_react5.default.Fragment,
      null,
      workspaceSessions.index ? import_react5.default.createElement(
        SectionBox,
        { label: "workspace \u7D22\u5F15", raw: workspaceSessions.index },
        import_react5.default.createElement(MarkdownBody, { text: workspaceSessions.index })
      ) : null,
      journals.length === 0 ? import_react5.default.createElement(
        "div",
        { style: { fontSize: FONT.body, color: tc.text3 } },
        "\u6682\u65E0 journal \u6587\u4EF6\u3002"
      ) : journals.map(
        (j) => import_react5.default.createElement(
          "div",
          { key: j.file, className: "tc-journal-box" },
          import_react5.default.createElement(
            SectionBox,
            { label: `${j.file} \xB7 ${j.lineCount} \u884C`, raw: j.excerpt },
            import_react5.default.createElement(MarkdownBody, { text: j.excerpt })
          )
        )
      )
    )
  );
}
function railTitle(content) {
  if (!content) return "";
  if (content.type === "verify") return content.node?.label ?? "\u9A8C\u8BC1\u8282\u70B9";
  if (content.type === "subagent") return "\u5B50\u4EE3\u7406\u8BE6\u60C5";
  if (content.type === "artifact") return "\u4EA7\u7269\u9884\u89C8";
  if (content.type === "draft") return "\u7EED\u4F5C\u8349\u7A3F";
  if (content.type === "task") return "\u4EFB\u52A1\u8BE6\u60C5";
  return "\u8BE6\u60C5";
}
function DetailRail({ content, onClose, cwd, taskId, task, workspaceSessions }) {
  const [width, setWidth] = import_react5.default.useState(readStoredWidth);
  const widthRef = import_react5.default.useRef(width);
  const dragRef = import_react5.default.useRef(null);
  const applyWidth = (next) => {
    widthRef.current = next;
    setWidth(next);
  };
  const onHandleDown = (e) => {
    dragRef.current = { startX: e.clientX, startW: widthRef.current };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
    }
    try {
      document.body.style.userSelect = "none";
    } catch {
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
    }
    try {
      document.body.style.userSelect = "";
    } catch {
    }
    writeStoredWidth(widthRef.current);
  };
  if (!content) return null;
  let slot = null;
  if (content.type === "verify") slot = import_react5.default.createElement(VerifySlot, { node: content.node });
  else if (content.type === "subagent")
    slot = import_react5.default.createElement(SubagentSlot, { entry: content.entry });
  else if (content.type === "artifact")
    slot = import_react5.default.createElement(ArtifactSlot, { name: content.name, cwd, taskId });
  else if (content.type === "draft") slot = import_react5.default.createElement(DraftSlot, { text: content.text });
  else if (content.type === "task")
    slot = import_react5.default.createElement(TaskContentSlot, { task, workspaceSessions });
  return import_react5.default.createElement(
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
        overflowY: "auto"
      }
    },
    import_react5.default.createElement("div", {
      title: "\u62D6\u52A8\u8C03\u6574\u5BBD\u5EA6",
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
        zIndex: 31
      }
    }),
    import_react5.default.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          gap: SPACE.sm,
          padding: `${SPACE.md}px ${SPACE.lg}px`,
          borderBottom: `1px solid ${tc.hairline}`,
          flex: "none"
        }
      },
      import_react5.default.createElement(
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
            whiteSpace: "nowrap"
          }
        },
        railTitle(content)
      ),
      import_react5.default.createElement(
        "button",
        {
          type: "button",
          onClick: onClose,
          title: "\u5173\u95ED",
          "aria-label": "\u5173\u95ED\u8BE6\u60C5\u4FA7\u680F",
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
            cursor: "pointer"
          }
        },
        "\u2715"
      )
    ),
    import_react5.default.createElement(
      "div",
      {
        style: {
          padding: SPACE.md,
          display: "flex",
          flexDirection: "column",
          gap: SPACE.md,
          minWidth: 0
        }
      },
      slot
    )
  );
}

// src-client/draft.js
function buildResumeDraft({ id, title, status, archived, dir } = {}) {
  const safe = (v) => String(v ?? "").trim();
  const idText = safe(id) || "unknown";
  const titleText = safe(title) || idText;
  if (archived) {
    const dirText = safe(dir) || `.trellis/tasks/archive/${idText}`;
    return `\u57FA\u4E8E\u5F52\u6863\u4EFB\u52A1 ${idText}\uFF08${titleText}\uFF09\u5F00\u65B0\u4EFB\u52A1\uFF1A\u8BFB ${dirText}/prd.md \u4E0E\u5F52\u6863\u62A5\u544A\uFF0C\u63D0\u70BC\u540E\u7EED\u9700\u6C42\uFF1B\u521B\u5EFA Trellis \u4EFB\u52A1\u524D\u5148\u5F81\u6C42\u6211\u540C\u610F\u3002`;
  }
  return `\u7EE7\u7EED Trellis \u4EFB\u52A1 ${idText}\uFF08${titleText}\uFF0C${safe(status) || "in_progress"}\uFF09\uFF1A\u52A0\u8F7D trellis-continue\uFF0C\u6309 .trellis/tasks/${idText}/ \u4E0B prd.md/design.md/implement.md \u4E0E .trellis/workflow.md \u5BF9\u5E94\u9636\u6BB5\u7EE7\u7EED\uFF1B\u5148\u8FD0\u884C python3 .trellis/scripts/task.py current \u786E\u8BA4\u72B6\u6001\u3002`;
}

// src-client/findings-format.js
function formatFixRate(p0p1FixRate) {
  if (p0p1FixRate == null) return "unknown";
  const n = Number(p0p1FixRate);
  if (!Number.isFinite(n)) return "unknown";
  return `${Math.round(n * 100)}%`;
}
function findingsSummaryLine(findings) {
  if (!findings || typeof findings !== "object") return null;
  const total = findings.total;
  if (total == null) return null;
  const open = Number(findings.openP0P1);
  const openPart = Number.isFinite(open) ? `\uFF08P0/P1 \u672A\u95ED\u73AF ${open}\uFF09` : "";
  return `\u{1F50E} ${total} findings${openPart}`;
}

// src-client/panel.jsx
var TASK_STATUS = {
  in_progress: { label: "\u8FDB\u884C\u4E2D", kind: "info" },
  planning: { label: "\u89C4\u5212\u4E2D", kind: "info" },
  completed: { label: "\u5DF2\u5B8C\u6210", kind: "ok" }
};
var pad2 = (n) => String(n).padStart(2, "0");
function parseLocal(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}
var sameLocalDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
function dateLabel(ts) {
  const d = parseLocal(ts);
  if (!d) return null;
  const now = /* @__PURE__ */ new Date();
  if (sameLocalDay(d, now)) return "\u4ECA\u5929";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameLocalDay(d, yesterday)) return "\u6628\u5929";
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function timeLabel(ts) {
  const d = parseLocal(ts);
  if (!d) return String(ts).replace(/^.*T/, "").slice(0, 5);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function Card({ title, meta, children }) {
  return import_react6.default.createElement(
    "section",
    {
      style: {
        background: tc.surface,
        border: `1px solid ${tc.hairline}`,
        borderRadius: RADIUS.lg,
        padding: SPACE.lg,
        marginBottom: SPACE.lg
      }
    },
    title ? import_react6.default.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          marginBottom: SPACE.md
        }
      },
      typeof title === "string" ? import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 600, color: tc.text2 } },
        title
      ) : title,
      meta != null ? import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
        meta
      ) : null
    ) : null,
    children
  );
}
function EmptyState({ children }) {
  return import_react6.default.createElement(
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
        textAlign: "center"
      }
    },
    children
  );
}
var ARCHIVE_LOAD_SENTINEL = "archive:load";
var ARCHIVE_MORE_SENTINEL = "archive:more";
var ARCHIVE_PAGE_SIZE = 10;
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
  const [arc, setArc] = import_react6.default.useState({
    status: "idle",
    groups: [],
    loaded: 0,
    total: 0,
    busy: false,
    error: false
  });
  const runArchiveFetch = (offset, isMore) => {
    if (!cwd || arc.busy) return;
    setArc((s) => ({ ...s, busy: true, error: false }));
    fetchArchivePage({ cwd, limit: ARCHIVE_PAGE_SIZE, offset }).then((payload) => {
      setArc((s) => {
        if (isMore) {
          const added = payload.groups.reduce((n, g) => n + g.tasks.length, 0);
          return {
            status: "ready",
            groups: mergeArchiveGroups(s.groups, payload.groups),
            loaded: Math.min(s.loaded + added, payload.total),
            total: payload.total,
            busy: false,
            error: false
          };
        }
        return {
          status: "ready",
          groups: payload.groups,
          loaded: payload.groups.reduce((n, g) => n + g.tasks.length, 0),
          total: payload.total,
          busy: false,
          error: false
        };
      });
    }).catch(() => {
      setArc((s) => ({ ...s, busy: false, error: true }));
    });
  };
  if (activeList.length === 0 && totalHint === 0 && arc.status !== "ready") return null;
  const inList = activeList.some((t) => t.id === currentTaskId) || arc.groups.some((g) => g.tasks.some((t) => t.id === currentTaskId));
  const options = [];
  if (!currentTaskId) {
    options.push(
      import_react6.default.createElement(
        "option",
        { key: "__placeholder", value: "", disabled: true },
        "\u9009\u62E9\u4EFB\u52A1\u2026"
      )
    );
  }
  if (!inList && currentTaskId) {
    if (taskSource === "manual-archive") {
      options.push(
        import_react6.default.createElement(
          "option",
          { key: "__archived-current", value: currentTaskId },
          `${currentTaskId} \xB7 \u5F52\u6863`
        )
      );
    } else {
      options.push(
        import_react6.default.createElement(
          "option",
          { key: "__stale", value: currentTaskId, disabled: true },
          `${currentTaskId}\uFF08\u5DF2\u4E0D\u5728\u6E05\u5355\uFF09`
        )
      );
    }
  }
  for (const t of activeList) {
    const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
    const sessBadge = t.sessions?.length ? ` \xB7 \u29C9 ${t.sessions.length} \u4F1A\u8BDD` : "";
    options.push(
      import_react6.default.createElement(
        "option",
        { key: t.id, value: t.id },
        `${t.id}${sessBadge}${statusLabel ? ` \xB7 ${statusLabel}` : ""}`
      )
    );
  }
  if (arc.status === "ready") {
    if (arc.total === 0) {
      options.push(
        import_react6.default.createElement(
          "option",
          { key: "__archive-empty", value: "archive:empty", disabled: true },
          "\u65E0\u5F52\u6863\u4EFB\u52A1"
        )
      );
    } else {
      for (const group of arc.groups) {
        const children = [];
        for (const t of group.tasks) {
          const d = parseLocal(t.at);
          const stamp = d ? `${d.getDate()}\u65E5 ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : null;
          const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
          children.push(
            import_react6.default.createElement(
              "option",
              { key: t.id, value: t.id },
              stamp ? `${t.id} \xB7 ${stamp}` : `${t.id}${statusLabel ? ` \xB7 ${statusLabel}` : ""}`
            )
          );
        }
        options.push(
          import_react6.default.createElement(
            "optgroup",
            { key: `g-${group.month}`, label: `\u5F52\u6863 \xB7 ${group.month}` },
            children
          )
        );
      }
      if (arc.loaded < arc.total) {
        const label = arc.busy ? "\u52A0\u8F7D\u4E2D\u2026" : arc.error ? "\u52A0\u8F7D\u5931\u8D25\uFF0C\u70B9\u51FB\u91CD\u8BD5" : `\u518D\u52A0\u8F7D ${ARCHIVE_PAGE_SIZE} \u6761\uFF08\u5DF2\u52A0\u8F7D ${arc.loaded}/${arc.total}\uFF09`;
        options.push(
          import_react6.default.createElement(
            "option",
            { key: "__archive-more", value: ARCHIVE_MORE_SENTINEL, disabled: arc.busy },
            label
          )
        );
      } else {
        options.push(
          import_react6.default.createElement(
            "option",
            { key: "__archive-done", value: "archive:done", disabled: true },
            `\u5DF2\u52A0\u8F7D\u5168\u90E8 ${arc.total} \u6761`
          )
        );
      }
    }
  } else if (totalHint > 0) {
    const label = arc.busy ? "\u52A0\u8F7D\u4E2D\u2026" : arc.error ? "\u52A0\u8F7D\u5931\u8D25\uFF0C\u70B9\u51FB\u91CD\u8BD5" : "\u52A0\u8F7D\u5F52\u6863\u2026";
    options.push(
      import_react6.default.createElement(
        "option",
        { key: "__archive-load", value: ARCHIVE_LOAD_SENTINEL, disabled: arc.busy },
        label
      )
    );
  }
  return import_react6.default.createElement(
    "span",
    { style: { display: "inline-flex", alignItems: "center", gap: SPACE.xs, minWidth: 0 } },
    import_react6.default.createElement(
      "select",
      {
        className: "tc-titleselect",
        value: currentTaskId ?? "",
        onChange: (e) => {
          const value = e.target.value;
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
          cursor: "pointer"
        }
      },
      options
    ),
    import_react6.default.createElement(
      "span",
      { style: { fontSize: 10, color: tc.text3, flex: "none", pointerEvents: "none" } },
      "\u25BE"
    ),
    //「设为当前任务」(08-27-set-current-task US-003): rendered ONLY when the
    // host payload's mutation.enabled says the write route is mounted — the
    // button can never blind-fire a POST into an unmounted (404) route.
    mutation?.enabled && sessionId && cwd && currentTaskId ? import_react6.default.createElement(SetCurrentTaskButton, {
      key: "set-current",
      sessionId,
      cwd,
      taskId: currentTaskId
    }) : null
  );
}
function SetCurrentTaskButton({ sessionId, cwd, taskId }) {
  const [feedback, setFeedback] = import_react6.default.useState({ phase: "idle", message: "" });
  const busy = feedback.phase === "busy";
  const onClick = () => {
    if (busy) return;
    setFeedback({ phase: "busy", message: "" });
    setCurrentTask({ cwd, sessionId, taskId }).then(() => {
      setFeedback({ phase: "ok", message: "\u5DF2\u8BBE\u4E3A\u5F53\u524D\u4EFB\u52A1" });
      refreshNow();
    }).catch((error) => {
      setFeedback({
        phase: "error",
        message: `\u8BBE\u7F6E\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`
      });
    });
  };
  import_react6.default.useEffect(() => {
    if (feedback.phase === "idle" || feedback.phase === "busy") return;
    const id = setTimeout(() => setFeedback({ phase: "idle", message: "" }), 4e3);
    return () => clearTimeout(id);
  }, [feedback]);
  const tint = feedback.phase === "ok" ? statusTint("ok") : feedback.phase === "error" ? statusTint("critical") : null;
  return import_react6.default.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        flex: "none"
      }
    },
    import_react6.default.createElement(
      "button",
      {
        type: "button",
        onClick,
        disabled: busy,
        title: "\u628A\u8BE5\u4EFB\u52A1\u7ED1\u5B9A\u5230\u5F53\u524D\u4F1A\u8BDD\uFF08\u5199\u5165\u4F1A\u8BDD\u6307\u9488\uFF09",
        style: {
          fontSize: FONT.micro,
          borderRadius: RADIUS.pill,
          padding: "1px 8px",
          color: tc.text2,
          background: "transparent",
          border: `1px solid ${tc.hairline}`,
          cursor: busy ? "default" : "pointer",
          whiteSpace: "nowrap"
        }
      },
      busy ? "\u8BBE\u7F6E\u4E2D\u2026" : "\u8BBE\u4E3A\u5F53\u524D\u4EFB\u52A1"
    ),
    feedback.message ? import_react6.default.createElement(
      "span",
      {
        style: {
          fontSize: FONT.micro,
          color: tint ? tint.fg : tc.text3,
          whiteSpace: "nowrap"
        }
      },
      feedback.message
    ) : null
  );
}
function RefreshControl({ snap }) {
  const [, setTick] = import_react6.default.useState(0);
  import_react6.default.useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1e3);
    return () => clearInterval(id);
  }, []);
  const updatedAt = snap?.updatedAt ?? null;
  let label = null;
  if (updatedAt != null) {
    const secs = Math.max(0, Math.floor((Date.now() - updatedAt) / 1e3));
    if (secs < 60) {
      label = `${secs} \u79D2\u524D\u66F4\u65B0`;
    } else if (secs < 3600) {
      label = `${Math.floor(secs / 60)} \u5206 ${secs % 60} \u79D2\u524D\u66F4\u65B0`;
    } else {
      const h = Math.floor(secs / 3600);
      const m = Math.floor(secs % 3600 / 60);
      label = `${h} \u65F6 ${m} \u5206\u524D\u66F4\u65B0`;
    }
  }
  return import_react6.default.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        marginLeft: "auto",
        flex: "none"
      }
    },
    import_react6.default.createElement(
      "button",
      {
        type: "button",
        className: "tc-iconbtn",
        onClick: () => refreshNow(),
        title: "\u7ACB\u5373\u5237\u65B0",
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
          cursor: "pointer"
        }
      },
      "\u21BB"
    ),
    label ? import_react6.default.createElement(
      "span",
      {
        style: {
          fontSize: FONT.micro,
          color: tc.text3,
          fontVariantNumeric: "tabular-nums",
          maxWidth: 120,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }
      },
      label
    ) : null
  );
}
var STEPS = [
  ["plan", "\u89C4\u5212"],
  ["execute", "\u6267\u884C"],
  ["finish", "\u6536\u5C3E"]
];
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
  return import_react6.default.createElement(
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
          color: okTint.fg
        };
      } else if (state === "active") {
        nodeStyle = { border: `2px solid ${tc.accent}`, background: tc.surface, color: tc.accent };
      } else {
        nodeStyle = { border: `1px solid ${tc.hairline}`, background: "transparent" };
      }
      const labelStyle = state === "active" ? { color: tc.text, fontWeight: 600 } : state === "done" || state === "missing" ? { color: tc.text2, fontWeight: 400 } : { color: tc.text3, fontWeight: 400 };
      return import_react6.default.createElement(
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
            gap: 6
          }
        },
        i > 0 ? import_react6.default.createElement("span", {
          style: {
            position: "absolute",
            top: 10,
            left: 0,
            right: "50%",
            marginRight: 11,
            height: 2,
            background: connectorInto(i)
          }
        }) : null,
        i < STEPS.length - 1 ? import_react6.default.createElement("span", {
          style: {
            position: "absolute",
            top: 10,
            left: "50%",
            marginLeft: 11,
            right: 0,
            height: 2,
            background: connectorInto(i + 1)
          }
        }) : null,
        import_react6.default.createElement(
          "span",
          {
            className: state === "active" ? "tc-pulse" : void 0,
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
              ...nodeStyle
            }
          },
          state === "missing" ? "\u26A0" : state === "done" ? "\u2713" : state === "active" ? import_react6.default.createElement("span", {
            style: {
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: tc.accent,
              display: "inline-block"
            }
          }) : null
        ),
        import_react6.default.createElement(
          "span",
          { style: { fontSize: 11, textAlign: "center", ...labelStyle } },
          label
        ),
        // sub-state rides under the CURRENT segment only (done collapses
        // the track — its 已完成 shows in the card meta line instead)
        state === "active" && phase?.subLabel ? import_react6.default.createElement(
          "span",
          {
            style: {
              fontSize: FONT.micro,
              color: tc.text3,
              textAlign: "center",
              marginTop: -2
            }
          },
          phase.subLabel
        ) : null
      );
    })
  );
}
var CHAIN_TINT = {
  pass: "ok",
  fail: "critical",
  warn: "warn",
  skipped: "neutral",
  "pending-required": "critical"
};
var ART_SHORT = {
  "test-plan-unit.md": "test-plan-unit",
  "test-plan-integration.md": "test-plan-intg",
  "test-report-unit.md": "test-report-unit",
  "test-report-integration.md": "test-report-intg",
  "acceptance-matrix.md": "accept-matrix",
  "verification-contract.json": "verify-contract",
  "baseline/before.json": "before.json",
  "baseline/after.json": "after.json",
  "baseline/diff.json": "diff.json"
};
function artDisplayName(name) {
  return ART_SHORT[name] ?? String(name).split("/").pop();
}
function artifactHref(cwd, taskId, name) {
  return `/trellis-card/api/artifact?${new URLSearchParams({
    cwd,
    task: taskId,
    name
  }).toString()}`;
}
function PhaseStepper({ phases }) {
  const n = phases.length;
  const okTint = statusTint("ok");
  const connectorInto = (i) => {
    const s = phases[i].state;
    if (s === "done") return okTint.fg;
    if (s === "current" || s === "missing") return tc.accent;
    return tc.hairline;
  };
  return import_react6.default.createElement(
    "div",
    {
      style: {
        display: "grid",
        gridTemplateColumns: `repeat(${n}, 1fr)`,
        margin: `${SPACE.xs}px 0 ${SPACE.md}px`
      }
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
      const labelStyle = state === "current" ? { color: tc.text, fontWeight: 600 } : state === "done" || state === "missing" ? { color: tc.text2, fontWeight: 400 } : { color: tc.text3, fontWeight: 400 };
      return import_react6.default.createElement(
        "div",
        {
          key: p.id,
          style: {
            position: "relative",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 5
          }
        },
        i > 0 ? import_react6.default.createElement("span", {
          style: {
            position: "absolute",
            top: 12,
            left: 0,
            right: "50%",
            marginRight: 13,
            height: 2,
            background: connectorInto(i)
          }
        }) : null,
        i < n - 1 ? import_react6.default.createElement("span", {
          style: {
            position: "absolute",
            top: 12,
            left: "50%",
            marginLeft: 13,
            right: 0,
            height: 2,
            background: connectorInto(i + 1)
          }
        }) : null,
        import_react6.default.createElement(
          "span",
          {
            className: state === "current" ? "tc-pulse" : void 0,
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
              ...nodeStyle
            }
          },
          state === "missing" ? "\u26A0" : state === "done" ? "\u2713" : state === "current" ? import_react6.default.createElement("span", {
            style: {
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: tc.accent,
              display: "inline-block"
            }
          }) : null
        ),
        import_react6.default.createElement(
          "span",
          { style: { fontSize: 12, textAlign: "center", ...labelStyle } },
          p.label
        )
      );
    })
  );
}
function StepRow({ s }) {
  const done = s.state === "done";
  const current = s.state === "current";
  const untracked = s.state === "untracked";
  const optionalPending = s.optional && !done && !current && !untracked;
  const labelColor = current ? tc.text : done ? tc.text2 : tc.text3;
  const title = untracked ? s.reason ?? "\u65E0\u951A\u70B9\uFF0C\u4E0D\u5224\u5B9A\u5B8C\u6210" : current ? "\u63A8\u65AD\u7684\u5F53\u524D\u6B65\uFF08\u951A\u70B9\u8BC1\u636E\u63A8\u65AD\uFF0C\u975E\u4E8B\u5B9E\uFF09" : void 0;
  return import_react6.default.createElement(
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
        fontSize: 12
      }
    },
    untracked ? import_react6.default.createElement(
      "span",
      { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
      "\uFF1F"
    ) : optionalPending ? import_react6.default.createElement(
      "span",
      { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
      "\u2298"
    ) : import_react6.default.createElement("span", {
      className: current ? "tc-pulse" : void 0,
      style: {
        width: 7,
        height: 7,
        borderRadius: "50%",
        justifySelf: "center",
        boxSizing: "border-box",
        ...done ? { background: statusTint("ok").fg } : current ? { background: tc.accent } : { background: "transparent", border: `1px solid ${tc.hairline}` }
      }
    }),
    import_react6.default.createElement(
      "span",
      { style: { fontFamily: MONO_STACK4, fontSize: 11, color: tc.text3 } },
      s.id
    ),
    import_react6.default.createElement(
      "span",
      {
        style: {
          color: labelColor,
          fontWeight: current ? 500 : 400,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }
      },
      s.label
    ),
    s.tag ? import_react6.default.createElement(
      "span",
      { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
      s.tag
    ) : null
  );
}
function PhaseCard({ p, cwd, taskDir, taskId, workspaces, onPreviewArtifact }) {
  const isCurrent = p.state === "current";
  const isMissing = p.state === "missing";
  const emphasized = isCurrent || isMissing;
  const reached = p.state !== "pending";
  const infoTint = statusTint("info");
  const warnTint = statusTint("warn");
  const okTint = statusTint("ok");
  const critTint = statusTint("critical");
  const badgeTint = isCurrent ? infoTint : isMissing ? warnTint : p.state === "done" ? okTint : { fg: tc.text3, bg: tc.surface2, border: tc.hairline };
  const noteIsWarn = /修订|卡住/.test(String(p.note ?? ""));
  return import_react6.default.createElement(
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
        ...isCurrent ? { boxShadow: `0 0 0 1px ${tc.accentSoft}` } : {}
      }
    },
    // inline styles cannot do ::before — the emphasized top bar is a real div
    emphasized ? import_react6.default.createElement("span", {
      style: {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: 2,
        background: isMissing ? warnTint.fg : tc.accent
      }
    }) : null,
    import_react6.default.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: 2 } },
      import_react6.default.createElement(
        "span",
        { style: { fontSize: 13, fontWeight: 600, color: tc.text } },
        p.label
      ),
      import_react6.default.createElement(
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
            border: `1px solid ${badgeTint.border}`
          }
        },
        p.badge
      )
    ),
    import_react6.default.createElement(
      "div",
      {
        title: noteIsWarn ? "prd.md mtime \u665A\u4E8E meta.prd_confirmed \u65F6\u95F4\u6233" : void 0,
        style: {
          fontSize: FONT.micro,
          color: noteIsWarn ? warnTint.fg : tc.text3,
          margin: "2px 0 8px",
          minHeight: 16
          // rows align across cards even when a note is null
        }
      },
      p.note ?? ""
    ),
    import_react6.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0 } },
      (p.steps ?? []).map((s) => import_react6.default.createElement(StepRow, { key: s.id, s }))
    ),
    (p.artifacts ?? []).length > 0 ? import_react6.default.createElement(
      "div",
      {
        style: {
          marginTop: 10,
          paddingTop: 10,
          borderTop: `1px solid ${tc.hairline}`,
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          alignItems: "center"
        }
      },
      p.artifacts.map((a) => {
        const tint = a.present ? okTint : reached ? critTint : { fg: tc.text3, bg: "transparent", border: tc.hairline };
        const pillStyle = {
          fontFamily: MONO_STACK4,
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
          ...a.present || reached ? {} : { opacity: 0.75 }
        };
        const dot = import_react6.default.createElement("span", {
          style: {
            width: 5,
            height: 5,
            borderRadius: "50%",
            background: "currentColor",
            opacity: 0.8,
            flex: "none"
          }
        });
        const previewBtn = a.present && onPreviewArtifact ? import_react6.default.createElement(
          "button",
          {
            type: "button",
            title: `${a.name} \xB7 \u5728\u4FA7\u680F\u9884\u89C8\uFF08Markdown \u6E32\u67D3 / \u539F\u6587\u5207\u6362\uFF09`,
            onClick: () => onPreviewArtifact(a.name),
            style: {
              fontFamily: MONO_STACK4,
              fontSize: 9.5,
              lineHeight: "16px",
              height: 16,
              color: tc.text3,
              background: "transparent",
              border: `1px solid ${tc.hairline}`,
              borderRadius: RADIUS.pill,
              padding: "0 5px",
              cursor: "pointer",
              flex: "none"
            }
          },
          "\u9884\u89C8"
        ) : null;
        const withPreview = (element) => previewBtn ? import_react6.default.createElement(
          "span",
          {
            key: a.name,
            style: { display: "inline-flex", alignItems: "center", gap: 4, flex: "none" }
          },
          element,
          previewBtn
        ) : element;
        if (a.present && cwd && taskDir) {
          const absolutePath = `${cwd}/.trellis/tasks/${taskDir}/${a.name}`;
          const title = `${a.name} \xB7 \u70B9\u51FB\u5728\u7F16\u8F91\u5668\u4E2D\u6253\u5F00\uFF08${absolutePath}\uFF09`;
          const openPath = workspaces && typeof workspaces.openPath === "function" ? workspaces.openPath : null;
          if (openPath) {
            return withPreview(import_react6.default.createElement(
              "button",
              {
                key: a.name,
                type: "button",
                className: "tc-art-link",
                title,
                onClick: () => {
                  try {
                    const p2 = openPath(absolutePath);
                    if (p2 && typeof p2.catch === "function") p2.catch(() => {
                    });
                  } catch {
                  }
                },
                style: { ...pillStyle, textDecoration: "none", cursor: "pointer" }
              },
              dot,
              artDisplayName(a.name)
            ));
          }
          return withPreview(import_react6.default.createElement(
            "a",
            {
              key: a.name,
              href: artifactHref(cwd, taskId ?? taskDir, a.name),
              target: "_blank",
              rel: "noopener",
              className: "tc-art-link",
              title,
              style: { ...pillStyle, textDecoration: "none", cursor: "pointer" }
            },
            dot,
            artDisplayName(a.name)
          ));
        }
        return import_react6.default.createElement(
          "span",
          {
            key: a.name,
            title: a.present ? a.name : `${a.name} \xB7 \u7F3A\u5931`,
            style: { ...pillStyle, cursor: "default" }
          },
          dot,
          artDisplayName(a.name)
        );
      })
    ) : null
  );
}
function PhaseCards({ phases, cwd, taskDir, taskId, workspaces, onPreviewArtifact }) {
  return import_react6.default.createElement(
    "div",
    {
      className: "tc-phase-cols",
      style: {
        display: "grid",
        gridTemplateColumns: `repeat(${phases.length}, 1fr)`,
        gap: SPACE.md
      }
    },
    phases.map(
      (p) => import_react6.default.createElement(PhaseCard, {
        key: p.id,
        p,
        cwd,
        taskDir,
        taskId,
        workspaces,
        onPreviewArtifact
      })
    )
  );
}
var PROVENANCE_TINT = { parsed: "ok", inline: "warn" };
function ChainChip({ node, onOpen }) {
  const notRequired = !node.required;
  const tint = statusTint(CHAIN_TINT[node.status] ?? "neutral");
  const chipStyle = notRequired ? { border: `1px dashed ${tc.hairline}`, background: "transparent", color: tc.text3 } : { border: `1px solid ${tint.border}`, background: tint.bg, color: tc.text };
  return import_react6.default.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: SPACE.xs,
        flexWrap: "wrap"
      }
    },
    import_react6.default.createElement(
      "button",
      {
        type: "button",
        className: `tc-chip${notRequired ? " is-muted" : ""}`,
        onClick: () => onOpen && onOpen(node),
        title: notRequired ? "\u975E\u672C\u6B21\u8981\u6C42" : node.trigger ? `\u89E6\u53D1\uFF1A${node.trigger}` : "\u70B9\u51FB\u5728\u4FA7\u680F\u67E5\u770B\u8F93\u51FA",
        style: {
          // font shorthand BEFORE fontSize — the shorthand resets size
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          borderRadius: RADIUS.pill,
          padding: "3px 10px",
          font: "inherit",
          fontSize: FONT.body,
          ...chipStyle
        }
      },
      import_react6.default.createElement("span", {
        style: {
          width: 7,
          height: 7,
          borderRadius: "50%",
          background: notRequired ? tc.text3 : tint.fg,
          flex: "none"
        }
      }),
      node.label,
      // US-001 count text: `195/195 passed` (tabular so columns of chips
      // align); hidden entirely without counts.
      node.output?.counts ? import_react6.default.createElement(
        "span",
        {
          style: {
            fontSize: FONT.micro,
            color: tc.text2,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap"
          }
        },
        `${node.output.counts.passed}/${node.output.counts.total} passed`
      ) : null,
      // US-001 provenance badge: parsed=green tone, inline=yellow tone;
      // unknown/absent provenance → nothing (AC-3).
      node.output?.provenance ? import_react6.default.createElement(
        "span",
        {
          title: node.output.provenance === "parsed" ? "\u8BA1\u6570\u89E3\u6790\u81EA report \u4EA7\u7269\uFF08\u53EF\u4FE1\uFF09" : "\u8BA1\u6570\u4E3A runner \u81EA\u62A5\uFF08\u672A\u7ECF\u4EA7\u7269\u89E3\u6790\u9A8C\u771F\uFF09",
          style: {
            fontSize: FONT.micro,
            borderRadius: RADIUS.pill,
            padding: "0 6px",
            lineHeight: "16px",
            color: statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").fg,
            background: statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").bg,
            border: `1px solid ${statusTint(PROVENANCE_TINT[node.output.provenance] ?? "neutral").border}`,
            whiteSpace: "nowrap",
            flex: "none"
          }
        },
        node.output.provenance
      ) : null
    ),
    node.trigger ? import_react6.default.createElement(
      "span",
      { style: { fontSize: FONT.micro, color: tc.text3 } },
      `\u89E6\u53D1\uFF1A${node.trigger}`
    ) : null
  );
}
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
function TestSummaryLine({ testStats }) {
  const total = testStats?.totalCases;
  if (total == null) return null;
  const added = addedCasesTotal(testStats?.addedCases);
  return import_react6.default.createElement(
    "div",
    {
      style: {
        fontSize: FONT.body,
        color: tc.text2,
        marginBottom: SPACE.md,
        fontVariantNumeric: "tabular-nums"
      }
    },
    `\u{1F9EA} ${total} cases`,
    added != null ? `\uFF08\u51C0\u589E ${added}\uFF09` : ""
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
    fontVariantNumeric: "tabular-nums"
  };
  const rowStyle = {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE.sm,
    fontSize: FONT.body,
    color: tc.text2,
    fontVariantNumeric: "tabular-nums"
  };
  return import_react6.default.createElement(
    Card,
    { title: "\u6D4B\u8BD5\u7EDF\u8BA1", meta: `\u5171 ${testStats.totalCases ?? "?"} cases` },
    import_react6.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
      testStats.totalCases != null ? import_react6.default.createElement(
        "div",
        labelStyle,
        `totalCases\uFF1A${testStats.totalCases}`
      ) : null,
      Object.keys(bySuite).length > 0 ? import_react6.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
        ...Object.entries(bySuite).map(
          ([suite, n]) => import_react6.default.createElement("div", { key: suite, style: rowStyle }, [
            import_react6.default.createElement("span", { key: "s" }, `${suite}`),
            import_react6.default.createElement("span", { key: "n" }, `${n}`)
          ])
        )
      ) : null,
      addedCases ? import_react6.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
        ...Object.entries(addedCases).map(
          ([suite, n]) => import_react6.default.createElement("div", { key: suite, style: rowStyle }, [
            import_react6.default.createElement("span", { key: "s" }, `\u51C0\u589E ${suite}`),
            import_react6.default.createElement("span", { key: "n" }, `${n}`)
          ])
        ),
        import_react6.default.createElement(
          "div",
          { style: { fontSize: FONT.micro, color: tc.text3 } },
          "\u51C0\u5DEE\u8BED\u4E49\uFF1AaddedCases = caseTotals after \u2212 before\uFF08\u8D1F\u6570/0 \u8868\u793A\u51C0\u5220\u6216\u672A\u589E\uFF0C\u89C1\u4E0B\u65B9 before/after \u5BF9\u7167\uFF09"
        )
      ) : null,
      Object.keys(caseTotals).length > 0 ? import_react6.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
        ...Object.entries(caseTotals).map(
          ([suite, t]) => import_react6.default.createElement(
            "div",
            { key: suite, style: rowStyle },
            import_react6.default.createElement("span", null, `${suite}`),
            import_react6.default.createElement(
              "span",
              null,
              `${t?.before ?? "?"} \u2192 ${t?.after ?? "?"}`
            )
          )
        )
      ) : null
    ),
    // US-006 (D6 → panel): attribution posterior per-gate mini table —
    // n/pass/fail/mean/conservative. Hidden when attribution.json absent
    // (most legacy tasks), same tolerance as the stats above.
    byGate ? import_react6.default.createElement(
      "div",
      {
        style: {
          marginTop: SPACE.md,
          borderTop: `1px solid ${tc.hairline}`,
          paddingTop: SPACE.md
        }
      },
      import_react6.default.createElement(
        "div",
        {
          style: {
            fontSize: FONT.body,
            fontWeight: 600,
            color: tc.text2,
            marginBottom: SPACE.xs
          }
        },
        "\u5F52\u56E0\u540E\u9A8C\uFF08\u8BC1\u636E\u5F3A\u5EA6\uFF09"
      ),
      import_react6.default.createElement(
        "div",
        {
          style: {
            display: "grid",
            gridTemplateColumns: "minmax(64px, 1fr) repeat(5, minmax(44px, auto))",
            gap: `0 ${SPACE.sm}`,
            fontSize: FONT.micro,
            color: tc.text3,
            fontVariantNumeric: "tabular-nums"
          }
        },
        ...["gate", "n", "pass", "fail", "mean", "conservative"].flatMap(
          (h) => import_react6.default.createElement("span", { key: h, style: { whiteSpace: "nowrap" } }, h)
        ),
        ...Object.entries(byGate).flatMap(([gate, g]) => {
          const fmt = (v) => v == null ? "\u2014" : typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v);
          return [
            import_react6.default.createElement(
              "span",
              { key: `${gate}-id`, style: { color: tc.text2, whiteSpace: "nowrap" } },
              gate
            ),
            import_react6.default.createElement("span", { key: `${gate}-n` }, fmt(g?.n)),
            import_react6.default.createElement("span", { key: `${gate}-pass` }, fmt(g?.pass)),
            import_react6.default.createElement("span", { key: `${gate}-fail` }, fmt(g?.fail)),
            import_react6.default.createElement("span", { key: `${gate}-mean` }, fmt(g?.posteriorMean)),
            import_react6.default.createElement(
              "span",
              { key: `${gate}-cons` },
              fmt(g?.conservativeScore)
            )
          ];
        })
      )
    ) : null
  );
}
function FindingsSummaryLine({ findings }) {
  const line = findingsSummaryLine(findings);
  if (line == null) return null;
  return import_react6.default.createElement(
    "div",
    {
      style: {
        fontSize: FONT.body,
        color: tc.text2,
        marginBottom: SPACE.md,
        fontVariantNumeric: "tabular-nums"
      }
    },
    line
  );
}
var FINDINGS_SEV_TINT = { P0: "critical", P1: "warn" };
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
    fontVariantNumeric: "tabular-nums"
  };
  const badge = (text, kind, title) => {
    const tint = statusTint(kind);
    return import_react6.default.createElement(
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
          flex: "none"
        }
      },
      text
    );
  };
  return import_react6.default.createElement(
    Card,
    {
      title: "Findings",
      meta: import_react6.default.createElement(
        "span",
        { style: { display: "inline-flex", gap: SPACE.xs, alignItems: "center" } },
        // openP0P1 badge: warn tint only on a POSITIVE count (0 = closed,
        // info tone; unknown → "?" like the rest of the card)
        badge(
          `\u672A\u95ED\u73AF ${findings.openP0P1 ?? "?"}`,
          Number(findings.openP0P1) > 0 ? "warn" : "ok",
          "P0/P1 open findings\uFF08report.json findings.openP0P1\uFF09"
        ),
        // fix-rate badge: null → "unknown", never a fabricated 0% (D3)
        badge(
          `\u4FEE\u590D\u7387 ${formatFixRate(findings.p0p1FixRate)}`,
          findings.p0p1FixRate == null ? "neutral" : "ok",
          "p0p1FixRate = fixed/(P0+P1 total \u2212 wont_fix)\uFF0C\u5206\u6BCD \u22640 \u65F6\u4E3A unknown"
        )
      )
    },
    import_react6.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: SPACE.xs } },
      ...Object.entries(bySeverity).map(
        ([sev, s]) => import_react6.default.createElement(
          "div",
          { key: sev, style: rowStyle },
          import_react6.default.createElement(
            "span",
            {
              style: {
                color: statusTint(FINDINGS_SEV_TINT[sev] ?? "neutral").fg,
                fontWeight: 600
              }
            },
            sev
          ),
          import_react6.default.createElement(
            "span",
            null,
            `total ${s?.total ?? "?"} \xB7 open ${s?.open ?? "?"} \xB7 fixed ${s?.fixed ?? "?"} \xB7 wont_fix ${s?.wont_fix ?? "?"}`
          )
        )
      )
    )
  );
}
function SqlReviewLine({ sqlReviews }) {
  if (!sqlReviews || typeof sqlReviews !== "object") return null;
  const byMode = sqlReviews.byMode ?? {};
  const ai = byMode.ai ?? 0;
  const human = byMode.human ?? 0;
  const dual = Number(human) > 0;
  const tint = statusTint(dual ? "ok" : "warn");
  const actors = Array.isArray(sqlReviews.actors) ? sqlReviews.actors.join(", ") : null;
  return import_react6.default.createElement(
    Card,
    { title: "SQL \u5BA1\u6838", meta: dual ? "\u53CC\u8BC1\u636E\u9F50\u5907" : "\u53CC\u8BC1\u636E\u672A\u9F50" },
    import_react6.default.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "baseline",
          gap: SPACE.sm,
          fontSize: FONT.body,
          color: dual ? tc.text2 : tint.fg,
          fontVariantNumeric: "tabular-nums"
        }
      },
      `ai ${ai} / human ${human}`,
      actors != null ? import_react6.default.createElement(
        "span",
        { style: { fontSize: FONT.micro, color: tc.text3 } },
        `sign-off ${actors}`
      ) : null,
      dual ? null : import_react6.default.createElement(
        "span",
        { style: { fontSize: FONT.micro, color: tint.fg } },
        "\u4EBA\u5DE5\u5BA1\u6838\u8BC1\u636E\u7F3A\u5931\uFF08gate_sql_review \u8981\u6C42 ai+human \u5404 \u22651\uFF09"
      )
    )
  );
}
var SEV_MARK = { critical: "\u26A0", warning: "\u26A0", info: "\u2139" };
var ATTENTION_KIND_LABELS = {
  "test-count-provenance": "\u6D4B\u8BD5\u8BA1\u6570\u6765\u6E90",
  "baseline-regression": "\u57FA\u7EBF\u56DE\u5F52",
  "evidence-stale": "\u8BC1\u636E\u6EDE\u540E",
  "rework-loop": "\u6D3E\u53D1\u6253\u73AF",
  "dispatch-blocked-run": "\u5B50\u4EE3\u7406\u5361\u70B9",
  // 08-31 read-side probes (US-004)
  "findings-open-p0p1": "findings \u672A\u95ED\u73AF",
  "coverage-unknown": "\u8986\u76D6\u7387\u672A\u77E5"
};
function AttentionItem({ item }) {
  const tint = statusTint(item.severity === "warning" ? "warn" : item.severity);
  const mark = SEV_MARK[item.severity] ?? "\u2139";
  const kindLabel = ATTENTION_KIND_LABELS[item.kind] ?? null;
  return import_react6.default.createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "flex-start",
        gap: SPACE.sm,
        background: tc.surface2,
        borderLeft: `3px solid ${tint.fg}`,
        borderRadius: RADIUS.md,
        padding: "10px 12px"
      }
    },
    import_react6.default.createElement(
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
          flex: "none"
        }
      },
      mark
    ),
    import_react6.default.createElement(
      "div",
      { style: { minWidth: 0 } },
      kindLabel ? import_react6.default.createElement(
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
            marginBottom: SPACE.xs
          }
        },
        kindLabel
      ) : null,
      import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        item.title
      ),
      item.action ? import_react6.default.createElement(
        "div",
        { style: { fontSize: 12, color: tc.text3, marginTop: 2 } },
        `\u21B3 ${item.action}`
      ) : null,
      item.evidence ? import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.xs } },
        item.evidence
      ) : null
    )
  );
}
function AllClearCard({ item, phase }) {
  const ok = statusTint("ok");
  const idle = phase?.minutesIdle ?? null;
  const main = String(item?.title ?? "\u65E0\u9700\u4ECB\u5165\uFF0CAI \u6B63\u5728\u63A8\u8FDB").replace(/^✓\s*/, "").replace(/（最近活动[^）]*）\s*$/, "");
  return import_react6.default.createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "center",
        gap: SPACE.md,
        background: ok.bg,
        border: `1px solid ${ok.border}`,
        borderRadius: RADIUS.md,
        padding: "10px 12px"
      }
    },
    import_react6.default.createElement(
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
          flex: "none"
        }
      },
      "\u2713"
    ),
    import_react6.default.createElement(
      "div",
      { style: { minWidth: 0 } },
      import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        main
      ),
      idle != null ? import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, marginTop: 2 } },
        `\u6700\u8FD1\u6D3B\u52A8 ${idle} \u5206\u949F\u524D`
      ) : null
    )
  );
}
function railDotStyle(icon) {
  if (icon === "\u2713") return { background: statusTint("ok").fg };
  if (icon === "\u26A0") return { background: statusTint("critical").fg };
  if (icon === "\u279C") return { background: tc.accent };
  if (icon === "\u{1F9FE}") return { background: statusTint("info").fg };
  if (icon === "\u{1F464}" || icon === "\u{1F4AC}") return { background: statusTint("info").fg };
  if (icon === "\u{1F916}") return { background: tc.accent };
  return { border: `1px solid ${tc.hairline}`, background: "transparent" };
}
function Timeline({ rows }) {
  if (!rows.length) {
    return import_react6.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "\u6682\u65E0\u8BB0\u5F55\u3002"
    );
  }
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
  return import_react6.default.createElement(
    "div",
    null,
    items.map((item, idx) => {
      if (item.type === "divider") {
        return import_react6.default.createElement(
          "div",
          {
            key: item.key,
            style: {
              display: "flex",
              alignItems: "center",
              gap: SPACE.sm,
              margin: `${SPACE.sm}px 0`
            }
          },
          import_react6.default.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: tc.text3,
                flex: "none"
              }
            },
            item.label
          ),
          import_react6.default.createElement("span", {
            style: { flex: 1, height: 1, background: tc.hairline }
          })
        );
      }
      const prev = items[idx - 1];
      const next = items[idx + 1];
      const first = !prev || prev.type === "divider";
      const last = !next || next.type === "divider";
      return import_react6.default.createElement(
        "div",
        {
          key: item.key,
          style: {
            display: "grid",
            gridTemplateColumns: "52px 18px 1fr",
            columnGap: SPACE.xs,
            alignItems: "start"
          }
        },
        import_react6.default.createElement(
          "div",
          {
            style: {
              fontSize: FONT.micro,
              color: tc.text3,
              fontVariantNumeric: "tabular-nums",
              textAlign: "right",
              paddingTop: 3
            }
          },
          timeLabel(item.row.ts)
        ),
        import_react6.default.createElement(
          "div",
          { style: { position: "relative", minHeight: 19 } },
          import_react6.default.createElement("span", {
            style: {
              position: "absolute",
              left: "calc(50% - 1px)",
              width: 2,
              top: first ? 10 : 0,
              bottom: last ? 10 : 0,
              background: tc.hairline
            }
          }),
          import_react6.default.createElement("span", {
            style: {
              position: "relative",
              display: "block",
              width: 7,
              height: 7,
              borderRadius: "50%",
              margin: "6px auto 0",
              boxSizing: "border-box",
              ...railDotStyle(item.row.icon)
            }
          })
        ),
        import_react6.default.createElement(
          "div",
          {
            style: {
              fontSize: FONT.body,
              color: tc.text,
              lineHeight: 1.55,
              minWidth: 0,
              paddingTop: 1
            }
          },
          item.row.text
        )
      );
    })
  );
}
var GATE_GLYPH = {
  pass: { glyph: "\u2713", kind: "ok" },
  fail: { glyph: "\u2717", kind: "critical" },
  warn: { glyph: "\u26A0", kind: "warn" },
  skipped: { glyph: "\u2298", kind: "neutral" }
};
var GATE_COLS = "20px minmax(72px, 120px) 1fr 56px 76px 48px";
var MONO_STACK4 = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
function GateTable({ events }) {
  if (!events.length) {
    return import_react6.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "\u6682\u65E0\u95E8\u7981\u4E8B\u4EF6\u3002"
    );
  }
  const header = ["", "gate", "\u547D\u4EE4", "\u8017\u65F6", "\u65B0\u589E\u5931\u8D25", "HARD"];
  return import_react6.default.createElement(
    "div",
    null,
    import_react6.default.createElement(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: GATE_COLS,
          columnGap: SPACE.sm,
          padding: `0 ${SPACE.sm}px ${SPACE.xs}px`,
          borderBottom: `1px solid ${tc.hairline}`
        }
      },
      header.map(
        (h, i) => import_react6.default.createElement(
          "div",
          {
            key: i,
            style: {
              fontSize: FONT.micro,
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: tc.text3,
              textAlign: i === 3 || i === 4 ? "right" : "left"
            }
          },
          h
        )
      )
    ),
    events.map((ev, i) => {
      const g = GATE_GLYPH[ev.status] ?? { glyph: "\xB7", kind: "neutral" };
      const tint = statusTint(g.kind);
      const crit = statusTint("critical");
      const failures = Number(ev.new_failures ?? 0);
      return import_react6.default.createElement(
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
            borderRadius: RADIUS.sm
          }
        },
        import_react6.default.createElement(
          "span",
          {
            style: {
              fontSize: 11,
              fontWeight: 600,
              color: tint.fg,
              textAlign: "center"
            }
          },
          g.glyph
        ),
        import_react6.default.createElement(
          "div",
          {
            style: {
              fontSize: FONT.body,
              color: tc.text,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }
          },
          ev.gate || "\u2014"
        ),
        import_react6.default.createElement(
          "div",
          {
            title: ev.command || void 0,
            style: {
              fontFamily: MONO_STACK4,
              fontSize: 11.5,
              color: tc.text2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0
            }
          },
          ev.command || "\u2014"
        ),
        import_react6.default.createElement(
          "div",
          {
            style: {
              fontSize: 11,
              color: tc.text3,
              fontVariantNumeric: "tabular-nums",
              textAlign: "right"
            }
          },
          ev.duration_ms ? `${Math.round(ev.duration_ms / 100) / 10}s` : "\u2014"
        ),
        import_react6.default.createElement(
          "div",
          { style: { justifySelf: "end" } },
          failures > 0 ? import_react6.default.createElement(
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
                fontVariantNumeric: "tabular-nums"
              }
            },
            `+${failures}`
          ) : import_react6.default.createElement(
            "span",
            { style: { fontSize: 11, color: tc.text3 } },
            "\u2014"
          )
        ),
        import_react6.default.createElement(
          "div",
          { style: { justifySelf: "end" } },
          ev.hard ? import_react6.default.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                color: tc.text3,
                border: `1px solid ${tc.hairline}`,
                borderRadius: RADIUS.pill,
                padding: "0 5px"
              }
            },
            "HARD"
          ) : null
        )
      );
    })
  );
}
function BaselineTiles({ baseline }) {
  if (!baseline) return null;
  const crit = statusTint("critical");
  const tiles = [
    ["\u901A\u8FC7", baseline.passed, false],
    ["\u5DF2\u77E5\u5931\u8D25", baseline.existingFailed, false],
    ["\u5DF2\u4FEE\u590D", baseline.fixed, false],
    ["\u65B0\u589E\u5931\u8D25", baseline.newFailed, true]
  ];
  return import_react6.default.createElement(
    "div",
    {
      style: {
        background: tc.surface2,
        borderRadius: RADIUS.md,
        padding: SPACE.md,
        marginTop: SPACE.md
      }
    },
    import_react6.default.createElement(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: SPACE.sm
        }
      },
      tiles.map(
        ([label, value, alert]) => import_react6.default.createElement(
          "div",
          {
            key: label,
            style: {
              background: tc.surface,
              border: `1px solid ${alert && value > 0 ? crit.border : tc.hairline}`,
              borderRadius: RADIUS.sm,
              padding: `${SPACE.sm}px ${SPACE.xs}px`,
              textAlign: "center"
            }
          },
          import_react6.default.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3 } },
            label
          ),
          import_react6.default.createElement(
            "div",
            {
              style: {
                fontSize: 16,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                color: value == null ? tc.text3 : tc.text,
                marginTop: 2
              }
            },
            value == null ? "\u2014" : String(value)
          )
        )
      )
    )
  );
}
function GateDetails({ events, gates, baseline }) {
  const [open, setOpen] = import_react6.default.useState(false);
  return import_react6.default.createElement(
    Card,
    {
      title: import_react6.default.createElement(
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
            marginLeft: -SPACE.sm,
            // optically align with the card padding box
            color: tc.text2,
            font: "inherit",
            fontSize: FONT.body,
            fontWeight: 600,
            cursor: "pointer"
          }
        },
        import_react6.default.createElement(
          "span",
          { style: { fontSize: 10, flex: "none", color: tc.text3 } },
          open ? "\u25BE" : "\u25B8"
        ),
        "\u95E8\u7981\u4E0E\u57FA\u7EBF"
      ),
      meta: `\u95E8\u7981 ${gates.total ?? 0} \u6B21`
    },
    open ? import_react6.default.createElement(
      import_react6.default.Fragment,
      null,
      import_react6.default.createElement(GateTable, { events }),
      import_react6.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.sm } },
        `\u95E8\u7981\u6C47\u603B\uFF1A${gates.total ?? 0} \u6B21 \xB7 \u2713${gates.pass ?? 0} \u2717${gates.fail ?? 0} \u26A0${gates.warn ?? 0} \u2298${gates.skipped ?? 0}` + (gates.hardFailures ? ` \xB7 HARD \u5931\u8D25 ${gates.hardFailures}` : "")
      ),
      import_react6.default.createElement(BaselineTiles, { baseline })
    ) : null
  );
}
function WorkflowPanel(props) {
  const { sessionId, cwd } = useSessionFacts(props);
  usePolling({ cwd, sessionId });
  const snap = useStore();
  const data = cwd ? snap.data : null;
  import_react6.default.useEffect(() => {
    ensureStyles();
  }, []);
  const [rail, setRail] = import_react6.default.useState(null);
  const [railFresh, setRailFresh] = import_react6.default.useState(0);
  const railOpenRef = import_react6.default.useRef(false);
  const openRail = import_react6.default.useCallback((content) => {
    const wasOpen = railOpenRef.current;
    railOpenRef.current = true;
    if (!wasOpen) setRailFresh((n) => n + 1);
    setRail(content);
  }, []);
  const closeRail = import_react6.default.useCallback(() => {
    railOpenRef.current = false;
    setRail(null);
  }, []);
  const [draftNote, setDraftNote] = import_react6.default.useState(null);
  const draftTimerRef = import_react6.default.useRef(null);
  import_react6.default.useEffect(
    () => () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    },
    []
  );
  const flashDraftNote = import_react6.default.useCallback((text) => {
    setDraftNote(text);
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => setDraftNote(null), 3500);
    if (draftTimerRef.current && typeof draftTimerRef.current.unref === "function") {
      draftTimerRef.current.unref();
    }
  }, []);
  if (!cwd) {
    return import_react6.default.createElement(EmptyState, null, "\u5F53\u524D\u4F1A\u8BDD\u6CA1\u6709\u53EF\u8BC6\u522B\u7684\u5DE5\u4F5C\u533A\u3002");
  }
  if (!data) {
    return import_react6.default.createElement(EmptyState, null, "\u52A0\u8F7D\u4E2D\u2026");
  }
  if (data.trellis === false) {
    return import_react6.default.createElement(
      EmptyState,
      null,
      "\u6B64\u5DE5\u4F5C\u533A\u4E0D\u662F Trellis \u9879\u76EE\u3002\u8FD0\u884C /trellis-init \u521D\u59CB\u5316\u540E\u8FD9\u91CC\u4F1A\u663E\u793A\u5DE5\u4F5C\u6D41\u72B6\u6001\u3002"
    );
  }
  if (data.task === null) {
    const hint = (data.attention ?? []).find((a) => a.kind === "no-task")?.title ?? "\u65E0\u6D3B\u52A8\u4EFB\u52A1 \u2014\u2014 \u63CF\u8FF0\u4F60\u7684\u5F00\u53D1\u4EFB\u52A1\u5373\u53EF\u5F00\u59CB";
    const info = statusTint("info");
    return import_react6.default.createElement(
      "div",
      { style: { maxWidth: 860, margin: "0 auto", padding: `${SPACE.xl}px 8px` } },
      import_react6.default.createElement(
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
            textAlign: "center"
          }
        },
        import_react6.default.createElement(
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
              flex: "none"
            }
          },
          "\u25C7"
        ),
        import_react6.default.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text2 } },
          hint
        ),
        import_react6.default.createElement(TaskPicker, {
          sessionId,
          cwd,
          tasks: data.tasks ?? [],
          archiveTotal: data.archiveTotal ?? 0,
          currentTaskId: null,
          taskSource: null,
          mutation: data.mutation ?? null
        })
      )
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
  const phases = Array.isArray(data.phases) ? data.phases : null;
  const onResumeDraft = async () => {
    const t = data.task;
    const archived = t.source === "manual-archive";
    const text = buildResumeDraft({
      id: t.id,
      title: t.dirName ?? t.id,
      status: t.status,
      archived,
      dir: archived ? `.trellis/tasks/archive/${t.dirName ?? t.id}` : null
    });
    try {
      const sessions = typeof props.getSessions === "function" ? props.getSessions() : null;
      const info = sessions && typeof sessions.provideInfo === "function" ? sessions.provideInfo(sessionId) : null;
      const setDraft = info?.props?.inputActions && typeof info.props.inputActions.setDraft === "function" ? info.props.inputActions.setDraft : null;
      if (setDraft) {
        setDraft(text);
        flashDraftNote("\u8349\u7A3F\u5DF2\u5199\u5165\u8F93\u5165\u6846");
        return;
      }
    } catch {
    }
    const result = await copyText(text);
    if (result !== "failed") {
      flashDraftNote("\u8349\u7A3F\u5DF2\u590D\u5236\uFF0C\u7C98\u8D34\u5230\u8F93\u5165\u6846");
      return;
    }
    openRail({ type: "draft", text });
  };
  return import_react6.default.createElement(
    "div",
    {
      className: "tc-scroll",
      style: {
        position: "relative",
        // anchor for the absolute detail rail (US-004)
        maxWidth: 860,
        margin: "0 auto",
        padding: `${SPACE.xl}px 8px`,
        overflowY: "auto",
        height: "100%"
      }
    },
    // Header hero: eyebrow + status dot + title-style picker + status pill
    import_react6.default.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          flexWrap: "nowrap",
          gap: SPACE.md,
          borderBottom: `1px solid ${tc.hairline}`,
          paddingBottom: SPACE.lg,
          marginBottom: SPACE.lg
        }
      },
      import_react6.default.createElement(
        "div",
        { style: { minWidth: 0 } },
        import_react6.default.createElement(
          "div",
          {
            style: {
              fontSize: FONT.micro,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: tc.text3
            }
          },
          "TRELLIS WORKFLOW"
        ),
        import_react6.default.createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: SPACE.sm,
              marginTop: SPACE.xs
            }
          },
          import_react6.default.createElement("span", {
            title: data.task.status ?? void 0,
            style: {
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: st.fg,
              flex: "none"
            }
          }),
          import_react6.default.createElement(TaskPicker, {
            sessionId,
            cwd,
            tasks: data.tasks ?? [],
            archiveTotal: data.archiveTotal ?? 0,
            currentTaskId: data.task.id,
            taskSource: data.task.source,
            mutation: data.mutation ?? null
          }),
          taskStatus ? import_react6.default.createElement(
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
                whiteSpace: "nowrap"
              }
            },
            taskStatus.label
          ) : null,
          data.task.source === "manual" ? import_react6.default.createElement(
            "span",
            {
              style: {
                fontSize: FONT.micro,
                borderRadius: RADIUS.pill,
                padding: "1px 8px",
                color: tc.text3,
                border: `1px solid ${tc.hairline}`,
                flex: "none",
                whiteSpace: "nowrap"
              }
            },
            "\u624B\u52A8"
          ) : null,
          // 任务详情 (08-27-task-card-content US-004): opens the rail's task
          // slot — AC checklist progress (self-drawn rows), Goal excerpt and
          // the developer's journal snippets. Read-only view.
          import_react6.default.createElement(
            "button",
            {
              type: "button",
              className: "tc-chip",
              onClick: () => openRail({ type: "task" }),
              title: "\u5728\u4FA7\u680F\u67E5\u770B\u4EFB\u52A1\u8BE6\u60C5\uFF1A\u9A8C\u6536\u8FDB\u5EA6 / Goal \u6458\u8981 / journal \u6458\u5F55",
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
                whiteSpace: "nowrap"
              }
            },
            "\u4EFB\u52A1\u8BE6\u60C5"
          ),
          // 续作草稿 (US-006): write the resume context into the chat input
          // draft (host channel) with clipboard/rail degrades. Never sends.
          import_react6.default.createElement(
            "button",
            {
              type: "button",
              className: "tc-chip",
              onClick: onResumeDraft,
              title: data.task.source === "manual-archive" ? "\u628A\u5F52\u6863\u4EFB\u52A1\u7684\u7EED\u4F5C\u4E0A\u4E0B\u6587\u5199\u8FDB\u8F93\u5165\u6846\u8349\u7A3F\uFF08\u964D\u7EA7\uFF1A\u590D\u5236\u5230\u526A\u8D34\u677F\uFF09" : "\u628A\u5F53\u524D\u4EFB\u52A1\u7684\u7EED\u4F5C\u4E0A\u4E0B\u6587\u5199\u8FDB\u8F93\u5165\u6846\u8349\u7A3F\uFF08\u964D\u7EA7\uFF1A\u590D\u5236\u5230\u526A\u8D34\u677F\uFF09",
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
                whiteSpace: "nowrap"
              }
            },
            "\u7EED\u4F5C\u8349\u7A3F"
          ),
          draftNote ? import_react6.default.createElement(
            "span",
            { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
            draftNote
          ) : null
        )
      ),
      import_react6.default.createElement(RefreshControl, { snap })
    ),
    // 进度
    import_react6.default.createElement(
      Card,
      {
        title: "\u8FDB\u5EA6",
        // Meta compound `${label}·${subLabel}` (e.g. 执行·质量检查); the
        // done sub-state collapses to 已完成 (AC15). Stale-payload fallback:
        // no subLabel → bare label.
        meta: phase ? import_react6.default.createElement(
          "span",
          null,
          `${phase.subState === "done" ? "\u5DF2\u5B8C\u6210" : phase.subLabel ? `${phase.label}\xB7${phase.subLabel}` : phase.label} \xB7 \u6700\u8FD1\u6D3B\u52A8 ${phase.minutesIdle ?? "?"} \u5206\u949F\u524D`,
          phase.stalled ? import_react6.default.createElement(
            "span",
            { style: { color: warnTint.fg } },
            " \xB7 \u7591\u4F3C\u5361\u4F4F"
          ) : null
        ) : null
      },
      // US-004 current-task summary line: `🧪 N cases（净增 X）` — only when
      // the current task's report.json testStats is present; X omitted when
      // addedCases is absent. Never a batch read (D4: current task only).
      import_react6.default.createElement(TestSummaryLine, { testStats: data.testData?.testStats }),
      // 08-31 US-001: findings summary line — only when the current task's
      // report.json carries the findings projection; null → row hidden.
      import_react6.default.createElement(FindingsSummaryLine, { findings: data.testData?.findings }),
      // 段位卡片形态：stepper 列位与下方卡片一一对齐 + 每段一张卡（全段
      // 进度常显）；旧 payload（无 phases）退回 phase 驱动的 stepper。
      // phases:[]（no-task 边界）走新分支但不渲染空 stepper/cards。
      phases ? import_react6.default.createElement(
        import_react6.default.Fragment,
        null,
        phases.length > 0 ? import_react6.default.createElement(PhaseStepper, { phases }) : null,
        phases.length > 0 ? import_react6.default.createElement(PhaseCards, {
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
          onPreviewArtifact: (name) => openRail({ type: "artifact", name })
        }) : null
      ) : import_react6.default.createElement(ProgressTrack, { phase }),
      chain.length > 0 ? import_react6.default.createElement(
        "div",
        {
          style: {
            display: "flex",
            flexWrap: "wrap",
            gap: SPACE.sm,
            alignItems: "flex-start",
            marginTop: SPACE.md
          }
        },
        chain.map(
          (node) => (
            // chip click opens the rail's verify slot (US-004 — the old
            // inline expansion path is gone)
            import_react6.default.createElement(ChainChip, {
              key: node.nodeId,
              node,
              onOpen: (n) => openRail({ type: "verify", node: n })
            })
          )
        )
      ) : null,
      // 实时执行条 (US-001): below the progress track, only when the host
      // reports live.available; entry click opens the rail's subagent slot.
      import_react6.default.createElement(LiveStrip, {
        live: data.live ?? null,
        onOpenSubagent: (entry) => openRail({ type: "subagent", entry })
      })
    ),
    // 需要你介入
    import_react6.default.createElement(
      Card,
      { title: "\u9700\u8981\u4F60\u4ECB\u5165" },
      import_react6.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.sm } },
        hasRealItems ? attention.filter((a) => a.severity !== "ok").map((a, i) => import_react6.default.createElement(AttentionItem, { key: i, item: a })) : import_react6.default.createElement(AllClearCard, {
          item: attention.find((a) => a.severity === "ok") ?? null,
          phase
        })
      )
    ),
    // 最近动态
    import_react6.default.createElement(
      Card,
      { title: "\u6700\u8FD1\u52A8\u6001" },
      import_react6.default.createElement(Timeline, { rows: data.activity ?? [] })
    ),
    // 测试统计 + 归因后验 (08-28-test-data-dashboard US-003/006): rendered
    // only when the route sent a testData section; absent → no card at all.
    import_react6.default.createElement(TestStatsCard, { testData: data.testData ?? null }),
    // 08-31 findings 卡 + SQL 双证据行 (US-001/002): rendered only when the
    // route sent the respective projection; absent → no card at all.
    import_react6.default.createElement(FindingsCard, { testData: data.testData ?? null }),
    import_react6.default.createElement(SqlReviewLine, { sqlReviews: data.testData?.sqlReviews ?? null }),
    // spec / skill 使用 (08-27-usage-telemetry US-003): in-memory per-session
    // usage section; renders only when the host sent one (trellis payloads),
    // with explicit empty states inside.
    data.usage ? import_react6.default.createElement(UsageBlock, { usage: data.usage }) : null,
    // 门禁与基线（默认折叠）
    import_react6.default.createElement(GateDetails, {
      events: data.recentEvents ?? [],
      gates,
      baseline: data.baseline ?? null
    }),
    // 详情侧栏 (US-004): absolute overlay inside this container; keyed by
    // railFresh so the slide-in animation only replays on a fresh open.
    rail ? import_react6.default.createElement(DetailRail, {
      key: railFresh,
      content: rail,
      onClose: closeRail,
      cwd,
      taskId: data.task.id,
      // task content slot (08-27-task-card-content): the /api/status
      // task projection (ac/description) + workspace journal snippets.
      task: data.task,
      workspaceSessions: data.workspaceSessions ?? null
    }) : null
  );
}

// src-client/settings-tab.jsx
var import_react7 = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
var alias = (name, fallback) => fallback ? `var(${name}, ${fallback})` : `var(${name})`;
var T = {
  text1: alias("--dsw-alias-label-primary"),
  text2: alias("--dsw-alias-label-secondary"),
  text3: alias("--dsw-alias-label-tertiary"),
  border1: alias("--dsw-alias-border-l1"),
  border2: alias("--dsw-alias-border-l2"),
  border4: alias("--dsw-alias-border-l4"),
  bg1: alias("--dsw-alias-bg-layer-1"),
  bg2: alias("--dsw-alias-bg-layer-2"),
  bg3: alias("--dsw-alias-bg-layer-3"),
  hover: alias("--dsw-alias-interactive-bg-hover"),
  hoverAccent: alias("--dsw-alias-interactive-bg-hover-accent"),
  active: alias("--dsw-alias-interactive-bg-active"),
  primary: alias("--dsw-alias-button-primary-fill"),
  primaryHover: alias("--dsw-alias-button-primary-hover"),
  accentSoft: alias("--dsw-alias-accent-soft", "var(--dsw-alias-bg-layer-2)"),
  brand: alias("--dsw-alias-brand-primary"),
  focus: alias("--dsw-alias-state-business-primary"),
  error: alias("--dsw-alias-state-error-primary"),
  /** brand color mixed at pct% over transparent (card-on border recipe). */
  mix: (pct) => `color-mix(in srgb, var(--dsw-alias-button-primary-fill) ${pct}%, transparent)`
};
var GROUPS = [
  {
    id: "status",
    heading: "\u72B6\u6001\u5361",
    layout: "cards",
    fields: [
      {
        key: "statusCard",
        icon: "panel",
        label: "Web \u72B6\u6001\u5361",
        hint: "\u4F1A\u8BDD\u72B6\u6001\u80F6\u56CA\u4E0E trellis workflow \u6807\u7B7E\u9875"
      },
      {
        key: "liveExecution",
        icon: "pulse",
        label: "\u5B9E\u65F6\u6267\u884C\u6001",
        hint: "agent / \u5B50\u4EE3\u7406\u5B9E\u65F6\u6267\u884C\u4E0E\u5224\u6D3B\u7CBE\u5316"
      }
    ]
  },
  {
    id: "inject",
    heading: "\u5DE5\u4F5C\u6D41\u6CE8\u5165",
    layout: "rows",
    fields: [
      {
        key: "injectWorkflowState",
        type: "bool",
        label: "\u6BCF\u8F6E\u5DE5\u4F5C\u6D41\u72B6\u6001\u6CE8\u5165",
        hint: "\u5BF9\u65B0\u5EFA\u4F1A\u8BDD\u751F\u6548\uFF08\u5DF2\u5F00\u542F\u7684\u4F1A\u8BDD\u4FDD\u6301\u73B0\u72B6\u76F4\u81F3\u91CD\u542F\uFF09"
      }
    ]
  },
  {
    id: "runtime",
    heading: "\u5224\u5B9A\u4E0E\u8FD0\u884C\u65F6",
    layout: "rows",
    fields: [
      {
        key: "stallMinutes",
        type: "number",
        width: 76,
        label: "\u5361\u4F4F\u5224\u5B9A\uFF08\u5206\u949F\uFF09",
        hint: "\u65E0\u6D3B\u52A8\u8D85\u8FC7\u8BE5\u5206\u949F\u4E14\u5B58\u5728\u672A\u89E3\u51B3\u5931\u8D25\u65F6\uFF0C\u5361\u7247\u63D0\u793A\u300C\u7591\u4F3C\u5361\u4F4F\u300D"
      },
      {
        key: "circuitBreakerThreshold",
        type: "number",
        width: 76,
        label: "\u56DE\u9000\u7194\u65AD\u9608\u503C",
        hint: "meta.rollbacks.count \u8FBE\u5230\u8BE5\u503C\u89E6\u53D1\u7194\u65AD\u8B66\u793A\uFF08\u9ED8\u8BA4 3\uFF09"
      },
      {
        key: "pythonCommand",
        type: "text",
        width: 200,
        label: "Python \u89E3\u91CA\u5668",
        hint: "\u8FD0\u884C .trellis/scripts \u7684\u547D\u4EE4\uFF1BWindows \u4E0A\u8BBE\u4E3A python"
      },
      {
        key: "workflowSectionOrder",
        type: "number",
        width: 76,
        label: "\u63D0\u793A\u6BB5\u987A\u5E8F",
        hint: "systemPrompt section \u7684 order\uFF08\u9ED8\u8BA4 -97\uFF0C\u8D8A\u9760\u524D\u6E32\u67D3\u8D8A\u65E9\uFF09\uFF1B\u65B0\u4F1A\u8BDD\u751F\u6548"
      }
    ]
  }
];
var FEEDBACK_TEXT = {
  saving: "\u4FDD\u5B58\u4E2D\u2026",
  saved: "\u5DF2\u4FDD\u5B58",
  failed: "\u4FDD\u5B58\u5931\u8D25"
};
function Icon({ kind }) {
  const common = {
    viewBox: "0 0 24 24",
    width: 16,
    height: 16,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: false
  };
  if (kind === "panel") {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...common, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2.5" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 9.5h18" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M7.5 13h6M7.5 16.5h9" })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...common, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 12h4l2.5-6 4.5 12 2.5-6H21" }) });
}
function Switch({ checked, disabled, onChange, label }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "label",
    {
      style: {
        position: "relative",
        display: "inline-flex",
        flex: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "input",
          {
            type: "checkbox",
            role: "switch",
            "aria-label": label,
            checked,
            disabled,
            onChange: (e) => onChange(e.target.checked),
            style: { position: "absolute", opacity: 0, width: 1, height: 1, margin: 0 }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "span",
          {
            style: {
              boxSizing: "border-box",
              display: "inline-flex",
              alignItems: "center",
              width: 36,
              height: 20,
              padding: 2,
              borderRadius: 10,
              border: `1px solid ${checked ? T.primary : T.border2}`,
              background: checked ? T.primary : T.bg2,
              transition: "background .15s, border-color .15s"
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "span",
              {
                style: {
                  display: "block",
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: checked ? T.bg3 : T.text3,
                  transform: checked ? "translateX(16px)" : "none",
                  transition: "transform .15s, background .15s"
                }
              }
            )
          }
        )
      ]
    }
  );
}
function OverridePill() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "span",
    {
      style: {
        flex: "none",
        borderRadius: 999,
        padding: "1px 8px",
        fontSize: 11,
        fontWeight: 500,
        lineHeight: "16px",
        fontVariantNumeric: "tabular-nums",
        color: T.text2,
        background: T.accentSoft
      },
      children: "\u5DF2\u8986\u76D6"
    }
  );
}
function Feedback({ state }) {
  if (!state) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "span",
    {
      style: {
        flex: "none",
        width: 56,
        fontSize: 12,
        lineHeight: "18px",
        color: state === "failed" ? T.error : T.text3
      },
      children: FEEDBACK_TEXT[state] ?? ""
    }
  );
}
function FeatureCard({ field, value, overridden, writable, feedback, onToggle, onUnset }) {
  const on = value === true;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      style: {
        borderRadius: 12,
        border: `1px solid ${on ? T.mix(45) : T.border2}`,
        background: on ? T.active : "transparent",
        minHeight: 96,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        overflow: "hidden",
        transition: "background .12s, border-color .12s"
      },
      onMouseEnter: (e) => {
        if (!on && writable) e.currentTarget.style.borderColor = T.text3;
      },
      onMouseLeave: (e) => {
        if (!on) e.currentTarget.style.borderColor = on ? T.mix(45) : T.border2;
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "button",
          {
            type: "button",
            disabled: !writable,
            "aria-pressed": on,
            title: on ? `\u5173\u95ED${field.label}` : `\u5F00\u542F${field.label}`,
            onClick: () => onToggle(!on),
            style: {
              font: "inherit",
              color: "inherit",
              textAlign: "left",
              cursor: writable ? "pointer" : "not-allowed",
              background: "transparent",
              border: 0,
              flex: 1,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              padding: 12
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, minHeight: 28 }, children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "span",
                  {
                    style: {
                      flex: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: `1px solid ${on ? T.mix(35) : T.border2}`,
                      background: on ? T.mix(12) : T.bg2,
                      color: on ? T.primary : T.text3
                    },
                    children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { kind: field.icon })
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "span",
                  {
                    style: {
                      flex: 1,
                      minWidth: 0,
                      fontSize: 13,
                      fontWeight: 600,
                      lineHeight: "20px",
                      color: on ? T.text1 : T.text2,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis"
                    },
                    children: field.label
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "span",
                  {
                    style: {
                      flex: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      boxSizing: "border-box",
                      width: 30,
                      height: 16,
                      padding: 2,
                      borderRadius: 8,
                      border: `1px solid ${on ? T.primary : T.border2}`,
                      background: on ? T.primary : T.bg2,
                      transition: "background .15s, border-color .15s"
                    },
                    children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                      "span",
                      {
                        style: {
                          display: "block",
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: on ? T.bg3 : T.text3,
                          transform: on ? "translateX(14px)" : "none",
                          transition: "transform .15s, background .15s"
                        }
                      }
                    )
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "span",
                {
                  style: {
                    color: on ? T.text2 : T.text3,
                    fontSize: 11,
                    lineHeight: "16px",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis"
                  },
                  children: field.hint
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { display: "flex", alignItems: "center", gap: 6, minHeight: 16 }, children: [
                overridden ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(OverridePill, {}) : null,
                feedback ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "span",
                  {
                    style: {
                      fontSize: 11,
                      lineHeight: "16px",
                      color: feedback === "failed" ? T.error : T.text3
                    },
                    children: FEEDBACK_TEXT[feedback] ?? ""
                  }
                ) : null
              ] })
            ]
          }
        ),
        overridden && writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            onClick: () => onUnset(field.key),
            title: "\u6062\u590D\u9ED8\u8BA4\uFF08\u7EE7\u627F\u63D2\u4EF6\u914D\u7F6E\uFF09",
            style: {
              font: "inherit",
              color: T.text2,
              textAlign: "left",
              cursor: "pointer",
              background: "transparent",
              border: 0,
              borderTop: `1px solid ${on ? T.mix(18) : T.border1}`,
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 12px",
              fontSize: 11,
              fontWeight: 500,
              lineHeight: "16px",
              transition: "background .12s, color .12s"
            },
            onMouseEnter: (e) => {
              e.currentTarget.style.background = T.hoverAccent;
              e.currentTarget.style.color = T.brand;
            },
            onMouseLeave: (e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = T.text2;
            },
            children: "\u21BA \u6062\u590D\u9ED8\u8BA4"
          }
        ) : null
      ]
    }
  );
}
function Row({ field, value, overridden, writable, feedback, onSet, onUnset, last }) {
  const commit2 = (0, import_react7.useCallback)(
    (next) => {
      if (next === value) return;
      onSet(field.key, next);
    },
    [field.key, value, onSet]
  );
  let control = null;
  if (field.type === "bool") {
    control = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      Switch,
      {
        label: field.label,
        checked: value === true,
        disabled: !writable,
        onChange: (next) => commit2(next)
      }
    );
  } else {
    const inputStyle = {
      boxSizing: "border-box",
      font: "inherit",
      fontSize: 13,
      lineHeight: "20px",
      color: T.text1,
      background: T.bg3,
      border: `1px solid ${T.border2}`,
      borderRadius: 8,
      padding: "5px 8px",
      width: field.width ?? 120,
      minWidth: 0
    };
    control = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "input",
      {
        type: field.type === "number" ? "number" : "text",
        defaultValue: value ?? "",
        disabled: !writable,
        style: inputStyle,
        onBlur: (e) => {
          const raw = e.target.value;
          if (field.type === "number") {
            const n = Number(raw);
            commit2(Number.isFinite(n) ? n : value);
          } else {
            commit2(raw);
          }
        },
        onKeyDown: (e) => {
          if (e.key === "Enter") e.target.blur();
        }
      },
      String(value)
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      style: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 16,
        padding: "12px 2px",
        borderBottom: last ? "none" : `1px solid ${T.border2}`
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { display: "flex", alignItems: "center", gap: 7 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: 14, lineHeight: "22px", color: T.text1 }, children: field.label }),
            overridden ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(OverridePill, {}) : null
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: 12, lineHeight: "18px", color: T.text3 }, children: field.hint })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { display: "flex", alignItems: "center", gap: 8, flex: "none" }, children: [
          control,
          overridden && writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              onClick: () => onUnset(field.key),
              title: "\u6062\u590D\u9ED8\u8BA4\uFF08\u7EE7\u627F\u63D2\u4EF6\u914D\u7F6E\uFF09",
              style: {
                font: "inherit",
                cursor: "pointer",
                color: T.text2,
                background: "transparent",
                border: `1px solid ${T.border2}`,
                borderRadius: 8,
                flex: "none",
                padding: "3px 10px",
                fontSize: 12,
                lineHeight: "18px",
                transition: "background .12s, border-color .12s"
              },
              onMouseEnter: (e) => {
                e.currentTarget.style.background = T.hover;
                e.currentTarget.style.borderColor = T.text3;
              },
              onMouseLeave: (e) => {
                e.currentTarget.style.background = "transparent";
                e.currentTarget.style.borderColor = T.border2;
              },
              children: "\u91CD\u7F6E"
            }
          ) : null,
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Feedback, { state: feedback })
        ] })
      ]
    }
  );
}
function GroupCard({ heading, count, children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "section",
    {
      style: {
        boxSizing: "border-box",
        border: `1px solid ${T.border2}`,
        background: T.bg3,
        borderRadius: 16,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 20
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "header",
          {
            style: {
              display: "flex",
              alignItems: "baseline",
              gap: 7,
              padding: "0 2px 6px",
              fontSize: 13,
              fontWeight: 600,
              lineHeight: "20px",
              color: T.text1
            },
            children: [
              heading,
              typeof count === "number" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                "span",
                {
                  style: {
                    background: T.accentSoft,
                    color: T.text2,
                    fontVariantNumeric: "tabular-nums",
                    borderRadius: 999,
                    padding: "1px 8px",
                    fontSize: 11,
                    fontWeight: 500,
                    lineHeight: "16px"
                  },
                  children: [
                    count,
                    " \u9879"
                  ]
                }
              ) : null
            ]
          }
        ),
        children
      ]
    }
  );
}
function TrellisSettingsTab({ scope }) {
  const subscribe2 = (0, import_react7.useCallback)((listener) => scope.subscribe(listener), [scope]);
  const getSnapshot2 = (0, import_react7.useCallback)(() => scope.getSnapshot(), [scope]);
  const snap = (0, import_react7.useSyncExternalStore)(subscribe2, getSnapshot2);
  const [feedback, setFeedback] = import_react7.default.useReducer((state, action) => ({ ...state, ...action }), {});
  const onSet = (0, import_react7.useCallback)(
    (key, value2) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.set(key, value2)).then(() => setFeedback({ [key]: "saved" })).catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope]
  );
  const onUnset = (0, import_react7.useCallback)(
    (key) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.unset(key)).then(() => setFeedback({ [key]: "saved" })).catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope]
  );
  if (snap?.mode !== "host" || snap?.status === "unavailable") {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: sectionStyle(), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GroupCard, { heading: "\u8BBE\u7F6E\u670D\u52A1\u4E0D\u53EF\u7528", count: "", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: 13, lineHeight: "20px", color: T.text2 }, children: "\u5F53\u524D\u90E8\u7F72\u672A\u6302\u8F7D\u8BBE\u7F6E\u670D\u52A1\u3002\u63D2\u4EF6\u914D\u7F6E\u4ECD\u53EF\u901A\u8FC7 profile \u7684 cordis.patch.yml\uFF08config \u6BB5\uFF09\u8C03\u6574\uFF0C\u91CD\u542F\u751F\u6548\u3002" }) }) });
  }
  if (snap?.status === "loading" || !snap || snap.value === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: sectionStyle(), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GroupCard, { heading: "dsh-trellis", count: "", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: 13, lineHeight: "20px", color: T.text2 }, children: "\u6B63\u5728\u8BFB\u53D6\u914D\u7F6E\u2026" }) }) });
  }
  const value = snap.value ?? {};
  const user = snap.user ?? {};
  const writable = snap.writable !== false;
  const overriddenOf = (key) => Object.prototype.hasOwnProperty.call(user, key);
  const feedbackOf = (key) => feedback[key] ?? null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: sectionStyle(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { style: { margin: 0, padding: "0 2px", fontSize: 13, lineHeight: "20px", color: T.text3 }, children: "Trellis \u5DE5\u4F5C\u6D41\u63D2\u4EF6\u914D\u7F6E \xB7 \u5199\u5165 ~/.dsh/settings.yaml \u7684 dsh-trellis \u6BB5\uFF0C\u4FDD\u5B58\u5373\u70ED\u751F\u6548 \xB7 \u5C42\u7EA7\uFF1A\u9ED8\u8BA4\u503C \u2190 \u63D2\u4EF6\u914D\u7F6E \u2190 \u6B64\u5904\u8986\u76D6" }),
    GROUPS.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GroupCard, { heading: group.heading, count: group.fields.length, children: group.layout === "cards" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: 12
        },
        children: group.fields.map((field) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          FeatureCard,
          {
            field,
            value: value[field.key],
            overridden: overriddenOf(field.key),
            writable,
            feedback: feedbackOf(field.key),
            onToggle: (next) => onSet(field.key, next),
            onUnset
          },
          field.key
        ))
      }
    ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { display: "flex", flexDirection: "column" }, children: group.fields.map((field, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      Row,
      {
        field,
        value: value[field.key],
        overridden: overriddenOf(field.key),
        writable,
        feedback: feedbackOf(field.key),
        onSet,
        onUnset,
        last: i === group.fields.length - 1
      },
      field.key
    )) }) }, group.id)),
    !writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { padding: "0 2px", fontSize: 12, lineHeight: "18px", color: T.text3 }, children: "\u5F53\u524D\u8BBE\u7F6E\u53EA\u8BFB\uFF08provider \u672A\u5F00\u653E\u5199\u5165\uFF09\u3002" }) : null
  ] });
}
function sectionStyle() {
  return {
    display: "flex",
    flexDirection: "column",
    gap: 16,
    width: "100%",
    maxWidth: 760,
    padding: "4px 0 24px"
  };
}

// src-client/boundary.jsx
var import_react8 = __toESM(require("react"), 1);
var TrellisBoundary = class extends import_react8.default.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("[trellis-card] render error:", error, info?.componentStack);
  }
  render() {
    if (this.state.error) {
      return import_react8.default.createElement(
        "div",
        {
          style: {
            margin: 24,
            padding: 16,
            border: "1px solid #b85450",
            borderRadius: 10,
            fontSize: 12,
            whiteSpace: "pre-wrap"
          }
        },
        "[trellis-card] \u6E32\u67D3\u51FA\u9519\uFF1A\n",
        String(this.state.error?.message ?? this.state.error)
      );
    }
    return this.props.children;
  }
};
function DebugBox({ props }) {
  const keys = Object.keys(props ?? {}).join(", ") || "(\u65E0 props)";
  return import_react8.default.createElement(
    "div",
    {
      style: {
        margin: 24,
        padding: 16,
        border: "1px dashed #999",
        borderRadius: 10,
        fontSize: 12,
        whiteSpace: "pre-wrap",
        opacity: 0.9
      }
    },
    "[trellis-card] \u5C1A\u672A\u53D6\u5230\u4F1A\u8BDD\u4E0A\u4E0B\u6587\n",
    `props keys: ${keys}
`,
    "\u82E5\u6301\u7EED\u51FA\u73B0\uFF0C\u8BF7\u628A\u63A7\u5236\u53F0\u4E2D [trellis-card] \u5F00\u5934\u7684\u65E5\u5FD7\u53D1\u7ED9\u7EF4\u62A4\u8005\u3002"
  );
}

// src-client/index.js
var inject = ["slots", "settingsScope"];
var SETTINGS_NS = "dsh-trellis";
function apply(ctx) {
  const safeGet = (name) => {
    try {
      return typeof ctx?.get === "function" ? ctx.get(name) : null;
    } catch {
      return null;
    }
  };
  const workspaces = safeGet("workspaces");
  const getSessions = () => safeGet("sessions");
  ctx.slots.inject(
    "conversation.view",
    () => ctx.slots.register(
      {
        name: "conversation.view",
        id: "trellis-workflow",
        order: 20,
        label: () => "trellis workflow"
      },
      function PanelSeat(props) {
        const hasKit = typeof props?.sessionId === "string";
        return import_react9.default.createElement(
          TrellisBoundary,
          null,
          hasKit ? import_react9.default.createElement(WorkflowPanel, { ...props, workspaces, getSessions }) : import_react9.default.createElement(DebugBox, { props })
        );
      }
    )
  );
  ctx.slots.inject(
    "conversation.session.header.actions",
    () => ctx.slots.register(
      { name: "conversation.session.header.actions", id: "trellis-pill" },
      function PillSeat(props) {
        return import_react9.default.createElement(
          TrellisBoundary,
          null,
          import_react9.default.createElement(StatusPill, props)
        );
      }
    )
  );
  const settingsScope = typeof ctx?.get === "function" ? (() => {
    try {
      return ctx.get("settingsScope");
    } catch {
      return null;
    }
  })() : null;
  if (settingsScope && typeof settingsScope.bind === "function") {
    const scope = settingsScope.bind({ namespace: SETTINGS_NS });
    ctx.slots.inject(
      "settings.section",
      () => ctx.slots.register(
        {
          name: "settings.section",
          id: "dsh-trellis",
          order: 25,
          label: () => "Trellis \u5DE5\u4F5C\u6D41"
        },
        function SettingsSeat() {
          return import_react9.default.createElement(
            TrellisBoundary,
            null,
            import_react9.default.createElement(TrellisSettingsTab, { scope })
          );
        }
      )
    );
  }
}
		return module.exports;
	}
});
