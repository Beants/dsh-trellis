/**
 * dsh-trellis status-route — /trellis-card/api/status endpoint.
 *
 * computeStatus() is the testable core: give it a cwd (+ precomputed git diff
 * file list) and it reads `.trellis/**` evidence synchronously and returns the
 * response payload. createStatusRouteHandler() is the thin webServer adapter.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  BUILTIN_PHASE_MAP,
  buildActivity,
  buildPhases,
  countArchiveTotal,
  deriveGrade,
  derivePhase,
  derivePhaseSegments,
  evaluateChain,
  listActiveTasks,
  listArchivedTasks,
  loadPhaseMap,
  parseGateResultJsonl,
  parseLifecycleEvents,
  parseWorkflowSteps,
  readTaskMeta,
  resolveActiveTask,
  summarizeBaselineDiff,
  summarizeGates,
  synthesizeAttention,
} from "./status-source.js";
import { buildLiveAttentionItems, capLiveSection } from "./session-log.js";
import { emptyUsage } from "./usage-telemetry.js";
import { setCurrentTaskPointer, TaskMutationError } from "./task-mutation.js";
import {
  extractGoal,
  parseAc,
  readDeveloperName,
  readWorkspaceSessions,
} from "./task-content.js";

const execFileAsync = promisify(execFile);

export class StatusQueryError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Validate ?cwd=&sessionId=&taskId=; absolute cwd required. taskId is optional. */
export function parseStatusQuery(searchParams) {
  const cwd = searchParams.get("cwd") ?? "";
  const sessionId = searchParams.get("sessionId") ?? "";
  const taskId = searchParams.get("taskId") ?? "";
  if (!cwd || !path.isAbsolute(cwd)) {
    throw new StatusQueryError("cwd must be an absolute path", 400);
  }
  return { cwd, sessionId, taskId };
}

/**
 * Validate ?cwd=&limit=&offset= for /api/archive (the picker's on-demand
 * history listing).
 *
 * cwd follows the exact parseStatusQuery rule (absolute path, else 400 with
 * the same message). Pagination params are optimization knobs, NOT security
 * boundaries — garbage degrades to defaults instead of 400: limit defaults
 * to 10 and clamps to [1,100]; offset defaults to 0 and clamps to [0,5000];
 * non-numeric / non-finite values fall back to the default; fractions floor.
 * The clamped values are echoed verbatim in the response so a clamped call
 * is visible, never silent.
 */
export function parseArchiveQuery(searchParams) {
  const cwd = searchParams.get("cwd") ?? "";
  if (!cwd || !path.isAbsolute(cwd)) {
    throw new StatusQueryError("cwd must be an absolute path", 400);
  }
  const clampInt = (raw, fallback, min, max) => {
    if (raw == null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(n)));
  };
  const limit = clampInt(searchParams.get("limit"), 10, 1, 100);
  const offset = clampInt(searchParams.get("offset"), 0, 0, 5000);
  return { cwd, limit, offset };
}

const readIfPresent = (...parts) => {
  const p = path.join(...parts);
  try {
    return readFileSync(p, "utf-8");
  } catch {
    return null;
  }
};

/**
 * Read one request body (POST set-current-task). Bounded: anything past
 * maxBytes rejects — the pointer request is a tiny JSON document, so a huge
 * body is a bug or abuse, never a legitimate call. Resolves "" when the
 * request carries no body at all.
 */
function readBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    if (typeof req?.on !== "function") {
      resolve("");
      return;
    }
    let buf = "";
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      buf += chunk;
      if (buf.length > maxBytes) {
        settled = true;
        reject(new TaskMutationError("body too large", 400));
      }
    });
    req.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(buf);
      }
    });
    req.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

/** mtime of a file, or null when absent. */
const mtimeIso = (...parts) => {
  try {
    return statSync(path.join(...parts)).mtime.toISOString();
  } catch {
    return null;
  }
};

/**
 * Load the test-data section (08-28-test-data-dashboard US-003/004/006):
 * `report.json` → `.testStats` (non-empty object only) and the whole
 * `attribution.json`. Both reads are tolerant — missing/corrupt file omits
 * that key, never throws (same family as readIfPresent). Returns null when
 * neither source is available so the payload can omit `testData` entirely
 * and the panel hides every test-data surface (legacy tasks look unchanged).
 */
