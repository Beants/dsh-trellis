// Detection-as-spec approach borrowed from QianziTech/dsh-trellis-dashboard (MIT) — contract/coupling test ideas
//
// Spec-layer consistency (UT-404/UT-405, IT-402):
//   UT-404  bidirectional completeness of spec layer indexes — every relative
//           markdown link in `.trellis/spec/**/index.md` must target an
//           existing file, AND every sibling non-index `.md` in a layer dir
//           must be referenced by its layer index (guides/index.md included).
//   UT-405  no placeholder residue in `.trellis/spec/**/*.md` — TBD /
//           "To be filled" / `<...>`-style filler outside code fences
//           (``` state machine skips fenced examples).
//
// Failure output lists file + line + content per violation (NFR
// observability); the extractors are pure exported functions self-tested
// against deliberately violating inline fixtures (UT-406 discipline).

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const specRoot = path.resolve(import.meta.dirname, "../../.trellis/spec");

// ---------------------------------------------------------------------------
// Exemptions (file-head constants with reasons, per PRD US-002 AC3).
// ---------------------------------------------------------------------------

// Per-file placeholder-scan exemptions. Currently EMPTY — none needed:
// - Metasyntactic parameter tokens in path templates (e.g. `<task>`,
//   `<slug>`, `.trellis/tasks/<task>/prd.md`) are this repo's DOCUMENTED
//   convention for "substitute your value here", used deliberately across
//   the spec corpus; the scanner pattern below only flags unmistakable
//   filler forms (TBD, "To be filled", `<...>`, `<xxx>`, `<TODO>`,
//   `<placeholder>`, `<fill me>`, 待填/待补), so the convention never trips.
// - Code fences are exempt structurally by the ``` state machine.
// If a genuine file-level exemption is ever adjudicated, add
// { file: "<relative path>", reason: "<why it is not placeholder residue>" }.
const PLACEHOLDER_EXEMPTIONS = [];

// Per-file index-registration exemptions (UT-404 bidirectional check).
// Currently EMPTY — `.trellis/spec/README.md` sits at the spec root, OUTSIDE
// every layer dir (a layer dir is one containing an index.md), so the
// marketplace template manifest is naturally out of scope, not exempted.
const INDEX_REGISTRATION_EXEMPTIONS = [];

// ---------------------------------------------------------------------------
// Pure extractors / checkers (exported; self-tested at the bottom).
// ---------------------------------------------------------------------------

/** Recursively collect .md files under root. */
export function collectMarkdownFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.endsWith(".md")) out.push(p);
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Extract relative markdown link targets from source.
 * Skips absolute URLs, pure anchors, and images are treated the same as
 * links (both must resolve). Returns [{target, raw, line, file}].
 */
export function extractRelativeLinks(source, fileName = "doc") {
  const out = [];
  const lines = source.split("\n");
  lines.forEach((lineText, i) => {
    for (const m of lineText.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = m[1];
      if (/^(?:[a-z]+:)?\/\//i.test(target)) continue; // http(s)/scheme URLs
      if (target.startsWith("#")) continue; // pure anchor
      out.push({
        target: target.split("#")[0],
        raw: m[0],
        line: i + 1,
        file: fileName,
      });
    }
  });
  return out;
}

/** Stateless fence-stripping: return source with fenced regions blanked (line count preserved). */
export function blankFencedRegions(source) {
  const lines = source.split("\n");
  let inFence = false;
  return lines
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return "";
      }
      return inFence ? "" : line;
    })
    .join("\n");
}

/** Placeholder patterns: TBD / To be filled / <...> / filler brackets / 待填・待补. */
const PLACEHOLDER_PATTERNS = [
  /\bTBD\b/,
  /\bTo be filled\b/i,
  /<\s*(?:\.\.\.|…)\s*>/, // literal "<...>" / "<…>" ellipsis placeholders
  // filler brackets: the ENTIRE bracket content must be a filler token
  // (<xxx>, <TODO>, <placeholder>, <fill me>, <待填>). Anchoring the whole
  // content keeps documented metasyntactic path/date templates
  // (<task>, <slug>, <yyyy-mm>) out — they are convention, not residue.
  /<\s*(?:x{3,}|y{3,}|z{3,}|todo|tbd|placeholder|fill(?:[\w -]{0,12})?|待填|待补)\s*>/i,
];

/**
 * Scan (fence-blanked) markdown for placeholder residue. Returns
 * [{pattern, line, text, file}] — one entry per matching LINE per pattern.
 */
export function scanPlaceholders(source, fileName = "doc") {
  const blanked = blankFencedRegions(source).split("\n");
  const out = [];
  blanked.forEach((lineText, i) => {
    for (const re of PLACEHOLDER_PATTERNS) {
      if (re.test(lineText)) {
        out.push({ pattern: re.source, line: i + 1, text: lineText.trim(), file: fileName });
        break; // one report per line is enough for a human to act on
      }
    }
  });
  return out;
}

/** Check index link targets exist. Returns violation objects (file/line/snippet). */
export function checkLinkTargetsExist(links, resolveFrom) {
  return links
    .filter((l) => l.target && !existsSync(path.resolve(resolveFrom, l.target)))
    .map((l) => ({ file: l.file, line: l.line, snippet: `${l.raw} → target does not exist` }));
}

