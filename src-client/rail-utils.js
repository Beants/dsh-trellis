/**
 * Detail-rail pure helpers (US-004, 08-26-flowglass-borrow).
 *
 * React-free on purpose: detail-rail.jsx re-exports these, but the unit
 * tests (test/unit/rail-helpers.test.mjs) import THIS file directly — react
 * is a peer dependency provided by the host shell, not installed locally,
 * so a react-importing module cannot load under `node --test`.
 */

/** localStorage key for the persisted rail width. */
export const RAIL_WIDTH_KEY = "dsh-trellis.railWidth";
export const RAIL_WIDTH_DEFAULT = 420;
export const RAIL_WIDTH_MIN = 280;
export const RAIL_WIDTH_MAX = 720;

/** Clamp a pixel width into [280, 720]; non-finite input → default 420. */
export function clampWidth(width) {
  const n = Number(width);
  if (!Number.isFinite(n)) return RAIL_WIDTH_DEFAULT;
  return Math.min(RAIL_WIDTH_MAX, Math.max(RAIL_WIDTH_MIN, Math.round(n)));
}

/**
 * Copy with double degradation (US-004 AC4/AC5):
 *   1. navigator.clipboard.writeText → "clipboard"
 *   2. readonly textarea select + inline hint → "selected" (user presses ⌘C)
 *   3. neither available → "failed" (never throws)
 * @returns {Promise<"clipboard"|"selected"|"failed">}
 */
export async function copyText(text) {
  const value = String(text ?? "");
  try {
    const clip = globalThis.navigator?.clipboard;
    if (clip && typeof clip.writeText === "function") {
      await clip.writeText(value);
      return "clipboard";
    }
  } catch {
    // fall through to the selection degrade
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
      // keep the node (and its selection) alive for the copy keystroke;
      // unref keeps node --test from waiting on the timer
      const timer = setTimeout(() => {
        try {
          ta.remove();
        } catch {
          // already detached
        }
      }, 4000);
      if (timer && typeof timer.unref === "function") timer.unref();
      return "selected";
    }
  } catch {
    // fall through
  }
  return "failed";
}

/** Persisted width (localStorage read failure → default 420). */
export function readStoredWidth() {
  try {
    const raw = globalThis.localStorage?.getItem(RAIL_WIDTH_KEY);
    if (raw == null) return RAIL_WIDTH_DEFAULT;
    return clampWidth(Number(raw));
  } catch {
    return RAIL_WIDTH_DEFAULT;
  }
}

/** Persist the width; write failures are silent (US-004 boundary table). */
export function writeStoredWidth(width) {
  try {
    globalThis.localStorage?.setItem(RAIL_WIDTH_KEY, String(clampWidth(width)));
  } catch {
    // private mode / storage disabled — silent by contract
  }
}
