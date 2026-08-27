/**
 * Integration tests for POST /trellis-card/set-current-task — the plugin's
 * single gated write (08-27-set-current-task-endpoint). Maps to
 * test-plan-integration.md IT-201…IT-203 + IT-204 (regression = full suite)
 * and test-plan-unit.md UT-205/UT-206/UT-210 (route-level cases).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { apply, Config } from "../../lib/index.js";
import { createStatusRouteHandler } from "../../lib/status-route.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/** Trellis workspace with one in-progress task + an empty sessions dir. */
function makeProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-setcur-"));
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
    JSON.stringify({ id: "08-24-demo", status: "in_progress", base_branch: "main" }),
  );
  writeFileSync(path.join(trellis, "tasks", "08-24-demo", "prd.md"), "# prd");
  return cwd;
}

/** Minimal (req, res) exchange with method + body support (api-suite style). */
function mockExchange(url, { method = "GET", body = "" } = {}) {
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
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  // deliver the body one macrotask later so the handler's stream listeners
  // are always attached first (the real server delivers chunks async too)
  setImmediate(() => {
    if (body) req.emit("data", body);
    req.emit("end");
  });
  return { req, res };
}

async function dispatch(handler, url, opts) {
  const { req, res } = mockExchange(url, opts);
  await handler(req, res);
  return res;
}

const mutationHandler = (getConfig) =>
  createStatusRouteHandler({ mountPath: "/trellis-card", getConfig });

const postUrl = (cwd) => "/trellis-card/set-current-task";

const postBody = (cwd, overrides = {}) =>
  JSON.stringify({ workspacePath: cwd, sessionId: "S1", taskId: "08-24-demo", ...overrides });

// apply()-level fakes (same shape as settings-route.test.mjs) ---------------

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

function fakePluginCtx({ settingsService, webCtx } = {}) {
  return {
    skills: { registerProvider() {} },
    on() {},
    inject(names, cb) {
      if (names.includes("settings") && settingsService) cb({ settings: settingsService });
      if (names.includes("webServer") && webCtx) cb(webCtx);
    },
    commands: { register() {} },
    logger: { warn() {} },
  };
}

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
      cleanups.push(fn);
    },
  };
}

const paths = (webCtx) => [...webCtx.live].map((e) => e.route.path).sort();

// ---------------------------------------------------------------------------
// UT-205 default OFF — the POST route is never registered
// ---------------------------------------------------------------------------

test("UT-205 allowTaskMutation=false (default): apply registers no mutation route", () => {
  const scope = fakeScope({ statusCard: true }); // allowTaskMutation unset → schema default false
  const webCtx = fakeWebCtx();
  apply(fakePluginCtx({ settingsService: { register: () => scope }, webCtx }), {}, Config);
  assert.deepEqual(paths(webCtx), ["/trellis-card"], "only the status route is registered");

  // entry config form: explicit false behaves identically
  const webCtx2 = fakeWebCtx();
  apply(
    fakePluginCtx({ webCtx: webCtx2 }),
    { statusCard: true, allowTaskMutation: false },
    Config,
  );
  assert.deepEqual(paths(webCtx2), ["/trellis-card"]);
});

// ---------------------------------------------------------------------------
// UT-206 cfg.watch hot mount/unmount
// ---------------------------------------------------------------------------

test("UT-206 cfg.watch flips mount/dispose the mutation route live", () => {
  const scope = fakeScope({ statusCard: true });
  const webCtx = fakeWebCtx();
  apply(fakePluginCtx({ settingsService: { register: () => scope }, webCtx }), {}, Config);

  scope.state.value = { statusCard: true, allowTaskMutation: true };
  for (const cb of [...scope.state.watchers]) cb();
  assert.deepEqual(paths(webCtx), ["/trellis-card", "/trellis-card/set-current-task"]);

  scope.state.value = { statusCard: true, allowTaskMutation: false };
  for (const cb of [...scope.state.watchers]) cb();
  assert.deepEqual(paths(webCtx), ["/trellis-card"]);

  // effect cleanup disposes everything
  const cleanup = webCtx.cleanups[0]();
  assert.equal(typeof cleanup, "function");
  cleanup();
  assert.equal(webCtx.live.size, 0);
  assert.equal(scope.state.watchers.length, 0);
});

