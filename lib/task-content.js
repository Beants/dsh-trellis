/**
 * dsh-trellis task-content — read-only content projections for the status
 * card (08-27-task-card-content): prd.md acceptance-checklist parsing, Goal
 * excerpt extraction, developer journal snippets, and the reverse
 * task↔session lookup.
 *
 * EVERYTHING HERE IS READ-ONLY. No function in this module mutates the
 * filesystem — the zero-write invariant is grep-checked by IT-103 (no
 * filesystem mutation APIs anywhere in this file).
 *
 * All reads follow the existing status-source.js patterns: synchronous
 * readFileSync/readdirSync guarded by existsSync or try/catch, so one
 * corrupt file never breaks the whole card (unknown ≠ fabricated).
 */
// Parsing helpers borrowed from QianziTech/dsh-trellis-dashboard (MIT) — parseAc/snippet pattern

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// prd.md acceptance checklist + Goal excerpt (US-001)
// ---------------------------------------------------------------------------

/** Checkbox item line: `- [ ]` / `- [x]` / `- [X]` (bullet may be - or *). */
const AC_LINE = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/;

/** Fence delimiter line (``` or ~~~, possibly indented). */
const FENCE_LINE = /^\s*(```|~~~)/;

/** `## Goal` heading (level-2, exact word, case-sensitive per PRD wording). */
const GOAL_HEADING = /^##\s+Goal\s*$/;

/** Any atx heading of level 1 or 2 (section boundary for Goal extraction). */
const H1_H2 = /^#{1,2}\s/;

/**
 * Parse a prd.md's acceptance checklist into [{done, text}].
 *
 * - CRLF tolerant: a trailing \r is stripped before matching.
 * - Three checkbox states recognized: `- [ ]` (done:false), `- [x]` and
 *   `- [X]` (done:true).
 * - Lines inside fenced code blocks (``` / ~~~) are SKIPPED — a literal
 *   checkbox inside an example block is not an acceptance item.
 * - Missing/empty input yields [] (unknown stays empty, never fabricated).
 *
 * @param {string} md raw prd.md content
 * @returns {{done: boolean, text: string}[]}
 */
export function parseAc(md) {
  if (typeof md !== "string") return [];
  const items = [];
  let inFence = false;
  for (const rawLine of md.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = AC_LINE.exec(line);
    if (m) {
      items.push({ done: m[1].toLowerCase() === "x", text: m[2].trim() });
    }
  }
  return items;
}

/**
 * Extract a short task description from prd.md content.
 *
 * Priority: ① the `## Goal` section's non-empty lines joined with "\n",
 * capped at 400 chars; ② the first heading line's text (any `#` level),
 * capped at 200; ③ the first non-empty line, capped at 400. No content at
 * all → "" (never throws).
 *
 * @param {string} md raw prd.md content
 * @returns {string}
 */
export function extractGoal(md) {
  if (typeof md !== "string") return "";
  const lines = md.split("\n").map((l) => l.replace(/\r$/, ""));

  // ① ## Goal section
  const goalIdx = lines.findIndex((l) => GOAL_HEADING.test(l));
  if (goalIdx >= 0) {
    const collected = [];
    for (let i = goalIdx + 1; i < lines.length; i += 1) {
      if (H1_H2.test(lines[i])) break; // next level-1/2 heading ends the section
      const trimmed = lines[i].trim();
      if (trimmed) collected.push(trimmed);
    }
    if (collected.length > 0) return collected.join("\n").slice(0, 400);
  }

  // ② first heading line (any level) — text without the # markers
  const heading = lines.find((l) => /^\s*#{1,6}\s+\S/.test(l));
  if (heading) {
    const text = heading.replace(/^\s*#+\s+/, "").trim();
    if (text) return text.slice(0, 200);
  }

  // ③ first non-empty line
  const first = lines.find((l) => l.trim());
  return first ? first.trim().slice(0, 400) : "";
}

// ---------------------------------------------------------------------------
// Developer workspace journals (US-002)
// ---------------------------------------------------------------------------

/** journal-N.md basename → N (null when the shape doesn't match). */
function journalNumber(name) {
  const m = /^journal-(\d+)\.md$/.exec(name);
  return m ? Number(m[1]) : null;
}

/**
 * Read the developer's workspace session snippets.
 *
 * `developer` is sanitized with path.basename() BEFORE joining (PRD NFR
 * Security: the name comes from the .developer file, but a crafted value
 * like `../../etc` collapses to `etc` and the resolved path stays inside
 * `.trellis/workspace/`).
 *
 * Shape: `{index, journals[]}|null` —
 * - null when the developer directory is absent (or the name is unusable);
 * - `index` = first 1200 chars of index.md, null when that file is missing;
 * - `journals` = the 3 highest `journal-N.md` by N desc, each
 *   `{file, lineCount, excerpt}` with excerpt capped at 1500 chars. An
 *   EMPTY journal file yields excerpt "" and lineCount 0 (fields present,
 *   never missing — US-002 AC3).
 *
 * @param {string} trellisRoot absolute path to `<cwd>/.trellis`
 * @param {string} developer developer name (raw; basename-sanitized here)
 * @returns {{index: string|null, journals: {file: string, lineCount: number, excerpt: string}[]}|null}
 */
export function readWorkspaceSessions(trellisRoot, developer) {
  if (!trellisRoot || typeof developer !== "string" || !developer.trim()) return null;
  // basename() collapses any traversal payload onto a single path segment
  const safeName = path.basename(developer.trim());
  if (!safeName || safeName === "." || safeName === "..") return null;
  const devDir = path.join(trellisRoot, "workspace", safeName);
  if (!isDirectory(devDir)) return null;

  let index = null;
  try {
    index = readFileSync(path.join(devDir, "index.md"), "utf-8").slice(0, 1200);
  } catch {
    index = null; // absent/unreadable index.md — field stays null, not fabricated
  }

  let names = [];
  try {
    names = readdirSync(devDir);
  } catch {
    names = [];
  }
  const journals = names
    .map((name) => ({ name, n: journalNumber(name) }))
    .filter((e) => e.n != null)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map(({ name }) => {
      let content = "";
      try {
        content = readFileSync(path.join(devDir, name), "utf-8");
      } catch {
        content = ""; // unreadable journal degrades to empty fields
      }
      // lineCount: newline-part count with ONE trailing empty part dropped
      // (a POSIX-terminated "a\nb\n" file has 2 lines, not 3). An empty
      // file is 0 lines (US-002 AC3).
      const parts = content.split("\n");
      if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
      return {
        file: name,
        lineCount: content === "" ? 0 : parts.length,
        excerpt: content.slice(0, 1500),
      };
    });

  return { index, journals };
}

/** existsSync + is-directory in one guarded check (a stray FILE named like a
 * developer must not be treated as the workspace dir). */
function isDirectory(dir) {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Read the developer name from `.trellis/.developer` (`name=Xu` line).
 * Returns the trimmed value or null when the file/value is absent.
 *
 * @param {string} trellisRoot absolute path to `<cwd>/.trellis`
 * @returns {string|null}
 */
export function readDeveloperName(trellisRoot) {
  try {
    const raw = readFileSync(path.join(trellisRoot, ".developer"), "utf-8");
    const m = /^name=(.+)$/m.exec(raw);
    const name = m ? m[1].trim() : "";
    return name || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Reverse task↔session lookup (US-003) — read-only annotation, NOT part of
// the currentTask resolution chain (that stays resolveActiveTask's job).
// ---------------------------------------------------------------------------

/**
 * Scan session pointer files and index which sessions point at which KNOWN
 * task directories.
 *
 * - All well-formed `*.json` pointer files are considered (08-27
 *  set-current-task check alignment: the plugin's write path keys pointers
 *  by the RAW session id — the same namespace trellis core uses — so
 *  stem-keyed files must count toward the badge; legacy `dsh_*` files
 *  written by dsh-trellis-dashboard still count, id prefix-normalized).
 *  `current_task` references the task DIRECTORY name — the tail segment.
 * - The tail must match a known task dir name; stale pointers (archived or
 *  deleted tasks) are silently ignored — no orphan entries.
 * - Corrupt JSON files are skipped; the rest still process.
 * - Session ids are deduped per task via a Set. The returned id is the
 *  pointer filename stem (`dsh_<sid>.json` → `<sid>` legacy-normalized;
 *  any other stem → verbatim).
 *
 * @param {string} sessionsDir absolute path to `.trellis/.runtime/sessions`
 * @param {Iterable<string>} knownTaskIds known task DIRECTORY names
 * @returns {Map<string, string[]>} dirName → deduped session ids
 */
export function reverseSessionLookup(sessionsDir, knownTaskIds) {
  const known = new Set(
    knownTaskIds == null ? [] : Array.from(knownTaskIds).filter((s) => typeof s === "string" && s),
  );
  const acc = new Map(); // dirName -> Set<sessionId>
  let files = [];
  try {
    files = readdirSync(sessionsDir);
  } catch {
    return new Map(); // no sessions dir — empty map, never throws
  }
  for (const name of files) {
    // any json pointer file counts; in-flight atomic-write tmp files (".tmp-*") don't
    if (!/\.json$/.test(name) || name.startsWith(".tmp-")) continue;
    let ref = "";
    try {
      const data = JSON.parse(readFileSync(path.join(sessionsDir, name), "utf-8"));
      if (typeof data?.current_task === "string") ref = data.current_task;
    } catch {
      continue; // corrupt JSON: skip this file, keep processing the rest
    }
    if (!ref) continue;
    // pitfalls §4: the pointer references the task DIRECTORY name — the
    // tail segment, never the task.json `id`.
    const tail = ref.split(/[\\/]/).pop();
    if (!known.has(tail)) continue; // stale pointer — ignored
    const sessionId = name.slice(0, -5).replace(/^dsh_/, "");
    if (!acc.has(tail)) acc.set(tail, new Set());
    acc.get(tail).add(sessionId);
  }
  const out = new Map();
  for (const [task, ids] of acc) out.set(task, Array.from(ids));
  return out;
}
