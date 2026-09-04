/**
 * dsh-trellis session-log — live execution reading + parsing (US-001/002/003).
 *
 * Three-tier degraded reading (design.md §1/§2, aligned with the verified
 * dsh-flowglass host.js usage):
 *
 *   1. sessions.get(sid) → snapshotEvents()/.events   live in-memory snapshot, zero IO
 *   2. sessionPersistence.readFrom(sid, 0)            full persisted read (window cut downstream)
 *   3. sessionQuery.readSession(sid)                  full persisted read
 *
 * Every tier is try/catch'd; a missing or throwing service just falls to the
 * next tier, and total failure degrades to {available:false} — this module
 * NEVER throws at a caller.
 *
 * The PURE functions (parseSessionEvents / summarizeChild / capLiveSection /
 * buildLiveAttentionItems) import no host modules and touch no services. The
 * provider gets everything through the injected getService(name) closure
 * (returns a service object or null, never throws) — wired in lib/index.js as
 * `(n) => { try { return ctx.get(n) } catch { return null } }`.
 *
 * Parsing rules mirror flowglass's verified plugins/flow/tool.js parseItems:
 * callId pairing, turn:step streaming-card merge with one post-scan join
 * (no O(n²) concatenation), step/end + turn/end interruption fallback with
 * finish-error code retention, llm/retry chains with retry-started backfill,
 * child-session id extraction from subagent result text, and context-injection
 * user/message placeholder filtering.
 */

/** Tool names that dispatch a child agent (US-001 AC1). */
export const SUBAGENT_TOOLS = new Set(["subagent", "subagent_fork", "workflow", "ralph"]);

// Parse windows (NFR Performance): main session tail-2000, child tail-200.
const MAIN_WINDOW = 2000;
const CHILD_WINDOW = 200;
/** Child sessions summarized per read (design §2 loop bound). */
const CHILD_READ_LIMIT = 8;
/** Subagent entries shipped in the live section (PRD US-001: 最近 N=20 条). */
const SUBAGENT_PAYLOAD_LIMIT = 20;
/** Serialized live section cap (NFR: ≤4KB). */
const LIVE_SECTION_MAX_BYTES = 4096;

/** child session id from subagent result text (≥27 tail chars after 8-hex + dash). */
const CHILD_ID_RE = /subagent\s+([0-9a-f]{8}-[0-9a-f-]{27,})/i;

const PREVIEW_MAX = 110;
const IN_PREVIEW_MAX = 72;
const CHILD_ARG_PREVIEW_MAX = 48;
const STEPS_PREVIEW_LIMIT = 10;

/** First line of a text, trimmed and length-capped. */
function firstLine(text, max) {
  const line = String(text ?? "").split(/\r?\n/)[0].trim();
  return line.length > max ? line.slice(0, max) : line;
}

/**
 * Concatenate the text of message content blocks. Handles both assistant
 * message shapes ({type:"text", text}) and tool-result block shapes
 * ({toolCallId, content:[…]}), recursing into nested content arrays.
 */
function asText(blocks) {
  if (!Array.isArray(blocks)) return "";
  let out = "";
  for (const block of blocks) {
    if (!block || typeof block !== "object") continue;
    if (typeof block.text === "string") out += block.text;
    else if (Array.isArray(block.content)) out += asText(block.content);
  }
  return out;
}

/** First content block carrying a call correlation id, if any. */
function firstToolBlock(message) {
  const content = message && Array.isArray(message.content) ? message.content : [];
  return content.find(
    (b) => b && typeof b === "object" && (b.toolCallId != null || b.callId != null),
  );
}

