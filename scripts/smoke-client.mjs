/**
 * Bundle smoke for the committed browser artifact (IT-005/IT-006,
 * 08-26-flowglass-borrow) — the step-6 hard gate.
 *
 * Loads lib/client.js through a fake window.__ModuleLoader__ whose factory
 * `require` is SELECTIVELY hostile: every external resolves to a stub EXCEPT
 * "@deepseek-ai/dsh-client-ui-primitives", which either throws (mode=throw,
 * IT-005: the bundle must load anyway — the primitives require is guarded
 * inside a function, never at module scope) or resolves a MarkdownText stub
 * (mode=stub, IT-006: getMarkdownText() picks it up).
 *
 * Usage: node scripts/smoke-client.mjs [throw|stub]   (default: throw)
 * Exits 0 on success, 1 with a message on any failure.
 */
const mode = process.argv[2] === "stub" ? "stub" : "throw";

let loaded = null;

// Minimal react stub: module-scope code only needs Component as a class base
// (boundary.jsx) — hooks/createElement are touched at render time, never here.
const reactStub = {};
for (const k of [
  "Component", "PureComponent", "createElement", "cloneElement", "isValidElement",
  "useState", "useEffect", "useLayoutEffect", "useRef", "useMemo", "useCallback",
  "useReducer", "useContext", "useSyncExternalStore", "memo", "forwardRef",
  "lazy", "Suspense",
]) {
  reactStub[k] = k === "Component" || k === "PureComponent" ? class {} : () => {};
}
reactStub.Fragment = "react_fragment";

const stubRequire = (name) => {
  if (name === "@deepseek-ai/dsh-client-ui-primitives") {
    if (mode === "throw") throw new Error("no prim");
    return { MarkdownText: () => null };
  }
  if (name === "react") return { __esModule: true, default: reactStub, ...reactStub };
  if (name === "react/jsx-runtime") {
    return { __esModule: true, jsxDEV: () => null, jsx: () => null, jsxs: () => null, Fragment: "react_fragment" };
  }
  return { __esModule: true, default: {} };
};

globalThis.window = {
  __ModuleLoader__: {
    load(mod) {
      loaded = mod.factory(stubRequire);
    },
  },
};

const url = new URL("../lib/client.js", import.meta.url);
await import(url.href);

const fail = (message) => {
  console.error(`smoke-client[${mode}]: FAIL — ${message}`);
  process.exit(1);
};

if (!loaded || typeof loaded !== "object") fail("factory did not return module.exports");
if (typeof loaded.apply !== "function") fail("module.exports.apply is not a function");
if (!Array.isArray(loaded.inject) || loaded.inject.length === 0) fail("inject list missing");

if (mode === "throw") {
  // guarded require: resolution is lazy, so it must degrade to null, not throw
  const resolved = typeof loaded.getMarkdownText === "function" ? loaded.getMarkdownText() : null;
  if (resolved !== null) fail("getMarkdownText should degrade to null under a throwing require");
  console.log("smoke-client[throw]: OK — bundle loads with a hostile primitives require; md degrades to plain text");
} else {
  const resolved = typeof loaded.getMarkdownText === "function" ? loaded.getMarkdownText() : null;
  if (typeof resolved !== "function" && !(resolved && typeof resolved === "object")) {
    fail("getMarkdownText should resolve the stub MarkdownText");
  }
  console.log("smoke-client[stub]: OK — MarkdownText stub resolves through the guarded require");
}
