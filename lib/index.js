/**
 * dsh-trellis — Trellis workflow integration for DeepSeek Harness.
 *
 * A Cordis plugin that makes DSH a first-class Trellis platform:
 *
 * 1. Skills — registers the rendered Trellis workflow skills (start, continue,
 *    finish-work, brainstorm, before-dev, check, break-loop, update-spec),
 *    the DSH-adapted sub-agent dispatch definitions (trellis-agent-implement /
 *    trellis-agent-check / trellis-agent-research), and the multi-file
 *    `trellis-meta` skill, all through `ctx.skills`. The skill bodies are the
 *    exact bytes `trellis init --dsh` renders into a project's `.dsh/skills/`
 *    (see scripts/prepare-assets.mjs). Workspace-gated: the provider answers
 *    an empty catalog for lookups whose cwd has no `.trellis/` directory, so
 *    non-Trellis workspaces get zero plugin content in their skill catalog.
 *
 * 2. Commands —
 *    - `/trellis-init [name]`   scaffold `.trellis/` into the session workspace
 *    - `/trellis-status`        show the current Trellis session state
 *    - `/trellis-start`         session-start guidance (workflow is agent-driven)
 *    - `/trellis-continue`      resume guidance
 *    - `/trellis-finish-work`   finish guidance
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Schema from "@deepseek-ai/schemastery";
import { createStatusRouteHandler } from "./status-route.js";
import { resolveActiveTask as resolveActiveTaskUnified } from "./status-source.js";
import { createLiveProvider } from "./session-log.js";
import { collectGitGuard, renderGitGuard } from "./git-guard.js";
import { createEffectiveConfig } from "./settings.js";
import { createUsageTracker } from "./usage-telemetry.js";

/** Cordis plugin name (also the loader entry name). */
export const name = "dsh-trellis";
/** Services this plugin requires. */
export const inject = ["skills", "commands"];

/**
 * Plugin configuration — validated against this schema on load.
 * @typedef {Object} Config
 * @property {boolean} injectWorkflowState - Inject the per-turn <trellis-workflow> breadcrumb into Trellis workspace sessions.
 * @property {number} workflowSectionOrder - Order of the injected prompt section (negative renders early).
 * @property {string} pythonCommand - Python interpreter used to run .trellis/scripts (python on Windows).
 * @property {boolean} liveExecution - Live execution section on /api/status (agent/subagent runtime state, stall refinement, retry inbox). Read per request — the ops rollback switch for US-001/002/003.
 * @property {boolean} allowTaskMutation - Mount the POST /trellis-card/set-current-task write endpoint (the single gated write; default false = zero-write). Route-mount-level liveness, same cfg.watch lifecycle as statusCard.
 */

/** Schemastery schema for the plugin config (Standard Schema, validated by Cordis). */
export const Config = Schema.object({
  injectWorkflowState: Schema.boolean().default(true),
  workflowSectionOrder: Schema.number().default(-97),
  pythonCommand: Schema.string().default("python3"),
  statusCard: Schema.boolean().default(true),
  stallMinutes: Schema.number().default(15),
  circuitBreakerThreshold: Schema.number().default(3),
  dispatchLoopThreshold: Schema.number().default(4),
  liveExecution: Schema.boolean().default(true),
  usageTelemetry: Schema.boolean().default(true),
  allowTaskMutation: Schema.boolean().default(false),
});

/**
 * Packaged skill provider rank — mirrors BUNDLED_SKILL_RANK in
 * @deepseek-ai/dsh-skill (600) without importing the package, so this plugin
 * has zero runtime dependencies beyond Cordis itself.
 */
const BUNDLED_SKILL_RANK = 600;

const ASSETS_DIR = fileURLToPath(new URL("../assets", import.meta.url));
const SKILLS_DIR = path.join(ASSETS_DIR, "skills");
const SCAFFOLD_DIR = path.join(ASSETS_DIR, "scaffold");
const GITIGNORE_HEADER = "# Trellis (managed by dsh-trellis)";

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Frontmatter parsing (YAML subset used by Trellis skill files)
// ---------------------------------------------------------------------------

/**
 * Parse the `name`/`description` frontmatter block of a Trellis SKILL.md.
 * Handles single-line quoted and plain scalars plus `|` block scalars.
 * @returns {{ name: string, description: string, body: string } | undefined}
 */
