/**
 * User-settings integration for dsh-trellis.
 *
 * The plugin's config becomes a settings namespace (`dsh-trellis`) served by
 * the harness `ctx.settings` service when a settings provider is mounted
 * (e.g. @deepseek-ai/dsh-settings-file watching ~/.dsh/settings.yaml).
 * Resolution layers: schema defaults <- composition entry config (base) <-
 * the user document section, so a user override hot-applies (the file
 * provider re-publishes external edits) while an absent provider leaves the
 * entry config fully in charge.
 *
 * No import of @deepseek-ai/dsh-settings is needed: `register` takes a plain
 * namespace string and the schema object, and the service arrives through
 * dependency injection (same reason the plugin host-side only depends on
 * cordis + schemastery).
 *
 * Reference: dsh-settings README (service API), dsh-settings-file README
 * (watch=true default, hot-publish, last-good-on-bad-edit); the sibling
 * project's lib/settings.js pattern (reactive ctx.inject, warn-and-fallback).
 */

/**
 * Settings namespace — must be lowercase kebab-case (the service validates);
 * kept identical to the plugin/loader name so the Settings UI tab, the
 * namespace row, and the plugin identity all read the same word.
 */
export const SETTINGS_NAMESPACE = "dsh-trellis";

/**
 * Build the effective-config accessor for the plugin.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {object | undefined} config the plugin's entry config (may be
 *   undefined when the composition declares no config block).
 * @param {ReturnType<typeof import('@deepseek-ai/schemastery')>} schema the
 *   plugin's Schemastery config schema; also handed to the settings service
 *   so the user document section is validated against the same shape.
 * @returns {{
 *   get: () => Record<string, unknown>,
 *   watch: (cb: () => void) => () => void,
 * }} live getter + change subscription. `get()` never returns undefined
 *   (schema normalization fills defaults); `watch(cb)` returns a disposer and
 *   is a no-op when no settings provider is mounted (entry config is then
 *   immutable for the process lifetime, so there is nothing to observe).
 */
export function createEffectiveConfig(ctx, config, schema) {
  // Normalize once: an undefined config (no config block in the composition)
  // still resolves every field to its schema default, so the base layer and
  // the no-provider fallback are never undefined.
  const base = schema(config ?? {});
  /** @type {{ get?: () => unknown, watch?: (cb: () => void) => () => void } | null} */
  let scope = null;

  // Reactive inject, NOT a one-shot ctx.get probe: plugin activation order is
  // service-availability driven, so the settings service may mount after this
  // plugin applies. The callback runs when (and only when) settings becomes
  // available; a composition without a provider simply never runs it.
  ctx.inject(["settings"], (settingsCtx) => {
    try {
      scope = settingsCtx.settings.register(SETTINGS_NAMESPACE, schema, { base });
    } catch (error) {
      // A stored user section the schema rejects fails registration itself
      // (dsh-settings contract): warn and keep resolving entry config — a
      // bad user edit must not take the plugin down.
      ctx.logger?.warn?.(
        "dsh-trellis: settings namespace unavailable (%s); using entry config",
        error instanceof Error ? error.message : String(error),
      );
    }
  });

  return {
    get() {
      const resolved = scope ? scope.get() : undefined;
      return resolved === undefined || resolved === null ? base : resolved;
    },
    watch(cb) {
      if (!scope || typeof scope.watch !== "function") return () => {};
      return scope.watch(() => cb());
    },
  };
}
