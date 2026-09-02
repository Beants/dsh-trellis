/**
 * Unit tests for the bundled skill provider's workspace gating
 * (trellisSkillProvider in lib/index.js).
 *
 * Contract: the bundled Trellis skills are Trellis-workflow helpers. The
 * host skill registry calls provider.list/get with SkillLookupOptions whose
 * `cwd` "selects workspace-sensitive skills" (@deepseek-ai/dsh-skill types).
 * When the lookup names a workspace WITHOUT a .trellis/ directory the
 * provider must contribute NOTHING — no plugin content may reach the model
 * catalog of a non-Trellis project. An omitted cwd is an unspecific lookup
 * (global-layer reads) and keeps serving the bundled skills.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { trellisSkillProvider } from "../../lib/index.js";

/** Minimal candidate shape provider.get() reads (name only). */
const TRELLIS_META = { name: "trellis-meta" };

/** Make a throwaway workspace, optionally with a .trellis/ directory. */
function makeWorkspace(withTrellis) {
  const dir = mkdtempSync(path.join(tmpdir(), "dsh-trellis-skills-"));
  if (withTrellis) mkdirSync(path.join(dir, ".trellis"));
  return dir;
}

test("list serves bundled skills for a Trellis workspace cwd", async () => {
  const cwd = makeWorkspace(true);
  try {
    const candidates = await trellisSkillProvider.list({ cwd });
    assert.ok(candidates.length > 0, "expected bundled candidates");
    assert.ok(
      candidates.some((c) => c.name === "trellis-meta"),
      "expected trellis-meta among candidates",
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("list contributes nothing for a cwd without .trellis/", async () => {
  const cwd = makeWorkspace(false);
  try {
    assert.deepEqual(await trellisSkillProvider.list({ cwd }), []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("list rejects a .trellis regular file — the check is a directory check", async () => {
  const cwd = makeWorkspace(false);
  writeFileSync(path.join(cwd, ".trellis"), "not a directory");
  try {
    assert.deepEqual(await trellisSkillProvider.list({ cwd }), []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("list without cwd stays global (unspecific lookup)", async () => {
  for (const options of [undefined, {}]) {
    const candidates = await trellisSkillProvider.list(options);
    assert.ok(
      candidates.some((c) => c.name === "trellis-meta"),
      `expected trellis-meta for ${JSON.stringify(options)}`,
    );
  }
});

test("get loads the skill body inside a Trellis workspace", async () => {
  const cwd = makeWorkspace(true);
  try {
    const definition = await trellisSkillProvider.get(TRELLIS_META, { cwd });
    assert.equal(definition?.name, "trellis-meta");
    assert.ok(definition?.content?.length > 0, "expected a skill body");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("get returns undefined outside a Trellis workspace", async () => {
  const cwd = makeWorkspace(false);
  try {
    assert.equal(
      await trellisSkillProvider.get(TRELLIS_META, { cwd }),
      undefined,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
