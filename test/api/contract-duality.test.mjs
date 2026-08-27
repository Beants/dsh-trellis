// Detection-as-spec approach borrowed from QianziTech/dsh-trellis-dashboard (MIT) — contract/coupling test ideas
//
// Cross-half contract duality (UT-401…UT-403 + self-tests UT-406):
//   UT-401  every fetch/URL literal extracted from the BUILT bundle
//           (lib/client.js — the duality face is the shipped artifact, never
//           src-client) must be servable by the host route faces derived
//           dynamically from the registration code (lib/index.js mount
//           prefixes × lib/status-route.js sub-path branches).
//   UT-402  every `data.<field>` read in src-client must be a key actually
//           assembled by computeStatus() returns (invoked on fixtures — the
//           runtime truth, so the test can never drift into a second source
//           of truth) plus the route-layer additive assignments
//           (`payload.live/usage/mutation = …`). The `{trellis:false}`
//           minimal payload branch is exempt via the explicit exemption
//           constant below.
//   UT-403  fetch call sites whose URL cannot be statically parsed go into
//           IGNORED_FETCH_SITES with per-entry reasons; the test asserts the
//           list exactly mirrors the dynamic sites (no silent skips, no
//           stale entries).
//   UT-406  the extractors/assertion helpers are pure exported functions
//           self-tested against deliberately violating inline fixtures —
//           failure messages must name file + snippet (NFR observability).
//
// IT-401: the whole file runs against the CURRENT tree — a failure here is a
// real cross-half drift finding, not a flaky test. Do not weaken assertions;
// fix the host or client code, or get an exemption adjudicated.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { computeStatus } from "../../lib/status-route.js";

const repoRoot = path.resolve(import.meta.dirname, "../..");

// ---------------------------------------------------------------------------
// Pure extractor functions (exported for reuse; self-tested at the bottom).
// ---------------------------------------------------------------------------

/**
 * Decode the escape forms esbuild may emit when bundling (charset=ascii keeps
 * non-ASCII as \uXXXX / \xNN escapes; the URL literals themselves are ASCII
 * but the decoder keeps the extractor honest against escaped variants).
 * Handles \uXXXX, \u{X...}, \xNN, \\, \', \", \`, \n, \t, \r.
 */
export function decodeJsEscapes(s) {
  return s.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(.))/g, (m, br, u4, x2, other) => {
    const cp = br ? parseInt(br, 16) : u4 ? parseInt(u4, 16) : x2 ? parseInt(x2, 16) : null;
    if (cp != null) return String.fromCodePoint(cp);
    if (other === "n") return "\n";
    if (other === "t") return "\t";
    if (other === "r") return "\r";
    return other;
  });
}

/** Mount prefixes registered on the host webServer (lib/index.js `path: "…"` literals). */
export function extractRouteMountPaths(indexSource) {
  const out = new Set();
  for (const m of indexSource.matchAll(/path:\s*"(\/[^"]*)"/g)) out.add(m[1]);
  return [...out];
}

/**
 * Sub-path branch literals inside createStatusRouteHandler's routing logic.
 * Both forms mark a SERVED sub-path: `sub === "…"` (direct branch) and the
 * final `sub !== "…"` fallthrough guard (the code after it serves that very
 * sub-path — e.g. /api/status).
 */
export function extractHandlerSubPaths(routeSource) {
  const out = new Set();
  for (const m of routeSource.matchAll(/sub [!=]==? "([^"]+)"/g)) out.add(m[1]);
  return [...out];
}

/**
 * Faithful replication of the host's dispatch semantics: a request path is
 * served iff SOME registered mount prefix boundary-strips it onto a known
 * sub-path branch (the bare mount itself is NOT served — `sub !== "/api/status"`
 * falls through to 404). Both the main `/trellis-card` prefix and the dedicated
 * `/trellis-card/set-current-task` prefix route share one handler, so a path
 * served through either mount counts.
 */