/** Parse a tool/call arguments JSON string; null when not an object. */
function parseArguments(raw) {
  if (typeof raw !== "string" || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** trellis kind: prompt/description mentioning "trellis" case-insensitively. */
function trellisKindOf(rawArguments) {
  const args = parseArguments(rawArguments);
  if (!args) return "other";
  const hay = `${args.prompt ?? ""} ${args.description ?? ""}`;
  return /trellis/i.test(hay) ? "trellis" : "other";
}

/** Most-informative arguments field summary (prompt > description > first value). */
function inPreviewOf(rawArguments, max = IN_PREVIEW_MAX) {
  const args = parseArguments(rawArguments);
  if (!args) return null;
  const pick =
    typeof args.prompt === "string" && args.prompt.trim()
      ? args.prompt
      : typeof args.description === "string" && args.description.trim()
        ? args.description
        : Object.values(args).find((v) => typeof v === "string" && v.trim()) ?? "";
  const line = firstLine(pick, max);
  return line || null;
}

/** Context-injection placeholder: non-user source AND empty content (§3 rule 6). */
function isNoiseUserMessage(data) {
  const source = data && typeof data === "object" ? data.source : null;
  const content = data && Array.isArray(data.content) ? data.content : [];
  if (source && typeof source === "object" && source.kind === "user") return false;
  return asText(content) === "";
}

// ---------------------------------------------------------------------------
// Pure parsers
// ---------------------------------------------------------------------------

/**
 * Parse one session's event stream (ascending seq; seq-less entries are
 * skipped — UT-010). Callers pass a pre-truncated window (provider handles
 * tail-2000); the function itself is side-effect free.
 *
 * @returns {{
 *   subagentCalls: Array<{seq,name,tool,kind,status,startedMs,durMs,childId,inPreview,resultPreview}>,
 *   retries: Array<{turn,step,retryId,retry,maxRetries,delayMs,code,message,atMs,startedAt}>,
 *   interrupted: Array<{turn,step,seq,preview,failCode,failMsg}>,
 *   finalized: string[],          // "turn:step" keys with a final assistant message
 *   lastAssistantPreview: string|null,
 *   lastActivityAt: number|null,
 * }}
 */
export function parseSessionEvents(events) {
  const subagentCalls = [];
  const retries = [];
  const interrupted = [];
  const finalized = [];
  let lastActivityAt = null;

  if (!Array.isArray(events)) {
    return { subagentCalls, retries, interrupted, finalized, lastAssistantPreview: null, lastActivityAt };
  }

  const pendingByCallId = new Map();
  const cards = new Map(); // "turn:step" → streaming card
  const stepEnded = new Set();
  const turnEnded = new Set();

  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const seq = event.seq;
    if (typeof seq !== "number" || !Number.isFinite(seq)) continue; // seq-less → skip
    const time = typeof event.time === "number" && Number.isFinite(event.time) ? event.time : null;
    if (time != null) lastActivityAt = time;
    const data = event.data && typeof event.data === "object" ? event.data : {};
    const turn = data.turn;
    const step = data.step;

    switch (event.type) {
      case "tool/call": {
        const name = typeof data.name === "string" ? data.name : "";
        if (!SUBAGENT_TOOLS.has(name)) break;
        const entry = {
          seq,
          name,
          tool: name,
          kind: trellisKindOf(data.arguments),
          status: "running",
          startedMs: time,
          durMs: null,
          childId: null,
          inPreview: inPreviewOf(data.arguments),
          resultPreview: null,
        };
        subagentCalls.push(entry);
        if (data.callId != null) pendingByCallId.set(String(data.callId), entry);
        break;
      }
      case "tool/result": {
        const block = firstToolBlock(data.message);
        if (!block) break;
        const callId = String(block.toolCallId ?? block.callId ?? "");
        const entry = pendingByCallId.get(callId);
        if (!entry) break;
        // §3 rule 1: data.error truthy OR first correlated block isError → error
        const isError = Boolean(data.error) || Boolean(block.isError);
        entry.status = isError ? "error" : "done";
        entry.durMs =
          time != null && entry.startedMs != null ? time - entry.startedMs : null;
        const resultText = asText([block]);
        const match = CHILD_ID_RE.exec(resultText);
        entry.childId = match ? match[1] : null;
        entry.resultPreview = firstLine(resultText, PREVIEW_MAX) || null;
        pendingByCallId.delete(callId);
        break;
      }
      case "assistant/chunk": {
        const key = `${turn}:${step}`;
        let card = cards.get(key);
        if (!card) {
          // first chunk's seq is the card's stable key (flowglass 手法)
          card = { key, turn, step, firstSeq: seq, parts: [], reasoning: [], settled: false, settleSeq: null, text: null, finishCode: null, finishMsg: null };
          cards.set(key, card);
        }
        const chunk = data.chunk;
        if (!chunk || typeof chunk !== "object") break;
        if (chunk.type === "text-delta" && typeof chunk.text === "string") {
          card.parts.push(chunk.text); // collected, joined once post-scan
        } else if (chunk.type === "reasoning-delta" && typeof chunk.text === "string") {
          card.reasoning.push(chunk.text);
        } else if (chunk.type === "finish" && chunk.reason && typeof chunk.reason === "object") {
          if (chunk.reason.kind === "error" && chunk.reason.failure) {
            card.finishCode = chunk.reason.failure.code ?? null;
            card.finishMsg = chunk.reason.failure.message ?? null;
          }
        }
        break;
      }
      case "assistant/message": {
        const key = `${turn}:${step}`;
        let card = cards.get(key);
        if (!card) {
          card = { key, turn, step, firstSeq: seq, parts: [], reasoning: [], settled: false, settleSeq: null, text: null, finishCode: null, finishMsg: null };
          cards.set(key, card);
        }
        card.settled = true; // final message lands in place (§3 rule 3)
        card.settleSeq = seq;
        card.text = asText(data.message && data.message.content);
        finalized.push(key);
        break;
      }
      case "step/end": {
        stepEnded.add(`${turn}:${step}`);
        break;
      }
      case "turn/end": {
        if (turn != null) turnEnded.add(String(turn));
        break;
      }
      case "llm/retry": {
        retries.push({
          turn,
          step,
          retryId: data.retryId != null ? String(data.retryId) : null,
          retry: typeof data.retry === "number" ? data.retry : null,
          maxRetries: typeof data.maxRetries === "number" ? data.maxRetries : null,
          delayMs: typeof data.delayMs === "number" ? data.delayMs : null,
          code: data.failure?.code ?? null,
          message: data.failure?.message ?? null,
          atMs: time,
          startedAt: 0, // 0 = 未起跳 (design §3)
        });
        break;
      }
      case "llm/retry-started": {
        // backfill by retryId; fall back to the latest open entry (same
        // turn:step when the event carries one, else globally)
        const rid = data.retryId != null ? String(data.retryId) : null;
        let target = null;
        for (let i = retries.length - 1; i >= 0; i -= 1) {
          const r = retries[i];
          if (r.startedAt !== 0) continue;
          if (rid && r.retryId === rid) { target = r; break; }
          if (!rid && turn != null && r.turn === turn && r.step === step) { target = r; break; }
          if (!target) target = r;
        }
        if (target) target.startedAt = time ?? 0;
        break;
      }
      default:
        // unknown event types are skipped without crashing (NFR Reliability)
        break;
    }
  }

  // post-scan: join chunk texts ONCE, settle previews, detect interruptions
  let lastCard = null;
  let lastCardSeq = -Infinity;
  for (const card of cards.values()) {
    card.merged = card.settled && card.text ? card.text : card.parts.join("");
    const ref = card.settleSeq ?? card.firstSeq;
    if (ref > lastCardSeq) {
      lastCardSeq = ref;
      lastCard = card;
    }
    if (!card.settled && (stepEnded.has(card.key) || turnEnded.has(String(card.turn)))) {
      // §3 rule 4: step/turn ended with no final message → interrupted
      interrupted.push({
        turn: card.turn,
        step: card.step,
        seq: card.firstSeq,
        preview: firstLine(card.merged || card.reasoning.join(""), 100),
        failCode: card.finishCode,
        failMsg: card.finishMsg,
      });
    }
  }

  return {
    subagentCalls,
    retries,
    interrupted,
    finalized,
    lastAssistantPreview: lastCard ? firstLine(lastCard.merged, PREVIEW_MAX) || null : null,
    lastActivityAt,
  };
}

/**
 * Attention items derived from one parse (US-003). A retry chain produces an
 * item only while its turn:step stays unsettled — retry SUCCESS is not an
 * intervention event. Dedupe key is naturally kind+turn:step (one item per
 * chain / per interrupted card).
 *
 * Optional second arg `{ nowMs, stallMinutes = 15 }` enables subagent-stall
 * detection (US-001, autowonder): running subagentCalls older than the stall
 * threshold emit one item per seq. `nowMs` absent / non-finite skips the whole
 * block — callers that pass no opts keep their exact legacy output.
 *
 * @param opts {{nowMs?:number, stallMinutes?:number}}
 */
export function buildLiveAttentionItems(parse, { nowMs, stallMinutes = 15 } = {}) {
  const items = [];
  const finalized = new Set(parse?.finalized ?? []);
  const latestByChain = new Map();
  for (const r of parse?.retries ?? []) {
    latestByChain.set(`${r.turn}:${r.step}`, r); // in-order scan → last wins
  }
  for (const [key, r] of latestByChain) {
    if (finalized.has(key)) continue;
    const [turn, step] = key.split(":");
    items.push({
      kind: "llm-retry",
      turn: Number(turn),
      step: Number(step),
      title: `重试 ${r.retry ?? "?"}/${r.maxRetries ?? "?"} · 等待中${r.code ? ` · ${r.code}` : ""}`,
    });
  }
  for (const it of parse?.interrupted ?? []) {
    items.push({
      kind: "generation-interrupted",
      turn: it.turn,
      step: it.step,
      title: "生成已中断",
      preview: it.preview || null,
      failCode: it.failCode ?? null,
    });
  }
  // subagent-stall (US-001 autowonder): opt-in via a finite nowMs. One item
  // per running seq — dedupe is natural (one entry per seq in subagentCalls).
  if (typeof nowMs === "number" && Number.isFinite(nowMs)) {
    const thresholdMs = stallMinutes * 60000;
    for (const entry of parse?.subagentCalls ?? []) {
      if (!entry || entry.status !== "running") continue;
      if (entry.startedMs == null) continue;
      const elapsed = nowMs - entry.startedMs;
      if (elapsed < thresholdMs) continue;
      items.push({
        kind: "subagent-stall",
        turn: null,
        step: entry.seq,
        minutes: Math.floor(elapsed / 60000),
        inPreview: entry.inPreview ?? null,
        childId: entry.childId ?? null,
      });
    }
  }
  return items;
}

/**
 * Summarize one CHILD session's event stream (US-001 AC2). `steps` counts the
 * parsed signal events (tool calls, tool results, final assistant messages,
 * non-placeholder user messages) — the fixture contract of UT-015.
 *
 * @returns {{steps, currentTool, preview, stepsPreview, lastActivityAt}}
 */
export function summarizeChild(events) {
  let steps = 0;
  let currentTool = null;
  let preview = null;
  let lastActivityAt = null;
  const stepRows = [];
  if (!Array.isArray(events)) {
    return { steps, currentTool, preview, stepsPreview: stepRows, lastActivityAt };
  }
  const pending = new Map();
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const seq = event.seq;
    if (typeof seq !== "number" || !Number.isFinite(seq)) continue;
    const time = typeof event.time === "number" && Number.isFinite(event.time) ? event.time : null;
    if (time != null) lastActivityAt = time;
    const data = event.data && typeof event.data === "object" ? event.data : {};
    if (event.type === "tool/call") {
      steps += 1;
      const name = typeof data.name === "string" ? data.name : "";
      currentTool = name || currentTool;
      const row = {
        tool: name,
        argPreview: inPreviewOf(data.arguments, CHILD_ARG_PREVIEW_MAX),
        status: "running",
        startedMs: time,
        durMs: null,
        seq,
      };
      stepRows.push(row);
      if (data.callId != null) pending.set(String(data.callId), row);
    } else if (event.type === "tool/result") {
      const block = firstToolBlock(data.message);
      const row = block ? pending.get(String(block.toolCallId ?? block.callId ?? "")) : null;
      if (row) {
        row.status = Boolean(data.error) || Boolean(block.isError) ? "error" : "done";
        row.durMs =
          time != null && row.startedMs != null ? time - row.startedMs : null;
        pending.delete(String(block.toolCallId ?? block.callId ?? ""));
      }
      steps += 1;
    } else if (event.type === "assistant/message") {
      steps += 1;
      const text = asText(data.message && data.message.content);
      if (text) preview = firstLine(text, PREVIEW_MAX);
    } else if (event.type === "user/message") {
      if (isNoiseUserMessage(data)) continue; // §3 rule 6 placeholder
      steps += 1;
    }
  }
  return {
    steps,
    currentTool,
    preview,
    stepsPreview: stepRows.slice(-STEPS_PREVIEW_LIMIT),
    lastActivityAt,
  };
}

