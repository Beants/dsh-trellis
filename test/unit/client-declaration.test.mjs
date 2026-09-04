import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Client declaration drift guard (09-04-dsh-012-rc1-compat).
 *
 * `package.json dsh.client.inject` names client module ids for arrival
 * ordering. dsh 0.1.2-rc.1 retired `@deepseek-ai/dsh-client-runtime`
 * (decomposed: slots -> dsh-client-ui-renderer, sessions ->
 * dsh-api-session-controller, workspaces -> dsh-api-workspace-controller);
 * unknown ids are silently skipped by the new module loader, so a stale id
 * neither crashes nor orders — it just lies. These tests pin the declaration
 * to ids that actually exist in 0.1.2-rc.1 and keep the build externals
 * whitelist (client-bundle-contract: "unified base + declared inject
 * services") in sync with it.
 */

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const buildScript = readFileSync(new URL("../../scripts/build-client.mjs", import.meta.url), "utf8");

/** Module ids that exist as client graph rows in dsh 0.1.2-rc.1 and provide
 *  the services this plugin's browser half injects (slots, settingsScope). */
const EXPECTED_INJECT = [
  "@deepseek-ai/dsh-client-ui-renderer",
  "@deepseek-ai/dsh-client-ui-settings",
];

test("UT-014a dsh.client.inject 只含 0.1.2-rc.1 实际存在的模块 id", () => {
  assert.deepEqual(pkg.dsh?.client?.inject, EXPECTED_INJECT);
  assert.equal(pkg.dsh?.client?.platform, "web");
});

test("UT-014b 停版 id（dsh-client-runtime）不得回流 package.json / 构建脚本", () => {
  const pkgText = JSON.stringify(pkg);
  assert.ok(
    !pkgText.includes("@deepseek-ai/dsh-client-runtime"),
    "package.json still references the retired @deepseek-ai/dsh-client-runtime",
  );
  // Strip line comments first: the build script legitimately MENTIONS the
  // retired id in its changelog comment — only code (externals entries)
  // must not reference it.
  const buildCode = buildScript.replace(/\/\/[^\n]*/g, "");
  assert.ok(
    !buildCode.includes("@deepseek-ai/dsh-client-runtime"),
    "scripts/build-client.mjs externals still whitelist the retired id",
  );
});

test("UT-014c 构建 external 白名单覆盖声明的注入服务（与 contract 一致）", () => {
  for (const id of EXPECTED_INJECT) {
    assert.ok(buildScript.includes(id), `externals missing declared inject id ${id}`);
  }
  // peer-declared primitives stay external + guarded-require only
  assert.ok(buildScript.includes("@deepseek-ai/dsh-client-ui-primitives"));
});