export function hostServesPath(pathname, mounts, subPaths) {
  return mounts.some((m) => {
    if (!pathname.startsWith(m + "/")) return false;
    return subPaths.includes(pathname.slice(m.length));
  });
}

/**
 * Extract URL-bearing string/template literals from a bundle source that
 * target one of the mount prefixes. Query strings are parameterized away
 * (`/trellis-card/api/status?${…}` → `/trellis-card/api/status`).
 * Returns [{path, raw, line}] with 1-based line numbers for failure output.
 */
export function extractMountedUrlLiterals(source, mounts, fileName = "bundle") {
  const out = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  for (const m of source.matchAll(re)) {
    const decoded = decodeJsEscapes(m[2]);
    if (!mounts.some((mount) => decoded === mount || decoded.startsWith(mount + "/"))) continue;
    const q = decoded.indexOf("?");
    const pathname = q === -1 ? decoded : decoded.slice(0, q);
    const line = source.slice(0, m.index).split("\n").length;
    out.push({ path: pathname, raw: m[0], line, file: fileName });
  }
  return out;
}

/**
 * Find fetch(…) call sites and classify the first argument: a string /
 * template literal (statically parseable URL) vs anything else (dynamic —
 * belongs in IGNORED_FETCH_SITES with a reason).
 */