export function loadTestData(taskDir) {
  const testData = {};
  try {
    const report = JSON.parse(readFileSync(path.join(taskDir, "report.json"), "utf-8"));
    const stats = report?.testStats;
    if (
      stats &&
      typeof stats === "object" &&
      !Array.isArray(stats) &&
      Object.keys(stats).length > 0
    ) {
      testData.testStats = stats;
    }
    // 08-31 findings/sqlReviews projections (marketplace 6bad6b3 producer,
    // report_store.py ← findings_log.summarize / lifecycle aggregation).
    // Mounted VERBATIM — the plugin never re-aggregates findings.jsonl
    // (Python/JS dual-implementation drift, the PAYLOAD_HOIST contract
    // risk). Non-empty object only; producers omit the key when absent, so
    // absent here = omitted too (never a fabricated empty shell).
    const isNonEmptyObject = (v) =>
      v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0;
    if (isNonEmptyObject(report?.findings)) {
      testData.findings = report.findings;
    }
    if (isNonEmptyObject(report?.lifecycle?.sqlReviews)) {
      testData.sqlReviews = report.lifecycle.sqlReviews;
    }
  } catch {
    // missing/corrupt report.json → testStats/findings/sqlReviews omitted
  }
  try {
    const attribution = JSON.parse(readFileSync(path.join(taskDir, "attribution.json"), "utf-8"));
    if (attribution && typeof attribution === "object" && !Array.isArray(attribution)) {
      testData.attribution = attribution;
    }
  } catch {
    // missing/corrupt attribution.json → attribution key omitted
  }
  return Object.keys(testData).length > 0 ? testData : null;
}

/** Key-artifact write rows for the activity timeline (PRD R4③ third class). */
function collectArtifactRows(taskDir) {
  const names = [
    "prd.md",
    "design.md",
    "implement.md",
    path.join("baseline", "before.json"),
    path.join("baseline", "after.json"),
    path.join("baseline", "diff.json"),
    "test-report-unit.md",
    "test-report-integration.md",
    "acceptance-matrix.md",
  ];
  const rows = [];
  for (const name of names) {
    const ts = mtimeIso(taskDir, name);
    if (ts) rows.push({ ts, name, text: `落盘 ${name}` });
  }
  return rows;
}

/**
 * Compute the full status payload for one workspace + session.
 * @param {{cwd:string, sessionId?:string, taskId?:string, diffFiles?:string[]|null,
 *          stallMinutes?:number, circuitBreakerThreshold?:number,
 *          dispatchLoopThreshold?:number, nowMs?:number,
 *          agentStatus?:string|null}} input
 * `agentStatus` (US-002, 08-26-flowglass-borrow) feeds the stalled refinement
 * in derivePhase; undefined (service missing / live off) keeps the legacy
 * pure-time-threshold behavior.
 * `dispatchLoopThreshold` (2026-08-27 decoupling): round-trips needed before
 * the rework-loop warning fires — independent of circuitBreakerThreshold,
 * which keeps driving only the rollback/retry breaker and the blocked-run
 * rule (two unrelated severities previously shared one knob).
 */