function parseSkillFile(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return undefined;
  const frontmatter = match[1];
  const data = {};
  const lines = frontmatter.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();
    if (value === "|") {
      // Block scalar: collect more-indented lines
      const block = [];
      while (i + 1 < lines.length && /^[ \t]/.test(lines[i + 1])) {
        block.push(lines[i + 1].trim());
        i += 1;
      }
      value = block.join("\n");
    } else {
      value = value.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    }
    data[key] = value;
  }
  if (typeof data.name !== "string" || typeof data.description !== "string") {
    return undefined;
  }
  return {
    name: data.name,
    description: data.description,
    body: raw.slice(match[0].length).trim(),
  };
}

/** Read one single-file skill asset. */
function loadSkillAsset(fileName) {
  const raw = readFileSync(path.join(SKILLS_DIR, fileName), "utf-8");
  return parseSkillFile(raw);
}

// ---------------------------------------------------------------------------
// Skill catalog
// ---------------------------------------------------------------------------

/** All single-file skills shipped by this plugin (assets/skills/*.md). */
const SINGLE_FILE_SKILLS = readdirSync(SKILLS_DIR)
  .filter((entry) => entry.endsWith(".md"))
  .sort()
  .map((entry) => {
    const parsed = loadSkillAsset(entry);
    if (!parsed) {
      throw new Error(`dsh-trellis: asset ${entry} has no name/description frontmatter`);
    }
    return { fileName: entry, ...parsed };
  });

/** All multi-file bundled skills (assets/skills/<name>/ with references/). */
const MULTI_FILE_SKILLS = readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .sort()
  .map((entry) => {
    const parsed = loadSkillAsset(`${entry.name}/SKILL.md`);
    if (!parsed) {
      throw new Error(
        `dsh-trellis: asset ${entry.name}/SKILL.md has no name/description frontmatter`,
      );
    }
    return {
      fileName: `${entry.name}/SKILL.md`,
      dir: path.join(SKILLS_DIR, entry.name),
      ...parsed,
    };
  });

/** Invocation policy advertised to the model and the human UI. */
const INVOCATION = { modelInvocable: true, userInvocable: true };

const PROVIDER_NAME = "dsh-trellis";

function candidateFor(skill, resourceBase) {
  return {
    name: skill.name,
    description: skill.description,
    invocation: INVOCATION,
    provider: PROVIDER_NAME,
    source: "bundled",
    rank: BUNDLED_SKILL_RANK,
    resourceBase,
    locator: skill.fileName,
  };
}

/**
 * Whether the bundled skills serve the given lookup cwd. The provider is
 * workspace-sensitive per the SkillLookupOptions contract ("`cwd` selects
 * workspace-sensitive skills", @deepseek-ai/dsh-skill): a cwd without a
 * `.trellis/` DIRECTORY gets nothing, so non-Trellis projects see no plugin
 * content in their model catalogs at all. An omitted cwd is an unspecific
 * (global-layer) lookup and keeps the historical serving behavior.
 */
function servesTrellisWorkspace(cwd) {
  if (cwd === undefined || cwd === null) return true;
  try {
    return statSync(path.join(cwd, ".trellis")).isDirectory();
  } catch {
    return false;
  }
}

export const trellisSkillProvider = {
  name: PROVIDER_NAME,
  list: (options) => {
    if (!servesTrellisWorkspace(options?.cwd)) return Promise.resolve([]);
    return Promise.resolve([
      ...SINGLE_FILE_SKILLS.map((skill) => candidateFor(skill)),
      ...MULTI_FILE_SKILLS.map((skill) =>
        candidateFor(skill, { kind: "directory", path: skill.dir }),
      ),
    ]);
  },
  async get(candidate, options) {
    if (!servesTrellisWorkspace(options?.cwd)) return undefined;
    const multi = MULTI_FILE_SKILLS.find(
      (skill) => skill.name === candidate.name,
    );
    if (multi) {
      return {
        name: multi.name,
        description: multi.description,
        invocation: INVOCATION,
        provider: PROVIDER_NAME,
        source: "bundled",
        resourceBase: { kind: "directory", path: multi.dir },
        content: multi.body,
      };
    }
    const skill = SINGLE_FILE_SKILLS.find((s) => s.name === candidate.name);
    if (!skill) return undefined;
    return {
      name: skill.name,
      description: skill.description,
      invocation: INVOCATION,
      provider: PROVIDER_NAME,
      source: "bundled",
      content: skill.body,
    };
  },
};