export function extractFetchCallSites(source, fileName = "bundle") {
  const out = [];
  for (const m of source.matchAll(/\bfetch\(\s*([\s\S]{0,160}?)\)/g)) {
    const arg = m[1];
    const literal = /^["'`]/.test(arg);
    const line = source.slice(0, m.index).split("\n").length;
    out.push({ arg: arg.trim().split(/\n/)[0], literal, line, file: fileName });
  }
  return out;
}

/**
 * `data.<field>` consumption sites in a source string. `data` in src-client
 * is bound only to the status-poll payload (snap.data) — the negative
 * lookbehind skips member accesses like `event.data.x` and name suffixes.
 * Returns [{field, snippet, line, file}].
 */
export function extractDataFieldReads(source, fileName = "src") {
  const out = [];
  const re = /(?<![A-Za-z0-9_$.])data\.([A-Za-z_$][A-Za-z0-9_$]*)/g;
  for (const m of source.matchAll(re)) {
    const line = source.slice(0, m.index).split("\n").length;
    const lineText = source.split("\n")[line - 1].trim();
    out.push({ field: m[1], snippet: lineText, line, file: fileName });
  }
  return out;
}

/** Route-layer additive payload keys (`payload.<key> = …` assignments in status-route.js). */
export function extractRoutePayloadAdditions(routeSource) {
  const out = new Set();
  for (const m of routeSource.matchAll(/payload\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=(?!=)/g)) out.add(m[1]);
  return [...out];
}

/** Build an observable violation report (file + line + snippet) — UT-406 message shape. */
export function formatViolations(header, violations) {
  return `${header}\n` + violations.map((v) => `  ${v.file}:${v.line}: ${v.snippet}`).join("\n");
}

/** Pure coverage check: returns violation strings (empty = covered). */
export function checkPathsServed(sites, mounts, subPaths) {
  return sites
    .filter((s) => !hostServesPath(s.path, mounts, subPaths))
    .map((s) => ({ file: s.file, line: s.line, snippet: `${s.raw} → ${s.path} has no host route face` }));
}

/** Pure coverage check for field duality: consumed fields ⊆ supplied keys. */
export function checkFieldsSupplied(reads, suppliedKeys) {
  return reads
    .filter((r) => !suppliedKeys.has(r.field))
    .map((r) => ({ file: r.file, line: r.line, snippet: `${r.snippet} → payload key "${r.field}" is never assembled host-side` }));
}

// ---------------------------------------------------------------------------
// Dynamic host/client faces (no hardcoded route or field lists anywhere).
// ---------------------------------------------------------------------------

const bundleSource = readFileSync(path.join(repoRoot, "lib/client.js"), "utf-8");
const indexSource = readFileSync(path.join(repoRoot, "lib/index.js"), "utf-8");
const routeSource = readFileSync(path.join(repoRoot, "lib/status-route.js"), "utf-8");

const mounts = extractRouteMountPaths(indexSource);
const subPaths = extractHandlerSubPaths(routeSource);

// Sanity: the faces we depend on were actually extracted (guards against the
// extractors silently going blind after a refactor of lib/).
test("UT-401 前置：宿主面动态提取非空（mount 前缀 + 子路径分支）", () => {
  assert.ok(mounts.length >= 1, `extracted no mount prefixes from lib/index.js — extractor broken?\n${mounts}`);
  assert.ok(mounts.includes("/trellis-card"), `main mount /trellis-card missing from ${JSON.stringify(mounts)}`);
  assert.ok(subPaths.includes("/api/status"), `sub-path /api/status missing from ${JSON.stringify(subPaths)}`);
  // D4 (set-current-task) coverage is structural, not hardcoded: the POST
  // route face exists iff BOTH the sub-path branch and (optionally) the
  // dedicated mount were registered.
  assert.ok(
    subPaths.includes("/set-current-task") || mounts.includes("/trellis-card/set-current-task"),
    "set-current-task face vanished from the host registration",
  );
});

// ---------------------------------------------------------------------------
// UT-401: bundle fetch face ⊆ host route face
// ---------------------------------------------------------------------------

test("UT-401 bundle 内每个 fetch/URL 字面量都被宿主路由面覆盖（含查询参数形参化）", () => {
  const sites = extractMountedUrlLiterals(bundleSource, mounts, "lib/client.js");
  assert.ok(sites.length >= 3, `expected the known status/archive/(artifact|set-current-task) literals, got ${JSON.stringify(sites)}`);
  const violations = checkPathsServed(sites, mounts, subPaths);
  assert.deepEqual(violations, [], formatViolations("client fetch paths with no host route face:", violations));
});

// ---------------------------------------------------------------------------
// UT-403: explicit IGNORE list for dynamically-built URLs
// ---------------------------------------------------------------------------

// Each entry needs BOTH an inline `//` reason comment (human-auditable in the
// list itself) and a non-empty `reason` string (machine-checked below).
// Entries must stay exact: one per real dynamic fetch site, no orphans.
const IGNORED_FETCH_SITES = [
  {
    // detail-rail.jsx 产物直开 viewer: fetch(artifactUrl(cwd, taskId, name)).
    // The URL is built by the artifactUrl() helper whose own
    // `/trellis-card/api/artifact?…` template literal lives in the bundle and
    // IS extracted + asserted by UT-401 — this site is covered by that entry.
    file: "src-client/detail-rail.jsx",
    pattern: /^artifactUrl\(/,
    reason: "indirect URL via artifactUrl() helper; the helper's mounted template literal is extracted and duality-asserted directly by UT-401",
  },
];

test("UT-403 动态 fetch 站点全部进入显式 ignore 清单（无静默跳过、无失效条目、每条有理由）", () => {
  const dynamic = extractFetchCallSites(bundleSource, "lib/client.js").filter((s) => !s.literal);
  assert.ok(dynamic.length >= 1, "no dynamic fetch sites found — if the bundle changed, update IGNORED_FETCH_SITES deliberately");

  for (const entry of IGNORED_FETCH_SITES) {
    // per-entry auditable reason is mandatory (UT-403/AC: 不静默跳过)
    assert.ok(typeof entry.reason === "string" && entry.reason.trim().length > 10, `ignore entry ${entry.file} lacks a substantive reason`);
    assert.ok(entry.pattern instanceof RegExp, `ignore entry ${entry.file} lacks a match pattern`);
  }

  const uncovered = dynamic.filter(
    (site) => !IGNORED_FETCH_SITES.some((e) => e.pattern.test(site.arg)),
  );
  assert.deepEqual(
    uncovered,
    [],
    formatViolations("dynamic fetch sites not covered by any IGNORED_FETCH_SITES entry (add an entry WITH a reason):", uncovered),
  );

  const stale = IGNORED_FETCH_SITES.filter(
    (e) => !dynamic.some((site) => e.pattern.test(site.arg)),
  );
  assert.deepEqual(
    stale.map((e) => e.file),
    [],
    "stale IGNORED_FETCH_SITES entries (no matching dynamic site anymore) — remove them: " +
      stale.map((e) => `${e.file} (${e.reason})`).join("; "),
  );
});

// ---------------------------------------------------------------------------
// UT-402: data.<field> consumption ⊆ payload supply
// ---------------------------------------------------------------------------

// EXEMPTION — the {trellis:false} minimal payload branch. computeStatus()
// deliberately early-returns a two-byte-of-meaning payload for non-Trellis
// cwds; every consumer guards `data.trellis === false` before reading any
// other field (pill returns null, panel renders the empty state), so ALL
// non-`trellis` fields are exempt from per-branch presence in that one
// branch. The exemption's truth is itself asserted below (branch payload
// deep-equals {trellis:false} — if that branch ever grows keys, this
// exemption must be re-adjudicated).
const MINIMAL_PAYLOAD_EXEMPTION = {
  branch: "{trellis:false}",
  exemptFields: "* (all fields except `trellis`)",
  reason: "consumers guard on data.trellis === false before any other read; the minimal branch is asserted to stay minimal",
};

/** Build a tmp Trellis workspace fixture (same shape as test/api/status-route.test.mjs). */
function makeFixture({ withTask = false } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "duality-"));
  const root = path.join(cwd, ".trellis");
  mkdirSync(path.join(root, ".runtime", "sessions"), { recursive: true });
  mkdirSync(path.join(root, "tasks", "08-24-demo"), { recursive: true });
  writeFileSync(path.join(root, "workflow.md"), "# wf [workflow-state:x] y [/workflow-state:x]");
  if (withTask) {
    writeFileSync(path.join(root, ".runtime", "sessions", "S1.json"), JSON.stringify({ current_task: "08-24-demo" }));
    const taskDir = path.join(root, "tasks", "08-24-demo");
    writeFileSync(
      path.join(taskDir, "task.json"),
      JSON.stringify({ id: "08-24-demo", status: "in_progress", base_branch: "main", meta: {} }),
    );
    writeFileSync(path.join(taskDir, "prd.md"), "# p\n\n## Goal\n\ndemo\n");
  }
  return cwd;
}