export function computeStatus(input) {
  const {
    cwd,
    sessionId = "",
    taskId = "",
    diffFiles = null,
    stallMinutes = 15,
    circuitBreakerThreshold = 3,
    dispatchLoopThreshold = 4,
    nowMs,
    agentStatus,
  } = input;

  if (!path.isAbsolute(cwd)) throw new StatusQueryError("cwd must be an absolute path", 400);
  if (!existsSync(path.join(cwd, ".trellis", "workflow.md"))) {
    return { trellis: false };
  }

  // `tasks` is the un-archived list for the picker. It ships on EVERY success
  // payload — including the no-task branch — so the picker can cold-start
  // before any task is bound. `archiveTotal` (same rule, both branches) is a
  // ZERO-file-read dir count that only gates the picker's「加载归档…」entry;
  // the archive listing itself is fetched on demand from /api/archive
  // (offset/limit pagination) instead of riding the 5s poll.
  const tasks = listActiveTasks(cwd);
  const archiveTotal = countArchiveTotal(cwd);

  const task = resolveActiveTask(cwd, sessionId, taskId);
  const taskMetaRaw =
    task && existsSync(path.join(task.dir, "task.json"))
      ? readFileSync(path.join(task.dir, "task.json"), "utf-8")
      : null;

  // Workspace journal snippets (08-27-task-card-content US-002): always
  // attempted on trellis payloads (both branches — the trigger condition is
  // "developer dir exists", not "task exists"). Absent developer dir → null,
  // never an error. Zero-write read-only projection.
  const trellisRoot = path.join(cwd, ".trellis");
  const developer = readDeveloperName(trellisRoot);
  const workspaceSessions = developer ? readWorkspaceSessions(trellisRoot, developer) : null;

  // 2026-08-25 (R9 increment): gate/lifecycle parsing moved BELOW the
  // no-task early return — the old order read gate-result.jsonl and
  // lifecycle-events.jsonl (readIfPresent on an empty path prefix) and
  // threw both results away in the no-task branch. No-task payload shape
  // is unchanged.
  if (!task) {
    return {
      trellis: true,
      task: null,
      tasks,
      archiveTotal,
      phase: null,
      phases: [],
      chain: [],
      attention: [
        {
          severity: "ok",
          kind: "no-task",
          title: "无活动任务 —— 描述你的开发任务即可开始",
          action: null,
          evidence: null,
        },
      ],
      activity: [],
      gates: summarizeGates([]),
      recentEvents: [],
      baseline: null,
      rollbacks: null,
      workspaceSessions,
    };
  }

  const gateEvents = parseGateResultJsonl(readIfPresent(task.dir, "gate-result.jsonl"));
  const lifecycleEvents = parseLifecycleEvents(
    readIfPresent(task.dir, "lifecycle-events.jsonl"),
  );

  const grade = deriveGrade(task.dir);
  // task.json meta feeds phase missing-artifacts + attention rules. Single
  // source of truth is readTaskMeta — prd_confirmed accepts boolean `true`
  // OR the ISO timestamp written by gate_prd_confirm.py --confirm. Do NOT
  // re-implement this parsing inline: a duplicated strict `=== true` check
  // here re-flagged script-confirmed PRDs as 待确认 (2026-08-25 incident).
  const taskMeta = readTaskMeta(taskMetaRaw ?? "");
  // parsed task.json for R11 step anchors (taskExists / taskField: commit);
  // taskMetaRaw may be null for a task.json-less dir — anchors then degrade.
  let taskJson = null;
  if (taskMetaRaw) {
    try {
      taskJson = JSON.parse(taskMetaRaw);
    } catch {
      taskJson = null;
    }
  }
  const chain = evaluateChain({
    cwd,
    taskDir: task.dir,
    grade,
    diffFiles,
    gateEvents,
    lifecycleEvents,
  }).slice(0, 12); // PRD R1 caps chain at 12 nodes
  const phase = derivePhase({
    cwd,
    task,
    grade,
    gateEvents,
    lifecycleEvents,
    nowMs,
    stallMinutes,
    prdConfirmed: taskMeta.prdConfirmed,
    agentStatus,
  });

  const baseline = summarizeBaselineDiff(readIfPresent(task.dir, "baseline", "diff.json"));
  // 08-28-test-data-dashboard: testStats + attribution posterior (US-003/
  // 004/006 data source). Read-only, tolerant; null → payload omits testData.
  const testData = loadTestData(task.dir);
  const gates = summarizeGates(gateEvents, { recentLimit: 20 });
  // workflow.md content is read ONCE and feeds both the R10 drift check and
  // the R11 step structure (parseWorkflowSteps).
  const workflowMd = readIfPresent(cwd, ".trellis", "workflow.md");
  // R10/AC16 drift detection: workflow.md Phase headings vs the ACTIVE
  // phase-map segment set. No phase-map.json → the builtin default's ids are
  // the active set (a workflow.md redesign with no map update must still be
  // visible, AC16's own fixture). A present-but-unparseable map contributes
  // nothing (loadPhaseMap null → builtin is active, same as derivePhase).
  const workflowSegments = derivePhaseSegments(workflowMd ?? "");
  const activeMap = loadPhaseMap(cwd);
  const mapIds = (activeMap?.segments ?? BUILTIN_PHASE_MAP.segments)
    .map((s) => s?.id)
    .filter(Boolean);
  const phaseMapDrift = Boolean(
    workflowSegments &&
      mapIds.length > 0 &&
      (workflowSegments.length !== mapIds.length ||
        workflowSegments.some((w) => !mapIds.includes(w.id))),
  );
  // AC17 prd-revised: prd.md's mtime vs the confirm timestamp. Read-only —
  // the rule never mutates task.json, it only asks for review. Also feeds
  // the plan segment's 修订 note in phases[].
  let prdMtimeMs = null;
  try {
    prdMtimeMs = statSync(path.join(task.dir, "prd.md")).mtimeMs;
  } catch {
    prdMtimeMs = null; // absent prd.md → rule stays silent
  }
  // R11/AC18 段位卡片: one entry per segment — steps anchor-evaluated for
  // EVERY segment, artifacts flagged present/absent, current-● inference
  // confined to the active one. Supersedes the old phase.steps.
  const phases = buildPhases({
    workflowSteps: parseWorkflowSteps(workflowMd ?? ""),
    map: activeMap ?? BUILTIN_PHASE_MAP,
    activeSegmentId: phase.step,
    taskDir: task.dir,
    taskJson,
    gateEvents,
    lifecycleEvents,
    grade,
    taskMeta,
    phase,
    prdMtimeMs,
  });
  const attention = synthesizeAttention({
    taskMeta: {
      dir: task.dir,
      status: task.status,
      prdConfirmed: taskMeta.prdConfirmed,
      prdConfirmedAt: taskMeta.prdConfirmedAt,
      rollbacks: taskMeta.rollbacks,
    },
    baseline,
    gateEvents,
    lifecycleEvents,
    phase,
    chain,
    circuitBreakerThreshold,
    dispatchLoopThreshold,
    latestGateTs: gates.latestAt,
    phaseMapDrift,
    prdMtimeMs,
    // 08-31 read-side probes (US-004): feed the SAME loadTestData result the
    // payload ships — no second disk read; synthesizeAttention stays pure.
    findings: testData?.findings ?? null,
  });
  const activity = buildActivity({
    gateEvents,
    lifecycleEvents,
    artifacts: collectArtifactRows(task.dir),
    limit: 30,
  });

  // Task content projection (08-27-task-card-content US-001): the current
  // task's prd.md acceptance checklist + Goal excerpt. Missing/empty prd.md
  // → ac:[] / acTotal:0 / description:"" (unknown stays empty, never
  // fabricated — status-data-contract). Pure read; the checkbox states in
  // prd.md are NEVER rewritten.
  const prdRaw = readIfPresent(task.dir, "prd.md") ?? "";
  const ac = parseAc(prdRaw);

  return {
    trellis: true,
    // dirName (R12 直开升级): the task DIRECTORY basename. task.id is the
    // task.json meta.id which often DIFFERS from the directory name (this
    // repo: id "trellis-status-card", dir "08-24-trellis-status-card") —
    // editor-protocol file URLs need the real directory, which the browser
    // cannot derive from the id. Additive field; the /api/artifact endpoint
    // still accepts BOTH forms host-side.
    task: {
      id: task.id,
      status: task.status,
      source: task.source,
      dirName: task.dir.split(path.sep).pop(),
      // read-only prd.md projections (08-27-task-card-content)
      ac,
      acDone: ac.reduce((n, a) => n + (a.done ? 1 : 0), 0),
      acTotal: ac.length,
      description: extractGoal(prdRaw),
    },
    tasks,
    archiveTotal,
    phase: {
      step: phase.step,
      label: phase.label,
      // R4① realign (AC15): sub-state machine key + human label + compound
      // pill word — additive fields, nothing removed.
      subState: phase.subState,
      subLabel: phase.subLabel,
      pillLabel: phase.pillLabel,
      lastActivityAt: phase.lastActivityAt,
      minutesIdle: phase.minutesIdle,
      stalled: phase.stalled,
      missing: phase.missing,
    },
    // R11/AC18: per-segment cards payload (design/progress-cards.html) —
    // all segments, steps + artifacts per segment. phase.steps was REMOVED
    // pre-ship (never released; phases[] supersedes it).
    phases,
    chain,
    attention,
    activity,
    gates: {
      total: gates.total,
      pass: gates.pass,
      fail: gates.fail,
      warn: gates.warn,
      skipped: gates.skipped,
      hardFailures: gates.hardFailures,
      lastTs: gates.latestAt,
    },
    recentEvents: gates.recentEvents,
    baseline,
    rollbacks: taskMeta.rollbacks,
    // 08-28-test-data-dashboard: ALWAYS present on the task branch (null
    // when neither report.json nor attribution.json is usable) so the
    // client/server payload contract stays total — the INNER keys
    // (testStats/attribution) are the conditional ones and are omitted,
    // never null-filled. Panel hides every test-data surface on null.
    testData,
    workspaceSessions,
  };
}