// ---------------------------------------------------------------------------
// .trellis scaffolding
// ---------------------------------------------------------------------------

/** Recursively collect the scaffold as { relPath, content } (sorted). */
function collectScaffold(dir = SCAFFOLD_DIR, prefix = "") {
  const files = [];
  for (const entry of readdirSync(dir).sort()) {
    const abs = path.join(dir, entry);
    const rel = prefix ? `${prefix}/${entry}` : entry;
    if (statSync(abs).isDirectory()) {
      files.push(...collectScaffold(abs, rel));
    } else {
      files.push({ rel, content: readFileSync(abs, "utf-8") });
    }
  }
  return files;
}

const SCAFFOLD_FILES = collectScaffold();

/** Merge the Trellis gitignore entries into the project .gitignore (append once). */
function mergeGitignore(cwd) {
  const target = path.join(cwd, ".gitignore");
  const extra = readFileSync(path.join(SCAFFOLD_DIR, "gitignore.txt"), "utf-8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const existing = existsSync(target) ? readFileSync(target, "utf-8") : "";
  const missing = extra.filter((line) => !existing.includes(line));
  if (missing.length === 0) return 0;
  const block = `\n${GITIGNORE_HEADER}\n${missing.join("\n")}\n`;
  writeFileSync(target, existing.endsWith("\n") || existing === "" ? existing + block : existing + "\n" + block);
  return missing.length;
}

/** Resolve the session workspace root for a command invocation. */
function sessionCwd(invocation) {
  const header = invocation.agent?.session?.header;
  if (header && typeof header.cwd === "string") return header.cwd;
  return process.cwd();
}

/** Run a Trellis Python script in the workspace; returns stdout trimmed. */
function runTrellisScript(cwd, script, args, pythonCommand, timeoutMs = 60000, sessionId = "") {
  return execFileAsync(pythonCommand, [script, ...args], {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      // Bind task writes to THIS session (upstream per-session pointer contract)
      ...(sessionId ? { TRELLIS_CONTEXT_ID: sessionId } : {}),
    },
  }).then(({ stdout }) => stdout.trim());
}

