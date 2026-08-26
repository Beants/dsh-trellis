/**
 * Design tokens — the single source of visual truth for the trellis card UI
 * (PRD R9 / AC14). Every color/radius/spacing/font-size used by panel.jsx
 * and pill.jsx flows through here; those two files are forbidden from raw
 * color literals, so a theme change is a one-file change.
 *
 * Theme is detected once at module load (the DSH shell sets its palette
 * before plugins materialize) and frozen into the `tc` singleton. All
 * browser APIs are defensively wrapped: any failure degrades to the light
 * palette rather than crashing a seat.
 */

export const RADIUS = { sm: 6, md: 10, lg: 14, pill: 999 };
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const FONT = { micro: 10.5, body: 12.5, title: 15 };

/**
 * Detect the shell's light/dark theme from the body (then documentElement)
 * background color via relative luminance. Any throw / absence → "light".
 */
export function detectTheme() {
  try {
    if (typeof document === "undefined") return "light";
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s]+([\d.]+))?\)/.exec(String(bg ?? ""));
      if (!m) continue;
      // fully transparent = this element contributes no background — keep
      // looking (body transparent → fall through to documentElement)
      if (m[4] != null && Number(m[4]) <= 0) continue;
      const luminance =
        (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      return luminance < 0.5 ? "dark" : "light";
    }
  } catch {
    // fall through
  }
  return "light";
}

const THEME = detectTheme();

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
      accentSoft: "#7aa2ff26",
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
    accentSoft: "#2563eb1a",
  };
}

/** Token singleton (theme chosen once at module load). */
export const tc = buildTokens(THEME);

const STATUS_HUES = {
  ok: { dark: "#34d399", light: "#059669" },
  warn: { dark: "#fbbf24", light: "#b45309" },
  critical: { dark: "#f87171", light: "#dc2626" },
  info: { dark: "#60a5fa", light: "#2563eb" },
};

/**
 * Status tint: {fg, bg, border} derived from one hue + hex8 alphas so the
 * three fields always agree. Unknown/neutral kinds derive from the neutral
 * tokens instead (surface2 bg, hairline border, text2 fg).
 */
export function statusTint(kind) {
  const entry = STATUS_HUES[kind];
  if (!entry) return { fg: tc.text2, bg: tc.surface2, border: tc.hairline };
  const hue = THEME === "dark" ? entry.dark : entry.light;
  return { fg: hue, bg: `${hue}1a`, border: `${hue}38` };
}

/**
 * Idempotent <style> injection for the enhancement layer ONLY (hover /
 * focus / animation / scrollbar). The core look lives in inline styles, so
 * a CSP that blocks style injection degrades gracefully to a still-designed
 * card. Rules are exclusively `.tc-`-prefixed — no bare element/global
 * selectors that could leak into the host shell.
 *
 * Hover/focus rules carry `!important` because the components legitimately
 * paint their resting look inline (transparent ghost button, tinted chip),
 * and inline styles would otherwise win the cascade and kill the hover
 * feedback entirely. Hover underlines use box-shadow instead of
 * border-color for the same reason — the inline `border: none` on the
 * title select would swallow a border-color change.
 */
export function ensureStyles() {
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
      "@keyframes tc-spin{to{transform:rotate(360deg);}}",
    ].join("\n");
    document.head.appendChild(style);
  } catch {
    // CSP may block style injection — inline styles carry the core look
  }
}
