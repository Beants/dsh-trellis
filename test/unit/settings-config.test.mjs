/**
 * Unit tests for lib/settings.js (createEffectiveConfig). Maps to
 * test-plan-unit.md UT-001…UT-006 of task 08-26-settings-hot-reload.
 *
 * The settings SERVICE is faked at the ctx boundary: createEffectiveConfig
 * only needs ctx.inject / ctx.logger and a scope with get/watch — the real
 * dsh-settings service contract (register → SettingsScope) is mirrored here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import Schema from "@deepseek-ai/schemastery";
import {
  SETTINGS_NAMESPACE,
  createEffectiveConfig,
} from "../../lib/settings.js";

const schema = Schema.object({
  statusCard: Schema.boolean().default(true),
  stallMinutes: Schema.number().default(15),
  circuitBreakerThreshold: Schema.number().default(3),
  pythonCommand: Schema.string().default("python3"),
});

/**
 * Fake plugin context. `settingsService` may be:
 *   undefined  → inject(["settings"]) never fires the callback (no provider)
 *   object     → the callback fires immediately (provider mounted)
 *   { throws } → register rejects (bad stored section)
 */
function fakeCtx({ settingsService } = {}) {
  const injectCalls = [];
  const warns = [];
  return {
    injectCalls,
    warns,
    inject(names, cb) {
      injectCalls.push([...names]);
      if (settingsService !== undefined && names.includes("settings")) {
        cb({ settings: settingsService });
      }
    },
    logger: { warn: (...args) => warns.push(args) },
  };
}

/** Fake SettingsScope backed by a mutable value + recorded watchers. */
function fakeScope(initial) {
  const state = { value: initial, watchers: [] };
  return {
    state,
    get() {
      return state.value;
    },
    watch(cb) {
      state.watchers.push(cb);
      return () => {
        const i = state.watchers.indexOf(cb);
        if (i >= 0) state.watchers.splice(i, 1);
      };
    },
    /** test helper: change the resolved value and fan out watchers */
    publish(next) {
      state.value = next;
      for (const cb of [...state.watchers]) cb(next, state.value);
    },
  };
}

test("UT-001 no settings provider: get() returns schema-normalized entry config", () => {
  const ctx = fakeCtx(); // no settingsService
  const cfg = createEffectiveConfig(ctx, { stallMinutes: 22 }, schema);
  assert.deepEqual(ctx.injectCalls, [["settings"]]);
  const v = cfg.get();
  assert.equal(v.statusCard, true); // schema default
  assert.equal(v.stallMinutes, 22); // entry config (base layer)
  assert.equal(v.pythonCommand, "python3"); // schema default
  // watch is a callable no-op disposer without a provider
  let fired = 0;
  const off = cfg.watch(() => { fired += 1; });
  assert.equal(typeof off, "function");
  off();
  assert.equal(fired, 0);
});

test("UT-002 user document layer overrides base (scope.get() wins)", () => {
  const scope = fakeScope({ statusCard: false, stallMinutes: 30 });
  const ctx = fakeCtx({ settingsService: { register: () => scope } });
  const cfg = createEffectiveConfig(ctx, { stallMinutes: 22 }, schema);
  assert.equal(cfg.get().statusCard, false);
  assert.equal(cfg.get().stallMinutes, 30);
});

test("UT-003 scope.get() undefined falls back to base", () => {
  const scope = fakeScope(undefined);
  const ctx = fakeCtx({ settingsService: { register: () => scope } });
  const cfg = createEffectiveConfig(ctx, { stallMinutes: 22 }, schema);
  assert.equal(cfg.get().stallMinutes, 22);
  assert.equal(cfg.get().statusCard, true);
});

test("UT-004 register failure warns and falls back to entry config", () => {
  const ctx = fakeCtx({
    settingsService: {
      register: () => {
        throw new Error("stored section rejected by schema");
      },
    },
  });
  const cfg = createEffectiveConfig(ctx, { stallMinutes: 9 }, schema);
  assert.equal(ctx.warns.length, 1);
  assert.match(String(ctx.warns[0][1]), /stored section rejected/);
  assert.equal(cfg.get().stallMinutes, 9); // base, not defaults
  assert.equal(cfg.get().statusCard, true);
});

test("UT-005 watch fans out through the scope and disposes cleanly", () => {
  const scope = fakeScope({ statusCard: true });
  const ctx = fakeCtx({ settingsService: { register: () => scope } });
  const cfg = createEffectiveConfig(ctx, {}, schema);
  let seen = 0;
  const off = cfg.watch(() => { seen += 1; });
  assert.equal(scope.state.watchers.length, 1);
  scope.publish({ statusCard: false }); // external edit hot-published
  assert.equal(seen, 1);
  off();
  assert.equal(scope.state.watchers.length, 0);
  scope.publish({ statusCard: true });
  assert.equal(seen, 1); // no further invocations after dispose
});

test("UT-006 register receives namespace, schema, and normalized base", () => {
  const registrations = [];
  const scope = fakeScope(undefined);
  const ctx = fakeCtx({
    settingsService: {
      register: (ns, sch, opts) => {
        registrations.push({ ns, sch, opts });
        return scope;
      },
    },
  });
  createEffectiveConfig(ctx, { stallMinutes: 5 }, schema);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].ns, SETTINGS_NAMESPACE);
  assert.equal(SETTINGS_NAMESPACE, "dsh-trellis");
  assert.equal(registrations[0].sch, schema); // same schema object, no copy
  assert.equal(registrations[0].opts.base.statusCard, true); // normalized
  assert.equal(registrations[0].opts.base.stallMinutes, 5); // entry config kept
});

// --- 08-26-flowglass-borrow: liveExecution 配置面 --------------------------------

test("UT-007 plugin Config schema: liveExecution defaults to true", async () => {
  // the REAL plugin schema (not the local test schema above) — the settings
  // namespace is registered with this exact object, so its defaults are the
  // no-provider fallback values every settings read resolves to.
  const { Config } = await import("../../lib/index.js");
  const normalized = Config({});
  assert.equal(normalized.liveExecution, true);
  assert.equal(Config({ liveExecution: false }).liveExecution, false);
});
