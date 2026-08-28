#!/usr/bin/env python3
"""baseline.py — Evidence Runtime v0 helper.

Two subcommands:

    snapshot --task <task> --phase before|after
        Run lint/typecheck/test (or a subset), capture exit_code + normalized
        failures, write <task-root>/<task>/baseline/<phase>.json.

    diff --task <task>
        Compute new / known / resolved failure sets from before.json + after.json,
        write <task-root>/<task>/baseline/diff.json. Print summary.
        Exit 0 = non-blocking, 1 = blocking (new failures), 2 = missing input.

Schema reference: the companion spec guide
`baseline-and-gate-result-protocol.md`.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import task_resolver
import evidence_plan
import test_metrics

SCHEMA_VERSION = 1
DEFAULT_COMMANDS = ("lint", "typecheck", "test")
UNKNOWN_LINE_BUDGET = 200

# Default commands run per project layout. Users override via --commands.
DEFAULT_COMMAND_TEMPLATES = {
    "lint": "pnpm lint",
    "typecheck": "pnpm typecheck",
    "test": "pnpm test",
}

# Failure normalization patterns. Best-effort: unknown formats fall back to
# the first 200 chars of any line matching /error|fail|✗/i.
NORMALIZERS = {
    "lint": [
        re.compile(
            r"^(?P<file>.+?):(?P<line>\d+):(?P<col>\d+):\s+(?P<msg>.+?)\s+\["
        ),
    ],
    "typecheck": [
        re.compile(
            r"^(?P<file>.+?):(?P<line>\d+):(?P<col>\d+)\s*-\s*error\s+(?P<code>TS\d+)\s+(?P<msg>.+)$"
        ),
    ],
    "test": [
        re.compile(r"^\s*FAIL\s+(?P<file>.+?)\s+>\s+(?P<name>.+)$"),
        re.compile(r"^\s*✕\s+(?P<name>.+?)\s+\("),
    ],
}
UNKNOWN_FALLBACK = re.compile(r"error|fail|✗", re.IGNORECASE)

DEFAULT_TIMEOUT_SECONDS = 600

# Command keys that behave like the "test" normalizer even though they are
# not its exact name, so new suite ids (unit/api/e2e, test-*) do not fall
# into the unstable unknown-format fallback.
_TEST_LIKE_KEYS = {"unit", "api", "e2e", "integration", "pyunit"}


def _is_test_like_key(command_key: str) -> bool:
    lowered = command_key.lower()
    # Substring match (not just prefix) so ids like ``skill-tests`` /
    # ``e2e-tests`` count; lint/typecheck never contain "test".
    return lowered in _TEST_LIKE_KEYS or "test" in lowered


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def normalize_failures(command_key: str, stdout: str, stderr: str) -> list[str]:
    """Return a list of normalized failure signatures for the given command key.

    Best-effort. Unknown formats fall back to first 200 chars of any line
    matching /error|fail|✗/i. Test-like keys (unit/api/e2e/integration or
    any "test*" key) reuse the "test" patterns.
    """
    patterns = NORMALIZERS.get(command_key)
    if patterns is None:
        patterns = NORMALIZERS["test"] if _is_test_like_key(command_key) else []
    out: list[str] = []
    seen: set[str] = set()
    blob = (stdout or "") + ("\n" if stdout and stderr else "") + (stderr or "")
    if not blob:
        return out

    for line in blob.splitlines():
        if not line.strip():
            continue
        matched = False
        for pat in patterns:
            m = pat.search(line)
            if not m:
                continue
            d = m.groupdict()
            # Compose a stable signature.
            if "file" in d and "line" in d:
                sig = f"{d['file']}:{d['line']}"
                if "col" in d and d.get("col"):
                    sig += f":{d['col']}"
                if "msg" in d and d["msg"]:
                    sig += f" - {d['msg']}"
                elif "code" in d and d.get("code"):
                    sig += f" - {d['code']}"
            elif "name" in d:
                sig = f"FAIL > {d['name']}"
            else:
                continue
            if sig not in seen:
                seen.add(sig)
                out.append(sig)
            matched = True
            break
        if matched:
            continue
        # Fallback: line matches /error|fail|✗/i; cap at 200 chars.
        if UNKNOWN_FALLBACK.search(line):
            sig = line.strip()[:UNKNOWN_LINE_BUDGET]
            if sig not in seen:
                seen.add(sig)
                out.append(sig)
    return out


def _resolve_timeout_seconds(timeout: int | None) -> int:
    if isinstance(timeout, int) and not isinstance(timeout, bool) and timeout > 0:
        return timeout
    return DEFAULT_TIMEOUT_SECONDS


def run_command(
    shell_cmd: str,
    cwd: Path,
    timeout: int | None = None,
) -> tuple[int, str, str, int]:
    """Run shell_cmd in cwd; return (exit_code, stdout, stderr, duration_ms).

    ``timeout`` overrides the 600s default (per-command ``timeout_seconds``).
    A timeout exits 124 with the actual limit named in stderr.
    """
    timeout_seconds = _resolve_timeout_seconds(timeout)
    start_ts = datetime.now(timezone.utc)
    try:
        proc = subprocess.run(
            shell_cmd,
            shell=True,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
        )
        stdout = proc.stdout or ""
        stderr = proc.stderr or ""
        exit_code = proc.returncode
    except subprocess.TimeoutExpired as e:
        stdout = (e.stdout or "") if isinstance(e.stdout, str) else ""
        stderr = (e.stderr or "") if isinstance(e.stderr, str) else ""
        stderr = (stderr + f"\n[baseline.py timeout after {timeout_seconds}s]").strip()
        exit_code = 124
    duration_ms = int((datetime.now(timezone.utc) - start_ts).total_seconds() * 1000)
    return exit_code, stdout, stderr, duration_ms


def command_options_from_plan(
    plan: evidence_plan.RequiredEvidencePlan,
) -> dict[str, dict[str, object]]:
    """Map plan command ids to their per-command baseline options."""
    return {
        command.id: {
            "skip_before": command.skip_before,
            "timeout_seconds": command.timeout_seconds,
            "coverage": command.coverage,
            "report": command.report,
        }
        for command in plan.commands
    }


def _build_command_metrics(
    stdout: str,
    stderr: str,
    options: dict[str, object],
    cwd: Path,
) -> dict | None:
    """Parse structured test metrics from command output.

    Best-effort: unknown runner output yields no ``metrics`` key at all
    (missing = unknown). A declared ``report`` (JUnit XML) artifact takes
    priority for counts when it exists and parses; missing or unparsable
    emits exactly one WARN and falls back to stdout parsing. A declared
    coverage artifact that is missing or unreadable only emits a WARN; it
    never blocks the snapshot. Coverage merges on top of either counts
    source.
    """
    coverage_decl = options.get("coverage")
    coverage_artifact = None
    if isinstance(coverage_decl, str) and coverage_decl.strip():
        artifact = Path(coverage_decl.strip())
        if not artifact.is_absolute():
            artifact = cwd / artifact
        if not artifact.is_file():
            print(f"WARN: coverage artifact not found: {artifact}", file=sys.stderr)
        else:
            coverage_artifact = artifact
    report_decl = options.get("report")
    report_counts = None
    if isinstance(report_decl, str) and report_decl.strip():
        report_artifact = Path(report_decl.strip())
        if not report_artifact.is_absolute():
            report_artifact = cwd / report_artifact
        if not report_artifact.is_file():
            print(
                f"WARN: report artifact not found: {report_artifact}", file=sys.stderr
            )
        else:
            report_counts = test_metrics.read_report(report_artifact)
            if report_counts is None:
                print(
                    f"WARN: report artifact unparsable: {report_artifact}",
                    file=sys.stderr,
                )
    try:
        if report_counts is not None:
            metrics = dict(report_counts)
            if coverage_artifact:
                coverage = test_metrics.read_coverage(coverage_artifact)
                if coverage:
                    metrics["coverage"] = coverage
            return metrics or None
        return test_metrics.build_metrics(
            stdout, stderr, coverage_artifact=coverage_artifact
        )
    except Exception as exc:  # defensive: metrics must never break a snapshot
        print(f"WARN: metrics parsing failed: {exc}", file=sys.stderr)
        return None


def _workspace_sha256(cwd: Path) -> str | None:
    """SHA-256 over sorted (path, content-sha256) pairs of all git-tracked files.

    Content-addressed workspace fingerprint consumed by delivery_checklist
    (before-snapshot provenance). Returns None with a stderr WARN when git is
    unavailable or the directory is not a git repository — the snapshot's
    primary function must never fail because of it.

    Note: evidence_activate intentionally overwrites this field (and its
    note) with a different change-guard hash at activation — the two
    algorithms serve different masters (provenance vs reuse detection);
    see baseline-and-gate-result-protocol.md.
    """
    try:
        listed = subprocess.run(
            ["git", "ls-files"],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=30,
        )
        if listed.returncode != 0:
            print(
                "WARN: workspace_sha256 skipped — git ls-files failed: "
                + listed.stderr.strip()[:120],
                file=sys.stderr,
            )
            return None
        digest = hashlib.sha256()
        for rel in sorted(line for line in listed.stdout.splitlines() if line):
            try:
                content = (cwd / rel).read_bytes()
            except OSError:
                continue  # vanished between listing and read — skip, not fatal
            digest.update(rel.encode("utf-8"))
            digest.update(b"\0")
            digest.update(hashlib.sha256(content).digest())
        return digest.hexdigest()
    except Exception as exc:  # timeout, missing git binary, …
        print(f"WARN: workspace_sha256 skipped — {exc}", file=sys.stderr)
        return None


def _captured_task_status(task_dir: Path) -> str | None:
    """Task status at snapshot time (checklist requires 'planning' on before)."""
    try:
        data = json.loads((task_dir / "task.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    status = data.get("status")
    return status if isinstance(status, str) else None


def snapshot(
    *,
    task_dir: Path,
    phase: str,
    commands: list[str],
    cwd: Path,
    if_missing: bool = False,
    command_templates: dict[str, str] | None = None,
    command_options: dict[str, dict[str, object]] | None = None,
    plan_sha256: str | None = None,
) -> Path:
    """Run each command, capture results, write <task-dir>/baseline/<phase>.json.

    ``command_options`` maps command ids to per-command options from the
    evidence plan (``skip_before`` / ``timeout_seconds`` / ``coverage`` /
    ``report``).
    Commands with ``skip_before`` are not executed during the before phase;
    the result is marked ``skipped`` and excluded from diff comparison.

    Each executed command entry additionally carries a ``metrics`` object
    (total/passed/failed/skipped + optional coverage) when the runner output
    is recognized; unrecognized output simply omits the key.
    """
    task_name = task_dir.name
    baseline_dir = task_dir / "baseline"
    target = baseline_dir / f"{phase}.json"
    if if_missing and target.is_file():
        return target

    baseline_dir.mkdir(parents=True, exist_ok=True)

    cmd_results: dict[str, dict] = {}
    for key in commands:
        shell_cmd = (
            command_templates[key]
            if command_templates is not None
            else DEFAULT_COMMAND_TEMPLATES.get(key, key)
        )
        options = (command_options or {}).get(key) or {}
        skip_before = options.get("skip_before") is True
        if phase == "before" and skip_before:
            cmd_results[key] = {
                "command": shell_cmd,
                "skipped": True,
                "exit_code": None,
                "failures": [],
                "duration_ms": 0,
            }
            continue
        exit_code, stdout, stderr, duration_ms = run_command(
            shell_cmd, cwd, timeout=options.get("timeout_seconds")
        )
        failures = normalize_failures(key, stdout, stderr) if exit_code != 0 else []
        if exit_code == 124:
            timeout_signature = (
                f"[timeout after "
                f"{_resolve_timeout_seconds(options.get('timeout_seconds'))}s]"
            )
            if timeout_signature not in failures:
                failures.append(timeout_signature)
        cmd_results[key] = {
            "command": shell_cmd,
            "exit_code": exit_code,
            "failures": failures,
            "duration_ms": duration_ms,
        }
        # Metrics are a test-command concept: parsing non-test output
        # (lint/typecheck prose) risks fabricating counts, so only test-like
        # command ids get parsed at all.
        if _is_test_like_key(key):
            metrics = _build_command_metrics(stdout, stderr, options, cwd)
            if metrics is not None:
                cmd_results[key]["metrics"] = metrics

    payload = {
        "schema": SCHEMA_VERSION,
        "task": task_name,
        "ts": _utc_now_iso(),
        "commands": cmd_results,
        "captured_task_status": _captured_task_status(task_dir),
        "workspace_sha256": _workspace_sha256(cwd),
        "workspace_sha256_note": (
            "SHA-256 over sorted (path, content-sha256) of all git-tracked "
            "files at snapshot time; null when git is unavailable"
        ),
    }
    if plan_sha256 is not None:
        payload["evidence_plan"] = {"sha256": plan_sha256}
        payload["plan_sha256"] = plan_sha256
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return target


def compute_diff(
    *,
    before: dict,
    after: dict,
    task: str,
) -> dict:
    """Compute new/known/resolved failures per command. Return diff payload.

    Failure signatures are prefixed with `[<command_key>] ` so dashboard can
    group by command source. Within a command, signatures are sorted for
    deterministic output. Commands skipped in either phase (skip_before) are
    excluded from comparison entirely.
    """
    new_failures: list[str] = []
    known_failures: list[str] = []
    resolved_failures: list[str] = []

    before_cmds = before.get("commands", {})
    after_cmds = after.get("commands", {})
    # Preserve first-seen order across before then after; dedupe.
    all_keys: list[str] = []
    seen_keys: set[str] = set()
    for k in [*before_cmds.keys(), *after_cmds.keys()]:
        if k not in seen_keys:
            all_keys.append(k)
            seen_keys.add(k)

    for key in all_keys:
        before_entry = before_cmds.get(key, {})
        after_entry = after_cmds.get(key, {})
        if not isinstance(before_entry, dict):
            before_entry = {}
        if not isinstance(after_entry, dict):
            after_entry = {}
        if before_entry.get("skipped") or after_entry.get("skipped"):
            continue
        b = set(before_entry.get("failures", []))
        a = set(after_entry.get("failures", []))
        for f in sorted(a - b):
            new_failures.append(f"[{key}] {f}")
        for f in sorted(a & b):
            known_failures.append(f"[{key}] {f}")
        for f in sorted(b - a):
            resolved_failures.append(f"[{key}] {f}")

    return {
        "schema": SCHEMA_VERSION,
        "task": task,
        "before": "baseline/before.json",
        "after": "baseline/after.json",
        "new_failures": new_failures,
        "known_failures": known_failures,
        "resolved_failures": resolved_failures,
        "blocking": len(new_failures) > 0,
    }


def diff(
    *,
    task_dir: Path,
) -> tuple[Path, dict]:
    """Read baseline/{before,after}.json, compute + write diff.json. Return (path, payload)."""
    task_name = task_dir.name
    base = task_dir / "baseline"
    before_path = base / "before.json"
    after_path = base / "after.json"
    if not before_path.exists():
        raise FileNotFoundError(
            f"missing baseline/before.json at {before_path}. Run `snapshot --phase before` first."
        )
    if not after_path.exists():
        raise FileNotFoundError(
            f"missing baseline/after.json at {after_path}. Run `snapshot --phase after` first."
        )

    before = json.loads(before_path.read_text(encoding="utf-8"))
    after = json.loads(after_path.read_text(encoding="utf-8"))
    payload = compute_diff(before=before, after=after, task=task_name)
    target = base / "diff.json"
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return target, payload


def cmd_snapshot(args: argparse.Namespace) -> int:
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    cwd = Path(args.cwd).resolve() if args.cwd else Path.cwd()
    command_templates: dict[str, str] | None = None
    command_options: dict[str, dict[str, object]] | None = None
    plan_sha256: str | None = None
    if args.plan:
        try:
            plan = evidence_plan.load_evidence_plan_path(Path(args.plan))
        except evidence_plan.EvidencePlanError as e:
            print(f"error: {e}", file=sys.stderr)
            return 2
        if not isinstance(plan, evidence_plan.RequiredEvidencePlan):
            print("error: not_applicable plans cannot produce snapshots", file=sys.stderr)
            return 2
        commands = [command.id for command in plan.commands]
        command_templates = {
            command.id: command.command for command in plan.commands
        }
        command_options = command_options_from_plan(plan)
        plan_sha256 = evidence_plan.canonical_plan_sha256(plan)
    else:
        commands = (
            [c.strip() for c in args.commands.split(",") if c.strip()]
            if args.commands
            else list(DEFAULT_COMMANDS)
        )
    target_before = task_dir / "baseline" / f"{args.phase}.json"
    kept_existing = args.if_missing and target_before.is_file()
    try:
        target = snapshot(
            task_dir=task_dir,
            phase=args.phase,
            commands=commands,
            cwd=cwd,
            if_missing=args.if_missing,
            command_templates=command_templates,
            command_options=command_options,
            plan_sha256=plan_sha256,
        )
    except Exception as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    action = "kept" if kept_existing else "written"
    print(f"snapshot {action} → {target}")
    return 0


def cmd_diff(args: argparse.Namespace) -> int:
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    try:
        target, payload = diff(task_dir=task_dir)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    # Print summary
    print(f"diff written → {target}")
    print(
        f"new_failures={len(payload['new_failures'])} "
        f"known_failures={len(payload['known_failures'])} "
        f"resolved_failures={len(payload['resolved_failures'])} "
        f"blocking={payload['blocking']}"
    )
    if payload["new_failures"]:
        print("\nNew failures:")
        for f in payload["new_failures"]:
            print(f"  + {f}")
    if payload["resolved_failures"]:
        print("\nResolved failures:")
        for f in payload["resolved_failures"]:
            print(f"  - {f}")
    return 1 if payload["blocking"] else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="baseline.py",
        description="Evidence Runtime v0 baseline snapshot/diff helper.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_snap = sub.add_parser("snapshot", help="Run commands and capture failures.")
    p_snap.add_argument("--task", required=True, help="Task name, relative path, or absolute path.")
    p_snap.add_argument(
        "--phase", required=True, choices=("before", "after"), help="Snapshot phase."
    )
    p_snap.add_argument(
        "--task-root",
        help=argparse.SUPPRESS,
    )
    command_source = p_snap.add_mutually_exclusive_group()
    command_source.add_argument(
        "--commands",
        help=f"Comma-separated command keys. Default: {','.join(DEFAULT_COMMANDS)}.",
    )
    command_source.add_argument(
        "--plan",
        help="Path to a required evidence-plan.json used for command IDs and values.",
    )
    p_snap.add_argument(
        "--cwd", help="Working directory to run commands in. Default: project root."
    )
    p_snap.add_argument(
        "--if-missing",
        action="store_true",
        help="Keep an existing phase snapshot and skip command execution.",
    )
    p_snap.set_defaults(func=cmd_snapshot)

    p_diff = sub.add_parser("diff", help="Compute diff from before/after snapshots.")
    p_diff.add_argument("--task", required=True, help="Task name, relative path, or absolute path.")
    p_diff.add_argument(
        "--task-root",
        help=argparse.SUPPRESS,
    )
    p_diff.set_defaults(func=cmd_diff)
    return parser


def main(argv: list[str] | None = None) -> int:
    task_resolver.force_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
