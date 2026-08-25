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
    "@deepseek-ai/dsh-client-runtime",
    "@deepseek-ai/dsh-client-runtime/client",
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