test("UT-402 src-client 的 data.<field> 消费面 ⊆ 宿主载荷组装面（动态提取，零硬编码）", () => {
  // Supply face = keys computeStatus ACTUALLY returns on each trellis branch
  // (invoked, not regexed — runtime truth) + route-layer additive keys.
  const noTaskDir = makeFixture({ withTask: false });
  const taskDir = makeFixture({ withTask: true });
  let noTaskKeys;
  let taskKeys;
  let minimalPayload;
  try {
    const noTask = computeStatus({ cwd: noTaskDir, sessionId: "S1" });
    const withTask = computeStatus({ cwd: taskDir, sessionId: "S1" });
    noTaskKeys = Object.keys(noTask);
    taskKeys = Object.keys(withTask);
    // minimal branch stays minimal (keeps MINIMAL_PAYLOAD_EXEMPTION truthful)
    const plain = mkdtempSync(path.join(tmpdir(), "duality-plain-"));
    try {
      minimalPayload = computeStatus({ cwd: plain });
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  } finally {
    rmSync(noTaskDir, { recursive: true, force: true });
    rmSync(taskDir, { recursive: true, force: true });
  }
  assert.deepEqual(minimalPayload, { trellis: false }, "the exempted minimal branch must remain exactly {trellis:false}");

  const supplied = new Set([...noTaskKeys, ...taskKeys, ...extractRoutePayloadAdditions(routeSource)]);

  // Consumption face: data.* reads across src-client.
  const srcDir = path.join(repoRoot, "src-client");
  const reads = [];
  for (const name of readdirSync(srcDir)) {
    if (!/\.(js|jsx)$/.test(name)) continue;
    reads.push(...extractDataFieldReads(readFileSync(path.join(srcDir, name), "utf-8"), `src-client/${name}`));
  }
  assert.ok(reads.length >= 10, `data.* extractor went blind (${reads.length} reads) — check the regex against src-client`);

  const violations = checkFieldsSupplied(reads, supplied);
  assert.deepEqual(violations, [], formatViolations(`consumed data.* fields never assembled by computeStatus/route (exemptions: ${MINIMAL_PAYLOAD_EXEMPTION.branch} — ${MINIMAL_PAYLOAD_EXEMPTION.reason}):`, violations));
});

// ---------------------------------------------------------------------------
// UT-406: extractor / assertion self-tests against violating inline fixtures
// ---------------------------------------------------------------------------

test("UT-406 自测：URL 提取器容忍 esbuild ASCII 转义并对违例给出 文件+片段 消息", () => {
  // \\u002D is "-" — an escaped-form mount path must still be extracted.
  const fixture = [
    "const ok = fetch(`/trellis-card/api/status?${q}`);",
    'const bad = fetch("/trellis\\u002Dcard/api/ghost");',
  ].join("\n");
  const sites = extractMountedUrlLiterals(fixture, ["/trellis-card"], "fixture-client.js");
  const paths = sites.map((s) => s.path);
  assert.ok(paths.includes("/trellis-card/api/status"), `template literal with query not parameterized: ${JSON.stringify(paths)}`);
  assert.ok(paths.includes("/trellis-card/api/ghost"), `ascii-escaped literal not decoded: ${JSON.stringify(paths)}`);

  const violations = checkPathsServed(sites, ["/trellis-card"], ["/api/status"]);
  const msg = formatViolations("header:", violations);
  // failure observability: file name AND snippet must appear (NFR)
  assert.match(msg, /fixture-client\.js:2/);
  assert.match(msg, /api\/ghost/);
});

test("UT-406 自测：data.* 覆盖检查的失败消息点名 文件+片段", () => {
  const fixture = "const x = data.ghostField ?? null;";
  const reads = extractDataFieldReads(fixture, "fixture-panel.jsx");
  assert.equal(reads.length, 1);
  assert.equal(reads[0].field, "ghostField");
  const violations = checkFieldsSupplied(reads, new Set(["task", "phase"]));
  const msg = formatViolations("header:", violations);
  assert.match(msg, /fixture-panel\.jsx:1/);
  assert.match(msg, /ghostField/);
});

test("UT-406 自测：fetch 调用点分类（字面量 vs 动态）", () => {
  const fixture = 'fetch("/a"); fetch(` /b`.trim() + q); fetch(helper(x));';
  const sites = extractFetchCallSites(fixture, "f.js");
  const literalArgs = sites.filter((s) => s.literal).map((s) => s.arg);
  const dynamicArgs = sites.filter((s) => !s.literal).map((s) => s.arg);
  assert.ok(literalArgs.some((a) => a.startsWith('"')));
  assert.ok(dynamicArgs.some((a) => a.startsWith("fetch(helper") || a.startsWith("helper")), JSON.stringify(sites));
});

test("UT-406 自测：宿主 dispatch 语义复刻（bare mount 404 / 越界前缀不匹配）", () => {
  const m = ["/trellis-card", "/trellis-card/set-current-task"];
  const s = ["/api/status", "/api/archive", "/api/artifact", "/set-current-task"];
  assert.equal(hostServesPath("/trellis-card/api/status", m, s), true);
  assert.equal(hostServesPath("/trellis-card/set-current-task", m, s), true);
  assert.equal(hostServesPath("/trellis-card", m, s), false, "bare mount falls through to 404");
  assert.equal(hostServesPath("/trellis-cardfoo/api/status", m, s), false, "boundary must match host match() semantics");
  assert.equal(hostServesPath("/trellis-card/api/ghost", m, s), false);
});
