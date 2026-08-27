/**
 * Integration tests: usage section through the real /trellis-card route
 * handler + read-only invariants — maps to test-plan-integration.md
 * IT-001…IT-004 of task 08-27-usage-telemetry (IT-005 = full suite green).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStatusRouteHandler } from "../../lib/status-route.js";
import { createUsageTracker } from "../../lib/usage-telemetry.js";
import { createEffectiveConfig } from "../../lib/settings.js";
import { Config } from "../../lib/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ---------------------------------------------------------------------------
// fixtures (same shape as the settings-route suite)
// ---------------------------------------------------------------------------

function makeProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), "tsc-usage-"));
  const trellis = path.join(cwd, ".trellis");
  mkdirSync(path.join(trellis, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(trellis, "tasks", "08-24-demo"), { recursive: true });
  writeFileSync(path.join(trellis, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  writeFileSync(
    path.join(trellis, ".runtime", "sessions", "A.json"),
    JSON.stringify({ current_task: "08-24-demo" }),
  );
  writeFileSync(
    path.join(trellis, "tasks", "08-24-demo", "task.json"),
    JSON.stringify({ id: "08-24-demo", status: "in_progress", base_branch: "main" }),
  );
  writeFileSync(path.join(trellis, "tasks", "08-24-demo", "prd.md"), "x");
  return cwd;
}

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

const statusUrl = (cwd, sid) =>
  `/trellis-card/api/status?cwd=${encodeURIComponent(cwd)}&sessionId=${sid}`;

// ---------------------------------------------------------------------------
// IT-001: per-session isolation through the real route handler
// ---------------------------------------------------------------------------

test("IT-001 sessions A/B each see only their own usage records", async () => {
  const cwd = makeProject();
  try {
    const tracker = createUsageTracker();
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      usageTracker: tracker,
    });
    // session A read a spec + loaded a skill; session B only a skill
    tracker.handleFsObserved(
      { displayPath: path.join(cwd, ".trellis", "spec", "dsh-plugin", "status-data-contract.md") },
      {},
      { agent: { id: "A" } },
    );
    tracker.handleToolsResult({ name: "skill", arguments: { name: "trellis-start" }, agent: { id: "A" } });
    tracker.handleToolsResult({ name: "skill", arguments: { name: "trellis-check" }, agent: { id: "B" } });

    const resA = await dispatch(handler, statusUrl(cwd, "A"));
    const payloadA = JSON.parse(resA.body);
    assert.equal(resA.statusCode, 200);
    assert.equal(payloadA.usage.specReads.length, 1);
    assert.match(payloadA.usage.specReads[0].rel, /\.trellis\/spec\/dsh-plugin\//);
    assert.deepEqual(
      payloadA.usage.skillLoads.map((s) => s.skill),
      ["trellis-start"],
    );

    const resB = await dispatch(handler, statusUrl(cwd, "B"));
    const payloadB = JSON.parse(resB.body);
    assert.deepEqual(payloadB.usage.specReads, []); // zero cross-session leak
    assert.deepEqual(
      payloadB.usage.skillLoads.map((s) => s.skill),
      ["trellis-check"],
    );

    // existing response field semantics untouched (IT-005 spot check)
    assert.equal(payloadA.trellis, true);
    assert.equal(payloadA.task.id, "08-24-demo");
    assert.ok(Array.isArray(payloadA.chain));
    assert.ok(Array.isArray(payloadA.attention));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// IT-002: read-only projection invariant (zero new write sites + clean .trellis/)
// ---------------------------------------------------------------------------

// Write-site counting approach borrowed from QianziTech/dsh-trellis-dashboard's
// coupling.test.js (MIT) — pin the host-side call-site count so any NEW
// fs write in lib/ fails this test. lib/client.js is excluded: it is the
// machine-generated browser bundle (clipboard writeText is client-side).
test("IT-002 host lib/ keeps zero telemetry write sites and .trellis/ stays clean", () => {
  const hostLib = readdirSync(path.join(root, "lib"))
    .filter((f) => f.endsWith(".js") && f !== "client.js");
  let writeSync = 0;
  let writeText = 0;
  for (const f of hostLib) {
    const src = readFileSync(path.join(root, "lib", f), "utf8");
    writeSync += (src.match(/writeFileSync\(/g) ?? []).length;
    writeText += (src.match(/writeText\(/g) ?? []).length;
  }
  // write-site ceiling (08-27-set-current-task-endpoint upgrade: zero-write
  // default + single gated write point): the 2 pre-existing scaffold sites in
  // lib/index.js (mergeGitignore + /trellis-init) + exactly ONE new cluster
  // in lib/task-mutation.js (the gated pointer write). See
  // test/api/set-current-task.test.mjs IT-202 for the per-file pin.
  assert.ok(writeSync <= 3, `writeFileSync call sites grew to ${writeSync}`);
  assert.equal(writeText, 0, "writeText must not appear in host lib/");

  // the usage-telemetry module itself is the strongest guarantee
  const telemetry = readFileSync(path.join(root, "lib", "usage-telemetry.js"), "utf8");
  assert.equal((telemetry.match(/writeFileSync|writeText/g) ?? []).length, 0);

  // no untracked FILES appeared under .trellis/ — authored task/spec
  // directories (`?? …/`, e.g. this task's own dir) are legitimate
  // pre-existing content; a stray runtime write would be a bare file.
  let status = "";
  try {
    status = execSync("git status --porcelain -- .trellis", {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    // git unavailable — the call-site guards above still ran
  }
  const untracked = status
    .split("\n")
    .filter((l) => l.startsWith("??") && !l.trimEnd().endsWith("/"));
  assert.deepEqual(untracked, [], "no new files may appear under .trellis/");
});

// ---------------------------------------------------------------------------
// IT-003: rebuilt client bundle carries the usage block
// ---------------------------------------------------------------------------

test("IT-003 lib/client.js (rebuilt) contains the usage block markers", () => {
  const bundle = readFileSync(path.join(root, "lib", "client.js"), "utf8");
  // esbuild's default ascii charset escapes non-ASCII literals — assert the
  // escaped forms so the grep stays deterministic (\u672C\u4F1A… = 本会话…).
  assert.ok(bundle.includes("tc-usage"), "usage section class marker");
  assert.ok(bundle.includes("tc-usage-row"), "usage row class marker");
  assert.ok(bundle.includes("spec / skill "), "usage card title prefix");
  assert.ok(
    bundle.includes("\\u672C\\u4F1A\\u8BDD\\u5C1A\\u672A\\u8BFB\\u53D6"),
    "spec empty-state copy (escaped 本会话尚未读取)",
  );
  assert.ok(
    bundle.includes("\\u672C\\u4F1A\\u8BDD\\u5C1A\\u672A\\u52A0\\u8F7D"),
    "skill empty-state copy (escaped 本会话尚未加载)",
  );
});

// ---------------------------------------------------------------------------
// IT-004: usageTelemetry hot flip blanks the section on the next request
// ---------------------------------------------------------------------------

test("IT-004 settings hot-update flips usageTelemetry → next request serves an empty section", async () => {
  const cwd = makeProject();
  try {
    const tracker = createUsageTracker();
    tracker.handleToolsResult({ name: "skill", arguments: { name: "trellis-start" }, agent: { id: "A" } });

    const scope = {
      value: { usageTelemetry: true },
      watchers: [],
      get: () => scope.value,
      watch(cb) {
        scope.watchers.push(cb);
        return () => {};
      },
    };
    const fakeCtx = {
      skills: { registerProvider() {} },
      on() {},
      inject(names, cb) {
        if (names.includes("settings")) cb({ settings: { register: () => scope } });
      },
      commands: { register() {} },
      logger: { warn() {} },
    };
    const cfg = createEffectiveConfig(fakeCtx, {}, Config);
    const handler = createStatusRouteHandler({
      mountPath: "/trellis-card",
      getConfig: cfg.get,
      usageTracker: tracker,
    });

    const res1 = await dispatch(handler, statusUrl(cwd, "A"));
    const payload1 = JSON.parse(res1.body);
    assert.equal(payload1.usage.skillLoads.length, 1, "flag on: record served");

    // user edits ~/.dsh/settings.yaml → provider hot-publishes
    scope.value = { usageTelemetry: false };
    for (const cb of [...scope.watchers]) cb();

    const res2 = await dispatch(handler, statusUrl(cwd, "A"));
    const payload2 = JSON.parse(res2.body);
    // same handler, no restart: explicit empty section (fields present)
    assert.deepEqual(payload2.usage, { specReads: [], skillLoads: [] });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
