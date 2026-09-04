/**
 * Integration tests: settings → effective config → status route live config,
 * statusCard route mount/unmount via watch, and the client-bundle contract.
 * Maps to test-plan-integration.md IT-001…IT-003 (+ UT-007/008 route forms)
 * of task 08-26-settings-hot-reload.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { apply, Config } from "../../lib/index.js";
import { createStatusRouteHandler } from "../../lib/status-route.js";
import { createEffectiveConfig } from "../../lib/settings.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/** Minimal Trellis project with rollbacks.count=1 (breaker at threshold<=1). */
function makeProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-set-"));
  const trellis = path.join(cwd, ".trellis");
  mkdirSync(path.join(trellis, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(trellis, "tasks", "08-24-demo"), { recursive: true });
  writeFileSync(path.join(trellis, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  writeFileSync(
    path.join(trellis, ".runtime", "sessions", "S1.json"),
    JSON.stringify({ current_task: "08-24-demo" }),
  );
  writeFileSync(
    path.join(trellis, "tasks", "08-24-demo", "task.json"),
    JSON.stringify({
      id: "08-24-demo",
      status: "in_progress",
      base_branch: "main",
      meta: { prd_confirmed: true, rollbacks: { phase: "implement", count: 1 } },
    }),
  );
  writeFileSync(path.join(trellis, "tasks", "08-24-demo", "prd.md"), "x");
  return cwd;
}

/** Minimal (req, res) exchange + dispatch helper (same shape as the api suite). */
function mockExchange(url) {
  const res = {
    statusCode: 0,
    headers: null,
    body: "",
    writeHead(code, headers) {
      this.statusCode = code;
      this.headers = headers;
    },
    end(chunk) {
      if (chunk !== undefined) this.body += chunk;
    },
  };
  return { req: { url }, res };
}

async function dispatch(handler, url) {
  const { req, res } = mockExchange(url);
  await handler(req, res);
  return res;
}

const statusUrl = (cwd) =>
  `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=S1`;

/** Whether the attention inbox carries the circuit-breaker item. */
const hasBreaker = (payload) =>
  (payload.attention ?? []).some((a) => a.kind === "circuit-breaker");

/** Mutable fake SettingsScope whose value changes drive the assertions. */
function fakeScope(initial) {
  const state = { value: initial, watchers: [] };
  return {
    state,
    get: () => state.value,
    watch(cb) {
      state.watchers.push(cb);
      return () => {
        const i = state.watchers.indexOf(cb);
        if (i >= 0) state.watchers.splice(i, 1);
      };
    },
  };
}

/** Fake plugin ctx for driving apply() without a real Cordis runtime. */
function fakePluginCtx({ settingsService, webCtx } = {}) {
  const injects = [];
  return {
    injects,
    skills: { registerProvider() {} },
    on() {},
    inject(names, cb) {
      injects.push([...names]);
      if (names.includes("settings") && settingsService) cb({ settings: settingsService });
      if (names.includes("webServer") && webCtx) cb(webCtx);
    },
    commands: { register() {} },
    logger: { warn() {} },
  };
}

/** Fake webServer context: register/dispose bookkeeping + effect cleanup. */
function fakeWebCtx() {
  const live = new Set();
  const cleanups = [];
  return {
    live,
    cleanups,
    webServer: {
      register(route, label) {
        live.add({ route, label });
        return () => {
          for (const entry of [...live]) if (entry.route === route) live.delete(entry);
        };
      },
    },
    effect(fn) {
      cleanups.push(fn); // cordis semantics: fn returns the cleanup callback
    },
  };
}

// ---------------------------------------------------------------------------
// IT-001 settings → effective config → route (full chain, live values)
// ---------------------------------------------------------------------------

test("IT-001 route reads live config: scope change flips the breaker between requests", async () => {
  const cwd = makeProject();
  try {
    const scope = fakeScope({ circuitBreakerThreshold: 3, stallMinutes: 15 });
    const ctx = fakePluginCtx({ settingsService: { register: () => scope } });
    const cfg = createEffectiveConfig(ctx, {}, Config);
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: cfg.get,
    });

    const res1 = await dispatch(handler, statusUrl(cwd));
    assert.equal(res1.statusCode, 200);
    const payload1 = JSON.parse(res1.body);
    // rollbacks.count=1 < threshold 3 → no breaker
    assert.equal(hasBreaker(payload1), false);

    // user edits ~/.dsh/settings.yaml → provider hot-publishes → scope value moves
    scope.state.value = { circuitBreakerThreshold: 1, stallMinutes: 15 };

    const res2 = await dispatch(handler, statusUrl(cwd));
    const payload2 = JSON.parse(res2.body);
    assert.equal(res2.statusCode, 200);
    // 1 >= 1 → breaker fires on the SAME handler, no re-registration
    assert.equal(hasBreaker(payload2), true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// UT-007/UT-008 route config forms
// ---------------------------------------------------------------------------

test("UT-007 getConfig form and UT-008 legacy value form are equivalent", async () => {
  const cwd = makeProject();
  try {
    const legacy = createStatusRouteHandler({
      mountPath: "/trellis-card",
      circuitBreakerThreshold: 1,
    });
    const live = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: () => ({ circuitBreakerThreshold: 1 }),
    });
    for (const handler of [legacy, live]) {
      const res = await dispatch(handler, statusUrl(cwd));
      const payload = JSON.parse(res.body);
      assert.equal(hasBreaker(payload), true, "threshold 1 fires the breaker");
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("UT-008b unspecified thresholds keep schema defaults (no breaker at count=1)", async () => {
  const cwd = makeProject();
  try {
    const handler = createStatusRouteHandler({ mountPath: "/trellis-card" });
    const res = await dispatch(handler, statusUrl(cwd));
    const payload = JSON.parse(res.body);
    assert.equal(hasBreaker(payload), false); // default threshold 3 > count 1
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// IT-002 statusCard toggling mounts/unmounts the route live (apply-level)
// ---------------------------------------------------------------------------

test("IT-002 statusCard watch: route mounts once, flips off/on with settings", () => {
  const scope = fakeScope({ statusCard: true });
  const webCtx = fakeWebCtx();
  const ctx = fakePluginCtx({ settingsService: { register: () => scope }, webCtx });
  apply(ctx, {}, Config);

  // webServer inject fired during apply → initial sync registered the route
  assert.equal(webCtx.live.size, 1);
  const route = [...webCtx.live][0];
  assert.equal(route.route.path, "/trellis-card");
  assert.equal(route.route.kind, "prefix");

  // user flips statusCard off → watcher fires → sync disposes the route
  scope.state.value = { statusCard: false };
  for (const cb of [...scope.state.watchers]) cb();
  assert.equal(webCtx.live.size, 0);

  // …and back on → re-registered (fresh handler instance is fine)
  scope.state.value = { statusCard: true };
  for (const cb of [...scope.state.watchers]) cb();
  assert.equal(webCtx.live.size, 1);

  // effect cleanup disposes both the watch and the live route
  assert.equal(webCtx.cleanups.length, 1);
  const cleanup = webCtx.cleanups[0]();
  assert.equal(typeof cleanup, "function");
  cleanup();
  assert.equal(webCtx.live.size, 0);
  assert.equal(scope.state.watchers.length, 0);
});

test("IT-002b statusCard=false at boot never registers the route", () => {
  const scope = fakeScope({ statusCard: false });
  const webCtx = fakeWebCtx();
  const ctx = fakePluginCtx({ settingsService: { register: () => scope }, webCtx });
  apply(ctx, {}, Config);
  assert.equal(webCtx.live.size, 0);
  // flipping on later mounts it
  scope.state.value = { statusCard: true };
  for (const cb of [...scope.state.watchers]) cb();
  assert.equal(webCtx.live.size, 1);
});

test("IT-002c no settings provider: route registers once and watch is inert", () => {
  const webCtx = fakeWebCtx();
  const ctx = fakePluginCtx({ webCtx }); // entry config default statusCard=true
  apply(ctx, {}, Config);
  assert.equal(webCtx.live.size, 1);
});

// ---------------------------------------------------------------------------
// IT-003 client-bundle contract (spec: client-bundle-contract.md)
// ---------------------------------------------------------------------------

test("IT-003 bundle contract: wrapper shape, inject declarations, settings tab present", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const bundle = readFileSync(path.join(root, "lib", "client.js"), "utf8");

  // package.json three declarations (spec §3; inject ids updated for dsh
  // 0.1.2-rc.1 — dsh-client-runtime retired, slots -> ui-renderer).
  // Retired-id drift guard lives in UT-014b (single owner).
  assert.equal(pkg.exports["./client"], "./lib/client.js");
  assert.equal(pkg.dsh.client.platform, "web");
  assert.deepEqual(pkg.dsh.client.inject.sort(), [
    "@deepseek-ai/dsh-client-ui-renderer",
    "@deepseek-ai/dsh-client-ui-settings",
  ]);

  // lazy-CJS factory wrapper (spec §3): header lines + footer return
  const lines = bundle.split("\n");
  assert.equal(lines[0], "window.__ModuleLoader__.load({");
  assert.match(lines[1], /id: "dsh-trellis",/);
  assert.match(lines[2], /factory: \(require\) => \{/);
  assert.ok(bundle.includes("return module.exports;"), "footer returns module.exports");

  // the settings section actually shipped: service binding + slot registration
  // (moved 2026-08-26 from settings.plugins.tab → settings.section: top-level
  // left-nav entry, same slot as general/plugins/agent-presets)
  assert.ok(bundle.includes("settingsScope"), "settingsScope service consumed");
  assert.ok(bundle.includes("settings.section"), "settings section slot registered");
  assert.ok(!bundle.includes("settings.plugins.tab"), "old plugins-tab slot fully removed");
  assert.ok(bundle.includes("dsh-trellis"), "namespace/section id present");
});