const BINDING_HINT =
  '会话绑定：让模型以 TRELLIS_CONTEXT_ID="$DSH_SESSION_ID" 前缀运行 task.py（如 `TRELLIS_CONTEXT_ID="$DSH_SESSION_ID" python3 .trellis/scripts/task.py start <task>`），任务即绑定到当前窗口。';

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/** Scaffold `.trellis/` into the session workspace. */
async function handleInit(invocation, pythonCommand) {
  const cwd = sessionCwd(invocation);
  const trellisRoot = path.join(cwd, ".trellis");
  const hadConfig = existsSync(path.join(trellisRoot, "config.yaml"));
  const created = [];
  const skipped = [];

  for (const file of SCAFFOLD_FILES) {
    const target = path.join(trellisRoot, file.rel);
    if (existsSync(target)) {
      skipped.push(file.rel);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.content);
    created.push(file.rel);
  }

  const gitignoreAdded = mergeGitignore(cwd);

  const name = invocation.rawInput.trim().split(/\s+/)[0] ?? "";
  let developerNote = "";
  if (name) {
    try {
      const out = await runTrellisScript(
        cwd,
        path.join(".trellis", "scripts", "init_developer.py"),
        [name],
        pythonCommand,
      );
      developerNote = `\nDeveloper: ${out}`;
    } catch (error) {
      developerNote = `\nDeveloper init failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  const lines = [
    hadConfig
      ? "Trellis workspace already initialized — added missing files only."
      : "Trellis workspace initialized.",
    created.length > 0
      ? `Created ${created.length} files (${created.slice(0, 5).join(", ")}${created.length > 5 ? ", …" : ""}).`
      : "No new files needed.",
    skipped.length > 0 ? `Skipped ${skipped.length} existing files.` : "",
    gitignoreAdded > 0 ? `Appended ${gitignoreAdded} entries to .gitignore.` : "",
    developerNote,
    "",
    "Next: describe your development task in the chat — the agent will load the trellis-start skill and drive the Plan → Implement → Verify → Finish loop.",
  ];
  return { kind: "success", text: lines.filter(Boolean).join("\n") };
}

/** Show the current Trellis session state. */
/** Show the Trellis session state, with the git guardrail block appended. */
export async function handleStatus(invocation, pythonCommand) {
  const cwd = sessionCwd(invocation);
  if (!existsSync(path.join(cwd, ".trellis", "scripts", "get_context.py"))) {
    return {
      kind: "error",
      text: "No .trellis workspace here. Run /trellis-init first (or `trellis init --dsh` in the project).",
    };
  }
  try {
    // The guard runs in parallel with the context script and never rejects —
    // every git failure degrades to a skip note (see git-guard.js).
    const [out, guard] = await Promise.all([
      runTrellisScript(
        cwd,
        path.join(".trellis", "scripts", "get_context.py"),
        [],
        pythonCommand,
        60000,
        invocation.agent?.session?.header?.id ?? "",
      ),
      collectGitGuard(cwd).catch(() => ({ kind: "skip", reason: "error" })),
    ]);
    return {
      kind: "success",
      text: `${out.slice(0, 8000)}\n\n${BINDING_HINT}\n\n${renderGitGuard(guard)}`,
    };
  } catch (error) {
    return {
      kind: "error",
      text: `get_context.py failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Render one workflow guidance skill as command output. */
function guidanceCommand(skillName, hint) {
  return {
    name: `trellis-${skillName}`,
    description: hint,
    async handler(invocation) {
      const cwd = sessionCwd(invocation);
      if (!existsSync(path.join(cwd, ".trellis"))) {
        return {
          kind: "error",
          text: "No .trellis workspace here. Run /trellis-init first.",
        };
      }
      const skill = SINGLE_FILE_SKILLS.find((s) => s.name === `trellis-${skillName}`);
      const body = skill ? skill.body : "";
      return {
        kind: "success",
        text: `${hint}\n\nThe agent drives the Trellis workflow through the trellis-* skills — describe your task in the chat to begin.\n\n---\n\n${body}`,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Per-turn workflow-state injection (the DSH equivalent of Trellis hooks)
//
// Trellis platforms with a hook system (Claude Code, Cursor, Qoder, OpenCode,
// …) ship `session-start` / `inject-workflow-state` hooks that push a
// `<workflow-state>` breadcrumb into every user turn. DSH has no hooks, so
// this plugin replicates the same effect through a per-agent system-prompt
// section whose `text` provider is re-evaluated on every prompt assembly:
// each turn of a Trellis workspace session carries the current task + the
// workflow.md [workflow-state:STATUS] body, keeping long conversations on
// rails exactly like the hook platforms.
// ---------------------------------------------------------------------------

/** Matches workflow.md [workflow-state:STATUS] ... [/workflow-state:STATUS] tag blocks. */
const WORKFLOW_STATE_TAG_RE =
  /\[workflow-state:([A-Za-z0-9_-]+)\]\s*\n([\s\S]*?)\n\s*\[\/workflow-state:\1\]/g;

/** Parse workflow.md tag blocks; workflow.md is the single source of truth. */
function readWorkflowStateTags(cwd) {
  let content;
  try {
    content = readFileSync(path.join(cwd, ".trellis", "workflow.md"), "utf-8");
  } catch {
    return {};
  }
  const tags = {};
  for (const match of content.matchAll(WORKFLOW_STATE_TAG_RE)) {
    const body = match[2].trim();
    if (body) tags[match[1]] = body;
  }
  return tags;
}

/**
 * Resolve the active task for one workspace (+ optional browser session id)
 * via the unified resolver in status-source.js — the exact same function the
 * /trellis-card endpoint uses, so the pill and this breadcrumb can never
 * disagree about "the current task".
 */
function resolveActiveTaskSync(cwd, sessionId = "") {
  const hit = resolveActiveTaskUnified(cwd, sessionId);
  if (!hit) return null;
  return { id: hit.id, status: hit.status };
}

/**
 * Build the per-turn `<trellis-workflow>` block for one workspace, or ""
 * when the workspace is not a Trellis project (contributes nothing).
 */
function buildTrellisContext(cwd, sessionId = "") {
  if (!existsSync(path.join(cwd, ".trellis", "workflow.md"))) return "";
  const tags = readWorkflowStateTags(cwd);
  const task = resolveActiveTaskSync(cwd, sessionId);
  const status = task ? task.status : "no_task";
  const body =
    tags[status] ?? "Refer to .trellis/workflow.md for the current step.";
  const header = task ? `Task: ${task.id} (${status})` : `Status: ${status}`;
  return [
    "<trellis-workflow>",
    header,
    body,
    "",
    "This workspace uses the Trellis workflow. Follow it: load the `trellis-start` skill at session start and when a new task arrives, route per the skill routing table in `.trellis/workflow.md`, and run `python3 .trellis/scripts/get_context.py` / `task.py current` for live state. Do not skip the DO-NOT-skip steps.",
    "</trellis-workflow>",
  ].join("\n");
}

/** Whether this agent is a sub-agent (its prompt already carries task context). */
function isSubagent(agent) {
  return agent.session?.header?.parentSession !== undefined;
}

// ---------------------------------------------------------------------------
// Plugin entry
// ---------------------------------------------------------------------------

/** Cordis plugin apply function. */
export function apply(ctx, config) {
  // Invalidation handle for the skill catalog: the registry caches completed
  // per-cwd catalogs, and /trellis-init can flip a workspace from "no .trellis"
  // (cached empty answer) to serving — the explicit invalidate() below drops
  // those caches so the scaffolded workspace sees the bundled skills without
  // a restart.
  let invalidateSkillCatalog = null;
  ctx.skills.registerProvider((control) => {
    invalidateSkillCatalog = () => control.invalidate();
    return trellisSkillProvider;
  });

  // Effective config = schema defaults <- entry config <- user settings
  // (the `dsh-trellis` namespace, hot-reloaded by the settings provider).
  // Every config read below goes through cfg.get() so a user edit applies without
  // a restart; per-field liveness semantics are documented in the task PRD
  // (R2 matrix): pythonCommand per invocation, status-route values per
  // request, statusCard toggles the route live, section registration fields
  // apply to new sessions.
  const cfg = createEffectiveConfig(ctx, config, Config);

  // Usage telemetry (08-27-usage-telemetry): bounded in-memory spec/skill
  // usage records, fed by the host event bus and served as the `usage`
  // section of /api/status. usageTelemetry=false (US-004) skips the event
  // subscriptions entirely — zero overhead, the section stays empty. The
  // flag is ALSO re-read per request inside the route so a hot settings
  // flip blanks the section without a remount.
  const usageTracker = createUsageTracker();
  if (cfg.get().usageTelemetry) {
    ctx.on("fs/observed", (target, observation, actor) => {
      usageTracker.handleFsObserved(target, observation, actor);
    });
    ctx.on("tools/result", (exec) => {
      usageTracker.handleToolsResult(exec);
    });
  }

  // Per-turn Trellis workflow breadcrumb — the hook-platform equivalent. Each
  // agent whose workspace is a Trellis project gets a prompt section that is
  // re-evaluated on every assembly, so every turn carries the workflow state.
  // injectWorkflowState / workflowSectionOrder are read per agent/created —
  // a runtime settings flip affects NEW sessions (existing per-agent section
  // registrations are intentionally not tracked for disposal).
  if (cfg.get().injectWorkflowState) {
    ctx.on("agent/created", ({ agent }) => {
      if (isSubagent(agent)) return;
      const header = agent.session?.header;
      const cwd = typeof header?.cwd === "string" ? header.cwd : undefined;
      if (!cwd) return;
      const sessionId = typeof header?.id === "string" ? header.id : "";
      if (!existsSync(path.join(cwd, ".trellis", "workflow.md"))) return;
      agent.ctx.inject(["systemPrompt"], (promptCtx) => {
        promptCtx.systemPrompt.section({
          name: "app:trellis",
          order: cfg.get().workflowSectionOrder,
          text: () => buildTrellisContext(cwd, sessionId),
        });
      });
    });
  }

  // Per-session status endpoint for the browser half (pill + trellis workflow
  // tab). Registered reactively via ctx.inject: the callback runs whenever the
  // webServer service is (or becomes) available and is disposed with it. A
  // plain try/catch probe raced boot order — when this plugin applied before
  // the webServer service was provided, the route was silently skipped and the
  // endpoint 404'd forever. Headless profiles simply never run the callback;
  // skills/commands/breadcrumb are unaffected either way.
  //
  // statusCard is re-checked on every settings change: flipping it in
  // ~/.dsh/settings.yaml (or the Settings UI) mounts/unmounts the route live.
  // Without a settings provider the watch is a no-op, so the initial sync is
  // the only one.
  ctx.inject(["webServer"], (webCtx) => {
    // Live execution provider (08-26-flowglass-borrow): resolves host services
    // lazily per read through the ROOT ctx — a missing service (sessions /
    // sessionPersistence / sessionQuery / agents, or headless profiles) is a
    // degraded `live` section, never a boot failure. session-log.js isolates
    // every tier behind try/catch; liveExecution:false skips the read
    // entirely (route handler reads the flag per request, hot-effective).
    const getService = (name) => {
      try {
        return ctx.get(name);
      } catch {
        return null;
      }
    };
    const liveProvider = createLiveProvider({ getService });
    let disposeRoute = null;
    // set-current-task route (08-27-set-current-task-endpoint): the plugin's
    // single gated write operation. allowTaskMutation (default FALSE — the
    // zero-write default is preserved) mounts/disposes a SECOND prefix route
    // at /trellis-card/set-current-task with the same cfg.watch lifecycle as
    // statusCard. When false the route is NOT registered: a POST then meets
    // the host's plain 404 (route-absence semantics, deliberately not 403).
    let disposeMutationRoute = null;
    let routeHandler = null;
    const ensureHandler = () =>
      routeHandler ??=
      createStatusRouteHandler({
        // the webServer hands handlers the FULL url (prefix included); the
        // handler strips this mount prefix itself (see status-route.js)
        mountPath: "/trellis-card",
        // live config: stallMinutes / circuitBreakerThreshold /
        // liveExecution are read on every request so settings edits
        // apply to the next poll
        getConfig: cfg.get,
        liveProvider,
        usageTracker,
      });
    const syncRoute = () => {
      const enabled = cfg.get().statusCard;
      if (enabled && disposeRoute === null) {
        disposeRoute = webCtx.webServer.register({
          kind: "prefix",
          path: "/trellis-card",
          handler: ensureHandler(),
        }, "dsh-trellis: status card route");
      } else if (!enabled && disposeRoute !== null) {
        disposeRoute();
        disposeRoute = null;
      }
      const mutationEnabled = cfg.get().allowTaskMutation === true;
      if (mutationEnabled && disposeMutationRoute === null) {
        // Same handler instance: its sub-path branch recognizes
        // /set-current-task (gated per request on allowTaskMutation too,
        // so the shared main route can never serve it while the flag is
        // off even before the dedicated route is disposed).
        disposeMutationRoute = webCtx.webServer.register({
          kind: "prefix",
          path: "/trellis-card/set-current-task",
          handler: ensureHandler(),
        }, "dsh-trellis: set-current-task route");
      } else if (!mutationEnabled && disposeMutationRoute !== null) {
        disposeMutationRoute();
        disposeMutationRoute = null;
      }
    };
    syncRoute();
    const stopWatch = cfg.watch(syncRoute);
    webCtx.effect(() => () => {
      stopWatch();
      if (disposeRoute !== null) disposeRoute();
      if (disposeMutationRoute !== null) disposeMutationRoute();
    }, "dsh-trellis: status card route lifecycle");
  });

  ctx.commands.register({
    name: "trellis-init",
    description: "Initialize a Trellis workspace (.trellis/) in this project.",
    input: { hint: "developer name (optional)" },
    handler: async (invocation) => {
      const result = await handleInit(invocation, cfg.get().pythonCommand);
      // A fresh .trellis/ may flip this provider from [] to serving — drop
      // the cached empty catalog for that workspace (see registration above).
      if (result?.kind === "success") invalidateSkillCatalog?.();
      return result;
    },
  });
  ctx.commands.register({
    name: "trellis-status",
    description: "Show the current Trellis session state.",
    handler: (invocation) => handleStatus(invocation, cfg.get().pythonCommand),
  });
  ctx.commands.register(
    guidanceCommand(
      "start",
      "Initialize a Trellis development session.",
    ),
  );
  ctx.commands.register(
    guidanceCommand(
      "continue",
      "Resume work on the current task at the correct phase.",
    ),
  );
  ctx.commands.register(
    guidanceCommand(
      "finish-work",
      "Wrap up the current session: quality gate, commit reminder, archive, journal.",
    ),
  );
}