// ---------------------------------------------------------------------------
// Serialization cap
// ---------------------------------------------------------------------------

/** Serialized byte length of a JSON value (UTF-8). */
const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");

/**
 * Cap the live section at LIVE_SECTION_MAX_BYTES (NFR Performance):
 * 1. shrink per-entry previews/inPreviews to 60 chars + step arg previews;
 * 2. still over → keep only the latest 5 subagent entries and record
 *    "live-truncated" in degraded;
 * 3. still over → drop stepsPreview, then hard-truncate previews, and as a
 *    guaranteed floor drop the entry list entirely. retries/interrupted/
 *    finalized/degraded/agentStatus are never trimmed (the route needs them
 *    for attention items and they are small by construction).
 */
export function capLiveSection(live) {
  if (!live || typeof live !== "object") return live;
  const section = {
    ...live,
    degraded: Array.isArray(live.degraded) ? live.degraded.slice() : [],
    subagents: Array.isArray(live.subagents)
      ? live.subagents.map((s) => ({ ...s }))
      : [],
  };
  if (jsonBytes(section) <= LIVE_SECTION_MAX_BYTES) return section;

  const shrinkPreviews = (entries, len) => {
    for (const s of entries) {
      if (typeof s.preview === "string") s.preview = firstLine(s.preview, len);
      if (typeof s.resultPreview === "string") s.resultPreview = firstLine(s.resultPreview, len);
      if (typeof s.inPreview === "string") s.inPreview = firstLine(s.inPreview, len);
      if (Array.isArray(s.stepsPreview)) {
        for (const row of s.stepsPreview) {
          if (row && typeof row.argPreview === "string") {
            row.argPreview = firstLine(row.argPreview, Math.min(len, CHILD_ARG_PREVIEW_MAX));
          }
        }
      }
    }
  };

  shrinkPreviews(section.subagents, 60);
  if (jsonBytes(section) <= LIVE_SECTION_MAX_BYTES) return section;

  if (section.subagents.length > 5) {
    section.subagents = section.subagents.slice(-5);
    if (!section.degraded.includes("live-truncated")) section.degraded.push("live-truncated");
  }
  if (jsonBytes(section) <= LIVE_SECTION_MAX_BYTES) return section;

  for (const s of section.subagents) delete s.stepsPreview;
  if (jsonBytes(section) <= LIVE_SECTION_MAX_BYTES) return section;

  shrinkPreviews(section.subagents, 20);
  if (jsonBytes(section) <= LIVE_SECTION_MAX_BYTES) return section;

  if (section.subagents.length > 0 && !section.degraded.includes("live-truncated")) {
    section.degraded.push("live-truncated");
  }
  section.subagents = [];
  return section;
}

