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
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react6 = __toESM(require("react"), 1);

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
      ".tc-art-link:hover{filter:brightness(1.15);}"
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
  return (data?.attention ?? []).filter((a) => a.severity !== "ok").length;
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
var import_react3 = __toESM(require("react"), 1);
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
  return import_react3.default.createElement(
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
    title ? import_react3.default.createElement(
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
      typeof title === "string" ? import_react3.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 600, color: tc.text2 } },
        title
      ) : title,
      meta != null ? import_react3.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
        meta
      ) : null
    ) : null,
    children
  );
}
function EmptyState({ children }) {
  return import_react3.default.createElement(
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
function TaskPicker({ sessionId, cwd, tasks, archiveTotal, currentTaskId, taskSource }) {
  const activeList = tasks ?? [];
  const totalHint = archiveTotal ?? 0;
  const [arc, setArc] = import_react3.default.useState({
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
      import_react3.default.createElement(
        "option",
        { key: "__placeholder", value: "", disabled: true },
        "\u9009\u62E9\u4EFB\u52A1\u2026"
      )
    );
  }
  if (!inList && currentTaskId) {
    if (taskSource === "manual-archive") {
      options.push(
        import_react3.default.createElement(
          "option",
          { key: "__archived-current", value: currentTaskId },
          `${currentTaskId} \xB7 \u5F52\u6863`
        )
      );
    } else {
      options.push(
        import_react3.default.createElement(
          "option",
          { key: "__stale", value: currentTaskId, disabled: true },
          `${currentTaskId}\uFF08\u5DF2\u4E0D\u5728\u6E05\u5355\uFF09`
        )
      );
    }
  }
  for (const t of activeList) {
    const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
    options.push(
      import_react3.default.createElement(
        "option",
        { key: t.id, value: t.id },
        `${t.id}${statusLabel ? ` \xB7 ${statusLabel}` : ""}`
      )
    );
  }
  if (arc.status === "ready") {
    if (arc.total === 0) {
      options.push(
        import_react3.default.createElement(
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
          const stamp = d ? `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : null;
          const statusLabel = TASK_STATUS[t.status]?.label ?? t.status;
          children.push(
            import_react3.default.createElement(
              "option",
              { key: t.id, value: t.id },
              stamp ? `${t.id} \xB7 ${stamp}` : `${t.id}${statusLabel ? ` \xB7 ${statusLabel}` : ""}`
            )
          );
        }
        options.push(
          import_react3.default.createElement(
            "optgroup",
            { key: `g-${group.month}`, label: `\u5F52\u6863 \xB7 ${group.month}` },
            children
          )
        );
      }
      if (arc.loaded < arc.total) {
        const label = arc.busy ? "\u52A0\u8F7D\u4E2D\u2026" : arc.error ? "\u52A0\u8F7D\u5931\u8D25\uFF0C\u70B9\u51FB\u91CD\u8BD5" : `\u518D\u52A0\u8F7D ${ARCHIVE_PAGE_SIZE} \u6761\uFF08\u5DF2\u52A0\u8F7D ${arc.loaded}/${arc.total}\uFF09`;
        options.push(
          import_react3.default.createElement(
            "option",
            { key: "__archive-more", value: ARCHIVE_MORE_SENTINEL, disabled: arc.busy },
            label
          )
        );
      } else {
        options.push(
          import_react3.default.createElement(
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
      import_react3.default.createElement(
        "option",
        { key: "__archive-load", value: ARCHIVE_LOAD_SENTINEL, disabled: arc.busy },
        label
      )
    );
  }
  return import_react3.default.createElement(
    "span",
    { style: { display: "inline-flex", alignItems: "center", gap: SPACE.xs, minWidth: 0 } },
    import_react3.default.createElement(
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
    import_react3.default.createElement(
      "span",
      { style: { fontSize: 10, color: tc.text3, flex: "none", pointerEvents: "none" } },
      "\u25BE"
    )
  );
}
function RefreshControl({ snap }) {
  const [, setTick] = import_react3.default.useState(0);
  import_react3.default.useEffect(() => {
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
  return import_react3.default.createElement(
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
    import_react3.default.createElement(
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
    label ? import_react3.default.createElement(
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
  return import_react3.default.createElement(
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
      return import_react3.default.createElement(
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
        i > 0 ? import_react3.default.createElement("span", {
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
        i < STEPS.length - 1 ? import_react3.default.createElement("span", {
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
        import_react3.default.createElement(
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
          state === "missing" ? "\u26A0" : state === "done" ? "\u2713" : state === "active" ? import_react3.default.createElement("span", {
            style: {
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: tc.accent,
              display: "inline-block"
            }
          }) : null
        ),
        import_react3.default.createElement(
          "span",
          { style: { fontSize: 11, textAlign: "center", ...labelStyle } },
          label
        ),
        // sub-state rides under the CURRENT segment only (done collapses
        // the track — its 已完成 shows in the card meta line instead)
        state === "active" && phase?.subLabel ? import_react3.default.createElement(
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
  return import_react3.default.createElement(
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
      return import_react3.default.createElement(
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
        i > 0 ? import_react3.default.createElement("span", {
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
        i < n - 1 ? import_react3.default.createElement("span", {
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
        import_react3.default.createElement(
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
          state === "missing" ? "\u26A0" : state === "done" ? "\u2713" : state === "current" ? import_react3.default.createElement("span", {
            style: {
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: tc.accent,
              display: "inline-block"
            }
          }) : null
        ),
        import_react3.default.createElement(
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
  return import_react3.default.createElement(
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
    untracked ? import_react3.default.createElement(
      "span",
      { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
      "\uFF1F"
    ) : optionalPending ? import_react3.default.createElement(
      "span",
      { style: { justifySelf: "center", fontSize: 10, color: tc.text3 } },
      "\u2298"
    ) : import_react3.default.createElement("span", {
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
    import_react3.default.createElement(
      "span",
      { style: { fontFamily: MONO_STACK, fontSize: 11, color: tc.text3 } },
      s.id
    ),
    import_react3.default.createElement(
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
    s.tag ? import_react3.default.createElement(
      "span",
      { style: { fontSize: FONT.micro, color: tc.text3, whiteSpace: "nowrap" } },
      s.tag
    ) : null
  );
}
function PhaseCard({ p, cwd, taskDir, taskId, workspaces }) {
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
  return import_react3.default.createElement(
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
    emphasized ? import_react3.default.createElement("span", {
      style: {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: 2,
        background: isMissing ? warnTint.fg : tc.accent
      }
    }) : null,
    import_react3.default.createElement(
      "div",
      { style: { display: "flex", alignItems: "center", gap: SPACE.sm, marginBottom: 2 } },
      import_react3.default.createElement(
        "span",
        { style: { fontSize: 13, fontWeight: 600, color: tc.text } },
        p.label
      ),
      import_react3.default.createElement(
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
    import_react3.default.createElement(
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
    import_react3.default.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0 } },
      (p.steps ?? []).map((s) => import_react3.default.createElement(StepRow, { key: s.id, s }))
    ),
    (p.artifacts ?? []).length > 0 ? import_react3.default.createElement(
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
          ...a.present || reached ? {} : { opacity: 0.75 }
        };
        const dot = import_react3.default.createElement("span", {
          style: {
            width: 5,
            height: 5,
            borderRadius: "50%",
            background: "currentColor",
            opacity: 0.8,
            flex: "none"
          }
        });
        if (a.present && cwd && taskDir) {
          const absolutePath = `${cwd}/.trellis/tasks/${taskDir}/${a.name}`;
          const title = `${a.name} \xB7 \u70B9\u51FB\u5728\u7F16\u8F91\u5668\u4E2D\u6253\u5F00\uFF08${absolutePath}\uFF09`;
          const openPath = workspaces && typeof workspaces.openPath === "function" ? workspaces.openPath : null;
          if (openPath) {
            return import_react3.default.createElement(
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
            );
          }
          return import_react3.default.createElement(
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
          );
        }
        return import_react3.default.createElement(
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
function PhaseCards({ phases, cwd, taskDir, taskId, workspaces }) {
  return import_react3.default.createElement(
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
      (p) => import_react3.default.createElement(PhaseCard, { key: p.id, p, cwd, taskDir, taskId, workspaces })
    )
  );
}
function ChainChip({ node }) {
  const [open, setOpen] = import_react3.default.useState(false);
  const notRequired = !node.required;
  const tint = statusTint(CHAIN_TINT[node.status] ?? "neutral");
  const chipStyle = open ? { border: `1px solid ${tc.accent}`, background: tc.surface2, color: tc.text } : notRequired ? { border: `1px dashed ${tc.hairline}`, background: "transparent", color: tc.text3 } : { border: `1px solid ${tint.border}`, background: tint.bg, color: tc.text };
  return import_react3.default.createElement(
    "div",
    { style: { display: "flex", flexDirection: "column", alignItems: "flex-start", maxWidth: "100%" } },
    import_react3.default.createElement(
      "span",
      {
        style: {
          display: "inline-flex",
          alignItems: "center",
          gap: SPACE.xs,
          flexWrap: "wrap"
        }
      },
      import_react3.default.createElement(
        "button",
        {
          type: "button",
          className: `tc-chip${notRequired ? " is-muted" : ""}`,
          onClick: () => setOpen((v) => !v),
          title: notRequired ? "\u975E\u672C\u6B21\u8981\u6C42" : node.trigger ? `\u89E6\u53D1\uFF1A${node.trigger}` : void 0,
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
        import_react3.default.createElement("span", {
          style: {
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: notRequired && !open ? tc.text3 : tint.fg,
            flex: "none"
          }
        }),
        node.label
      ),
      node.trigger ? import_react3.default.createElement(
        "span",
        { style: { fontSize: FONT.micro, color: tc.text3 } },
        `\u89E6\u53D1\uFF1A${node.trigger}`
      ) : null
    ),
    open && node.output ? import_react3.default.createElement(
      "div",
      {
        style: {
          background: tc.surface2,
          borderRadius: RADIUS.md,
          padding: SPACE.md,
          marginTop: SPACE.xs,
          minWidth: 220,
          maxWidth: "100%"
        }
      },
      import_react3.default.createElement(
        "div",
        {
          style: {
            fontSize: FONT.body,
            color: tc.text,
            whiteSpace: "pre-wrap",
            minWidth: 0
          }
        },
        node.output.summary
      ),
      import_react3.default.createElement(
        "div",
        {
          style: {
            marginTop: SPACE.xs,
            fontSize: FONT.micro,
            color: tc.text3,
            fontVariantNumeric: "tabular-nums"
          }
        },
        node.output.ts ? `${dateLabel(node.output.ts)} ${timeLabel(node.output.ts)} \xB7 ` : "",
        node.output.source
      )
    ) : null
  );
}
var SEV_MARK = { critical: "\u26A0", warning: "\u26A0", info: "\u2139" };
function AttentionItem({ item }) {
  const tint = statusTint(item.severity === "warning" ? "warn" : item.severity);
  const mark = SEV_MARK[item.severity] ?? "\u2139";
  return import_react3.default.createElement(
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
    import_react3.default.createElement(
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
    import_react3.default.createElement(
      "div",
      { style: { minWidth: 0 } },
      import_react3.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        item.title
      ),
      item.action ? import_react3.default.createElement(
        "div",
        { style: { fontSize: 12, color: tc.text3, marginTop: 2 } },
        `\u21B3 ${item.action}`
      ) : null,
      item.evidence ? import_react3.default.createElement(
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
  return import_react3.default.createElement(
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
    import_react3.default.createElement(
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
    import_react3.default.createElement(
      "div",
      { style: { minWidth: 0 } },
      import_react3.default.createElement(
        "div",
        { style: { fontSize: FONT.body, fontWeight: 500, color: tc.text } },
        main
      ),
      idle != null ? import_react3.default.createElement(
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
  return { border: `1px solid ${tc.hairline}`, background: "transparent" };
}
function Timeline({ rows }) {
  if (!rows.length) {
    return import_react3.default.createElement(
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
  return import_react3.default.createElement(
    "div",
    null,
    items.map((item, idx) => {
      if (item.type === "divider") {
        return import_react3.default.createElement(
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
          import_react3.default.createElement(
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
          import_react3.default.createElement("span", {
            style: { flex: 1, height: 1, background: tc.hairline }
          })
        );
      }
      const prev = items[idx - 1];
      const next = items[idx + 1];
      const first = !prev || prev.type === "divider";
      const last = !next || next.type === "divider";
      return import_react3.default.createElement(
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
        import_react3.default.createElement(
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
        import_react3.default.createElement(
          "div",
          { style: { position: "relative", minHeight: 19 } },
          import_react3.default.createElement("span", {
            style: {
              position: "absolute",
              left: "calc(50% - 1px)",
              width: 2,
              top: first ? 10 : 0,
              bottom: last ? 10 : 0,
              background: tc.hairline
            }
          }),
          import_react3.default.createElement("span", {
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
        import_react3.default.createElement(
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
var MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
function GateTable({ events }) {
  if (!events.length) {
    return import_react3.default.createElement(
      "div",
      { style: { fontSize: FONT.body, color: tc.text3 } },
      "\u6682\u65E0\u95E8\u7981\u4E8B\u4EF6\u3002"
    );
  }
  const header = ["", "gate", "\u547D\u4EE4", "\u8017\u65F6", "\u65B0\u589E\u5931\u8D25", "HARD"];
  return import_react3.default.createElement(
    "div",
    null,
    import_react3.default.createElement(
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
        (h, i) => import_react3.default.createElement(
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
      return import_react3.default.createElement(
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
        import_react3.default.createElement(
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
        import_react3.default.createElement(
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
        import_react3.default.createElement(
          "div",
          {
            title: ev.command || void 0,
            style: {
              fontFamily: MONO_STACK,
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
        import_react3.default.createElement(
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
        import_react3.default.createElement(
          "div",
          { style: { justifySelf: "end" } },
          failures > 0 ? import_react3.default.createElement(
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
          ) : import_react3.default.createElement(
            "span",
            { style: { fontSize: 11, color: tc.text3 } },
            "\u2014"
          )
        ),
        import_react3.default.createElement(
          "div",
          { style: { justifySelf: "end" } },
          ev.hard ? import_react3.default.createElement(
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
  return import_react3.default.createElement(
    "div",
    {
      style: {
        background: tc.surface2,
        borderRadius: RADIUS.md,
        padding: SPACE.md,
        marginTop: SPACE.md
      }
    },
    import_react3.default.createElement(
      "div",
      {
        style: {
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: SPACE.sm
        }
      },
      tiles.map(
        ([label, value, alert]) => import_react3.default.createElement(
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
          import_react3.default.createElement(
            "div",
            { style: { fontSize: FONT.micro, color: tc.text3 } },
            label
          ),
          import_react3.default.createElement(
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
  const [open, setOpen] = import_react3.default.useState(false);
  return import_react3.default.createElement(
    Card,
    {
      title: import_react3.default.createElement(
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
        import_react3.default.createElement(
          "span",
          { style: { fontSize: 10, flex: "none", color: tc.text3 } },
          open ? "\u25BE" : "\u25B8"
        ),
        "\u95E8\u7981\u4E0E\u57FA\u7EBF"
      ),
      meta: `\u95E8\u7981 ${gates.total ?? 0} \u6B21`
    },
    open ? import_react3.default.createElement(
      import_react3.default.Fragment,
      null,
      import_react3.default.createElement(GateTable, { events }),
      import_react3.default.createElement(
        "div",
        { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.sm } },
        `\u95E8\u7981\u6C47\u603B\uFF1A${gates.total ?? 0} \u6B21 \xB7 \u2713${gates.pass ?? 0} \u2717${gates.fail ?? 0} \u26A0${gates.warn ?? 0} \u2298${gates.skipped ?? 0}` + (gates.hardFailures ? ` \xB7 HARD \u5931\u8D25 ${gates.hardFailures}` : "")
      ),
      import_react3.default.createElement(BaselineTiles, { baseline })
    ) : null
  );
}
function WorkflowPanel(props) {
  const { sessionId, cwd } = useSessionFacts(props);
  usePolling({ cwd, sessionId });
  const snap = useStore();
  const data = cwd ? snap.data : null;
  import_react3.default.useEffect(() => {
    ensureStyles();
  }, []);
  if (!cwd) {
    return import_react3.default.createElement(EmptyState, null, "\u5F53\u524D\u4F1A\u8BDD\u6CA1\u6709\u53EF\u8BC6\u522B\u7684\u5DE5\u4F5C\u533A\u3002");
  }
  if (!data) {
    return import_react3.default.createElement(EmptyState, null, "\u52A0\u8F7D\u4E2D\u2026");
  }
  if (data.trellis === false) {
    return import_react3.default.createElement(
      EmptyState,
      null,
      "\u6B64\u5DE5\u4F5C\u533A\u4E0D\u662F Trellis \u9879\u76EE\u3002\u8FD0\u884C /trellis-init \u521D\u59CB\u5316\u540E\u8FD9\u91CC\u4F1A\u663E\u793A\u5DE5\u4F5C\u6D41\u72B6\u6001\u3002"
    );
  }
  if (data.task === null) {
    const hint = (data.attention ?? []).find((a) => a.kind === "no-task")?.title ?? "\u65E0\u6D3B\u52A8\u4EFB\u52A1 \u2014\u2014 \u63CF\u8FF0\u4F60\u7684\u5F00\u53D1\u4EFB\u52A1\u5373\u53EF\u5F00\u59CB";
    const info = statusTint("info");
    return import_react3.default.createElement(
      "div",
      { style: { maxWidth: 860, margin: "0 auto", padding: `${SPACE.xl}px 8px` } },
      import_react3.default.createElement(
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
        import_react3.default.createElement(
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
        import_react3.default.createElement(
          "div",
          { style: { fontSize: FONT.body, color: tc.text2 } },
          hint
        ),
        import_react3.default.createElement(TaskPicker, {
          sessionId,
          cwd,
          tasks: data.tasks ?? [],
          archiveTotal: data.archiveTotal ?? 0,
          currentTaskId: null,
          taskSource: null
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
  return import_react3.default.createElement(
    "div",
    {
      className: "tc-scroll",
      style: {
        maxWidth: 860,
        margin: "0 auto",
        padding: `${SPACE.xl}px 8px`,
        overflowY: "auto",
        height: "100%"
      }
    },
    // Header hero: eyebrow + status dot + title-style picker + status pill
    import_react3.default.createElement(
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
      import_react3.default.createElement(
        "div",
        { style: { minWidth: 0 } },
        import_react3.default.createElement(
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
        import_react3.default.createElement(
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
          import_react3.default.createElement("span", {
            title: data.task.status ?? void 0,
            style: {
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: st.fg,
              flex: "none"
            }
          }),
          import_react3.default.createElement(TaskPicker, {
            sessionId,
            cwd,
            tasks: data.tasks ?? [],
            archiveTotal: data.archiveTotal ?? 0,
            currentTaskId: data.task.id,
            taskSource: data.task.source
          }),
          taskStatus ? import_react3.default.createElement(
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
          data.task.source === "manual" ? import_react3.default.createElement(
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
          ) : null
        )
      ),
      import_react3.default.createElement(RefreshControl, { snap })
    ),
    // 进度
    import_react3.default.createElement(
      Card,
      {
        title: "\u8FDB\u5EA6",
        // Meta compound `${label}·${subLabel}` (e.g. 执行·质量检查); the
        // done sub-state collapses to 已完成 (AC15). Stale-payload fallback:
        // no subLabel → bare label.
        meta: phase ? import_react3.default.createElement(
          "span",
          null,
          `${phase.subState === "done" ? "\u5DF2\u5B8C\u6210" : phase.subLabel ? `${phase.label}\xB7${phase.subLabel}` : phase.label} \xB7 \u6700\u8FD1\u6D3B\u52A8 ${phase.minutesIdle ?? "?"} \u5206\u949F\u524D`,
          phase.stalled ? import_react3.default.createElement(
            "span",
            { style: { color: warnTint.fg } },
            " \xB7 \u7591\u4F3C\u5361\u4F4F"
          ) : null
        ) : null
      },
      // 段位卡片形态：stepper 列位与下方卡片一一对齐 + 每段一张卡（全段
      // 进度常显）；旧 payload（无 phases）退回 phase 驱动的 stepper。
      // phases:[]（no-task 边界）走新分支但不渲染空 stepper/cards。
      phases ? import_react3.default.createElement(
        import_react3.default.Fragment,
        null,
        phases.length > 0 ? import_react3.default.createElement(PhaseStepper, { phases }) : null,
        phases.length > 0 ? import_react3.default.createElement(PhaseCards, {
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
          workspaces: props.workspaces ?? null
        }) : null
      ) : import_react3.default.createElement(ProgressTrack, { phase }),
      chain.length > 0 ? import_react3.default.createElement(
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
        chain.map((node) => import_react3.default.createElement(ChainChip, { key: node.nodeId, node }))
      ) : null
    ),
    // 需要你介入
    import_react3.default.createElement(
      Card,
      { title: "\u9700\u8981\u4F60\u4ECB\u5165" },
      import_react3.default.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: SPACE.sm } },
        hasRealItems ? attention.filter((a) => a.severity !== "ok").map((a, i) => import_react3.default.createElement(AttentionItem, { key: i, item: a })) : import_react3.default.createElement(AllClearCard, {
          item: attention.find((a) => a.severity === "ok") ?? null,
          phase
        })
      )
    ),
    // 最近动态
    import_react3.default.createElement(
      Card,
      { title: "\u6700\u8FD1\u52A8\u6001" },
      import_react3.default.createElement(Timeline, { rows: data.activity ?? [] })
    ),
    // 门禁与基线（默认折叠）
    import_react3.default.createElement(GateDetails, {
      events: data.recentEvents ?? [],
      gates,
      baseline: data.baseline ?? null
    })
  );
}

// src-client/settings-tab.jsx
var import_react4 = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
var FIELDS = [
  {
    key: "statusCard",
    type: "bool",
    label: "Web \u72B6\u6001\u5361",
    hint: "\u4F1A\u8BDD\u72B6\u6001\u80F6\u56CA\u4E0E trellis workflow \u6807\u7B7E\u9875\uFF08\u542B /trellis-card \u7AEF\u70B9\uFF09\uFF1B\u5173\u95ED\u5373\u65F6\u5378\u8F7D\u8DEF\u7531"
  },
  {
    key: "injectWorkflowState",
    type: "bool",
    label: "\u6BCF\u8F6E\u5DE5\u4F5C\u6D41\u72B6\u6001\u6CE8\u5165",
    hint: "\u5BF9\u65B0\u5EFA\u4F1A\u8BDD\u751F\u6548\uFF08\u5DF2\u5F00\u542F\u7684\u4F1A\u8BDD\u4FDD\u6301\u73B0\u72B6\u76F4\u81F3\u91CD\u542F\uFF09"
  },
  {
    key: "stallMinutes",
    type: "number",
    label: "\u5361\u4F4F\u5224\u5B9A\uFF08\u5206\u949F\uFF09",
    hint: "\u65E0\u6D3B\u52A8\u8D85\u8FC7\u8BE5\u5206\u949F\u4E14\u5B58\u5728\u672A\u89E3\u51B3\u5931\u8D25\u65F6\uFF0C\u5361\u7247\u63D0\u793A\u300C\u7591\u4F3C\u5361\u4F4F\u300D"
  },
  {
    key: "circuitBreakerThreshold",
    type: "number",
    label: "\u56DE\u9000\u7194\u65AD\u9608\u503C",
    hint: "meta.rollbacks.count \u8FBE\u5230\u8BE5\u503C\u89E6\u53D1\u7194\u65AD\u8B66\u793A\uFF08\u9ED8\u8BA4 3\uFF09"
  },
  {
    key: "pythonCommand",
    type: "text",
    label: "Python \u89E3\u91CA\u5668",
    hint: "\u8FD0\u884C .trellis/scripts \u7684\u547D\u4EE4\uFF1BWindows \u4E0A\u8BBE\u4E3A python"
  },
  {
    key: "workflowSectionOrder",
    type: "number",
    label: "\u63D0\u793A\u6BB5\u987A\u5E8F",
    hint: "systemPrompt section \u7684 order\uFF08\u9ED8\u8BA4 -97\uFF0C\u8D8A\u9760\u524D\u6E32\u67D3\u8D8A\u65E9\uFF09\uFF1B\u65B0\u4F1A\u8BDD\u751F\u6548"
  }
];
var FEEDBACK_TEXT = {
  saving: "\u4FDD\u5B58\u4E2D\u2026",
  saved: "\u5DF2\u4FDD\u5B58",
  failed: "\u4FDD\u5B58\u5931\u8D25"
};
function FieldRow({ field, value, overridden, writable, onSet, onUnset, feedback }) {
  const commit2 = (0, import_react4.useCallback)(
    (next) => {
      if (next === value) return;
      onSet(field.key, next);
    },
    [field.key, value, onSet]
  );
  let control = null;
  if (field.type === "bool") {
    const on = value === true;
    control = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "button",
      {
        type: "button",
        role: "switch",
        "aria-checked": on,
        disabled: !writable,
        onClick: () => commit2(!on),
        style: {
          width: 34,
          height: 19,
          borderRadius: RADIUS.pill,
          border: `1px solid ${on ? tc.accent : tc.hairline}`,
          background: on ? tc.accentSoft : tc.surface2,
          position: "relative",
          cursor: writable ? "pointer" : "not-allowed",
          padding: 0,
          flex: "0 0 auto"
        },
        children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "span",
          {
            style: {
              position: "absolute",
              top: 1,
              left: on ? 16 : 1,
              width: 15,
              height: 15,
              borderRadius: "50%",
              background: on ? tc.accent : tc.text3,
              transition: "left 120ms ease"
            }
          }
        )
      }
    );
  } else if (field.type === "number") {
    control = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "input",
      {
        type: "number",
        defaultValue: value ?? "",
        disabled: !writable,
        onBlur: (e) => {
          const n = Number(e.target.value);
          commit2(Number.isFinite(n) ? n : value);
        },
        onKeyDown: (e) => {
          if (e.key === "Enter") e.target.blur();
        },
        style: inputStyle()
      },
      String(value)
    );
  } else {
    control = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "input",
      {
        type: "text",
        defaultValue: value ?? "",
        disabled: !writable,
        onBlur: (e) => commit2(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Enter") e.target.blur();
        },
        style: inputStyle({ minWidth: 160 })
      },
      String(value)
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: SPACE.md, padding: `${SPACE.sm} 0` }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { flex: 1, minWidth: 0 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: SPACE.xs }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: FONT.body, color: tc.text, fontWeight: 500 }, children: field.label }),
        overridden ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: FONT.micro, color: tc.accent }, children: "\xB7 \u5DF2\u8986\u76D6\u9ED8\u8BA4" }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: FONT.micro, color: tc.text3, marginTop: 2 }, children: field.hint })
    ] }),
    control,
    overridden && writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "button",
      {
        type: "button",
        title: "\u6062\u590D\u9ED8\u8BA4\uFF08\u7EE7\u627F\u63D2\u4EF6\u914D\u7F6E\uFF09",
        onClick: () => onUnset(field.key),
        style: ghostButtonStyle(),
        children: "\u91CD\u7F6E"
      }
    ) : null,
    feedback ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: FONT.micro, color: feedback === "failed" ? tc.text : tc.text3, width: 52 }, children: FEEDBACK_TEXT[feedback] ?? "" }) : null
  ] });
}
function TrellisSettingsTab({ scope }) {
  const subscribe2 = (0, import_react4.useCallback)((listener) => scope.subscribe(listener), [scope]);
  const getSnapshot2 = (0, import_react4.useCallback)(() => scope.getSnapshot(), [scope]);
  const snap = (0, import_react4.useSyncExternalStore)(subscribe2, getSnapshot2);
  const [feedback, setFeedback] = import_react4.default.useReducer((state, action) => ({ ...state, ...action }), {});
  const onSet = (0, import_react4.useCallback)(
    (key, value2) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.set(key, value2)).then(() => setFeedback({ [key]: "saved" })).catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope]
  );
  const onUnset = (0, import_react4.useCallback)(
    (key) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.unset(key)).then(() => setFeedback({ [key]: "saved" })).catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope]
  );
  if (snap?.mode !== "host" || snap?.status === "unavailable") {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: boxStyle(), children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: FONT.body, color: tc.text, fontWeight: 500 }, children: "\u5F53\u524D\u90E8\u7F72\u672A\u6302\u8F7D\u8BBE\u7F6E\u670D\u52A1" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: FONT.body, color: tc.text2, marginTop: SPACE.xs }, children: "\u63D2\u4EF6\u914D\u7F6E\u4ECD\u53EF\u901A\u8FC7 profile \u7684 cordis.patch.yml\uFF08config \u6BB5\uFF09\u8C03\u6574\uFF0C\u91CD\u542F\u751F\u6548\u3002" })
    ] });
  }
  if (snap?.status === "loading" || !snap || snap.value === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: boxStyle(), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: FONT.body, color: tc.text2 }, children: "\u6B63\u5728\u8BFB\u53D6\u914D\u7F6E\u2026" }) });
  }
  const value = snap.value ?? {};
  const user = snap.user ?? {};
  const writable = snap.writable !== false;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { padding: SPACE.lg, maxWidth: 640 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: FONT.body, color: tc.text2, marginBottom: SPACE.md }, children: "dsh-trellis \u63D2\u4EF6\u914D\u7F6E\uFF08\u5199\u5165 ~/.dsh/settings.yaml \u7684 dsh-trellis \u6BB5\uFF0C\u514D\u91CD\u542F\u751F\u6548\uFF1B \u5C42\u7EA7\uFF1A\u9ED8\u8BA4\u503C \u2190 \u63D2\u4EF6\u914D\u7F6E \u2190 \u6B64\u5904\u8986\u76D6\uFF09" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { borderTop: `1px solid ${tc.hairline}` }, children: FIELDS.map((field) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      FieldRow,
      {
        field,
        value: value[field.key],
        overridden: Object.prototype.hasOwnProperty.call(user, field.key),
        writable,
        onSet,
        onUnset,
        feedback: feedback[field.key] ?? null
      },
      field.key
    )) }),
    !writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.sm }, children: "\u5F53\u524D\u8BBE\u7F6E\u53EA\u8BFB\uFF08provider \u672A\u5F00\u653E\u5199\u5165\uFF09\u3002" }) : null
  ] });
}
function boxStyle() {
  return {
    margin: SPACE.lg,
    padding: SPACE.lg,
    borderRadius: RADIUS.md,
    border: `1px solid ${tc.hairline}`,
    background: tc.surface
  };
}
function inputStyle(extra = {}) {
  return {
    fontSize: FONT.body,
    color: tc.text,
    background: tc.surface,
    border: `1px solid ${tc.hairline}`,
    borderRadius: RADIUS.sm,
    padding: `${SPACE.xs}px ${SPACE.sm}px`,
    width: 110,
    ...extra
  };
}
function ghostButtonStyle() {
  return {
    fontSize: FONT.micro,
    color: tc.text2,
    background: "transparent",
    border: `1px solid ${tc.hairline}`,
    borderRadius: RADIUS.sm,
    padding: `${SPACE.xs}px ${SPACE.sm}px`,
    cursor: "pointer",
    flex: "0 0 auto"
  };
}

// src-client/boundary.jsx
var import_react5 = __toESM(require("react"), 1);
var TrellisBoundary = class extends import_react5.default.Component {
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
      return import_react5.default.createElement(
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
  return import_react5.default.createElement(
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
  const workspaces = typeof ctx?.get === "function" ? (() => {
    try {
      return ctx.get("workspaces");
    } catch {
      return null;
    }
  })() : null;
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
        return import_react6.default.createElement(
          TrellisBoundary,
          null,
          hasKit ? import_react6.default.createElement(WorkflowPanel, { ...props, workspaces }) : import_react6.default.createElement(DebugBox, { props })
        );
      }
    )
  );
  ctx.slots.inject(
    "conversation.session.header.actions",
    () => ctx.slots.register(
      { name: "conversation.session.header.actions", id: "trellis-pill" },
      function PillSeat(props) {
        return import_react6.default.createElement(
          TrellisBoundary,
          null,
          import_react6.default.createElement(StatusPill, props)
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
      "settings.plugins.tab",
      () => ctx.slots.register(
        {
          name: "settings.plugins.tab",
          id: "dsh-trellis",
          order: 20,
          label: () => "Trellis \u5DE5\u4F5C\u6D41"
        },
        function SettingsSeat() {
          return import_react6.default.createElement(
            TrellisBoundary,
            null,
            import_react6.default.createElement(TrellisSettingsTab, { scope })
          );
        }
      )
    );
  }
}
		return module.exports;
	}
});
