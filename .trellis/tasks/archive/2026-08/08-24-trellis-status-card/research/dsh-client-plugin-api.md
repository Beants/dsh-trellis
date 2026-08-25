# Research: DSH web client-plugin API (verified against installed dsh 0.1.1-rc.2)

All findings below were verified by reading the installed packages under
`/Users/xu/.npm/_npx/b86ed90107c62dab/node_modules/@deepseek-ai/` (referred to
as `$N` in this file) on 2026-08-24. Line references point into `.d.ts` or
built `client.js` files of those packages.

## 1. How a plugin ships a browser half

- A plugin package declares `exports["./client"]` pointing at a built bundle
  (official convention: `lib/client.js`).
- The package also declares `"dsh": { "client": { "platform": "web", "inject": [...] } }`.
  Example: `$N/dsh-client-ui-sidebar/package.json` → injects
  `@deepseek-ai/dsh-client-runtime`, `@deepseek-ai/dsh-client-ui-layout`,
  `@deepseek-ai/dsh-client-locale`.
- Node side scans enabled Loader config entries, resolves each
  `exports["./client"]`, writes bundle hash + `dsh.client.external` requests
  into the boot graph (`window.__DSH_BOOT__`), and serves the bundle +
  sourcemap via `/plugins`. Missing bundle file = loud build-instruction error.
- Shared base deps (React, Cordis, static UI libs, runtime) are seeded by the
  shell — `require("react")` inside a bundle works without declaring
  `dsh.client.external`.
- HMR: while a watcher rewrites the bundle (any builder; `pnpm run dev:web`
  from the harness checkout), SSE channel `/plugins/events` emits `rebuilt`
  frames and `dsh-client-hmr` reloads just this plugin.
- Source: `$N/dsh-client-modules/README.zh.md`.

## 2. Bundle format (lazy-CJS factory)

Exact wrapper observed in `$N/dsh-client-ui-settings-plugins/lib/client.js`
(tail lines 1320–1327):

```js
window.__ModuleLoader__.load({
  id: "@deepseek-ai/dsh-client-ui-settings-plugins",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    // ... requires + component bodies + css injection ...
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
```

- Factory body runs on materialization, not at script execution.
- `apply(ctx)` is the browser-side entry; `inject` mirrors the host-side
  service list (module exports object plugin).
- Replication strategy for us: esbuild `--format=cjs --bundle`, wrapped with
  banner/footer emitting exactly this shape. Keep imports limited to
  unified-base modules (`react`) + injected services so no externals table
  editing is needed.

## 3. Slot registration API (client side)

From `$N/dsh-client-runtime/lib/types/client/slots.d.ts`:

- `ctx.slots.register(entry, Component)` — the single registration API;
  disposal rides the caller fiber via ctx.effect.
- `ctx.slots.inject(slotKey, callback)` — waits for the slot declaration to
  exist, then runs callback; use it before registering into a slot declared
  by another package.

Concrete usage pattern extracted from built bundle
(`$N/dsh-client-ui-settings-plugins/lib/client.js` lines 1276–1319):

```js
ctx.slots.inject("settings.section", () => ctx.slots.register({
  name: "settings.section",
  id: "plugins",
  order: 15,
  label: () => t("nav"),
  locale: NS,
  children: { "settings.plugins.tab": { kind: "list", scope: "root" } },
}, PluginsSettingsSection));

// keyed slot entries:
ctx.slots.inject("settings.plugin.item", function* () {
  yield ctx.slots.register({ name: "settings.plugin.item", key: NS }, Card);
});
```

## 4. Slot map facts that constrain placement

From `$N/dsh-client-ui-layout/lib/types/client/index.d.ts` and
`$N/dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts`:

| Slot | Kind | Scope | Notes |
| --- | --- | --- | --- |
| `root` | single | root | DO NOT register (shadows AppFrame, documented trap) |
| `sidebar.footer.action` | **list** | root | buttons beside Settings at sidebar foot |
| `shell.overlay` | **list** | root | frame-wide floating layer; click-through until entry opts into pointer events; "additive seat for a frame-wide surface of your own" |
| `details` | single | session | OCCUPIED by DetailsPanel — registering replaces whole column |
| `conversation.details.tool` | single | session | per-selected-tool body; not a persistent seat |
| `conversation.session.header.actions` | **list** | session | per-session controls beside title; owner passes nothing ("self-sufficient"); entries render by ascending `order`; negative order reserved |
| `conversation.view` | **list** | session | whole view tabs beside chat/trajectory |

## 5. Host-side HTTP routes

From `$N/dsh-host-webserver/lib/types/index.d.ts`:

```ts
interface WebRoute { kind: 'exact' | 'prefix'; path: string /* no trailing slash */;
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>; }
// ctx.webServer.register(route) -> disposer
```