/** Evidence artifacts are small text files; keep the endpoint from streaming huge files. */
const ARTIFACT_MAX_BYTES = 2_000_000;

/**
 * Read one task artifact for the 产物直开 endpoint (PRD R12 / AC19).
 *
 * Returns { contentType, body } on success; throws StatusQueryError with the
 * right status code on every failure path so the handler stays thin (same
 * structure as computeStatus).
 *
 * SECURITY (deliberate scope, per PRD): any EXISTING file inside the task
 * dir is readable. This is a localhost-bound (127.0.0.1) read-only endpoint
 * serving the user their own task files — the same person who owns the
 * filesystem — so no privilege boundary is crossed. Path traversal is still
 * blocked (safe-relative-name checks + resolve containment) so a crafted
 * link cannot escape the task dir.
 *
 * Symlink assessment (2026-08-25 round-11 audit): BOTH containment operands
 * stay lexical — resolvedTask.dir comes from path.join (never realpath'd)
 * and the candidate is path.resolve'd the same way — so a symlinked task
 * dir (macOS /tmp → /private/tmp style) compares like-for-like and neither
 * false-accepts nor false-rejects. What IS reachable: a symlink planted
 * INSIDE the task dir pointing outside is followed (statSync/readFileSync
 * follow links). Planting one requires local write access to the task dir,
 * which already implies full read access to the machine — no boundary is
 * crossed for this threat model. Not hardened via realpath comparison; do
 * not add one casually (it changes behavior for legitimately symlinked
 * task trees).
 */
