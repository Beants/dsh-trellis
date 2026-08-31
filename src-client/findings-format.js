/**
 * Findings / sqlReviews read-side pure formatters (08-31 task
 * findings-sqlreviews-readside, US-001/002 R4).
 *
 * React-free on purpose: panel.jsx re-exports these, but the unit tests
 * (test/unit/panel-findings-format.test.mjs) import THIS file directly —
 * react is a peer dependency provided by the host shell, not installed
 * locally, so a react-importing module cannot load under `node --test`
 * (same pattern as rail-utils.js).
 */

/**
 * Fix-rate badge text. D3 hard rule: `null` (P0+P1 denominator ≤ 0 on the
 * producer side, findings_log.summarize) means UNKNOWN — rendered as
 * "unknown", NEVER as "0%". A genuine 0 stays "0%".
 *
 * @param {number|null|undefined} p0p1FixRate round(x, 4) fraction or null
 * @returns {string} "50%" / "100%" / "0%" / "unknown"
 */
export function formatFixRate(p0p1FixRate) {
  if (p0p1FixRate == null) return "unknown";
  const n = Number(p0p1FixRate);
  if (!Number.isFinite(n)) return "unknown";
  return `${Math.round(n * 100)}%`;
}

/**
 * Current-task card summary line `🔎 N findings（P0/P1 未闭环 X）`
 * (same style family as TestSummaryLine's 🧪 line). Returns null when the
 * findings projection is absent — the caller hides the whole row (no empty
 * shells).
 *
 * @param {{total?:number, openP0P1?:number}|null} findings
 * @returns {string|null}
 */
export function findingsSummaryLine(findings) {
  if (!findings || typeof findings !== "object") return null;
  const total = findings.total;
  if (total == null) return null;
  const open = Number(findings.openP0P1);
  const openPart = Number.isFinite(open) ? `（P0/P1 未闭环 ${open}）` : "";
  return `🔎 ${total} findings${openPart}`;
}
