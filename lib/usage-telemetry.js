/**
 * Usage telemetry — bounded in-memory spec/skill usage tracking per session.
 *
 * The host half subscribes to `fs/observed` (spec file reads) and
 * `tools/result` (skill loads), stamps every record with the calling
 * agent's session id, and serves a `usage` section on /api/status filtered
 * by the requesting workspace + session. Pure in-memory ring buffers
 * (CAP=40 each, restart clears); this module NEVER writes to the
 * filesystem — the read-only projection invariant is absolute here.
 *
 * Usage tracking pattern borrowed from QianziTech/dsh-trellis-dashboard (MIT).
 */

/**
 * Spec-usage interest: trellis spec dirs, project skills, dsh skills.
 * Matches both separator styles (posix + win32 display paths).
 */
const INTEREST = /\.trellis[\\/]spec[\\/]|\.agents[\\/]skills[\\/]|\.dsh[\\/]skills[\\/]/;

/** Path relative to the first interest-directory anchor (".trellis/spec/…"). */
export function toRel(p) {
  const m = /(\.trellis[\\/]|\.agents[\\/]|\.dsh[\\/])/.exec(p);
  return m ? p.slice(m.index) : p;
}

/** Normalize separators (and trailing slashes) so prefix comparisons are cross-platform. */
export function normSep(p) {
  return String(p).replace(/\\/g, "/").replace(/\/+$/, "");
}

/**
 * Session identity of an exec/actor: `exec.agent.id`. The declared
 * `exec.agent.sessionId` is null at runtime (dsh-runtime-pitfalls §1) —
 * never use it. Any missing/malformed shape degrades to "" (record dropped).
 */
export function agentIdOf(exec) {
  try {
    if (exec && exec.agent && typeof exec.agent.id === "string" && exec.agent.id) {
      return exec.agent.id;
    }
  } catch {
    /* ignore */
  }
  return "";
}

/** Explicit empty usage section (never a missing field — US-002 AC3). */
export function emptyUsage() {
  return { specReads: [], skillLoads: [] };
}

/**
 * Create the tracker.
 *
 * @param {{cap?: number}} opts ring-buffer cap per record type (default 40).
 * @returns {{
 *   handleFsObserved: (target: object, observation: unknown, actor: object) => void,
 *   handleToolsResult: (exec: object) => void,
 *   usageFor: (workspacePath: string, sessionId: string) => {specReads: Array, skillLoads: Array},
 * }}
 */
export function createUsageTracker({ cap = 40 } = {}) {
  /** @type {Array<{path:string, rel:string, at:string, sessionId:string}>} */
  const specReads = [];
  /** @type {Array<{skill:string, at:string, sessionId:string}>} */
  const skillLoads = [];

  const push = (list, record) => {
    list.unshift(record);
    if (list.length > cap) list.length = cap;
  };

  return {
    /**
     * `fs/observed` handler. Records {path, rel, at, sessionId} when the
     * display path hits an interest directory; every other shape (missing
     * displayPath, non-interest path, actor without agent.id) is silently
     * skipped, and a throwing callback path is contained (US-001 AC3).
     */
    handleFsObserved(target, _observation, actor) {
      try {
        const p = target && typeof target.displayPath === "string" ? target.displayPath : "";
        if (!p || !INTEREST.test(p)) return;
        const sessionId = agentIdOf(actor);
        if (!sessionId) return;
        push(specReads, { path: p, rel: toRel(p), at: new Date().toISOString(), sessionId });
      } catch {
        /* non-fatal: telemetry must never crash the plugin */
      }
    },

    /**
     * `tools/result` handler. Records {skill, at, sessionId} only for
     * exec.name === "skill" with a non-empty arguments.name.
     */
    handleToolsResult(exec) {
      try {
        if (!exec || exec.name !== "skill") return;
        const args = exec.arguments && typeof exec.arguments === "object" ? exec.arguments : {};
        const skill = typeof args.name === "string" ? args.name : "";
        if (!skill) return;
        const sessionId = agentIdOf(exec);
        if (!sessionId) return;
        push(skillLoads, { skill, at: new Date().toISOString(), sessionId });
      } catch {
        /* non-fatal */
      }
    },

    /**
     * Usage section for one request: only records inside workspacePath
     * (normalized-separator, path-boundary compare — a sibling workspace
     * whose name extends the prefix, `ws` vs `ws-2`, never matches) AND
     * stamped with the requesting sessionId (zero cross-session leakage).
     */
    usageFor(workspacePath, sessionId) {
      const ws = normSep(workspacePath ?? "");
      const sid = typeof sessionId === "string" ? sessionId : "";
      return {
        specReads: specReads
          .filter(
            (r) =>
              r.sessionId === sid && ws !== "" && normSep(r.path).startsWith(`${ws}/`),
          )
          .slice(0, cap),
        skillLoads: skillLoads.filter((s) => s.sessionId === sid).slice(0, cap),
      };
    },
  };
}
