/**
 * Build the dsh-trellis browser half into lib/client.js.
 *
 * The DSH web shell loads client bundles in "lazy-CJS factory" format:
 *
 *   window.__ModuleLoader__.load({
 *     id: "<package>",
 *     factory: (require) => { …module body…; return module.exports; }
 *   });
 *
 * esbuild's CJS output already defines `module.exports`, so a banner + footer
 * wrapping the bundled body reproduces the official shape exactly. React and
 * the client runtime stay external (unified base / injected services).
 */
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(root, "src-client", "index.js")],
  outfile: path.join(root, "lib", "client.js"),
  bundle: true,
  format: "cjs",
  platform: "browser",
  jsx: "automatic",
  target: ["chrome120"],
  external: [
    "react",
    "react/jsx-runtime",
    // 声明的注入服务模块（09-04-dsh-012-rc1-compat：dsh-client-runtime 于
    // 0.1.2-rc.1 停版拆解，slots 服务现由 dsh-client-ui-renderer 提供）。
    // src-client 目前不静态 import 它们 —— 条目保持与 package.json
    // dsh.client.inject 一致（external 白名单 = base + 声明的注入服务）。
    "@deepseek-ai/dsh-client-ui-renderer",
    "@deepseek-ai/dsh-client-ui-renderer/client",
    "@deepseek-ai/dsh-client-ui-settings",
    "@deepseek-ai/dsh-client-ui-settings/client",
    // 官方 UI 原语（MarkdownText，US-005）：external + peerDependencies 双声明
    // （宿主已提供）。src-client 只允许经 md-renderer.js 的 guarded require
    // 触碰它 —— 静态 import 会在宿主缺包时让整个 bundle 崩。
    "@deepseek-ai/dsh-client-ui-primitives",
  ],
  banner: {
    js: [
      "window.__ModuleLoader__.load({",
      '\tid: "dsh-trellis",',
      "\tfactory: (require) => {",
      "\t\tvar module = { exports: {} };",
      "\t\tvar exports = module.exports;",
    ].join("\n"),
  },
  footer: {
    js: ["\t\treturn module.exports;", "\t}", "});"].join("\n"),
  },
  logLevel: "info",
});
