/**
 * Guarded MarkdownText resolution (US-005, 08-26-flowglass-borrow).
 *
 * The bundle marks @deepseek-ai/dsh-client-ui-primitives external (host
 * provides it), so this module body NEVER statically imports it — a static
 * import would run a factory-level require at load time and take the whole
 * tab down when a host lacks the package. Resolution happens lazily on first
 * use and caches null on ANY failure (missing peer, version without the
 * export, throwing require): callers degrade to plain-text rendering.
 *
 * esbuild keeps the `require(...)` call below as the enclosing factory's
 * require parameter (external, CJS) — exactly the flowglass 手法.
 */

/** undefined = unresolved; null = resolved-unavailable; else the component. */
let cached;

/**
 * @returns {Function | Object | null} the host's MarkdownText component, or
 * null when unavailable (memo/forwardRef components may be objects — accept
 * both shapes, mirroring flowglass's check).
 */
export function getMarkdownText() {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (typeof require === "function") {
      const mod = require("@deepseek-ai/dsh-client-ui-primitives");
      if (
        mod &&
        (typeof mod.MarkdownText === "function" ||
          (mod.MarkdownText && typeof mod.MarkdownText === "object"))
      ) {
        cached = mod.MarkdownText;
      }
    }
  } catch {
    cached = null; // peer missing / require threw — plain-text degrade
  }
  return cached;
}

/** Test seam: forget the cached resolution. */
export function resetMarkdownTextCache() {
  cached = undefined;
}