export function computeArtifact({ cwd, task, name }) {
  if (!cwd || !path.isAbsolute(cwd)) {
    throw new StatusQueryError("cwd must be an absolute path", 400);
  }
  if (!task) throw new StatusQueryError("task is required", 400);
  if (!name || name.startsWith("/") || name.includes("\0")) {
    throw new StatusQueryError("invalid name", 400);
  }
  // reject any ".." path segment (split on both separators)
  for (const seg of name.split(/[\\/]/)) {
    if (seg === "..") throw new StatusQueryError("invalid name", 400);
  }

  const resolvedTask = resolveActiveTask(cwd, "", task);
  // resolveActiveTask's manual channel silently falls back to the session
  // chain on an UNKNOWN taskId (tolerance the status endpoint wants for a
  // picker cold-start). This endpoint must serve EXACTLY the requested
  // task, so a fallback hit (different id/dirname) is a 404, not a silent
  // redirect into another task's directory.
  if (
    !resolvedTask ||
    (resolvedTask.id !== task && path.basename(resolvedTask.dir) !== task)
  ) {
    throw new StatusQueryError("task not found", 404);
  }

  const resolved = path.resolve(resolvedTask.dir, name);
  if (
    resolved !== resolvedTask.dir &&
    !resolved.startsWith(resolvedTask.dir + path.sep)
  ) {
    throw new StatusQueryError("invalid name", 400);
  }

  let st;
  try {
    st = statSync(resolved);
  } catch {
    throw new StatusQueryError("not found", 404);
  }
  if (!st.isFile()) throw new StatusQueryError("not found", 404);
  // 2MB guard: evidence artifacts (reports, jsonl, baseline json) are small;
  // the cap keeps this endpoint from being used to stream huge files.
  if (st.size > ARTIFACT_MAX_BYTES) {
    throw new StatusQueryError("file too large", 413);
  }
  let body;
  try {
    body = readFileSync(resolved, "utf-8");
  } catch {
    throw new StatusQueryError("not found", 404);
  }
  // text/plain for EVERYTHING: uniform inline display across browsers — a
  // new tab shows the raw file (JSON/md pretty rendering is a future nicety).
  return { contentType: "text/plain; charset=utf-8", body };
}

