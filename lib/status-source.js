/**
 * dsh-trellis status-source — pure functions powering /trellis-card/api/status.
 *
 * Everything here is deterministic and side-effect free: parsers take file
 * *contents* (strings) or explicit lists, evaluators take plain data. The HTTP
 * layer in lib/index.js owns all IO so every rule below is node:test-able.
 *
 * Field names follow .trellis/spec/guides/dashboard-evidence-contract.md
 * (EvidenceSummary / AttentionItem) where applicable.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { reverseSessionLookup } from "./task-content.js";

// ---------------------------------------------------------------------------
// gate-result.jsonl
// ---------------------------------------------------------------------------

const GATE_PHASES = new Set(["plan", "implement", "check", "finish"]);
const GATE_STATUSES = new Set(["pass", "fail", "warn", "skipped"]);

function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function normalizeGateEvent(raw) {
  const status = asString(raw.status, "skipped");
  return {
    schema: Number(raw.schema ?? 1),
    ts: asString(raw.ts),
    task: asString(raw.task),
    phase: GATE_PHASES.has(asString(raw.phase)) ? asString(raw.phase) : "check",
    gate: asString(raw.gate),
    command: asString(raw.command),
    status: GATE_STATUSES.has(status) ? status : "skipped",
    duration_ms: Number(raw.duration_ms ?? 0) || 0,
    hard: Boolean(raw.hard),
    summary: asString(raw.summary),
    evidence: Array.isArray(raw.evidence) ? raw.evidence.map(String) : [],
    new_failures: Number(raw.new_failures ?? 0) || 0,
    // 08-28-test-data-dashboard US-001/002/005: keep the artifact-first test
    // count fields so evaluateChain/buildActivity/the provenance probe can
    // read them. Older events without these keys keep them undefined — the
    // display surfaces then hide (pure additive rendering).
    metrics:
      raw.metrics && typeof raw.metrics === "object" && !Array.isArray(raw.metrics)
        ? raw.metrics
        : undefined,
    metrics_source:
      raw.metrics_source === "parsed" || raw.metrics_source === "inline"
        ? raw.metrics_source
        : undefined,
  };
}

/**
 * Numeric test-count guard: metrics counts as present only when BOTH
 * passed/total are finite numbers (US-001 AC-3 — no placeholder 0 from a
 * malformed metrics object).
 */
function numericMetrics(event) {
  const m = event?.metrics;
  if (!m || typeof m !== "object") return null;
  const passed = Number(m.passed);
  const total = Number(m.total);
  if (!Number.isFinite(passed) || !Number.isFinite(total)) return null;
  return { passed, total };
}

/**
 * Test-like command-key check (08-28-test-data-dashboard D5).
 * SINGLE SOURCE OF TRUTH is the Python side:
 * `.trellis/workflows/ai-native-harness-dev/scripts/baseline.py`
 * `_is_test_like_key` — exact-id set {unit, api, e2e, integration, pyunit}
 * OR substring "test" (so skill-tests/e2e-tests count; lint/typecheck never
 * contain "test"). JS cannot import Python; drift is pinned by UT-009-style
 * truth-table tests kept in lockstep with
 * tests/test_evidence_runtime.py::test_is_test_like_key_truth_table.
 */
const TEST_LIKE_KEYS = new Set(["unit", "api", "e2e", "integration", "pyunit"]);

export function isTestLikeKey(key) {
  const lowered = String(key ?? "").toLowerCase();
  return TEST_LIKE_KEYS.has(lowered) || lowered.includes("test");
}

/** Parse gate-result.jsonl contents; malformed lines are skipped. */
export function parseGateResultJsonl(raw) {
  if (typeof raw !== "string") return [];
  const events = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      const looksLikeEvent =
        parsed &&
        typeof parsed === "object" &&
        ["status", "gate", "command", "ts"].some((k) => k in parsed);
      if (looksLikeEvent) {
        events.push(normalizeGateEvent(parsed));
      }
    } catch {
      // tolerate malformed lines by design
    }
  }
  return events;
}

/** Aggregate gate events into an EvidenceSummary (spec contract fields). */
export function summarizeGates(events, { recentLimit = 20 } = {}) {
  const summary = {
    total: events.length,
    pass: 0,
    fail: 0,
    warn: 0,
    skipped: 0,
    hardFailures: 0,
    softScars: 0,
    latestAt: null,
  };
  let latestTs = "";
  for (const ev of events) {
    if (ev.status === "pass") summary.pass += 1;
    else if (ev.status === "fail") summary.fail += 1;
    else if (ev.status === "warn") summary.warn += 1;
    else summary.skipped += 1;
    if (ev.hard && ev.status === "fail") summary.hardFailures += 1;
    if (!ev.hard && (ev.status === "warn" || ev.status === "fail")) {
      summary.softScars += 1;
    }
    if (ev.ts > latestTs) latestTs = ev.ts;
  }
  summary.latestAt = latestTs || null;
  return { ...summary, recentEvents: events.slice(-recentLimit).reverse() };
}

/** Consecutive trailing failures (most recent run first). */
export function consecutiveFailures(events) {
  let count = 0;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].status === "fail") count += 1;
    else break;
  }
  return count;
}

// ---------------------------------------------------------------------------
// task.json meta
// ---------------------------------------------------------------------------

export function readTaskMeta(taskJsonRaw) {
  let data = {};
  if (typeof taskJsonRaw === "string") {
    try {
      data = JSON.parse(taskJsonRaw);
    } catch {
      data = {};
    }
  }
  // JSON.parse("null") / ("false") yield non-objects; normalize to {} so a
  // missing or malformed task.json never crashes callers.
  if (!data || typeof data !== "object") data = {};
  const meta = data.meta && typeof data.meta === "object" ? data.meta : {};
  const rollbacks =
    meta.rollbacks && typeof meta.rollbacks === "object"
      ? { phase: asString(meta.rollbacks.phase), count: Number(meta.rollbacks.count ?? 0) || 0 }
      : null;
  // meta.prd_confirmed raw value as a timestamp when it's the ISO string
  // form (gate_prd_confirm.py --confirm); parsed lazily so a garbage string
  // still yields null. LEGACY DEGRADE: boolean `true` (pre-script convention)
  // carries no timestamp, so prdConfirmedAt is null — the prd-revised
  // warning cannot compare and stays silent rather than false-firing.
  // prdConfirmed (the boolean) is untouched: the truthy contract in
  // .trellis/spec/dsh-plugin/status-data-contract.md is load-bearing.
  const prdConfirmedRaw = meta.prd_confirmed;
  let prdConfirmedAt = null;
  if (typeof prdConfirmedRaw === "string") {
    const t = Date.parse(prdConfirmedRaw);
    if (!Number.isNaN(t)) prdConfirmedAt = prdConfirmedRaw;
  }
  return {
    id: asString(data.id) || asString(data.name),
    status: asString(data.status) || null,
    baseBranch: asString(data.base_branch) || "main",
    // gate_prd_confirm.py --confirm records an ISO *timestamp* (truthy);
    // plain `true` is the pre-script convention. Any truthy value = confirmed;
    // only false/empty/absent keep the "PRD 待确认" attention item alive.
    prdConfirmed: Boolean(meta.prd_confirmed),
    prdConfirmedAt,
    rollbacks,
  };
}

// ---------------------------------------------------------------------------
// baseline/diff.json
// ---------------------------------------------------------------------------

