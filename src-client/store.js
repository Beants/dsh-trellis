/**
 * Shared status store for the browser half — one poller feeds both the pill
 * and the trellis workflow panel. No React here: plain pub/sub so components
 * subscribe via useSyncExternalStore.
 *
 * INVARIANT: getSnapshot must return a NEW object identity whenever the data
 * changes. useSyncExternalStore re-reads the snapshot on every notify and
 * skips the re-render when Object.is(prev, next) holds — mutating a store
 * object in place (the previous design) meant listeners fired but the
 * reference never changed, so the UI stayed on its first render forever
 * ("加载中…" never resolving). commit() replaces the snapshot immutably.
 */

let snapshot = { data: null, failed: false, updatedAt: null };

export function getSnapshot() {
  return snapshot;
}

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit({ data, failed }) {
  // updatedAt only advances on a successful fetch — a failed fetch
  // preserves the previous timestamp so the freshness label never lies
  // about when the last good data arrived (AC13).
  const updatedAt = failed ? snapshot.updatedAt : Date.now();
  snapshot = { data, failed, updatedAt };
  for (const listener of listeners) listener();
}

/** Latest fetch context getters (set by startPolling). */
let getCwd = () => null;
let getSessionId = () => null;

/**
 * Task-id override: when set, the picker chose a specific task manually.
 * Persisted per tab+session in sessionStorage so a page refresh restores
 * the choice without extra wiring. The key is read lazily each fetch so
 * a setTaskId() call immediately flows into the next tick.
 */
let getTaskIdOverride = () => null;

function storageKey(sessionId) {
  return `trellis-card:taskId:${sessionId}`;
}

/**
 * Write a manual task-id override (or clear it when taskId is empty/null).
 * Persists to sessionStorage keyed by sessionId so a refresh restores it.
 */
export function setTaskId(sessionId, taskId) {
  if (!sessionId) return;
  try {
    if (taskId) {
      sessionStorage.setItem(storageKey(sessionId), taskId);
    } else {
      sessionStorage.removeItem(storageKey(sessionId));
    }
  } catch {
    // sessionStorage may be unavailable (private mode, sandboxed iframe)
  }
}

/**
 * Trigger one immediate fetch, reusing the existing tick guard (visible tab
 * only). Called by the picker onChange so the UI updates within the click
 * rather than waiting up to 5 s for the next poll tick.
 */
export function refreshNow() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  fetchOnce();
}

/**
 * On-demand archive page fetch (GET /trellis-card/api/archive) — the picker's
 *「加载归档…」/「再加载 10 条」entries call this. Deliberately NOT part of the
 * shared poller store: the archive listing left the 5s payload (08-26
 * archive-on-demand) and the picker's archive state is component-local, so a
 * refresh resets it to「未加载」by design. Throws on any failure so the
 * caller's state machine can surface a retry entry; shape-checked payload
 * (groups must be an array) so a corrupt 200 never renders garbage.
 *
 * @returns {Promise<{total:number, limit:number, offset:number, groups:{month:string, tasks:{id:string,status:string|null}[]}[]}>}
 */
export async function fetchArchivePage({ cwd, limit = 10, offset = 0 }) {
  const params = new URLSearchParams({
    cwd,
    limit: String(limit),
    offset: String(offset),
  });
  const res = await fetch(`/trellis-card/api/archive?${params.toString()}`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const payload = await res.json();
  if (
    payload == null ||
    typeof payload !== "object" ||
    !Array.isArray(payload.groups) ||
    typeof payload.total !== "number"
  ) {
    throw new Error("bad archive payload");
  }
  return payload;
}

/**
 * set-current-task POST (08-27-set-current-task-endpoint): bind the
 * per-session current-task pointer host-side. ONLY called from the
 *「设为当前任务」button, which renders exclusively when the status payload's
 * mutation.enabled says the route is mounted — no blind 404s. Throws with
 * the server's error message so the caller can surface inline feedback.
 *
 * @returns {Promise<{ok:true, currentTaskId:string}>}
 */
export async function setCurrentTask({ cwd, sessionId, taskId }) {
  const res = await fetch("/trellis-card/set-current-task", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ workspacePath: cwd, sessionId, taskId }),
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    // fall through to the status-based error
  }
  if (!res.ok || !payload || payload.ok !== true) {
    throw new Error(payload?.error || `status ${res.status}`);
  }
  return payload;
}

// In-flight guard: prevents button-spam + poller concurrency races.
// A second fetchOnce while one is already running is a silent no-op (AC13).
let inFlight = false;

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
      headers: { accept: "application/json" },
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const payload = await res.json();
    commit({ data: payload.trellis === false ? { trellis: false } : payload, failed: false });
  } catch {
    // silent degrade: keep last good payload, mark unhealthy
    commit({ data: snapshot.data, failed: true });
  } finally {
    inFlight = false;
  }
}

/**
 * Start the single shared poller. Idempotent; later calls only refresh the
 * context getters used by subsequent ticks.
 */
export function startPolling({ getCwd: nextGetCwd, getSessionId: nextGetSessionId, intervalMs = 5000 } = {}) {
  if (nextGetCwd) getCwd = nextGetCwd;
  if (nextGetSessionId) getSessionId = nextGetSessionId;
  // Task-id override getter: reads sessionStorage lazily each tick so a
  // setTaskId() call is picked up by the very next fetch without needing
  // to re-wire the poller.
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