test("UT-206b allowTaskMutation=true at boot registers both routes; statusCard stays independent", () => {
  const scope = fakeScope({ statusCard: true, allowTaskMutation: true });
  const webCtx = fakeWebCtx();
  apply(fakePluginCtx({ settingsService: { register: () => scope }, webCtx }), {}, Config);
  assert.deepEqual(paths(webCtx), ["/trellis-card", "/trellis-card/set-current-task"]);

  // statusCard off unmounts ONLY the main route
  scope.state.value = { statusCard: false, allowTaskMutation: true };
  for (const cb of [...scope.state.watchers]) cb();
  assert.deepEqual(paths(webCtx), ["/trellis-card/set-current-task"]);
});

// ---------------------------------------------------------------------------
// UT-210 GET payload carries mutation.enabled from per-request config
// ---------------------------------------------------------------------------

test("UT-210 GET /api/status carries mutation.enabled matching per-request config", async () => {
  const cwd = makeProject();
  try {
    const url = `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=S1`;
    const on = await dispatch(mutationHandler(() => ({ allowTaskMutation: true })), url);
    assert.equal(on.statusCode, 200);
    assert.deepEqual(JSON.parse(on.body).mutation, { enabled: true });

    const off = await dispatch(mutationHandler(() => ({ allowTaskMutation: false })), url);
    assert.equal(off.statusCode, 200);
    assert.deepEqual(JSON.parse(off.body).mutation, { enabled: false });

    // unset (legacy cfg object) → false, never undefined-blind
    const unset = await dispatch(mutationHandler(() => ({})), url);
    assert.deepEqual(JSON.parse(unset.body).mutation, { enabled: false });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// IT-201 POST contract matrix (fake req/res driving the handler)
// ---------------------------------------------------------------------------

test("IT-201 POST matrix: 200 / 400 missing args / 400 invalid / 400 no dir / 404 gated / 500 io", async () => {
  const cwd = makeProject();
  const enabled = mutationHandler(() => ({ allowTaskMutation: true }));
  const pointer = path.join(cwd, ".trellis", ".runtime", "sessions", "S1.json");
  try {
    // 200 — full happy path writes the pointer and echoes the id
    const ok = await dispatch(enabled, postUrl(cwd), { method: "POST", body: postBody(cwd) });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(JSON.parse(ok.body), { ok: true, currentTaskId: "08-24-demo" });
    const data = JSON.parse(readFileSync(pointer, "utf-8"));
    assert.equal(data.platform, "dsh");
    assert.equal(data.current_task, ".trellis/tasks/08-24-demo");

    // 400 — any missing arg
    for (const body of ["{}", JSON.stringify({ workspacePath: cwd, sessionId: "S1" }), "{ not json"]) {
      const res = await dispatch(enabled, postUrl(cwd), { method: "POST", body });
      assert.equal(res.statusCode, 400, `missing-args body ${body}`);
      const parsed = JSON.parse(res.body);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.error, "missing args");
    }

    // 400 — invalid taskId charset (path traversal guard), zero writes
    const before = JSON.parse(readFileSync(pointer, "utf-8"));
    for (const taskId of ["a/b", "../x", "foo bar"]) {
      const res = await dispatch(enabled, postUrl(cwd), {
        method: "POST",
        body: postBody(cwd, { taskId }),
      });
      assert.equal(res.statusCode, 400);
      assert.equal(JSON.parse(res.body).ok, false);
    }
    assert.deepEqual(JSON.parse(readFileSync(pointer, "utf-8")), before, "pointer untouched on 400s");

    // 400 — well-formed but nonexistent task dir
    const missing = await dispatch(enabled, postUrl(cwd), {
      method: "POST",
      body: postBody(cwd, { taskId: "nope" }),
    });
    assert.equal(missing.statusCode, 400);
    assert.equal(JSON.parse(missing.body).error, "task not found");

    // 400 — invalid sessionId charset
    const badSid = await dispatch(enabled, postUrl(cwd), {
      method: "POST",
      body: postBody(cwd, { sessionId: "../root" }),
    });
    assert.equal(badSid.statusCode, 400);

    // 404 — flag off (route-absence semantics, not 403): the shared handler
    // re-checks allowTaskMutation per request
    const gated = await dispatch(mutationHandler(() => ({ allowTaskMutation: false })), postUrl(cwd), {
      method: "POST",
      body: postBody(cwd),
    });
    assert.equal(gated.statusCode, 404);
    assert.deepEqual(JSON.parse(gated.body), { error: "not found" });

    // 404 — non-POST method even when enabled
    const getRes = await dispatch(enabled, postUrl(cwd));
    assert.equal(getRes.statusCode, 404);

    // 500 — IO failure (sessions path occupied by a plain file → mkdir fails)
    const cwd2 = makeProject();
    try {
      rmSync(path.join(cwd2, ".trellis", ".runtime", "sessions"), { recursive: true, force: true });
      writeFileSync(path.join(cwd2, ".trellis", ".runtime", "sessions"), "not a dir");
      const res = await dispatch(enabled, postUrl(cwd2), {
        method: "POST",
        body: postBody(cwd2),
      });
      assert.equal(res.statusCode, 500);
      const parsed = JSON.parse(res.body);
      assert.equal(parsed.ok, false);
      assert.ok(typeof parsed.error === "string" && parsed.error.length > 0);
    } finally {
      rmSync(cwd2, { recursive: true, force: true });
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("IT-201b bare sub-path (already-stripped URL form) also matches, same as /api/status", async () => {
  const cwd = makeProject();
  try {
    const res = await dispatch(mutationHandler(() => ({ allowTaskMutation: true })), "/set-current-task", {
      method: "POST",
      body: postBody(cwd),
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true, currentTaskId: "08-24-demo" });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("IT-201c end-to-end switch: POST flips the task the NEXT GET poll resolves (US-002 AC1)", async () => {
  // REAL-WORLD FORM (check-agent regression, 08-27 gate): trellis core has
  // already created this session's pointer keyed by the raw session id. The
  // write must supersede THAT file — a dsh_-prefixed sibling pointer would
  // leave the exact-match chain reading the stale one (verified broken
  // against this repo's live `session-<uuid>.json` before the fix).
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-switch-"));
  const trellis = path.join(cwd, ".trellis");
  try {
    mkdirSync(path.join(trellis, ".runtime", "sessions"), { recursive: true });
    mkdirSync(path.join(trellis, "tasks", "08-24-demo"), { recursive: true });
    mkdirSync(path.join(trellis, "tasks", "08-25-other"), { recursive: true });
    writeFileSync(path.join(trellis, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
    for (const dir of ["08-24-demo", "08-25-other"]) {
      writeFileSync(
        path.join(trellis, "tasks", dir, "task.json"),
        JSON.stringify({ id: dir, status: "in_progress", base_branch: "main" }),
      );
    }
    const SID = "session-49f180d3-9179-4271-a3ad-dc5c23a61ad8";
    writeFileSync(
      path.join(trellis, ".runtime", "sessions", `${SID}.json`),
      JSON.stringify({ platform: "session", last_seen_at: "2026-08-27T08:03:21Z", current_task: ".trellis/tasks/08-25-other", current_run: null }),
    );
    const handler = mutationHandler(() => ({ allowTaskMutation: true }));
    const statusUrl = `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=${encodeURIComponent(SID)}`;

    const before = await dispatch(handler, statusUrl);
    assert.equal(JSON.parse(before.body).task.dirName, "08-25-other", "pre-click state");

    const post = await dispatch(handler, "/trellis-card/set-current-task", {
      method: "POST",
      body: JSON.stringify({ workspacePath: cwd, sessionId: SID, taskId: "08-24-demo" }),
    });
    assert.equal(post.statusCode, 200);

    const after = await dispatch(handler, statusUrl);
    const payload = JSON.parse(after.body);
    assert.equal(payload.task.dirName, "08-24-demo", "next poll resolves the NEW task");
    assert.equal(payload.task.source, "session", "via the exact session pointer (priority ①)");
    // exactly one pointer file — superseded, not duplicated
    assert.deepEqual(readdirSync(path.join(trellis, ".runtime", "sessions")), [`${SID}.json`]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// IT-202 write-site counting — zero-write default + single gated write point
// ---------------------------------------------------------------------------

test("IT-202 lib/ write sites: 2 pre-existing scaffold writes + exactly 1 new cluster in task-mutation.js", () => {
  const libDir = path.join(root, "lib");
  const counts = {};
  for (const name of readdirSync(libDir)) {
    if (!name.endsWith(".js")) continue;
    // lib/client.js is the machine-generated browser bundle — its clipboard
    // writeText calls are not host-side .trellis/ writes.
    if (name === "client.js") continue;
    const lines = readFileSync(path.join(libDir, name), "utf-8").split("\n");
    // call sites only — the `writeFileSync,` import-list line is not a write
    const hits = lines.filter((l) => /writeFileSync\s*\(|writeText\s*\(/.test(l));
    if (hits.length > 0) counts[name] = hits.length;
  }
  assert.deepEqual(counts, { "index.js": 2, "task-mutation.js": 1 });
  // the one new cluster really targets the .trellis sessions pointer
  const mutation = readFileSync(path.join(libDir, "task-mutation.js"), "utf-8");
  const writeLine = mutation
    .split("\n")
    .find((l) => /writeFileSync\s*\(/.test(l));
  assert.ok(writeLine.includes("tmpPath"), "the single writeFileSync writes the tmp pointer file");
});

// ---------------------------------------------------------------------------
// IT-203 client bundle: button logic + error feedback, gated on mutation.enabled
// ---------------------------------------------------------------------------

test("IT-203 bundle ships the gated button (no blind 404s)", () => {
  const raw = readFileSync(path.join(root, "lib", "client.js"), "utf-8");
  // esbuild escapes non-ASCII to \uXXXX — decode so human-readable strings match
  const bundle = raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const panelSrc = readFileSync(path.join(root, "src-client", "panel.jsx"), "utf-8");

  // button + POST endpoint + inline error feedback present in the artifact
  assert.ok(bundle.includes("设为当前任务"), "button label in bundle");
  assert.ok(bundle.includes("/trellis-card/set-current-task"), "POST endpoint path in bundle");
  assert.ok(bundle.includes("设置失败"), "inline failure feedback in bundle");
  assert.ok(bundle.includes("已设为当前任务"), "inline success feedback in bundle");

  // gating: the button renders ONLY when the host payload says enabled —
  // both in source (readable form) and in the artifact (compiled form)
  assert.ok(panelSrc.includes("mutation?.enabled"), "source gates the button on mutation.enabled");
  assert.ok(bundle.includes("mutation") && bundle.includes("enabled"), "gate survives compilation");
  assert.ok(bundle.includes("currentTaskId"), "POST helper consumes the ok/currentTaskId payload");
});

// ---------------------------------------------------------------------------
// IT-204 (spot) — existing GET semantics unchanged
// ---------------------------------------------------------------------------

test("IT-204 regression spot: GET /api/status keeps existing field semantics (mutation purely additive)", async () => {
  const cwd = makeProject();
  try {
    const url = `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=S1`;
    const res = await dispatch(mutationHandler(() => ({})), url);
    assert.equal(res.statusCode, 200);
    const payload = JSON.parse(res.body);
    assert.equal(payload.trellis, true);
    assert.equal(payload.task.id, "08-24-demo");
    assert.ok(Array.isArray(payload.tasks) && payload.tasks.length > 0);
    assert.ok(Array.isArray(payload.attention));
    assert.deepEqual(payload.usage, { specReads: [], skillLoads: [] }); // emptyUsage shape preserved
    assert.ok(!(payload.task.dirName === undefined), "dirName still present");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