// ---------------------------------------------------------------------------
// Live provider (service-facing half)
// ---------------------------------------------------------------------------

/**
 * Build the live provider. `getService(name)` resolves a host service or
 * null (never throws) — the only boundary this module has to the host.
 * `parse` / `summarize` are injectable seams for unit tests (UT-013 counts
 * parse invocations through them); production callers leave them default.
 */
export function createLiveProvider({ getService, parse = parseSessionEvents, summarize = summarizeChild } = {}) {
  const resolve = typeof getService === "function" ? getService : () => null;

  // count-based cache: same event count → reuse the derived result (the
  // ≤5ms hot path). LRU-capped at 16 sids covering main + children.
  const CACHE_MAX = 16;
  const cache = new Map(); // sid → {count, derived}
  const cacheGet = (sid) => {
    const hit = cache.get(sid);
    if (hit) {
      cache.delete(sid);
      cache.set(sid, hit); // LRU touch
    }
    return hit;
  };
  const cachePut = (sid, entry) => {
    if (cache.has(sid)) cache.delete(sid);
    cache.set(sid, entry);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  };

  const tail = (events, n) => (events.length > n ? events.slice(-n) : events);

  /**
   * Three-tier degraded read; resolves null when every tier is unavailable.
   * Tier 2/3 are awaited: persistence.readFrom rejects ASYNCHRONOUSLY for an
   * unknown id, and a bare synchronous try/catch cannot catch that — the
   * rejection escaped as unhandled and dsh's fail-loud handler killed the
   * whole host on any request carrying a bogus sessionId (the
   * `session "probe" not found` fatal).
   */
  const readEvents = async (sid) => {
    try {
      const sessions = resolve("sessions");
      if (sessions && typeof sessions.get === "function") {
        const snap = sessions.get(sid);
        // Dual shape, capability-detected (no host-version probing): dsh
        // 0.1.2-rc.1 removed the Session.events getter in favor of the
        // snapshotEvents(fromSeq?, toSeqExclusive?) method (dsh-session
        // lib/index.js:1342); 0.1.1-rc.2 and older expose the plain .events
        // array. snapshotEvents() returns a frozen array — Array.isArray
        // accepts it unchanged.
        if (snap) {
          const events =
            typeof snap.snapshotEvents === "function" ? snap.snapshotEvents() : snap.events;
          if (Array.isArray(events)) return events;
        }
      }
    } catch {
      // next tier
    }
    try {
      const persistence = resolve("sessionPersistence");
      if (persistence && typeof persistence.readFrom === "function") {
        // readFrom(id, fromSeq, signal) — the second argument is the START
        // offset, not a window size (passing MAIN_WINDOW here used to ask
        // for "events with seq >= 2000", empty for most sessions). fromSeq=0
        // reads from the beginning; the window cap is applied downstream by
        // tail(events, window) in deriveWithCache, so no information is lost.
        const inc = await persistence.readFrom(sid, 0);
        if (inc && Array.isArray(inc.events)) return inc.events;
      }
    } catch {
      // next tier
    }
    try {
      const query = resolve("sessionQuery");
      if (query && typeof query.readSession === "function") {
        const full = await query.readSession(sid);
        if (full && Array.isArray(full.events)) return full.events;
      }
    } catch {
      // unavailable
    }
    return null;
  };

  /** Derived-value cache wrapper: derive(events-tail) keyed by event count. */
  const deriveWithCache = async (sid, window, derive) => {
    const events = await readEvents(sid);
    if (events == null) return null;
    const cached = cacheGet(sid);
    if (cached && cached.count === events.length) return cached.derived;
    const derived = derive(tail(events, window));
    cachePut(sid, { count: events.length, derived });
    return derived;
  };

  return {
    /**
     * Read the live section for one session. Async; never rejects; total log
     * failure resolves {available:false, degraded:["session-log"]} without
     * even probing agents (the session itself is unobservable — US-001 AC3).
     */
    async read(sessionId) {
      if (!sessionId || typeof sessionId !== "string") {
        return { available: false, degraded: ["session-log"], agentStatus: null };
      }
      const parsed = await deriveWithCache(sessionId, MAIN_WINDOW, parse);
      if (parsed == null) {
        return { available: false, degraded: ["session-log"], agentStatus: null };
      }

      // agent liveness (US-002): null = service missing → the stall check
      // falls back to the pure time threshold host-side.
      const degraded = [];
      let agentStatus = null;
      try {
        const agents = resolve("agents");
        if (agents && typeof agents.get === "function") {
          const info = agents.get(sessionId);
          agentStatus = info && typeof info.status === "string" ? info.status : null;
        }
        if (agentStatus == null) degraded.push("agents");
      } catch {
        agentStatus = null;
        degraded.push("agents");
      }

      // child step flows: latest ≤8 calls with a childId, per-child try/catch
      // (failures leave steps/currentTool/preview undefined — UT-015)
      const subagents = parsed.subagentCalls
        .slice(-SUBAGENT_PAYLOAD_LIMIT)
        .map((call) => ({ ...call }));
      const withChild = [];
      for (let i = subagents.length - 1; i >= 0 && withChild.length < CHILD_READ_LIMIT; i -= 1) {
        if (subagents[i].childId) withChild.push(subagents[i]);
      }
      for (const entry of withChild) {
        try {
          const summary = await deriveWithCache(entry.childId, CHILD_WINDOW, summarize);
          if (summary) {
            entry.steps = summary.steps;
            entry.currentTool = summary.currentTool;
            entry.preview = summary.preview;
            entry.stepsPreview = summary.stepsPreview;
          }
        } catch {
          // child unreadable → fields stay undefined
        }
      }

      return {
        available: true,
        degraded,
        agentStatus,
        lastActivityAt: parsed.lastActivityAt ?? null,
        subagents,
        retries: parsed.retries,
        interrupted: parsed.interrupted,
        finalized: parsed.finalized,
      };
    },
  };
}