/**
 * List changed files vs the task's base branch. Returns null when git is
 * unavailable or the repo has no commits — the chain then degrades to
 * declaration-only display.
 */
export async function getDiffFiles(cwd, baseBranch) {
  try {
    const { stdout } = await execFileAsync(
      "git",
      // three ASCII dots — a U+2026 ellipsis here is not valid git range
      // syntax ("Needed a single revision") and would silently kill whenPaths
      ["diff", "--name-only", `${baseBranch}...HEAD`],
      { cwd, timeout: 5000 },
    );
    return stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * Build the webServer prefix-route handler for /trellis-card.
 *
 * `mountPath` is the registered prefix. dsh's webServer hands the handler the
 * request's full original URL — the prefix selects dispatch but is NOT
 * stripped (verified against dsh-plugin-lan-proxy's exact-route handlers,
 * which match `pathname === \`${base}${sub}\``). So we strip the mount prefix
 * ourselves; a bare "/api/status" also matches so the handler stays correct
 * even if the runtime ever starts stripping prefixes.
 */
export function createStatusRouteHandler(routeConfig = {}) {
  // Live config source: getConfig() is re-read on every request so settings
  // edits (the dsh-trellis namespace, hot-reloaded by the settings provider)
  // apply to the next status poll. The legacy value form
  // ({stallMinutes, circuitBreakerThreshold}) still works for existing
  // callers/tests — it just resolves to a constant getter.
  const getConfig =
    typeof routeConfig.getConfig === "function"
      ? routeConfig.getConfig
      : () => routeConfig;
  // Live execution provider (08-26-flowglass-borrow, US-001/002/003).
  // Optional: tests inject stubs; lib/index.js wires the real one over host
  // services. Absent provider → no `live` key, legacy payload shape.
  const liveProvider =
    routeConfig.liveProvider && typeof routeConfig.liveProvider.read === "function"
      ? routeConfig.liveProvider
      : null;
  // Usage tracker (08-27-usage-telemetry): in-memory spec/skill usage ring
  // buffers fed by ctx.on("fs/observed"/"tools/result") in lib/index.js.
  // Optional: absent tracker → explicit empty usage section (US-002 AC3 —
  // the field exists with empty arrays, never missing). Liveness: the
  // usageTelemetry flag is read per request below, so a settings flip
  // applies to the next poll without remounting the route.
  const usageTracker =
    routeConfig.usageTracker && typeof routeConfig.usageTracker.usageFor === "function"
      ? routeConfig.usageTracker
      : null;
  const mountPath = (routeConfig.mountPath ?? "/trellis-card").replace(/\/+$/, "");
  /** Normalize a full or already-stripped pathname to the sub-path. */
  const subPath = (pathname) => {
    if (mountPath && pathname.startsWith(`${mountPath}/`)) return pathname.slice(mountPath.length);
    if (mountPath && pathname === mountPath) return "/";
    return pathname;
  };
  return async function handler(req, res) {
    let pathname = "/";
    let searchParams = new URLSearchParams();
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      pathname = url.pathname;
      searchParams = url.searchParams;
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "bad url" }));
      return;
    }
    const sub = subPath(pathname);
    // On-demand archive listing (08-26-archive-on-demand): the picker's
    //「加载归档…」/「再加载 10 条」entries hit this. Read-only GET semantics;
    // errors surface as the standard JSON error body via writeJsonError.
    if (sub === "/api/archive") {
      try {
        const { cwd, limit, offset } = parseArchiveQuery(searchParams);
        const { total, groups } = listArchivedTasks(cwd, { limit, offset });
        res.writeHead(200, { "content-type": "application/json" });
        // limit/offset echoed AFTER clamping so a clamped call is visible
        res.end(JSON.stringify({ total, limit, offset, groups }));
      } catch (error) {
        writeJsonError(res, error);
      }
      return;
    }
    // 产物直开 (PRD R12 / AC19): serve one task-dir file's content inline.
    // Errors surface in the new tab as the JSON error body — accepted v1 UX.
    if (sub === "/api/artifact") {
      try {
        const result = computeArtifact({
          cwd: searchParams.get("cwd") ?? "",
          task: searchParams.get("task") ?? "",
          name: searchParams.get("name") ?? "",
        });
        res.writeHead(200, { "content-type": result.contentType });
        res.end(result.body);
      } catch (error) {
        writeJsonError(res, error);
      }
      return;
    }
    // set-current-task (08-27-set-current-task-endpoint): the plugin's
    // single gated write. Mount-level gating lives in lib/index.js (the
    // dedicated /trellis-card/set-current-task prefix route is only
    // registered when allowTaskMutation is true); this per-request re-check
    // keeps the shared main-route handler from ever serving the sub-path
    // while the flag is off (404 semantics, not 403 — PRD hard constraint).
    if (sub === "/set-current-task") {
      if (req.method !== "POST" || getConfig()?.allowTaskMutation !== true) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      try {
        const raw = await readBody(req);
        let body = null;
        try {
          body = JSON.parse(raw === "" ? "null" : raw);
        } catch {
          body = null;
        }
        const workspacePath = body?.workspacePath;
        const sessionId = body?.sessionId;
        const taskId = body?.taskId;
        if (
          typeof workspacePath !== "string" || workspacePath === "" ||
          typeof sessionId !== "string" || sessionId === "" ||
          typeof taskId !== "string" || taskId === ""
        ) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "missing args" }));
          return;
        }
        const { currentTaskId } = setCurrentTaskPointer({ workspacePath, sessionId, taskId });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, currentTaskId }));
      } catch (error) {
        const statusCode = error instanceof TaskMutationError ? error.statusCode : 500;
        res.writeHead(statusCode, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
      return;
    }
    if (sub !== "/api/status") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }
    try {
      const { cwd, sessionId, taskId } = parseStatusQuery(searchParams);
      const diffFiles = await getDiffFiles(cwd, resolveBaseBranch(cwd, sessionId, taskId));
      const cfg = getConfig() ?? {};
      const { stallMinutes, circuitBreakerThreshold, dispatchLoopThreshold } = cfg;
      // Live execution section (US-001). `liveExecution: false` is the ops
      // rollback switch (design §6): the `live` key is then absent from the
      // payload ENTIRELY — the panel treats absence as available=false. Also
      // skipped for empty sessionId and non-Trellis cwds (the {trellis:false}
      // early-return payload must stay exactly two bytes of meaning).
      let live = null;
      if (
        liveProvider &&
        sessionId &&
        cfg.liveExecution !== false &&
        existsSync(path.join(cwd, ".trellis", "workflow.md"))
      ) {
        try {
          // read() is async: the persistence tier awaits a rejecting readFrom
          // for unknown ids (see session-log.js readEvents) — awaiting here is
          // what keeps that rejection inside the isolation contract.
          live = capLiveSection(await liveProvider.read(sessionId));
        } catch (error) {
          // isolation contract (US-001 AC3): a live failure NEVER touches the
          // rest of the payload — one-line parseError, everything else intact.
          live = {
            available: false,
            degraded: [],
            agentStatus: null,
            parseError: error instanceof Error ? error.message : String(error),
          };
        }
      }
      const payload = computeStatus({
        cwd,
        sessionId,
        taskId,
        diffFiles,
        stallMinutes,
        circuitBreakerThreshold,
        // undefined in cfg → computeStatus defaults it to 4 (decoupled knob)
        dispatchLoopThreshold,
        // US-002 stall-refinement input; undefined when live is off/unavailable
        agentStatus: live && live.available ? live.agentStatus : undefined,
      });
      if (live) {
        payload.live = live;
        // US-001 autowonder: nowMs opts enable subagent-stall detection.
        // stallMinutes may be undefined in cfg → buildLiveAttentionItems
        // defaults it to 15.
        appendLiveAttention(payload, live, { nowMs: Date.now(), stallMinutes });
      }
      // Usage section (08-27-usage-telemetry, US-002): event-state memory
      // data lives at the ROUTE layer (status-source.js is a synchronous fs
      // projection and stays untouched). Skipped for the {trellis:false}
      // branch like `live` — that payload must stay two bytes of meaning.
      // usageTelemetry:false (US-004) forces the explicit empty section on
      // the next request even if the tracker holds records.
      if (payload.trellis !== false) {
        payload.usage =
          usageTracker && cfg.usageTelemetry !== false
            ? usageTracker.usageFor(cwd, sessionId)
            : emptyUsage();
        // Mutation visibility (08-27-set-current-task US-003 AC2): the
        // panel reads this per-request flag to decide whether the
        //「设为当前任务」button renders — the frontend never blind-fires a
        // POST into a route that is not mounted (404). Additive field.
        payload.mutation = { enabled: cfg.allowTaskMutation === true };
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    } catch (error) {
      writeJsonError(res, error);
    }
  };
}