export function summarizeBaselineDiff(diffRaw) {
  if (diffRaw == null) return null;
  try {
    const diff = JSON.parse(diffRaw);
    const failed = (entry) =>
      typeof entry === "string" ? entry : asString(entry && (entry.command ?? entry.id));
    const newFailed = Array.isArray(diff.new_failures)
      ? diff.new_failures.length
      : Number(diff.new_failures ?? 0) || 0;
    const knownFailed = Array.isArray(diff.known_failures)
      ? diff.known_failures.length
      : Number(diff.known_failures ?? 0) || 0;
    // canonical field per baseline-and-gate-result-protocol.md is
    // `resolved_failures`; older variants may use `resolved`
    const rawResolved = diff.resolved_failures ?? diff.resolved;
    const resolved = Array.isArray(rawResolved)
      ? rawResolved.length
      : Number(rawResolved ?? 0) || 0;
    // baseline.py's diff.json carries only failure lists — no `passed` count.
    // Protocol: absent metrics are unknown, never fabricated as 0. `passed`
    // stays null unless a diff variant explicitly provides the number.
    const passedRaw = diff.passed == null ? null : Number(diff.passed) || 0;
    return {
      passed: passedRaw,
      existingFailed: knownFailed,
      fixed: resolved,
      newFailed,
      newFailedCommands: Array.isArray(diff.new_failures)
        ? diff.new_failures.map(failed).filter(Boolean)
        : [],
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// lifecycle-events.jsonl
// ---------------------------------------------------------------------------

/**
 * Lifecycle protocol kinds carry their REQUIRED fields at the TOP LEVEL
 * (review-verdict.verdict/mode, phase-transition.fromStatus/toStatus —
 * .trellis/spec/guides/lifecycle-events-protocol.md); `data` is an OPTIONAL
 * free-extension bag. The parser below is the single normalization point:
 * it hoists the protocol fields the plugin consumes into `payload`, then
 * overlays `data` (data wins — a tagged node/gate inside data is more
 * specific than any top-level value).
 *
 * INCIDENT (2026-08-26): the original parser kept ONLY parsed.data, so a
 * canonical lifecycle_log.py event (top-level verdict, no data) lost its
 * verdict at parse time — evaluateChain's review branch then read
 * payload.verdict === undefined, hit its terminal else, and rendered an
 * APPROVED plan review as a FAILING 代码评审 node (⚠「代码评审 未通过」↳
 * Plan review: APPROVED). Same class as the prd_confirmed === true incident:
 * a consumer's shape assumption drifting from the producer's contract.
 */
const PAYLOAD_HOIST_FIELDS = [
  "verdict",
  "mode",
  "node",
  "gate",
  "fromStatus",
  "toStatus",
  // kind-specific top-level fields the timeline + lifecycleKind anchor read
  "anchor", // human-gate
  "role", // dispatch
  "status", // dispatch (worker handoff status — distinct from gate status)
  "channel", // consult
  "topic", // consult
  // attribution field common to ALL kinds (lifecycle-events-protocol 公共
  // 字段表: who performed the event — human-gate sign-off / sql-review
  // 人工审 etc). Hoisting it is additive for existing kinds (payload gains
  // one key at most); absent on the source event → no key (never "").
  "actor",
];

export function parseLifecycleEvents(raw) {
  if (typeof raw !== "string") return [];
  const events = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        const payload = {};
        for (const f of PAYLOAD_HOIST_FIELDS) {
          if (parsed[f] != null) payload[f] = parsed[f];
        }
        if (parsed.data && typeof parsed.data === "object") {
          Object.assign(payload, parsed.data);
        }
        events.push({
          kind: asString(parsed.kind),
          ts: asString(parsed.ts),
          summary: asString(parsed.summary),
          payload,
        });
      }
    } catch {
      // tolerate malformed lines
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Active-task list (for the browser picker)
// ---------------------------------------------------------------------------

/** Safe basename: no path separators, no traversal, just [A-Za-z0-9._-]+. */
const SAFE_TASK_ID = /^[A-Za-z0-9._-]+$/;

/**
 * Scan `.trellis/tasks/` for un-archived tasks the picker can list.
 * Returns [{id, status, sessions}], in_progress first, the rest by dir name
 * descending (`sessions` = dsh session ids bound to the task dir, [] when
 * none — 08-27-task-card-content US-003).
 * Directories whose task.json is unreadable are silently skipped (fault
 * tolerance: a half-written or corrupt dir never breaks the picker).
 */
export function listActiveTasks(cwd) {
  const tasksRoot = path.join(cwd, ".trellis", "tasks");
  let entries = [];
  try {
    entries = readdirSync(tasksRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const rows = [];
  const dirNames = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "archive") continue;
    try {
      const raw = readFileSync(path.join(tasksRoot, entry.name, "task.json"), "utf-8");
      const meta = readTaskMeta(raw);
      // Skip dirs whose task.json is unreadable or produced no useful
      // metadata (corrupt JSON → readTaskMeta returns id:""/status:null).
      // Without at least a status the entry is noise.
      if (!meta.status && !meta.id) continue;
      // Use meta.id (task.json's own id) to stay in the same id space as
      // resolveActiveTask / readTaskAt. Real-world projects often have
      // dir "08-24-foo" with task.json id "foo" — the picker must use one
      // consistent namespace or the <select> value never matches.
      rows.push({ id: meta.id || entry.name, status: meta.status || null });
      dirNames.push(entry.name);
    } catch {
      // missing task.json: silently skip
    }
  }
  // 任务↔会话反查 (08-27-task-card-content US-003): annotate each row with
  // the dsh_*.json session pointers bound to its DIRECTORY name (pitfalls
  // §4 — pointers reference dir names, not task.json ids). Read-only
  // annotation; it takes no part in the currentTask resolution chain.
  // Stale pointers (unknown dir names) are ignored — no orphan entries.
  const sessionsByDir = reverseSessionLookup(
    path.join(cwd, ".trellis", ".runtime", "sessions"),
    dirNames,
  );
  for (let i = 0; i < rows.length; i += 1) {
    rows[i].sessions = sessionsByDir.get(dirNames[i]) ?? [];
  }
  rows.sort((a, b) => {
    const aActive = a.status === "in_progress" ? 0 : 1;
    const bActive = b.status === "in_progress" ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    // descending by name for the non-active bucket
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
  return rows;
}

/** Month dir shape under .trellis/tasks/archive/ (yyyy-mm). */
const ARCHIVE_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Default page size for the on-demand archive listing. */
export const ARCHIVE_PAGE_DEFAULT = 10;

/**
 * Cheap archive presence count for the status poller: sub-directory count
 * summed over the valid month dirs, ZERO task.json reads (this ships on every
 * 5s poll — the listing itself moved to the on-demand /api/archive endpoint).
 *
 * GATING semantics, deliberately looser than listArchivedTasks' verified
 * total: dirs with broken/missing task.json still count. The number only
 * decides whether the picker renders the「加载归档…」entry; once the user
 * actually loads, /api/archive's verified `total` takes over the disclosure.
 * A workspace with nothing but corrupt archive dirs shows the entry and then
 * the honest「无归档任务」row — accepted, reads-per-poll stay at zero.
 *
 * @param {string} cwd workspace root
 * @returns {number}
 */
export function countArchiveTotal(cwd) {
  const archiveRoot = path.join(cwd, ".trellis", "tasks", "archive");
  let monthEntries = [];
  try {
    monthEntries = readdirSync(archiveRoot, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of monthEntries) {
    if (!entry.isDirectory() || !ARCHIVE_MONTH.test(entry.name)) continue;
    try {
      const taskEntries = readdirSync(path.join(archiveRoot, entry.name), {
        withFileTypes: true,
      });
      total += taskEntries.filter((e) => e.isDirectory()).length;
    } catch {
      // unreadable month dir: contributes 0
    }
  }
  return total;
}

/**
 * Scan `.trellis/tasks/archive/<yyyy-mm>/<task>/` for the picker's on-demand
 * history section (GET /api/archive). Returns `{total, groups}`:
 *
 * - ALL valid entries are enumerated newest-first (months desc, dir names
 *   desc within a month — same sort-key contract as the previous always-on
 *   listing) and `total` is that verified count, independent of the page
 *   window («已加载全部 M 条» depends on it). Full enumeration happens only
 *   on this explicit on-demand call — the 5s poller no longer pays for it.
 * - `groups` is the `[offset, offset+limit)` window re-grouped by month
 *   (months stay newest-first; a month appears only when it has a visible
 *   task in the window). Empty window → `groups: []`, `total` unchanged.
 *
 * Same id namespace and fault tolerance as listActiveTasks (meta.id ||
 * basename; unreadable/corrupt entries silently skipped, empty months
 * produce no group). The old ARCHIVE_MAX_MONTHS/ARCHIVE_MAX_PER_MONTH caps
 * and truncatedCount disclosure are REPLACED by offset/limit + total —
 * pagination makes truncation explicit instead of silently capped.
 *
 * @param {string} cwd workspace root
 * @param {{limit?: number, offset?: number}} [paging]
 * @returns {{total: number, groups: {month: string, tasks: {id: string, status: string|null, at: string|null, sessions: string[]}[]}[]}}
 */
export function listArchivedTasks(cwd, { limit = ARCHIVE_PAGE_DEFAULT, offset = 0 } = {}) {
  const archiveRoot = path.join(cwd, ".trellis", "tasks", "archive");
  let monthEntries = [];
  try {
    monthEntries = readdirSync(archiveRoot, { withFileTypes: true });
  } catch {
    return { total: 0, groups: [] };
  }
  const months = monthEntries
    .filter((e) => e.isDirectory() && ARCHIVE_MONTH.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)); // newest first — ALL months

  const flat = []; // {month, id, status, dirName, at} — newest-first
  for (const month of months) {
    let taskEntries = [];
    try {
      taskEntries = readdirSync(path.join(archiveRoot, month), { withFileTypes: true });
    } catch {
      continue;
    }
    const rows = [];
    for (const entry of taskEntries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(archiveRoot, month, entry.name);
      try {
        const raw = readFileSync(path.join(dir, "task.json"), "utf-8");
        const meta = readTaskMeta(raw);
        if (!meta.status && !meta.id) continue;
        // `at` = the dir's mtime, i.e. the moment the task dir was last
        // laid down (for a normal archive that IS the archive move). The
        // only time-of-day source available: task.json's createdAt/
        // completedAt are date-only strings. Sort stays on dirName (mtime
        // is touchable); the stamp is display metadata, not a sort key.
        let at = null;
        try {
          at = statSync(dir).mtime.toISOString();
        } catch {
          at = null; // stat failure degrades to a stamp-less label
        }
        rows.push({ month, id: meta.id || entry.name, status: meta.status || null, dirName: entry.name, at });
      } catch {
        // missing/corrupt task.json: silently skip
      }
    }
    // SORT KEY = `at` (dir mtime) DESC — the displayed stamp IS the sort key
    // (display=sort invariant, 2026-08-26 rework: a dirname-sorted list with
    // minute-resolution stamps reads as "unsorted" to users). dirname desc
    // stays as the tiebreak (equal mtimes) and the fallback when `at` is
    // null. The original incident lesson holds: meta.id must NEVER be the
    // key — ids carry no date. mtime is touchable — accepted, a touched dir
    // merely re-sorts, nothing breaks.
    rows.sort((a, b) => {
      if (a.at && b.at && a.at !== b.at) return a.at < b.at ? 1 : -1;
      return a.dirName < b.dirName ? 1 : a.dirName > b.dirName ? -1 : 0;
    });
    flat.push(...rows);
  }

  const total = flat.length;
  // 任务↔会话反查 for the archive listing too (design: 任务列表（含归档视图
  // 用的列表函数）各任务加 sessions). Known set = verified entries' dir
  // names only — pointers to corrupt/skipped dirs are stale and ignored.
  const sessionsByDir = reverseSessionLookup(
    path.join(cwd, ".trellis", ".runtime", "sessions"),
    flat.map((r) => r.dirName),
  );
  const start = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
  const size = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  const groups = [];
  let current = null;
  for (const row of flat.slice(start, start + size)) {
    if (!current || current.month !== row.month) {
      current = { month: row.month, tasks: [] };
      groups.push(current);
    }
    current.tasks.push({
      id: row.id,
      status: row.status,
      at: row.at,
      sessions: sessionsByDir.get(row.dirName) ?? [],
    });
  }
  return { total, groups };
}

// ---------------------------------------------------------------------------
// Active-task resolution (unified with the breadcrumb injection)
// ---------------------------------------------------------------------------

/**
 * Resolve the active task for one workspace + browser session id.
 * Priority: ⓪ manual taskId override → ① exact per-session pointer,
 * ② exactly-one-VALID-session-file fallback, ③ legacy `.current-task`, ④ none.
 *
 * @param {string} cwd workspace root
 * @param {string} [sessionId] browser session id
 * @param {string} [taskId] optional manual override from the picker
 * @returns {{id: string, dir: string, source: string, status: string|null} | null}
 */
export function resolveActiveTask(cwd, sessionId, taskId) {
  const trellisRoot = path.join(cwd, ".trellis");
  const sessionsDir = path.join(trellisRoot, ".runtime", "sessions");

  const candidatesFor = (ref) => [
    path.join(trellisRoot, "tasks", ref),
    path.join(cwd, ref),
  ];
  const readTaskAt = (ref) => {
    for (const dir of candidatesFor(ref)) {
      try {
        const raw = readFileSync(path.join(dir, "task.json"), "utf-8");
        const meta = readTaskMeta(raw);
        if (meta.status || meta.id) {
          return { id: meta.id || ref.split("/").pop(), dir, status: meta.status };
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  };

  // ⓪ manual override — safe basename only (blocks path traversal: "../x",
  // "a/b", etc.). Unknown taskId silently falls through to the normal chain
  // rather than 400'ing: the picker's cold-start may briefly reference a
  // just-archived task, and we want the fallback to still produce a payload.
  //
  // Two-phase lookup: the picker sends task.json ids (meta.id), which often
  // differ from the directory basename (e.g. dir "08-24-foo" / id "foo").
  // Fast path: direct dir match by basename. Fallback: scan un-archived
  // task dirs and match by meta.id. Both phases share the safe-basename
  // guard so a traversal payload never triggers the scan either.
  if (taskId && SAFE_TASK_ID.test(taskId)) {
    const manual = readTaskAt(taskId);
    if (manual) return { ...manual, source: "manual" };
    // fallback: scan by meta.id — collect candidates, prefer in_progress,
    // then name descending (same ordering contract as listActiveTasks).
    const tasksRoot = path.join(trellisRoot, "tasks");
    const matches = [];
    try {
      for (const entry of readdirSync(tasksRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === "archive") continue;
        try {
          const raw = readFileSync(path.join(tasksRoot, entry.name, "task.json"), "utf-8");
          const meta = readTaskMeta(raw);
          if (meta.id === taskId) {
            matches.push({
              id: meta.id,
              dir: path.join(tasksRoot, entry.name),
              status: meta.status,
              dirName: entry.name,
            });
          }
        } catch {
          // skip unreadable
        }
      }
    } catch {
      // no tasks dir
    }
    if (matches.length > 0) {
      matches.sort((a, b) => {
        const aActive = a.status === "in_progress" ? 0 : 1;
        const bActive = b.status === "in_progress" ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        return a.dirName < b.dirName ? 1 : a.dirName > b.dirName ? -1 : 0;
      });
      const pick = matches[0];
      return { id: pick.id, dir: pick.dir, status: pick.status, source: "manual" };
    }

    // Phase 3: archived tasks (view-only history for the picker's collapsed
    // months). Scanned LAST so an un-archived task always wins a same-id
    // race. Newest month first; within a month both dir basename and meta.id
    // match. source "manual-archive" lets the UI mark the read-only stance.
    const archiveRoot = path.join(trellisRoot, "tasks", "archive");
    let monthEntries = [];
    try {
      monthEntries = readdirSync(archiveRoot, { withFileTypes: true });
    } catch {
      monthEntries = [];
    }
    const months = monthEntries
      .filter((e) => e.isDirectory() && ARCHIVE_MONTH.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    for (const month of months) {
      let taskEntries = [];
      try {
        taskEntries = readdirSync(path.join(archiveRoot, month), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of taskEntries) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(archiveRoot, month, entry.name);
        try {
          const meta = readTaskMeta(readFileSync(path.join(dir, "task.json"), "utf-8"));
          if (entry.name === taskId || meta.id === taskId) {
            if (meta.status || meta.id) {
              return {
                id: meta.id || entry.name,
                dir,
                status: meta.status,
                source: "manual-archive",
              };
            }
          }
        } catch {
          // unreadable task.json: keep scanning
        }
      }
    }
  }

  const pointers = []; // [{key, ref}]
  try {
    for (const f of readdirSync(sessionsDir).sort()) {
      if (!f.endsWith(".json")) continue;
      try {
        const data = JSON.parse(readFileSync(path.join(sessionsDir, f), "utf-8"));
        const ref = typeof data?.current_task === "string" ? data.current_task : "";
        if (ref) pointers.push({ key: f.slice(0, -5), ref });
      } catch {
        // unreadable pointer file: skip
      }
    }
  } catch {
    // no sessions dir
  }

  if (sessionId) {
    const hit = pointers.find((p) => p.key === sessionId);
    if (hit) {
      const task = readTaskAt(hit.ref);
      if (task) return { ...task, source: "session" };
    }
  }

  // ② fallback: exactly one *valid* pointer. Archived tasks (moved away by
  // `task.py archive`) leave dangling pointers whose task.json is gone —
  // readTaskAt returns null for those. Filter to the still-valid subset: if
  // only one survives, it wins; if zero or ≥2, fall through as before.
  const validPointers = pointers
    .map((p) => ({ ...p, task: readTaskAt(p.ref) }))
    .filter((p) => p.task);
  if (validPointers.length === 1) {
    return { ...validPointers[0].task, source: "session-fallback" };
  }

  try {
    const legacy = readFileSync(path.join(trellisRoot, ".current-task"), "utf-8").trim();
    if (legacy) {
      const task = readTaskAt(legacy);
      if (task) return { ...task, source: "legacy" };
    }
  } catch {
    // no legacy pointer
  }

  return null;
}

// ---------------------------------------------------------------------------
// Task grading + phase derivation + missing-artifact detection
// ---------------------------------------------------------------------------

/** 轻量=无 design.md；复杂=有 design.md；高风险=另有 verification-contract.json。 */
export function deriveGrade(taskDir) {
  const has = (f) => existsSync(path.join(taskDir, f));
  if (has("verification-contract.json")) return "high";
  if (has("design.md")) return "complex";
  return "light";
}

// Three-tier phase model aligned to workflow.md's Phase Index
// (Phase 1 Plan / Phase 2 Execute / Phase 3 Finish — 2026-08-25 R4① fix):
// the old five-segment track (规划→激活→实现→检查→验证) wrongly promoted
// artifact-inferred intermediate states ("activate"/"check") to top-level
// segments. Those now live as execute-tier sub-states. finish has NO
// required artifacts — 3.3 spec update and 3.4 commit are repo actions,
// not task-dir artifacts.
//
// 2026-08-25 R10 (AC16): the model is now DECLARATIVE. The object below is
// the built-in default; a project overrides it by dropping
// `.trellis/phase-map.json` (file present = FULL REPLACEMENT, never merged
// with the builtin — missing keys are simply absent, like gates.json).
// derivePhaseSegments() additionally reads workflow.md's `## Phase N:`
// headings for drift detection + label fallback, so the card follows a
// redesigned workflow without code changes.
//
// Exported so status-route.js's drift check compares workflow.md against
// the SAME default that derivePhase consumes (single source of truth).
// 2026-08-25 R11 (AC18): per-segment STEP TRACK. Each segment may declare
// `steps[]` — the workflow.md `#### X.Y` headings for that phase plus the
// evidence anchor that marks the step done. Anchor kinds: artifact /
// artifact2 (task-dir file existence), gatePhase (gate-result.jsonl event
// with that phase value), taskField (non-empty task.json field), taskExists
// (task.json parses), lifecycleKind (lifecycle-events.jsonl event of that
// kind; optional `anchor` narrows human-gate events — e.g. the archive
// script's in_progress→completed transition or an activation-approval).
// `track:false` = unobservable step (「？」 state —
// displayed but never judged; the honest answer when there is no anchor).
// ids use the workflow's own numbering (1.1b, 2.1a, …) so map rows and
// workflow.md headings join without a translation table.
export const BUILTIN_PHASE_MAP = {
  segments: [
    {
      id: "plan",
      label: "规划",
      order: 1,
      status: ["planning"],
      subStates: {
        "awaiting-prd": "待确认 PRD",
        "prd-confirmed": "PRD 已确认",
      },
      artifacts: {
        base: ["prd.md", "baseline/before.json"],
        complex: [
          "design.md",
          "implement.md",
          "test-plan-unit.md",
          "test-plan-integration.md",
          "acceptance-matrix.md",
        ],
        high: ["verification-contract.json"],
      },
      steps: [
        { id: "1.0", evidence: { taskExists: true } },
        { id: "1.1", evidence: { artifact: "prd.md" } },
        {
          id: "1.1b",
          evidence: { artifact: "test-plan-unit.md", artifact2: "test-plan-integration.md" },
        },
        // 08-27: research/ presence is observable (1.5 table's own row);
        // optional meta keeps the ⊘ rendering, anchored so a researched
        // task lights up.
        { id: "1.2", evidence: { artifact: "research" } },
        // 08-27: file existence lied — task.py create seeds implement.jsonl
        // with an _example row; real curation = ≥1 non-seed line (mirrors
        // delivery_checklist's filter).
        { id: "1.3", evidence: { jsonlRealEntries: "implement.jsonl" } },
        // ARRAY = OR (2026-08-26): the artifact path keeps pre-hook tasks
        // done; the activation-approval human-gate event (logged per
        // workflow.md at 1.4) satisfies it for tasks whose baseline/
        // before.json went unrecorded (not_applicable evidence plans).
        {
          id: "1.4",
          evidence: [
            { artifact: "baseline/before.json" },
            { lifecycleKind: "human-gate", anchor: "activation-approval" },
          ],
        },
        // 1.5 (08-27): readiness_check.py recomputes the exit-condition
        // table and appends a phase=plan gate=readiness event on successful
        // activation (evidence_activate wiring). Projects without the
        // producer read pending — a visible prompt to wire it (宁可吵
        // principle, same as 3.5), never a silent untracked 「？」 again.
        {
          id: "1.5",
          evidence: { gatePhase: "plan", gateId: "readiness", gateStatus: "pass" },
        },
      ],
    },
    {
      id: "execute",
      label: "执行",
      order: 2,
      status: ["in_progress"],
      subStates: { implementing: "实现中", checking: "质量检查" },
      artifacts: {
        base: ["baseline/after.json", "baseline/diff.json", "test-report-unit.md"],
        complex: ["test-report-integration.md"],
      },
      steps: [
        { id: "2.1", evidence: { gatePhase: "implement" } },
        // 2.1a (08-27): OR fallback for not_applicable tasks — the skipped
        // baseline gate event is their before-equivalent (1.4 precedent).
        {
          id: "2.1a",
          evidence: [
            { artifact: "baseline/before.json" },
            { gateId: "baseline", gateStatus: "skipped" },
          ],
        },
        { id: "2.1b", evidence: { gatePhase: "check" } },
        { id: "2.2", evidence: { gatePhase: "check", artifact: "test-report-unit.md" } },
        { id: "2.2b", track: false, reason: "conditional，无锚点" },
        { id: "2.3", track: false, reason: "on demand" },
      ],
    },
    {
      id: "finish",
      label: "收尾",
      order: 3,
      status: ["completed"],
      subStates: { finishing: "收尾中", done: "已完成" },
      artifacts: {},
      steps: [
        { id: "3.2", track: false, reason: "on demand" },
        { id: "3.3", track: false, reason: "spec 产物在 .trellis/spec/，任务目录无锚点" },
        { id: "3.4", evidence: { taskField: "commit" } },
        // 3.5 (2026-08-26): was track:false「对话型」— now observable via the
        // after_archive hook's phase-transition(in_progress→completed) event
        // (marketplace archive_evidence.py). Hook-wired projects: done the
        // moment finish-work archives. UNWIRED projects read it as pending —
        // a visible prompt to wire the hook (宁可吵 principle), documented in
        // status-data-contract.md.
        { id: "3.5", evidence: { lifecycleKind: "phase-transition", toStatus: "completed" } },
      ],
    },
  ],
};

/**
 * Load a project's `.trellis/phase-map.json`. Present file = full
 * replacement of the builtin map. Missing / corrupt / wrong shape → null
 * (caller falls back to BUILTIN_PHASE_MAP, i.e. AC15 behavior).
 */
export function loadPhaseMap(cwd) {
  try {
    const raw = readFileSync(path.join(cwd, ".trellis", "phase-map.json"), "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.segments) && parsed.segments.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parse workflow.md content into ordered phase segments (pure — takes the
 * string, no fs). Primary source: `^## Phase (\d+): (.+)$` H2 headings
 * (lowercased ascii title as id: Plan→plan; unextractable → `phase-<n>`).
 * Fallback when zero H2 matches: the Phase Index fenced block lines
 * `^Phase (\d+): (.+?) →`. Both zero → null (caller keeps the map's
 * declared segments).
 */
export function derivePhaseSegments(workflowMdContent) {
  if (typeof workflowMdContent !== "string") return null;
  const segId = (title, n) => {
    const ascii = String(title)
      .normalize("NFKD")
      .replace(/[^A-Za-z]+/g, "");
    const lowered = ascii.toLowerCase();
    return lowered || `phase-${n}`;
  };
  const headings = [];
  for (const m of workflowMdContent.matchAll(/^## Phase (\d+): (.+)$/gm)) {
    headings.push({ index: Number(m[1]), label: m[2].trim(), id: segId(m[2], m[1]) });
  }
  if (headings.length > 0) {
    return headings.sort((a, b) => a.index - b.index);
  }
  const indexLines = [];
  for (const m of workflowMdContent.matchAll(/^Phase (\d+): (.+?)\s*→/gm)) {
    indexLines.push({ index: Number(m[1]), label: m[2].trim(), id: segId(m[2], m[1]) });
  }
  return indexLines.length > 0 ? indexLines.sort((a, b) => a.index - b.index) : null;
}

/** Read workflow.md's segments for a cwd (drift detection + label fallback). */
function readWorkflowSegments(cwd) {
  try {
    return derivePhaseSegments(readFileSync(path.join(cwd, ".trellis", "workflow.md"), "utf-8"));
  } catch {
    return null;
  }
}

/** Normalize a phase map into the shape derivePhase consumes. */
function normalizePhaseMap(map) {
  const segments = (map?.segments ?? [])
    .filter((s) => s && typeof s === "object" && typeof s.id === "string")
    .map((s) => ({
      id: s.id,
      label: typeof s.label === "string" && s.label ? s.label : null,
      order: Number(s.order ?? 0) || 0,
      status: Array.isArray(s.status) ? s.status.map(String) : [],
      subStates:
        s.subStates && typeof s.subStates === "object"
          ? Object.fromEntries(
              Object.entries(s.subStates)
                .filter(([, v]) => typeof v === "string")
                .map(([k, v]) => [String(k), v]),
            )
          : {},
      artifacts:
        s.artifacts && typeof s.artifacts === "object"
          ? {
              base: Array.isArray(s.artifacts.base) ? s.artifacts.base.map(String) : [],
              complex: Array.isArray(s.artifacts.complex) ? s.artifacts.complex.map(String) : [],
              high: Array.isArray(s.artifacts.high) ? s.artifacts.high.map(String) : [],
            }
          : { base: [], complex: [], high: [] },
      // R11 step track passthrough — keep raw spec rows (id/label/track/
      // reason/evidence); deriveSteps validates them.
      steps: Array.isArray(s.steps)
        ? s.steps.filter((st) => st && typeof st === "object" && st.id != null)
        : [],
    }))
    .sort((a, b) => a.order - b.order);
  return segments;
}

/**
 * Resolve the ACTIVE phase map for a cwd: `.trellis/phase-map.json` when
 * present (full replacement), else the builtin. workflow.md segments are
 * read for the label fallback only (a minimal override map may omit labels —
 * workflow.md's heading for that id fills the gap). Drift detection lives
 * in status-route.js computeStatus, which owns the attention inbox wiring.
 */
function resolvePhaseModel(cwd) {
  const activeMap = loadPhaseMap(cwd) ?? BUILTIN_PHASE_MAP;
  const workflowSegments = readWorkflowSegments(cwd);
  const segments = normalizePhaseMap(activeMap);
  // workflow.md headings may carry a label the map lacks (map minimal
  // override) — adopt it so a segment never renders labelless.
  if (workflowSegments) {
    for (const seg of segments) {
      if (!seg.label) {
        const wf = workflowSegments.find((w) => w.id === seg.id);
        if (wf?.label) seg.label = wf.label;
      }
    }
  }
  return { segments };
}

/** Grade-stacked artifact list for one segment (same stacking as AC15). */
function segmentArtifacts(segment, grade) {
  const a = segment.artifacts;
  const req = [...a.base];
  if (grade !== "light") req.push(...a.complex);
  if (grade === "high") req.push(...a.high);
  return req;
}

// ---------------------------------------------------------------------------
// R11 / AC18 — per-segment step track
// ---------------------------------------------------------------------------

/**
 * Parse workflow.md `#### X.Y[a-z]? Title` step headings (pure — takes the
 * string). Returns ordered [{id, label, meta, phaseNum}] with phaseNum from
 * the leading digit; meta is the raw `[required · once]` annotation when
 * present (null otherwise). Zero matches → null.
 */
export function parseWorkflowSteps(workflowMdContent) {
  if (typeof workflowMdContent !== "string") return null;
  const steps = [];
  for (const m of workflowMdContent.matchAll(
    /^#### (\d+\.\d+[a-z]?) (.+?)(?:\s+`\[([^\]]+)\]`)?\s*$/gm,
  )) {
    steps.push({ id: m[1], label: m[2].trim(), meta: m[3] ?? null, phaseNum: Number(m[1].split(".")[0]) });
  }
  return steps.length > 0 ? steps : null;
}

/**
 * Evaluate one step's evidence anchor against the task's evidence.
 * track:false steps are UNTRACKED — call sites short-circuit before this.
 * Anchor kinds (see BUILTIN_PHASE_MAP comment): taskExists / artifact (+
 * artifact2 — both must exist) / gatePhase / taskField (non-empty,
 * null-safe).
 */
function stepAnchorHit(stepSpec, { taskDir, taskJson, gateEvents, lifecycleEvents }) {
  const ev = stepSpec?.evidence;
  if (!ev) return false;
  // ARRAY evidence = OR semantics: ANY sub-evidence set hitting marks the
  // step done. Lets a step gain a NEW evidence path (e.g. a lifecycle event
  // the hook now produces) without breaking tasks archived before that
  // producer existed — the old path keeps satisfying the step.
  if (Array.isArray(ev)) {
    return ev.some((sub) => stepAnchorHit({ evidence: sub }, { taskDir, taskJson, gateEvents, lifecycleEvents }));
  }
  if (typeof ev !== "object") return false;
  // 08-27 readiness-anchors: an evidence object with NO recognized anchor
  // dimension must NOT hit (previously vacuously true — {gateId:...} under
  // the old vocabulary lit the step unconditionally). Known dimensions:
  const KNOWN_ANCHOR_DIMS = [
    "taskExists",
    "artifact",
    "artifact2",
    "gatePhase",
    "taskField",
    "lifecycleKind",
    "gateId",
    "jsonlRealEntries",
  ];
  if (!KNOWN_ANCHOR_DIMS.some((key) => ev[key])) return false;
  if (ev.taskExists) {
    if (!taskJson || typeof taskJson !== "object") return false;
  }
  if (ev.artifact && !existsSync(path.join(taskDir, ev.artifact))) return false;
  if (ev.artifact2 && !existsSync(path.join(taskDir, ev.artifact2))) return false;
  if (ev.gatePhase && !gateEvents.some((e) => e.phase === ev.gatePhase)) return false;
  // gateId (08-27): exact-match a specific gate's events — gatePhase alone is
  // too wide for steps like 1.5 (ANY plan-phase event would light it).
  // gateStatus is a SUBORDINATE filter: latest-wins (same caliber as
  // evaluateChain) so an old pass can never wash out a newer fail.
  if (ev.gateId) {
    const matches = gateEvents.filter((e) => e.gate === ev.gateId);
    if (matches.length === 0) return false;
    if (ev.gateStatus != null && matches[matches.length - 1].status !== ev.gateStatus) {
      return false;
    }
  }
  // jsonlRealEntries (08-27): ≥1 non-empty line that is not a seed _example
  // row — mirrors delivery_checklist's filter verbatim; task.py create seeds
  // the file, so bare existence lied "done" for 1.3.
  if (ev.jsonlRealEntries) {
    let hasReal = false;
    try {
      const text = readFileSync(path.join(taskDir, ev.jsonlRealEntries), "utf-8");
      hasReal = text.split("\n").some((line) => {
        const stripped = line.trim();
        return stripped && !stripped.includes('"_example"');
      });
    } catch {
      hasReal = false;
    }
    if (!hasReal) return false;
  }
  // lifecycleKind: a lifecycle-events.jsonl event of that kind happened.
  // Optional narrows: `anchor` (human-gate events, e.g. activation-approval)
  // and `toStatus` (phase-transition events, e.g. the archive hook's
  // in_progress→completed). Lets conversational steps (previously
  // track:false「？」) become observable the moment an agent/hook logs the
  // corresponding event — conjunctive with any other declared dimensions
  // within ONE sub-evidence object.
  if (ev.lifecycleKind) {
    const hit = (lifecycleEvents ?? []).some(
      (e) =>
        e.kind === ev.lifecycleKind &&
        (!ev.anchor || e.payload.anchor === ev.anchor) &&
        (ev.toStatus == null || e.payload.toStatus === ev.toStatus),
    );
    if (!hit) return false;
  }
  if (ev.taskField) {
    const value = taskJson?.[ev.taskField];
    const empty = value == null || String(value) === "";
    // COMPLETED ⇒ the commit step happened (2026-08-26 audit): `archive` is
    // defined by the workflow to run AFTER 3.4's commit, so a completed
    // task's archive membership IS the observable evidence — the sha just
    // went unrecorded on pre-fix archives (7/7 samples had commit:null; the
    // producer now records HEAD at archive time). Satisfy THIS anchor
    // dimension only; other evidence on the same step stays conjunctive.
    const commitWaiver =
      ev.taskField === "commit" && asString(taskJson?.status) === "completed";
    if (empty && !commitWaiver) return false;
  }
  return true;
}

/**
 * Derive the ACTIVE segment's step track (R11 / AC18).
 *
 * `workflowSteps` (from parseWorkflowSteps) supplies labels/order/optional
 * flags; `mapSteps` (active segment's steps[]) supplies anchors + track
 * flags. A map step may override the workflow label. Steps present in the
 * workflow but absent from the map are rendered pending with no anchor
 * (structure follows the workflow; semantics follow the map).
 *
 * state ∈ "done" (anchor hit) | "current" (INFERENCE: first tracked step
 * after the highest done step — an estimate, not a fact) | "pending" |
 * "untracked" (track:false — never done, never current).
 *
 * subState CONSISTENCY NOTE: derivePhase's checking subState already keys
 * off check-phase gate events / after.json — the same evidence as the 2.1b/
 * 2.2 anchors — so the two cannot diverge for the builtin map. A project
 * map could theoretically re-anchor a step to a check gate while the
 * subState rule stays implement-based; that is a map-authoring choice, not
 * an engine bug, and is not silently "fixed" here.
 */
export function deriveSteps({
  workflowSteps,
  mapSteps,
  activeSegment,
  taskDir,
  taskJson,
  gateEvents,
  lifecycleEvents,
  grade,
}) {
  void grade; // anchors are grade-independent today (v1)
  // STRUCTURE FOLLOWS THE WORKFLOW: no #### step headings for this segment
  // (or workflow.md unreadable) → no strip at all. The map supplies
  // semantics for workflow-declared steps, never structure of its own —
  // otherwise a stale map would keep rendering steps a workflow redesign
  // removed (AC18: 非当前段/无结构不铺开).
  if (!Array.isArray(workflowSteps) || workflowSteps.length === 0) return [];
  const segOrder = Number(activeSegment?.order ?? 0);
  const wfForSegment = workflowSteps.filter((s) => s.phaseNum === segOrder);
  if (wfForSegment.length === 0) return [];

  const mapById = new Map((mapSteps ?? []).map((s) => [String(s.id), s]));
  // Workflow-declared steps carry the canonical order; map rows for ids the
  // workflow no longer declares are DROPPED (structure is workflow truth).
  const ids = wfForSegment.map((s) => s.id);

  const evidenceInput = { taskDir, taskJson, gateEvents, lifecycleEvents };
  const rows = ids.map((id) => {
    const wf = wfForSegment.find((s) => s.id === id) ?? null;
    const spec = mapById.get(id) ?? null;
    // A step the map doesn't declare has no anchor and no track flag —
    // honest default: tracked-but-anchorless is a map gap, render pending
    // (visible) rather than silently untracked.
    const untracked = spec ? spec.track === false : false;
    const optional = Boolean(wf?.meta && /optional|on demand/i.test(wf.meta));
    const label = (typeof spec?.label === "string" && spec.label) || wf?.label || id;
    let state;
    if (untracked) {
      state = "untracked";
    } else if (spec && stepAnchorHit(spec, evidenceInput)) {
      state = "done";
    } else {
      state = "pending";
    }
    return {
      id,
      label,
      state,
      optional,
      reason: typeof spec?.reason === "string" ? spec.reason : null,
    };
  });

  // Current-step inference: the first TRACKED step after the highest done
  // step. Skips untracked rows entirely (they never hold the cursor).
  const trackedIdx = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.state !== "untracked");
  if (trackedIdx.length > 0) {
    let highestDone = -1;
    for (const { r, i } of trackedIdx) {
      if (r.state === "done") highestDone = Math.max(highestDone, i);
    }
    const next = trackedIdx.find(({ i }) => i > highestDone);
    if (next) next.r.state = "current";
  }
  return rows.slice(0, 8); // AC18: current-segment strip stays compact
}

/** Terse trailing tag for an untracked step's reason (display only). */
function terseStepTag(reason) {
  if (typeof reason !== "string" || !reason) return null;
  if (/^optional/i.test(reason)) return "可选";
  if (/^conditional/i.test(reason)) return "条件";
  if (/^on demand/i.test(reason)) return "按需";
  if (reason.includes("无锚点")) return "无锚点";
  if (reason.length <= 6) return reason; // e.g. 对话型
  return null;
}

/**
 * Build the per-segment card array (R11 redesign / AC18: 段位卡片,全段进度
 * 常显 — supersedes the current-segment-only phase.steps; design reference
 * design/progress-cards.html).
 *
 * Every segment — not just the active one — gets anchor-evaluated steps
 * (anchors are observable task-wide: active=execute still shows plan steps
 * ✓). The current-step ● INFERENCE is confined to the active segment (and
 * suppressed when that segment already reads done — a completed task has no
 * cursor). Artifacts come from the map segment with the same grade stacking
 * as derivePhase's missing computation, each flagged present/absent; the
 * browser colors absence by segment reached-ness (it owns `state`).
 *
 * Note lines carry segment-level info: plan → PRD 待确认 / 确认后修订 (same
 * 60 s skew guard as the prd-revised attention rule, same local HH:MM);
 * execute → 最近活动 (+疑似卡住); finish → commit status. Segments are
 * identified by their status mapping (planning/in_progress/completed) so a
 * renamed-id map still gets the right notes; other segments (4-phase maps)
 * get null.
 */
export function buildPhases({
  workflowSteps,
  map,
  activeSegmentId,
  taskDir,
  taskJson,
  gateEvents,
  lifecycleEvents,
  grade,
  taskMeta,
  phase,
  prdMtimeMs,
}) {
  const segments = normalizePhaseMap(map ?? BUILTIN_PHASE_MAP);
  const activeIdx = segments.findIndex((s) => s.id === activeSegmentId);

  const missingBySeg = new Map();
  for (const m of phase?.missing ?? []) {
    const key = asString(m?.step);
    if (!missingBySeg.has(key)) missingBySeg.set(key, []);
    missingBySeg.get(key).push(m);
  }

  const planSeg =
    segments.find((s) => s.status.includes("planning")) ??
    segments.find((s) => s.id === "plan") ?? null;
  const executeSeg =
    segments.find((s) => s.status.includes("in_progress")) ??
    segments.find((s) => s.id === "execute") ?? null;
  const finishSeg =
    segments.find((s) => s.status.includes("completed")) ??
    segments.find((s) => s.id === "finish") ?? null;

  const prdConfirmedAtMs =
    typeof taskMeta?.prdConfirmedAt === "string" ? Date.parse(taskMeta.prdConfirmedAt) : NaN;

  return segments.map((seg, i) => {
    // Segment state: relative position vs the active segment. A completed
    // task reads done on the finish segment even though it is "active".
    let state;
    if (seg === finishSeg && phase?.subState === "done") {
      state = "done";
    } else if (i < activeIdx) {
      state = "done";
    } else if (i === activeIdx) {
      state = (missingBySeg.get(seg.id)?.length ?? 0) > 0 ? "missing" : "current";
    } else {
      state = "pending";
    }

    const badge =
      state === "done"
        ? "✓ 已完成"
        : state === "current"
          ? `● 进行中${phase?.subLabel ? ` · ${phase.subLabel}` : ""}`
          : state === "missing"
            ? "⚠ 产物缺失"
            : "未开始";

    let note = null;
    if (seg === planSeg) {
      if (
        taskMeta?.prdConfirmed === false &&
        existsSync(path.join(taskDir, "prd.md"))
      ) {
        note = "PRD 待确认";
      } else if (
        !Number.isNaN(prdConfirmedAtMs) &&
        prdMtimeMs != null &&
        prdMtimeMs > prdConfirmedAtMs + 60_000
      ) {
        const d = new Date(prdMtimeMs);
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        note = `PRD 确认后有修订（${hh}:${mm} 落盘）——请复核`;
      }
    } else if (seg === executeSeg) {
      note = `最近活动 ${phase?.minutesIdle ?? "?"} 分钟前${phase?.stalled ? " · 疑似卡住" : ""}`;
    } else if (seg === finishSeg) {
      const commit = taskJson?.commit;
      note = commit
        ? `已提交 ${String(commit).slice(0, 7)}`
        : taskJson?.status === "completed"
          ? // archived pre-fix: the commit happened (archive follows commit),
            // the sha just went unrecorded — don't claim "无产物" for a done task
            "已提交（归档时未记录 sha）"
          : "3.3 / 3.4 为仓库动作，任务目录无产物";
    }

    // Steps: anchors evaluate for EVERY segment; ● inference only inside the
    // active segment while it is still current/missing (a done card has no
    // cursor — demote any inferred current back to pending).
    const steps = deriveSteps({
      workflowSteps,
      mapSteps: seg.steps,
      activeSegment: seg,
      taskDir,
      taskJson,
      gateEvents,
      lifecycleEvents,
      grade,
    });
    const allowInference = seg.id === activeSegmentId && (state === "current" || state === "missing");
    const specById = new Map((seg.steps ?? []).map((s) => [String(s.id), s]));
    for (const row of steps) {
      if (row.state === "current" && !allowInference) row.state = "pending";
      // Terse trailing tag, computed host-side so the browser stays dumb.
      if (row.state === "untracked") {
        row.tag = terseStepTag(row.reason);
      } else if (row.state === "pending" && specById.get(row.id)?.evidence?.taskField === "commit") {
        row.tag = "待 commit";
      } else if (row.state === "pending" && row.optional) {
        row.tag = "按需";
      } else {
        row.tag = null;
      }
    }

    const artifacts = segmentArtifacts(seg, grade).map((name) => ({
      name,
      present: existsSync(path.join(taskDir, name)),
    }));

    return { id: seg.id, label: seg.label ?? seg.id, state, badge, note, steps, artifacts };
  });
}

/**
 * Compound header-capsule word (AC15 word-shapes, labels from the map):
 * done/finishing collapse to their own sub-label; prd-confirmed collapses
 * to the bare segment label; awaiting-prd composes label·待确认 (matching
 * the round-2 hardcoded forms 规划 / 规划·待确认 / 执行·检查 / …).
 */
function pillLabelOf(step, subState, label, subLabels) {
  const subText = subLabels[subState] ?? subState;
  if (subState === "done" || subState === "finishing") return subText;
  if (subState === "prd-confirmed") return label;
  if (subState === "awaiting-prd") {
    // Strip trailing "PRD" so the builtin "待确认 PRD" composes as "规划·待确认"
    // rather than the verbose "规划·待确认 PRD". Harden: if stripping leaves
    // nothing (a custom map whose awaiting-prd label IS "PRD"), fall back to
    // the bare segment label rather than producing "规划·" with a dangling
    // separator.
    const stripped = String(subText).replace(/\s*PRD$/i, "").trim();
    return stripped ? `${label}·${stripped}` : label;
  }
  if (subState === "checking") return `${label}·检查`;
  return `${label}·实现`;
}

function listMissingArtifacts(taskDir, requirements) {
  return requirements.filter((f) => !existsSync(path.join(taskDir, f)));
}

/**
 * Derive the current workflow phase + missing artifacts for one task.
 * Missing is only reported for the phase the task has reached or passed.
 *
 * step/subState matrix (AC15, now map-driven per AC16):
 *   planning            → plan / awaiting-prd | prd-confirmed
 *   completed           → finish / done
 *   in_progress         → finish / finishing   (finish-phase gate event, or a
 *                          lifecycle phase-transition into 收尾/completed)
 *                        | execute / checking  (check-phase gate event, or
 *                          baseline/after.json exists)
 *                        | execute / implementing (default)
 *
 * Segment identity comes from the ACTIVE map (phase-map.json overrides,
 * builtin default otherwise); the in_progress→finish heuristic keys off the
 * segment whose status array contains "completed" (finish by any id).
 */
export function derivePhase({
  cwd,
  task,
  grade,
  gateEvents,
  lifecycleEvents,
  nowMs,
  stallMinutes,
  prdConfirmed,
  agentStatus,
}) {
  const taskDir = task.dir;
  const status = task.status;
  const { segments } = resolvePhaseModel(cwd);
  const byId = new Map(segments.map((s) => [s.id, s]));
  // status → segment: first segment whose status array includes the value
  const statusSegment = (value) => segments.find((s) => s.status.includes(value)) ?? null;

  const planSeg = segments.find((s) => s.id === "plan") ?? segments[0] ?? null;
  const finishSeg =
    statusSegment("completed") ?? segments.find((s) => s.id === "finish") ?? null;
  const executeSeg =
    statusSegment("in_progress") ?? segments.find((s) => s.id === "execute") ?? null;

  let step;
  let subState;
  if (planSeg && statusSegment(status)?.id === planSeg.id) {
    // planning tier: PRD confirmation drives the sub-state
    step = planSeg.id;
    subState = prdConfirmed ? "prd-confirmed" : "awaiting-prd";
  } else if (finishSeg && statusSegment(status)?.id === finishSeg.id) {
    step = finishSeg.id;
    subState = "done";
  } else {
    // in_progress (the whole Phase 2 + Phase 3.2-3.4 window per workflow.md's
    // workflow-state mapping). HEURISTIC: the Phase 2→3 boundary is not
    // always observable in evidence — finish-phase gate events and 收尾-ish
    // lifecycle transitions are the signals we have; when in doubt the
    // conservative default is execute.
    const finishSignal =
      gateEvents.some((e) => e.phase === "finish") ||
      lifecycleEvents.some(
        (e) =>
          e.kind === "phase-transition" &&
          (e.payload?.toStatus === "completed" ||
            /收尾|finish|phase\s*3/i.test(String(e.summary ?? ""))),
      );
    if (finishSignal && finishSeg) {
      step = finishSeg.id;
      subState = "finishing";
    } else {
      step = executeSeg ? executeSeg.id : (segments[0]?.id ?? "execute");
      const checkEvidence =
        gateEvents.some((e) => e.phase === "check") ||
        existsSync(path.join(taskDir, "baseline", "after.json"));
      subState = checkEvidence ? "checking" : "implementing";
    }
  }
  const reachedIdx = segments.findIndex((s) => s.id === step);
  const stepSeg = byId.get(step);

  const missing = [];
  for (let i = 0; i <= reachedIdx && i < segments.length; i += 1) {
    const seg = segments[i];
    for (const artifact of listMissingArtifacts(taskDir, segmentArtifacts(seg, grade))) {
      missing.push({
        step: seg.id,
        artifact,
        hint: `${seg.label ?? seg.id}段必备产物`,
      });
    }
  }
  // plan 段的隐性产物：meta.prd_confirmed（PRD R4①）。只对已到达规划段且未
  // 完成的任务报缺失，与收件箱的 PRD 待确认 critical 同源。
  if (
    reachedIdx >= 0 &&
    task.status !== "completed" &&
    prdConfirmed === false &&
    existsSync(path.join(taskDir, "prd.md"))
  ) {
    if (!missing.some((m) => m.artifact === "meta.prd_confirmed")) {
      missing.push({
        step: planSeg ? planSeg.id : step,
        artifact: "meta.prd_confirmed",
        hint: "在 task.json 将 meta.prd_confirmed 置为 true（PRD 已确认）",
      });
    }
  }

  const evidencePaths = [
    path.join(taskDir, "gate-result.jsonl"),
    path.join(taskDir, "lifecycle-events.jsonl"),
    path.join(taskDir, "prd.md"),
    path.join(taskDir, "baseline", "before.json"),
    path.join(taskDir, "baseline", "after.json"),
    path.join(taskDir, "baseline", "diff.json"),
    path.join(taskDir, "test-report-unit.md"),
    path.join(taskDir, "test-report-integration.md"),
    path.join(taskDir, "acceptance-matrix.md"),
  ];
  let lastActivityMs = 0;
  for (const p of evidencePaths) {
    try {
      const m = statSync(p).mtimeMs;
      if (m > lastActivityMs) lastActivityMs = m;
    } catch {
      // absent evidence file
    }
  }
  const now = nowMs ?? Date.now();
  const minutesIdle = lastActivityMs ? Math.floor((now - lastActivityMs) / 60000) : null;
  const unresolvedFailure = gateEvents.some((e) => e.status === "fail");
  // US-002 判活精化 (08-26-flowglass-borrow): an agent process that is still
  // RUNNING has not stalled — it just has not written files yet. agentStatus
  // undefined (agents service unavailable) keeps the legacy pure-time-
  // threshold behavior byte-for-byte (undefined !== "running" → stall fires).
  const wouldStall = Boolean(
    unresolvedFailure && minutesIdle != null && minutesIdle >= (stallMinutes ?? 15),
  );
  const stalled = wouldStall && agentStatus !== "running";
  // suppressed-stall signal for synthesizeAttention: emit an info-level
  // 「agent 运行中」 item instead of the warning intervention item.
  const agentRunningIdleMinutes =
    wouldStall && agentStatus === "running" ? minutesIdle : null;

  const label = stepSeg?.label ?? step;
  const subLabels = stepSeg?.subStates ?? {};
  // R11 redesign: the step track moved OUT of phase (which stays
  // pill/测试-contract-stable) into the top-level phases[] array built by
  // buildPhases — one entry per segment, all segments visible at once
  // (design/progress-cards.html).
  return {
    step,
    label,
    subState,
    subLabel: subLabels[subState] ?? subState,
    pillLabel: pillLabelOf(step, subState, label, subLabels),
    lastActivityAt: lastActivityMs ? new Date(lastActivityMs).toISOString() : null,
    minutesIdle,
    stalled,
    // additive (US-002): minutesIdle when the stall was suppressed because
    // the agent process is running; null otherwise. Consumed by
    // synthesizeAttention only — NOT part of the frozen /api/status phase
    // projection (status-route.js picks fields explicitly).
    agentRunningIdleMinutes,
    missing,
  };
}

// ---------------------------------------------------------------------------
// Verification chain (gates.json + conditional routing)
// ---------------------------------------------------------------------------

/** Minimal glob: `**` crosses directories (and matches rest-of-path), `*` does not. */
export function globMatches(pattern, filePath) {
  const esc = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  let re = esc(pattern)
    .replace(/\*\*\//g, "\u0001")
    .replace(/\*\*/g, "\u0002")
    .replace(/\*/g, "[^/]*");
  re = re.replace(/\u0001/g, "(?:[^/]*/)*").replace(/\u0002/g, ".*");
  return new RegExp(`^${re}$`).test(filePath);
}

export function loadGatesNodes(cwd, grade, evidenceCommandIds) {
  const gatesPath = path.join(cwd, ".trellis", "gates.json");
  try {
    const parsed = JSON.parse(readFileSync(gatesPath, "utf-8"));
    if (Array.isArray(parsed?.nodes)) return parsed.nodes;
  } catch {
    // fall through to derivation
  }
  // INCIDENT 2026-08-25: derived gate-command nodes used a whenGrade hack
  // (`id === "unit" ? undefined : ["complex","high"]`) that made unit
  // NEVER required (undefined is not an array, so evaluateChain's
  // `Array.isArray(node.whenGrade)` check skipped it) and non-unit ids
  // required only at complex/high — inverting the intent. The evidence-plan
  // is generated at 1.1b with grade-scaled commands already baked in; every
  // command it lists IS a blocking gate for THIS task regardless of grade.
  // Fix: all derived gate-command nodes get `require: "always"`. A project
  // gates.json keeps its own require/whenGrade/whenPaths semantics — this
  // only affects the derivation fallback.
  //
  // 2026-08-25 (R9): derived nodes carry friendly Chinese labels for known
  // command ids; unknown ids keep the id so nothing is ever mislabeled.
  // gates.json-declared nodes keep their own labels untouched.
  const DERIVED_LABELS = {
    unit: "单元测试",
    api: "API 测试",
    e2e: "E2E 测试",
    lint: "Lint",
    typecheck: "类型检查",
    // 08-27: both are VALID_GATES members tasks may declare as plan command
    // ids — the chain chip should not show a bare English id.
    integration: "集成测试",
    readiness: "就绪检查",
  };
  const nodes = [
    { id: "code-review", label: "代码评审", kind: "review", require: "always" },
  ];
  for (const id of evidenceCommandIds) {
    nodes.push({
      id,
      label: DERIVED_LABELS[id] ?? id,
      kind: "gate-command",
      commandId: id,
      require: "always",
    });
  }
  void grade;
  return nodes;
}

/**
 * Evaluate the verification chain for one task.
 * @param diffFiles absolute-relative repo paths from git diff (may be null when unavailable)
 */
export function evaluateChain({
  cwd,
  taskDir,
  grade,
  diffFiles,
  gateEvents,
  lifecycleEvents,
  nodes: nodesOverride,
}) {
  const nodes =
    nodesOverride ?? loadGatesNodes(cwd, grade, (() => {
      try {
        const plan = JSON.parse(
          readFileSync(path.join(taskDir, "evidence-plan.json"), "utf-8"),
        );
        return (plan.commands ?? []).map((c) => asString(c.id)).filter(Boolean);
      } catch {
        return ["unit"];
      }
    })());
  const files = Array.isArray(diffFiles) ? diffFiles : null;

  return nodes.map((node) => {
    let required = false;
    let trigger = null;
    if (node.require === "always") required = true;
    if (Array.isArray(node.whenGrade) && node.whenGrade.includes(grade)) required = true;
    if (!required && files != null && Array.isArray(node.whenPaths)) {
      const hit = files.find((f) => node.whenPaths.some((p) => globMatches(p, f)));
      if (hit) {
        required = true;
        trigger = node.whenPaths.find((p) => globMatches(p, hit));
      }
    }

    let status = required ? "pending-required" : "not-required";
    let output = null;
    if (node.kind === "gate-command") {
      const matches = gateEvents.filter((e) => e.gate === node.commandId || e.gate === node.id);
      const latest = matches[matches.length - 1];
      if (latest) {
        status = latest.status;
        output = {
          summary: `${latest.command || node.commandId} · ${latest.status}` +
            (latest.new_failures ? ` · 新增失败 ${latest.new_failures}` : "") +
            (latest.duration_ms ? ` · ${Math.round(latest.duration_ms / 100) / 10}s` : ""),
          ts: latest.ts,
          source: "gate-result.jsonl",
        };
        // 08-28-test-data-dashboard US-001 (D2): structured test counts +
        // provenance on the node output — the panel decides badge styling,
        // this layer only projects data. counts requires numeric
        // passed/total; provenance only for the known parsed/inline enum.
        // Absent metrics (all legacy tasks) → both keys undefined → chips
        // render exactly as before (AC-4 pure-incremental).
        const counts = numericMetrics(latest);
        if (counts) output.counts = counts;
        if (latest.metrics_source) output.provenance = latest.metrics_source;
      }
    } else {
      // review/external nodes take their verdict from lifecycle events
      // (protocol kinds: `review-verdict` / external verdict events).
      const verdicts = lifecycleEvents.filter((e) => {
        if (!e.kind.endsWith("-verdict")) return false;
        const tagged = asString(e.payload.node ?? e.payload.gate);
        if (tagged) return tagged === node.id;
        // untagged review-verdicts apply to (the) review-kind node(s)
        return e.kind === "review-verdict" && node.kind === "review";
      });
      const latest = verdicts[verdicts.length - 1];
      if (latest) {
        // protocol enum is APPROVED|CONDITIONAL|REJECTED; be case-insensitive,
        // and treat an explicit not_applicable/skipped as ⊘ rather than fail
        const v = asString(latest.payload.verdict).toLowerCase();
        status =
          v === "approved"
            ? "pass"
            : v === "not_applicable" || v === "skipped"
              ? "skipped"
              : v === "conditional"
                ? "warn"
                : "fail";
        output = {
          summary: latest.summary || `${node.label} 结论：${latest.payload.verdict}`,
          ts: latest.ts,
          source: "lifecycle-events.jsonl",
        };
      }
    }
    return {
      nodeId: node.id,
      label: node.label || node.id,
      kind: node.kind ?? "review",
      required,
      trigger,
      status,
      output,
    };
  });
}

// ---------------------------------------------------------------------------
// Attention inbox
// ---------------------------------------------------------------------------

/**
 * @param opts {{phase, chain, attention inputs…}} see callers.
 * `phaseMapDrift` (boolean, R10/AC16): workflow.md's Phase headings disagree
 * with the active phase-map segment set — surfaced as an info item so the
 * misalignment is visible, never silent.
 * `prdMtimeMs` (number|null, AC17): prd.md's mtime, precomputed by the IO
 * layer (computeStatus). Null when the file is absent/unreadable.
 */
export function synthesizeAttention({
  taskMeta,
  baseline,
  gateEvents,
  lifecycleEvents = [],
  phase,
  chain,
  circuitBreakerThreshold = 3,
  // 2026-08-27 decoupling: rework-loop needs THIS many round-trips. Default 4
  // (was implicitly circuitBreakerThreshold=3 — a healthy 3-round implement↔check
  // task lit a false warning). Blocked-run (Rule A) and the rollback breaker
  // stay on circuitBreakerThreshold.
  dispatchLoopThreshold = 4,
  latestGateTs = null,
  phaseMapDrift = false,
  prdMtimeMs = null,
  // 08-31 findings/sqlReviews read-side: report.json's findings projection
  // (same object loadTestData mounts as testData.findings). Null/undefined
  // (legacy tasks without the projection) keeps both probes silent.
  findings = null,
}) {
  const items = [];
  const taskDir = taskMeta.dir;

  if (phaseMapDrift) {
    items.push({
      severity: "info",
      kind: "phase-map-drift",
      title: "workflow.md 阶段结构与卡片 phase-map 不一致，请同步 .trellis/phase-map.json",
      action: "对照 workflow.md Phase 标题更新 phase-map.json 的 segments",
      evidence: "workflow.md Phase headings vs .trellis/phase-map.json",
    });
  }

  if (
    existsSync(path.join(taskDir, "prd.md")) &&
    taskMeta.prdConfirmed === false &&
    taskMeta.status !== "completed"
  ) {
    items.push({
      severity: "critical",
      kind: "prd-confirm",
      title: "PRD 等待你确认",
      action: "打开 prd.md 审阅需求摘要，确认后让 AI 继续",
      evidence: "task.json meta.prd_confirmed=false",
    });
  }

  // PRD revised after confirmation (PRD R4② warning, AC17): prd.md's mtime
  // postdates the gate_prd_confirm.py --confirm timestamp — the user's
  // confirmation may no longer cover what the document now says. The card
  // is READ-ONLY: it never resets the confirmation, only asks for review.
  //
  // LEGACY DEGRADE: boolean `true` (pre-script convention) carries no
  // timestamp, so prdConfirmedAt is null and this rule stays silent — a
  // false "revised" alarm on legacy tasks would be worse than no signal.
  // Same 60 s skew guard family as evidence-stale: filesystem timestamp
  // granularity (a confirm script that touches prd.md right after writing
  // task.json must not self-trigger). HH:MM renders in LOCAL time —
  // evidence stores UTC and raw slicing showed the wrong clock (see the
  // formatTimelineTs comment in panel.jsx).
  const prdConfirmedAtMs =
    typeof taskMeta.prdConfirmedAt === "string"
      ? Date.parse(taskMeta.prdConfirmedAt)
      : NaN;
  if (
    !Number.isNaN(prdConfirmedAtMs) &&
    taskMeta.prdConfirmedAt != null &&
    prdMtimeMs != null &&
    prdMtimeMs > prdConfirmedAtMs + 60_000
  ) {
    const d = new Date(prdMtimeMs);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    items.push({
      severity: "warning",
      kind: "prd-revised",
      title: `PRD 确认后有修订（${hh}:${mm} 落盘）——如属实质变更请复核确认`,
      action: "复核 prd.md 变更；如需重新确认，重跑 gate_prd_confirm.py --confirm",
      evidence: "prd.md mtime vs meta.prd_confirmed",
    });
  }

  if (taskMeta.rollbacks && taskMeta.rollbacks.count >= circuitBreakerThreshold) {
    items.push({
      severity: "critical",
      kind: "circuit-breaker",
      title: `熔断触发：连续回退 ${taskMeta.rollbacks.count} 次（${taskMeta.rollbacks.phase || "?"} 阶段）`,
      action: "人工检查后执行 rollback_counter.py --reset",
      evidence: "task.json meta.rollbacks",
    });
  }

  // Dispatch loop detection (US-002, autowonder). Both rules scan ONLY the
  // dispatch subsequence (jsonl order = time order) from the TAIL, so one new
  // event breaks a loop and both items vanish. Parsed shape per
  // parseLifecycleEvents: {kind, ts, summary, payload:{role,status,…}} —
  // missing/undefined fields break any run/suffix (tolerant by design).
  const dispatches = lifecycleEvents.filter((e) => e?.kind === "dispatch");

  // Rule A: longest same-role BLOCKED suffix run ≥ threshold → worker stuck.
  let blockedRun = 0;
  let blockedRole = null;
  for (let i = dispatches.length - 1; i >= 0; i -= 1) {
    const role = dispatches[i]?.payload?.role;
    const status = dispatches[i]?.payload?.status;
    if (
      blockedRun === 0
        ? typeof role === "string" && status === "BLOCKED"
        : role === blockedRole && status === "BLOCKED"
    ) {
      if (blockedRun === 0) blockedRole = role;
      blockedRun += 1;
    } else {
      break;
    }
  }
  if (blockedRun >= circuitBreakerThreshold) {
    items.push({
      severity: "warning",
      kind: "dispatch-blocked-run",
      title: `${blockedRole} 连续 BLOCKED ${blockedRun} 次 — worker 卡在同一点`,
      action: "查看该 worker 交接文本；重复卡点走 trellis-break-loop 或人工介入",
      evidence: "lifecycle-events.jsonl dispatch",
    });
  }

  // Rule B: longest strict two-role alternating suffix (a,b,a,b,…) of length
  // ≥ 2×threshold → implement↔check ping-pong. Any repeat (a,a), a third
  // distinct role, or a missing/undefined role ends the suffix. Status is
  // irrelevant here — the loop is the dispatch STRUCTURE, not the outcome.
  const roles = dispatches.map((e) => e?.payload?.role);
  let altLen = 0;
  for (let i = roles.length - 1; i >= 0; i -= 1) {
    const role = roles[i];
    if (typeof role !== "string") break; // undefined role breaks the suffix
    if (altLen >= 2) {
      if (role !== roles[i + 2]) break; // must match its two-back pair element
    } else if (altLen === 1 && role === roles[i + 1]) {
      break; // immediate repeat (a,a) is a run, not an alternation
    }
    altLen += 1;
  }
  if (altLen >= 2 * dispatchLoopThreshold) {
    // the two roles of the pair = last two suffix elements (odd-length
    // alternations share first/last role — never render "a ↔ a")
    const roleB = roles[roles.length - 1];
    const roleA = roles[roles.length - 2];
    items.push({
      severity: "warning",
      kind: "rework-loop",
      title: `${roleA} ↔ ${roleB} 已往返 ${Math.floor(altLen / 2)} 次 — 疑似派发打环`,
      action: "加载 trellis-break-loop 分析根因；确认后人工打断",
      evidence: "lifecycle-events.jsonl dispatch",
    });
  }

  if (baseline && baseline.newFailed > 0) {
    const hard = summarizeGates(gateEvents).hardFailures > 0;
    items.push({
      severity: hard ? "critical" : "warning",
      kind: "baseline-regression",
      title: `新增失败未解决：${baseline.newFailed} 项${baseline.newFailedCommands.length ? `（${baseline.newFailedCommands.join(", ")}）` : ""}`,
      action: "查看 baseline/diff.json，或让 AI 继续修复",
      evidence: "baseline/diff.json",
    });
  }

  // 08-28-test-data-dashboard US-005 (D3): test-count provenance probe — a
  // READ-ONLY JS-side derivation mirroring the Python delivery-checklist
  // probe (.trellis/workflows/ai-native-harness-dev/scripts/
  // delivery_checklist.py, "artifact-first probe (US-003)"): test-like
  // evidence-plan command ids whose LATEST pass gate event has no metrics
  // or only inline self-reported counts (metrics_source != "parsed"),
  // including ids with no pass event at all, get ONE warning naming them.
  // Same-fixture behavior parity is pinned by unit tests. No plan / no
  // test-like ids → silent; all parsed → silent.
  try {
    const plan = JSON.parse(
      readFileSync(path.join(taskDir, "evidence-plan.json"), "utf-8"),
    );
    const testLikeIds = (Array.isArray(plan.commands) ? plan.commands : [])
      .map((c) => asString(c?.id))
      .filter((id) => id && isTestLikeKey(id));
    const flagged = [];
    for (const id of testLikeIds) {
      const passes = gateEvents.filter((e) => e.gate === id && e.status === "pass");
      const latest = passes[passes.length - 1];
      if (!latest || !numericMetrics(latest) || latest.metrics_source !== "parsed") {
        flagged.push(id);
      }
    }
    if (flagged.length > 0) {
      items.push({
        severity: "warning",
        kind: "test-count-provenance",
        title: `测试门禁计数仅自报/未知: ${flagged.join(", ")}`,
        action:
          "改用 report 产物（JUnit XML）或受支持的 runner 输出格式，使门禁计数可解析验真",
        evidence: "gate-result.jsonl + evidence-plan.json",
      });
    }
  } catch {
    // no/unreadable evidence-plan.json → probe stays silent (AC-3)
  }

  // 08-31 quality-metrics read-side probes (US-004). Both mirror the Python
  // delivery checklist (.trellis/workflows/ai-native-harness-dev/scripts/
  // delivery_checklist.py) as WARN-only read-side projections — the actual
  // gate/enforcement judgment stays with delivery_checklist /
  // gate_sql_review.py; this panel only surfaces the condition early so the
  // owner can clear it BEFORE the delivery gate exits 2.

  // Probe 1 — findings closure (mirror _check_findings_closure): open P0/P1
  // findings block delivery. Only fires on a POSITIVE open count — a missing
  // findings projection (legacy task, no findings.jsonl ledger) is unknown,
  // not "all closed"; null p0p1FixRate is likewise rendered unknown by the
  // panel, never as 0% (D3: unknown ≠ fabricated zero).
  const openP0P1 = Number(findings?.openP0P1);
  if (Number.isFinite(openP0P1) && openP0P1 > 0) {
    items.push({
      severity: "warning",
      kind: "findings-open-p0p1",
      title: `P0/P1 findings 未闭环 ${openP0P1} 项 — 交付门禁会被阻断`,
      action: "处理 findings.jsonl 中 open 状态的 P0/P1，或带理由 wont_fix 后重跑 record-check",
      evidence: "report.json findings.openP0P1",
    });
  }

  // Probe 2 — coverage unknown (mirror _check_coverage_threshold): test-like
  // gates have run but NO event records metrics.coverage.branches, so branch
  // coverage cannot be judged. Read-side only — the plugin never parses lcov
  // artifacts itself (collection is the runner's job). Non-test tasks (no
  // test-like gate event) are exempt, same scoping as the Python side; zero
  // gate events at all (gates not run yet) stay silent too.
  const hasTestLikeGate = gateEvents.some(
    (e) => isTestLikeKey(e?.gate) || isTestLikeKey(e?.command),
  );
  const coverageRecorded = gateEvents.some((e) =>
    Number.isFinite(Number(e?.metrics?.coverage?.branches)),
  );
  if (hasTestLikeGate && !coverageRecorded) {
    items.push({
      severity: "warning",
      kind: "coverage-unknown",
      title: "分支覆盖率未知：test-like 门禁已跑但无 metrics.coverage.branches 记录",
      action: "让 runner 落 coverage 产物并进 gate metrics（读侧只呈现，不采集）",
      evidence: "gate-result.jsonl metrics.coverage.branches",
    });
  }

  const fails = consecutiveFailures(gateEvents);
  if (fails >= 3) {
    items.push({
      severity: "warning",
      kind: "consecutive-failures",
      title: `连续失败 ${fails} 次`,
      action: "关注最新失败门禁，必要时人工介入",
      evidence: "gate-result.jsonl",
    });
  }

  if (phase.stalled) {
    items.push({
      severity: "warning",
      kind: "stalled",
      title: `疑似卡住：已 ${phase.minutesIdle} 分钟无活动且有未解决失败`,
      action: "查看会话或最近门禁输出",
      evidence: "证据文件 mtime 停滞",
    });
  }

  // US-002 (08-26-flowglass-borrow): the stall condition held but the agent
  // PROCESS is still running — informational, styled distinctly from the
  // intervention items above; NOT counted toward the pill ⚠N (info level).
  if (phase.agentRunningIdleMinutes != null) {
    items.push({
      severity: "info",
      kind: "agent-running",
      title: `agent 运行中 · ${phase.agentRunningIdleMinutes} 分钟无文件产出`,
      action: "agent 进程仍在推进；长时间无产出再介入",
      evidence: "agents.get(sessionId).status=running",
    });
  }

  // Evidence-staleness (PRD R4② warning, AC12): evidence files were written
  // AFTER the latest gate run, meaning the last gate round didn't see the
  // newest changes. Fires once quality gates have started — execute/checking
  // or finish (2026-08-25 R4① realign: the old check/verify step keys no
  // longer exist). During implement, evidence writes are expected to outpace
  // gate runs. The 60 s skew guard absorbs the mtime bump from a gate run
  // itself (gate-result.jsonl mtime rises with the gate event, so a fresh
  // gate round naturally clears this).
  //
  // COMPLETED SUPPRESSION (2026-08-27 audit, anomaly ①): an archived task is
  // a frozen read-only history view — post-archive evidence touches (closing
  // addenda, spec syncs) legitimately postdate the last gate forever, so
  // "重跑门禁" advice on a completed task is noise. Suppress when
  // status==="completed". (taskMeta.status is the task.json field here.)
  //
  // KNOWN LIMITATION: evidence-file mtimes are the proxy for "something
  // changed"; code-only changes without evidence writes won't trigger it.
  if (
    ((phase.step === "execute" && phase.subState === "checking") ||
      phase.step === "finish") &&
    taskMeta?.status !== "completed" &&
    latestGateTs &&
    phase.lastActivityAt
  ) {
    const skewMs =
      new Date(phase.lastActivityAt).getTime() - new Date(latestGateTs).getTime();
    if (skewMs > 60_000) {
      const d = new Date(latestGateTs);
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      items.push({
        severity: "warning",
        kind: "evidence-stale",
        title: `🟡 有新产物落盘，最近一轮门禁未覆盖（最近门禁 ${hh}:${mm}）`,
        action: "重跑 evidence-plan 门禁并刷新 baseline",
        evidence: "gate-result.jsonl 最新 ts vs 证据文件 mtime",
      });
    }
  }

  for (const node of chain) {
    if (node.required && node.status === "pending-required") {
      items.push({
        severity: "critical",
        kind: "chain-missing",
        title: `${node.label} 必过但未开始${node.trigger ? `（diff 触发：${node.trigger}）` : ""}`,
        action: "完成该验证节点，或在 gates.json/evidence 中给出 not_applicable 理由",
        evidence: ".trellis/gates.json",
      });
    } else if (node.required && node.status === "fail") {
      items.push({
        severity: "critical",
        kind: "chain-failure",
        title: `${node.label} 未通过`,
        action: node.output ? node.output.summary : "查看该节点输出",
        evidence: node.output?.source ?? ".trellis/gates.json",
      });
    }
  }

  if (items.length === 0) {
    items.push({
      severity: "ok",
      kind: "all-clear",
      title: `✓ 无需介入，AI 正在推进（最近活动 ${phase.minutesIdle ?? "?"} 分钟前）`,
      action: null,
      evidence: null,
    });
  }

  const rank = { critical: 0, warning: 1, info: 2, ok: 3 };
  return items.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// ---------------------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------------------

const GATE_ICON = { pass: "✓", fail: "⚠", warn: "⚠", skipped: "⊘" };

/**
 * Merge gate events + lifecycle events + key-artifact writes into one
 * newest-first human timeline (three source classes per PRD R4③).
 * `artifacts` are precomputed {ts, name} rows from the IO layer.
 */
export function buildActivity({ gateEvents, lifecycleEvents, artifacts = [], limit = 30 }) {
  const rows = [];
  for (const ev of gateEvents) {
    rows.push({
      ts: ev.ts,
      icon: GATE_ICON[ev.status] ?? "·",
      text:
        `${ev.gate || ev.command || "gate"} ${ev.status}` +
        (ev.new_failures ? `，新增 ${ev.new_failures} 个错误` : "") +
        (ev.duration_ms ? ` · ${Math.round(ev.duration_ms / 100) / 10}s` : "") +
        // 08-28-test-data-dashboard US-002: test-like rows with metrics
        // append `· passed/total · source`. Test-like check mirrors the
        // Python single source baseline._is_test_like_key (see
        // isTestLikeKey above). Non-metrics / non-test rows are unchanged.
        (() => {
          const counts = numericMetrics(ev);
          if (!counts) return "";
          if (!isTestLikeKey(ev.gate) && !isTestLikeKey(ev.command)) return "";
          return ` · ${counts.passed}/${counts.total}` +
            (ev.metrics_source ? ` · ${ev.metrics_source}` : "");
        })(),
    });
  }
  for (const ev of lifecycleEvents) {
    if (ev.kind === "phase-transition") {
      rows.push({
        ts: ev.ts,
        icon: "➜",
        text: ev.summary || `阶段切换 ${ev.payload.fromStatus ?? ""}→${ev.payload.toStatus ?? ""}`,
      });
    } else if (ev.kind.endsWith("-verdict")) {
      rows.push({
        ts: ev.ts,
        icon: "🧾",
        text: ev.summary || `评审结论：${ev.payload.verdict ?? ev.kind}`,
      });
    } else if (ev.kind === "human-gate") {
      rows.push({
        ts: ev.ts,
        icon: "👤",
        text: ev.summary || `人工确认 ${ev.payload.anchor || "other"}`,
      });
    } else if (ev.kind === "dispatch") {
      rows.push({
        ts: ev.ts,
        icon: "🤖",
        text: ev.summary || `派发 ${ev.payload.role || "?"} · ${ev.payload.status || "?"}`,
      });
    } else if (ev.kind === "consult") {
      rows.push({
        ts: ev.ts,
        icon: "💬",
        text: ev.summary || `咨询 ${ev.payload.channel || "unknown"}`,
      });
    } else if (ev.kind === "sql-review") {
      // 08-31 US-003: sql-review rows join the timeline with the attribution
      // actor (归责链) — summary first, hoisted mode/actor as fallback text.
      rows.push({
        ts: ev.ts,
        icon: "🛢",
        text:
          ev.summary ||
          `SQL 审核 ${ev.payload.mode || "?"}${ev.payload.actor ? ` · ${ev.payload.actor}` : ""}`,
      });
    }
  }
  for (const art of artifacts) {
    if (!art || !art.ts) continue;
    rows.push({
      ts: art.ts,
      icon: "📄",
      text: art.text || `落盘 ${art.name ?? "产物"}`,
    });
  }
  return rows
    .filter((r) => r.ts)
    .sort((a, b) => (a.ts < b.ts ? 1 : -1))
    .slice(0, limit);
}