- Matching: exact routes first, then longest prefix, then SPA fallback owner.
- **Prefix-route handlers receive the FULL url, prefix included** (verified
  2026-08-25 against `$N/dsh-host-webserver/lib/index.js` `handle()`, L183–186):
  the pathname is used only to *select* the route; the handler is handed the
  original `req`, so `req.url` still starts with the registered prefix. A
  prefix handler must strip its own mount path (boundary `prefix` or
  `prefix + "/"` — never a raw `startsWith(prefix)`), or sub-path matching
  404s forever. This exact gap caused the 08-25 `/trellis-card/api/status`
  404 (see test-report-integration.md Issue #5).
- Server binds `127.0.0.1` by default; LAN exposure is opt-in trust fence.
- Our host half can therefore serve `/trellis-card/api/*` JSON from inside the
  dsh process — no second server, no port management.

## 6. Data contracts already available

- Active task resolution: implemented in our own `lib/index.js`
  (`resolveActiveTaskSync`, lines ~406–458): one
  `.trellis/.runtime/sessions/*.json` pointer (multi-window contract), then
  legacy `.trellis/.current-task`, then `<task>/task.json`.
- Gate events: user's marketplace workflow writes
  `.trellis/tasks/<task>/gate-result.jsonl`; schema per event:
  `{schema, ts, task, phase: plan|implement|check|finish, gate, command,
  status: pass|fail|warn|skipped, duration_ms, hard, summary, evidence[],
  new_failures}` (verified in trellis-dashboard
  `server/src/scanner/evidence-runtime.ts`).
- Baseline: `.trellis/tasks/<task>/baseline/{before,after,diff}.json`.
- Circuit breaker state: `task.json` → `meta.rollbacks = {phase, count,
  events[]}` (marketplace `scripts/rollback_counter.py` header).

## 8. Session ↔ task binding (verified 2026-08-24, second pass)

- Upstream resolution chain (`.trellis/scripts/common/active_task.py`,
  `resolve_context_key` L492–534): ① `TRELLIS_CONTEXT_ID` env override
  ("explicit context-key override used by CLI scripts and subprocesses") →
  ② platform_input dict from hooks → ③ per-platform verified env names
  (`_ENV_SESSION_KEYS`) → ④ shell ticket. Then `resolve_active_task`
  (L586–620): context-key pointer file
  `.trellis/.runtime/sessions/<key>.json` → exactly-one-session-file fallback
  → ActiveTask(None). ≥2 session files without identity = refuse-to-guess.
- Audit note in `_KNOWN_PLATFORMS` (L41+): platforms without a verified env
  name "resolve through TRELLIS_CONTEXT_ID or its hook/plugin bridge" —
  setting TRELLIS_CONTEXT_ID is the sanctioned third-party integration path.
- `task.py` degraded mode (L109–119): no session identity → no per-session
  pointer write ("AI continues based on conversation context"). This is the
  status quo on DSH.
- DSH bash env (verified live in a session): `DSH_SESSION_ID=session-…`
  (built-in, = `agent.session.header.id`), plus `DSH_HOME`, `DSH_SHELL=1`,
  `DSH_SESSION_JSONL`, `DSH_WEB_URL`.
- Plugin env contribution: `$N/dsh-shell-env/README.zh.md` — `ctx.shellEnv`
  registry; other plugins register effect-scoped contributors with stable
  name, declared keys/descriptions, `resolve(execution)`; collected into every
  managed bash/pwsh call; duplicate ownership or undeclared runtime keys fail
  loudly. Open point: whether contributed keys may be non-`DSH_*`-prefixed
  (check lib types at implementation time; if restricted, fall back to skill
  guidance `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID"` prefix on task.py calls).

- Plugin env contribution: `$N/dsh-shell-env/lib/types/index.d.ts` — contributor
  `variables` is `Readonly<Record<DshEnvironmentKey, …>>`: **keys are
  type-restricted to `DSH_*`; injecting `TRELLIS_CONTEXT_ID` via shellEnv is
  impossible.** Binding write-side final design = skill/command guidance:
  model prefixes task.py calls with `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID"`;
  plugin commands pass the var via execFileAsync env directly.

## 9. Implementation pre-work results (0.2, verified 2026-08-24)

- `conversation.view` entry shape (ui-trajectory built bundle L7341):
  `{ name:"conversation.view", id:"trajectory", order:10, locale:NS,
     label:()=>t("view.trajectory"), inject:(sessionId)=>({hooks,…}) }`
  → ours: id "trellis-workflow", order 20 (renders last).
- Current-session cwd: `SessionSummary.cwd?: string`
  (`dsh-client-runtime/lib/types/client/sessions/service.d.ts` L36); session
  reachable client-side via framework kit (`ctx.sessions.binding(sessionId)`).
- View switching: shared `ChatStore.setView(draft, view)` exists
  (ui-conversation stores.d.ts L11) — pill click→switch view is plausible;
  reachability from a header-actions component still probed at implementation
  time (fallback: display-only pill).

## 7. Open implementation unknowns (resolve during Phase 2)

- Exact TS types for header-action / overlay entry props are behind
  `@deepseek-ai/dsh-client-ui-slots` which ships only inside bundles; derive
  from built `client.js` of ui-conversation/ui-layout if needed.
- Session kit hook names for reading current workspace cwd
  (`dsh-client-runtime/client` exports `useSession`-style hooks; confirm exact
  names from its d.ts during implementation).
- Theme tokens: layout theme presenter sets alias CSS vars on `body`
  (see `$N/dsh-client-ui-layout/README.zh.md`); inspect actual var names at
  runtime; style with fallbacks so unknown tokens degrade gracefully.