/**
 * Append US-003 attention items (llm-retry / generation-interrupted) after
 * synthesizeAttention's own output. Both count toward the pill ⚠N (warning
 * severity, same tier as stalled); `agent-running` (info) does not. Dedupe
 * key = kind + turn:step against the merged list.
 *
 * Optional third arg `{ nowMs, stallMinutes }` (US-001 autowonder) is passed
 * through to buildLiveAttentionItems to enable subagent-stall items.
 *
 * @param opts {{nowMs?:number, stallMinutes?:number}}
 */
function appendLiveAttention(payload, live, opts = {}) {
  if (!Array.isArray(payload.attention)) return;
  const seen = new Set(
    payload.attention.map((a) => `${a.kind}:${a.turn ?? ""}:${a.step ?? ""}`),
  );
  // buildLiveAttentionItems reads parse.subagentCalls; the live section names
  // the same rows `subagents` — normalize once here.
  const liveParse = { ...live, subagentCalls: live?.subagentCalls ?? live?.subagents };
  for (const item of buildLiveAttentionItems(liveParse, opts)) {
    const key = `${item.kind}:${item.turn}:${item.step}`;
    if (seen.has(key)) continue;
    seen.add(key);
    payload.attention.push(
      item.kind === "llm-retry"
        ? {
            severity: "warning",
            kind: "llm-retry",
            turn: item.turn,
            step: item.step,
            title: item.title,
            action: "重试退避等待中：观察会话；反复失败再介入",
            evidence: "会话日志 llm/retry",
          }
        : item.kind === "subagent-stall"
          ? {
              severity: "warning",
              kind: "subagent-stall",
              turn: null,
              step: item.step,
              title: `子代理运行超 ${item.minutes} 分钟${item.inPreview ? `：${item.inPreview}` : ""}`,
              action: "确认子代理是否仍在推进；无响应则介入或中断",
              evidence: "会话日志 tool/call startedMs",
            }
          : {
              severity: "warning",
              kind: "generation-interrupted",
              turn: item.turn,
              step: item.step,
              title: `生成已中断${item.failCode ? `（${item.failCode}）` : ""}`,
              action: item.preview ? `已生成片段：${item.preview}` : "该步骤无最终助手消息",
              evidence: "会话日志 step/end 无 assistant/message",
            },
    );
  }
}

function writeJsonError(res, error) {
  const statusCode = error instanceof StatusQueryError ? error.statusCode : 500;
  res.writeHead(statusCode, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: error.message }));
}

function resolveBaseBranch(cwd, sessionId, taskId) {
  const task = resolveActiveTask(cwd, sessionId, taskId);
  if (!task) return "main";
  try {
    const parsed = JSON.parse(readFileSync(path.join(task.dir, "task.json"), "utf-8"));
    return typeof parsed.base_branch === "string" ? parsed.base_branch : "main";
  } catch {
    return "main";
  }
}