/** Check every sibling non-index .md is referenced by the layer index links. */
export function checkSiblingsRegistered(siblings, indexLinks) {
  const referenced = new Set(indexLinks.map((l) => path.basename(l.target)));
  return siblings
    .filter((s) => !referenced.has(path.basename(s)))
    .map((s) => ({ file: s, line: 0, snippet: "sibling .md not referenced by any link in its layer index.md" }));
}

const fmt = (header, violations) =>
  `${header}\n` + violations.map((v) => `  ${v.file}:${v.line}: ${v.snippet}`).join("\n");

// ---------------------------------------------------------------------------
// IT-402 / UT-404: bidirectional index completeness
// ---------------------------------------------------------------------------

const allMd = collectMarkdownFiles(specRoot);
assert.ok(allMd.length >= 5, `spec scan went blind (${allMd.length} files) — check specRoot ${specRoot}`);

// Layer dirs = dirs that directly contain an index.md (dsh-plugin, guides, …).
const layerDirs = [...new Set(allMd.filter((f) => path.basename(f) === "index.md").map((f) => path.dirname(f)))];

test("UT-404a 每个 spec 层 index.md 的相对链接目标都存在", () => {
  const violations = [];
  for (const dir of layerDirs) {
    const indexPath = path.join(dir, "index.md");
    const rel = path.relative(specRoot, indexPath);
    const links = extractRelativeLinks(readFileSync(indexPath, "utf-8"), rel);
    assert.ok(links.length >= 1, `${rel} has no links at all — layer index went blind`);
    violations.push(...checkLinkTargetsExist(links, dir));
  }
  assert.deepEqual(violations, [], fmt("dangling relative links in spec index files:", violations));
});

test("UT-404b 每个层的非 index 兄弟 .md 都被该层 index 引用（双向完整，含 guides）", () => {
  const violations = [];
  for (const dir of layerDirs) {
    const indexPath = path.join(dir, "index.md");
    const rel = path.relative(specRoot, indexPath);
    const links = extractRelativeLinks(readFileSync(indexPath, "utf-8"), rel);
    const siblings = readdirSync(dir)
      .filter((n) => n.endsWith(".md") && n !== "index.md")
      .map((n) => path.relative(specRoot, path.join(dir, n)));
    const exempt = new Set(INDEX_REGISTRATION_EXEMPTIONS.map((e) => e.file));
    violations.push(...checkSiblingsRegistered(siblings.filter((s) => !exempt.has(s)), links));
  }
  assert.deepEqual(violations, [], fmt("spec layer .md files missing from their index (register them in the index table):", violations));
});

// ---------------------------------------------------------------------------
// UT-405: placeholder residue (fences exempt)
// ---------------------------------------------------------------------------

test("UT-405 spec 正文无 TBD / To be filled / <...> 占位符残留（围栏内豁免）", () => {
  const exempt = new Set(PLACEHOLDER_EXEMPTIONS.map((e) => e.file));
  const violations = [];
  for (const file of allMd) {
    const rel = path.relative(specRoot, file);
    if (exempt.has(rel)) continue;
    violations.push(
      ...scanPlaceholders(readFileSync(file, "utf-8"), rel).map((v) => ({
        file: v.file,
        line: v.line,
        snippet: `${v.text} (matched /${v.pattern}/)`,
      })),
    );
  }
  assert.deepEqual(violations, [], fmt("placeholder residue in spec files:", violations));
});

// ---------------------------------------------------------------------------
// UT-406 discipline: extractor self-tests against violating fixtures
// ---------------------------------------------------------------------------

test("UT-406 自测：占位符扫描区分围栏内外，失败消息带 文件+行+内容", () => {
  const fixture = [
    "good line",
    "```js",
    "const x = '<todo>'; // fenced example — exempt",
    "```",
    "needs TBD decision here",
    "fill in <...> later",
  ].join("\n");
  const hits = scanPlaceholders(fixture, "fixture-spec.md");
  const lines = hits.map((h) => h.line);
  assert.ok(!lines.includes(3), "fenced occurrence must be exempt");
  assert.deepEqual(lines, [5, 6]);
  const msg = fmt("placeholder residue:", hits.map((h) => ({ file: h.file, line: h.line, snippet: h.text })));
  assert.match(msg, /fixture-spec\.md:5/);
  assert.match(msg, /TBD/);
  assert.match(msg, /<\.\.\.>/);
});

test("UT-406 自测：链接提取跳过绝对 URL 与纯锚点，悬空目标检查报 文件+行", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "speccons-"));
  try {
    writeFileSync(path.join(dir, "exists.md"), "x");
    const fixture = "[a](./exists.md) [b](https://x.io/y) [c](#anchor) [d](./missing.md)";
    const links = extractRelativeLinks(fixture, "fixture-index.md");
    assert.deepEqual(links.map((l) => l.target), ["./exists.md", "./missing.md"]);
    const violations = checkLinkTargetsExist(links, dir);
    assert.deepEqual(violations, [
      { file: "fixture-index.md", line: 1, snippet: "[d](./missing.md) → target does not exist" },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("UT-406 自测：兄弟登记检查对未登记文件给出可读违例", () => {
  const violations = checkSiblingsRegistered(["dsh-plugin/orphan.md"], [{ target: "./other.md" }]);
  assert.equal(violations.length, 1);
  assert.match(violations[0].snippet, /not referenced/);
  assert.equal(violations[0].file, "dsh-plugin/orphan.md");
});
