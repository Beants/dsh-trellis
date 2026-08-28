#!/usr/bin/env python3
"""report_store.py — maintain the per-task ``report.json`` projection.

The Harness workflow instructs the agent to run this script at lifecycle
nodes so that ``.trellis/tasks/<task-dir>/report.json`` stays in sync with
``task.json`` without any Trellis kernel changes.  ``report.json`` is a
read-side projection for collectors and dashboards (see the
``task-report-collector`` skill); this script never writes to ``task.json``.

Subcommands:

- ``start <task>`` — initialize/fill report.json fields (idempotent: a
  second run only fills missing fields, never overwrites existing ones).
- ``record-check <task>`` — rebuild ``testStats`` from the append-only
  ``gate-result.jsonl`` facts (runs with structured metrics) plus baseline
  before/after snapshots (addedCases); falls back to the legacy
  ``task.json.quality_checks`` read when no jsonl runs exist. Also merges
  ``fixEvents`` from ``task.json`` (defensive reads; missing or oddly
  shaped fields are skipped, not fatal).
- ``finish <task>`` — write ``taskEndTime`` from ``completedAtIso``
  (null when absent; aborted detection is left to consumers) and compute
  ``durationMs`` wall-clock when both endpoints are known.

Exit codes: 0 on success (absent optional fields are skipped silently to
avoid noise on tasks that have not run checks yet; anomalies such as
corrupt files only emit WARN); 2 on argument errors (unresolvable task,
bad subcommand).  Writes are atomic (tmp + rename) and a corrupt
``report.json`` self-heals on next run.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

import task_resolver
import lifecycle_log

REPORT_FILENAME = "report.json"
SCHEMA_VERSION = 1
VALID_FIX_KINDS = ("test_failure", "review_issue", "other")

# Gate ids whose events carry test-run semantics. Mirrors baseline.py's
# _TEST_LIKE_KEYS plus every explicit ``test*`` gate enum value.
_TEST_LIKE_GATES = ("unit", "api", "e2e", "integration", "pyunit")


def _warn(message: str) -> None:
    print(f"WARN: {message}", file=sys.stderr)


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat()


def _load_json(path: Path, *, on_corrupt: str = "rebuilding") -> dict | None:
    """Load a JSON object from *path*; WARN and return None when unreadable."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        _warn(f"{path.name} is unreadable: {exc}; {on_corrupt}")
        return None
    except json.JSONDecodeError as exc:
        _warn(f"{path.name} is corrupt ({exc}); {on_corrupt}")
        return None
    if not isinstance(data, dict):
        _warn(f"{path.name} is not a JSON object; {on_corrupt}")
        return None
    return data


def _atomic_write_json(path: Path, payload: dict) -> None:
    tmp_path = path.with_name(path.name + ".tmp")
    tmp_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    os.replace(tmp_path, path)


def _load_report(task_dir: Path) -> dict:
    report_path = task_dir / REPORT_FILENAME
    if report_path.is_file():
        report = _load_json(report_path)
        if report is not None:
            return report
    return {}


def _save_report(task_dir: Path, report: dict) -> Path:
    report_path = task_dir / REPORT_FILENAME
    try:
        _atomic_write_json(report_path, report)
    except OSError as exc:
        _warn(f"could not write {report_path}: {exc}")
    return report_path


def normalize_remote_url(url: str | None) -> str | None:
    """Normalize a git remote URL to a credential-free https form."""
    url = (url or "").strip()
    if not url:
        return None
    # scp-like syntax: git@host:group/repo.git
    if re.match(r"^[^/:]+@[^/:]+:", url):
        user_host, _, path = url.partition(":")
        host = user_host.split("@", 1)[1]
        url = f"https://{host}/{path.lstrip('/')}"
    else:
        parsed = urlsplit(url)
        if parsed.scheme in ("ssh", "git", "git+ssh", "http", "https"):
            default_ports = {"ssh": 22, "git": 22, "git+ssh": 22, "http": 80, "https": 443}
            scheme = "https" if parsed.scheme in ("ssh", "git", "git+ssh") else parsed.scheme
            netloc = parsed.hostname or ""
            if parsed.port is not None and parsed.port != default_ports.get(parsed.scheme):
                netloc = f"{netloc}:{parsed.port}"
            url = f"{scheme}://{netloc}{parsed.path}"
        # unknown scheme (e.g. local path): keep as-is below
    if url.endswith(".git"):
        url = url[: -len(".git")]
    url = url.rstrip("/")
    return url or None


def _project_url(project_root: Path) -> str | None:
    result = subprocess.run(
        ["git", "remote", "get-url", "origin"],
        cwd=str(project_root),
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        _warn("git origin remote unavailable; projectUrl left null")
        return None
    raw = result.stdout.decode("utf-8", errors="replace").strip()
    return normalize_remote_url(raw)


def _reporter(project_root: Path, task_data: dict, *, warn: bool = True) -> str | None:
    developer_file = project_root / ".trellis" / ".developer"
    try:
        name = developer_file.read_text(encoding="utf-8").strip()
    except OSError:
        name = ""
    if name:
        return name
    for key in ("reporter", "developer", "assignee", "owner"):
        value = task_data.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    if warn:
        _warn("no reporter found (.trellis/.developer or task.json)")
    return None


def _fill(report: dict, key: str, value: object) -> None:
    """Fill *key* only when missing or null (idempotent start)."""
    if report.get(key) is None:
        report[key] = value


def _string_or_none(value: object) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def cmd_start(task_dir: Path) -> int:
    task_data = _load_json(
        task_dir / "task.json",
        on_corrupt="skipping task.json projection this round",
    ) or {}
    project_root = task_dir.parent.parent.parent

    report = _load_report(task_dir)
    _fill(report, "schemaVersion", SCHEMA_VERSION)
    _fill(report, "taskNo", task_dir.name)
    _fill(report, "projectUrl", _project_url(project_root))
    _fill(report, "reporter", _reporter(project_root, task_data))
    _fill(report, "taskDescription", _string_or_none(task_data.get("title")))

    start_time = task_data.get("startedAt")
    if start_time is None:
        start_time = task_data.get("started_at")
    start_time = _string_or_none(start_time)
    if start_time is None:
        _warn(f"task.json has no startedAt; taskStartTime left null")
    _fill(report, "taskStartTime", start_time)

    _fill(report, "taskEndTime", None)
    if not isinstance(report.get("testStats"), dict):
        _fill(report, "testStats", {})
    if not isinstance(report.get("fixEvents"), list):
        _fill(report, "fixEvents", [])
    if not isinstance(report.get("extra"), dict):
        _fill(report, "extra", {})

    report_path = _save_report(task_dir, report)
    print(json.dumps({"ok": True, "command": "start", "report": str(report_path)}))
    return 0


def _extract_test_stats(task_data: dict) -> dict:
    """Pull the three-level testStats shape out of ``quality_checks``."""
    qc = task_data.get("quality_checks")
    if not isinstance(qc, dict):
        if qc is not None:
            _warn("quality_checks has unexpected shape; skipping testStats")
        return {}
    source = qc.get("testStats") if isinstance(qc.get("testStats"), dict) else qc

    stats: dict = {}
    total = source.get("totalCases")
    if isinstance(total, int) and not isinstance(total, bool):
        stats["totalCases"] = total
    by_suite = source.get("bySuite")
    if isinstance(by_suite, dict):
        stats["bySuite"] = by_suite
    runs = source.get("runs")
    if isinstance(runs, list):
        stats["runs"] = runs
    return stats


def _is_test_like_gate(gate: object) -> bool:
    if not isinstance(gate, str):
        return False
    lowered = gate.lower()
    # Substring rule, single-sourced from baseline.py's _is_test_like_key:
    # "test" anywhere in the id counts (e.g. "skill-tests"), not just a prefix.
    return lowered in _TEST_LIKE_GATES or "test" in lowered


def _parse_ts(value: object) -> datetime | None:
    """Parse an ISO8601 timestamp; tolerate trailing Z on pre-3.11 Pythons.

    Naive values (no timezone offset) are assumed UTC so the result always
    compares safely against aware datetimes.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def _read_gate_result_events(task_dir: Path) -> list[dict]:
    """Read gate-result.jsonl defensively; corrupt lines are skipped."""
    path = task_dir / "gate-result.jsonl"
    if not path.is_file():
        return []
    events: list[dict] = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            data = json.loads(stripped)
        except json.JSONDecodeError:
            _warn("gate-result.jsonl has a corrupt line; skipping it")
            continue
        if isinstance(data, dict):
            events.append(data)
    return events


def _run_entry_from_event(event: dict) -> dict | None:
    """Project one gate event with metrics into a run record."""
    metrics = event.get("metrics")
    if not isinstance(metrics, dict):
        return None
    run: dict = {
        "ts": event.get("ts") if isinstance(event.get("ts"), str) else "",
        "suite": event.get("gate") if isinstance(event.get("gate"), str) else "",
    }
    for key in ("total", "passed", "failed", "skipped"):
        value = metrics.get(key)
        if isinstance(value, int) and not isinstance(value, bool):
            run[key] = value
    duration = event.get("duration_ms")
    if isinstance(duration, int) and not isinstance(duration, bool) and duration >= 0:
        run["duration_ms"] = duration
    coverage = metrics.get("coverage")
    if isinstance(coverage, dict) and coverage:
        run["coverage"] = coverage
    # Provenance passthrough: events written before metrics_source existed
    # simply omit the key (missing = unknown; never fabricated).
    metrics_source = event.get("metrics_source")
    if isinstance(metrics_source, str) and metrics_source:
        run["metrics_source"] = metrics_source
    return run


def _is_test_like_command(key: object) -> bool:
    """Mirror baseline.py's test-like rule for baseline command ids."""
    if not isinstance(key, str):
        return False
    lowered = key.lower()
    return lowered in _TEST_LIKE_GATES or "test" in lowered


def _compute_added_cases(
    task_dir: Path,
) -> tuple[dict[str, int] | None, dict[str, dict[str, int]] | None]:
    """Compute per-suite added case counts and raw before/after totals.

    Only test-like command keys participate — non-test commands must never
    produce addedCases facts, even if their output was misparsed upstream.
    Returns ``(added, totals)``; a suite enters both maps only when BOTH
    snapshots' ``metrics.total`` are non-negative ints (the same condition
    as ``addedCases``), so ``totals`` is the raw-pair companion that keeps
    readers from misreading a net diff as "newly added cases". Either map
    is ``None`` when empty.
    """
    baseline_dir = task_dir / "baseline"
    before = _load_json(
        baseline_dir / "before.json", on_corrupt="skipping addedCases"
    ) or {}
    after = _load_json(
        baseline_dir / "after.json", on_corrupt="skipping addedCases"
    ) or {}
    before_cmds = before.get("commands")
    after_cmds = after.get("commands")
    if not isinstance(before_cmds, dict) or not isinstance(after_cmds, dict):
        return None, None
    added: dict[str, int] = {}
    totals: dict[str, dict[str, int]] = {}
    for key, after_entry in after_cmds.items():
        if not _is_test_like_command(key):
            continue
        before_entry = before_cmds.get(key)
        if not isinstance(before_entry, dict):
            continue
        after_metrics = after_entry.get("metrics")
        before_metrics = before_entry.get("metrics")
        if not isinstance(after_metrics, dict) or not isinstance(before_metrics, dict):
            continue
        after_total = after_metrics.get("total")
        before_total = before_metrics.get("total")
        if (
            isinstance(after_total, int)
            and not isinstance(after_total, bool)
            and isinstance(before_total, int)
            and not isinstance(before_total, bool)
        ):
            added[key] = after_total - before_total
            totals[key] = {"before": before_total, "after": after_total}
    return added or None, totals or None


def _rebuild_test_stats(task_dir: Path) -> dict:
    """Rebuild testStats from append-only facts; {} when nothing is known.

    Runs come from test-like gate events carrying structured metrics; the
    bySuite/totalCases view reflects each suite's most recent run. addedCases
    come from baseline before/after snapshots (after.total - before.total),
    with caseTotals carrying the raw before/after totals alongside so the
    net diff cannot be misread as "newly added cases".
    """
    runs: list[dict] = []
    for event in _read_gate_result_events(task_dir):
        if not _is_test_like_gate(event.get("gate")):
            continue
        entry = _run_entry_from_event(event)
        if entry is not None:
            runs.append(entry)
    if not runs:
        return {}

    runs.sort(
        key=lambda run: (_parse_ts(run["ts"]) or datetime.min.replace(tzinfo=timezone.utc), run["ts"])
    )
    by_suite: dict[str, int] = {}
    for run in runs:
        if run["suite"] and isinstance(run.get("total"), int):
            by_suite[run["suite"]] = run["total"]
    stats: dict = {"runs": runs}
    if by_suite:
        stats["bySuite"] = by_suite
        stats["totalCases"] = sum(
            total for total in by_suite.values() if isinstance(total, int)
        )
    added, totals = _compute_added_cases(task_dir)
    if added is not None:
        stats["addedCases"] = added
    if totals is not None:
        stats["caseTotals"] = totals
    return stats


def _rebuild_lifecycle(task_dir: Path) -> dict:
    """Aggregate lifecycle-events.jsonl into the report ``lifecycle`` view.

    Full rebuild on every call (idempotent). Sections without data are
    omitted; returns {} when no events exist.
    """
    events = lifecycle_log.read_events(task_dir)
    if not events:
        return {}

    anchors: dict[str, int] = {}
    roles: dict[str, int] = {}
    dispatch_total = 0
    blocked = 0
    verdicts: list[dict] = []
    phases: list[dict] = []
    channels: dict[str, int] = {}

    for event in events:
        kind = event.get("kind")
        ts = event.get("ts") if isinstance(event.get("ts"), str) else ""
        if kind == "human-gate":
            anchor = event.get("anchor")
            anchor = anchor if isinstance(anchor, str) and anchor else "other"
            anchors[anchor] = anchors.get(anchor, 0) + 1
        elif kind == "dispatch":
            dispatch_total += 1
            role = event.get("role")
            role = role if isinstance(role, str) and role else "unknown"
            roles[role] = roles.get(role, 0) + 1
            if event.get("status") in ("BLOCKED", "NEEDS_CONTEXT"):
                blocked += 1
        elif kind == "review-verdict":
            entry: dict = {"verdict": event.get("verdict"), "ts": ts}
            if isinstance(event.get("mode"), str):
                entry["mode"] = event["mode"]
            verdicts.append(entry)
        elif kind == "phase-transition":
            status = event.get("toStatus") or event.get("fromStatus")
            if isinstance(status, str) and status:
                phases.append({"status": status, "enteredAt": ts})
        elif kind == "consult":
            channel = event.get("channel")
            channel = channel if isinstance(channel, str) and channel else "unknown"
            channels[channel] = channels.get(channel, 0) + 1

    out: dict = {}
    if anchors:
        out["humanGates"] = {"total": sum(anchors.values()), "byAnchor": anchors}
    if dispatch_total:
        out["dispatches"] = {
            "total": dispatch_total,
            "byRole": roles,
            "blocked": blocked,
        }
    if verdicts:
        out["reviewVerdicts"] = verdicts
    if phases:
        out["phases"] = phases
    if channels:
        out["consults"] = {"byChannel": channels}
    return out


def _normalize_fix_kind(value: object) -> str:
    text = str(value or "").lower()
    if "test" in text:
        return "test_failure"
    if "review" in text:
        return "review_issue"
    return "other"


def _normalize_fix_event(
    item: object, reporter: str | None
) -> tuple[dict, tuple] | None:
    """Normalize one raw fix event; returns (event, stable dedup key).

    Events without a timestamp get a synthesized ``ts`` (marked
    ``tsDerived``) but their dedup key uses ``None`` for ts, so repeated
    record-check runs do not inflate fixEvents.
    """
    if not isinstance(item, dict):
        return None
    ts = item.get("ts") or item.get("timestamp") or item.get("at")
    detail = item.get("detail") or item.get("summary") or item.get("message")
    raw_ts = _string_or_none(ts)
    event = {
        "ts": raw_ts or _now_iso(),
        "kind": _normalize_fix_kind(item.get("kind") or item.get("type")),
        "detail": _string_or_none(detail) or "",
        "fixer": _string_or_none(item.get("fixer") or item.get("by")) or reporter,
    }
    if raw_ts is None:
        event["tsDerived"] = True
    return event, (raw_ts, event["kind"], event["detail"])


def _extract_fix_events(
    task_data: dict, reporter: str | None
) -> tuple[list[tuple[dict, tuple]], int | None]:
    """Best-effort extraction of fix events; returns ((event, key) list, fix_rounds)."""
    for key in ("fix_rounds", "fixEvents", "fix_events"):
        if key in task_data:
            source = task_data[key]
            break
    else:
        return [], None

    if isinstance(source, int) and not isinstance(source, bool):
        return [], source
    if isinstance(source, dict):
        rounds = source.get("count")
        source = source.get("events", [])
        if isinstance(source, int):
            return [], rounds if isinstance(rounds, int) else source
    if not isinstance(source, list):
        _warn("fix event source has unexpected shape; skipping fixEvents")
        return [], None

    events = [
        normalized
        for normalized in (
            _normalize_fix_event(item, reporter) for item in source
        )
        if normalized is not None
    ]
    return events, None


def cmd_record_check(task_dir: Path) -> int:
    task_data = _load_json(
        task_dir / "task.json",
        on_corrupt="skipping task.json projection this round",
    ) or {}
    report = _load_report(task_dir)
    project_root = task_dir.parent.parent.parent
    reporter = _reporter(project_root, task_data, warn=False)

    stats = _rebuild_test_stats(task_dir)
    if not stats:
        # Legacy fallback: no jsonl runs known — try task.json quality_checks.
        stats = _extract_test_stats(task_data)
    if stats:
        test_stats = report.get("testStats")
        if not isinstance(test_stats, dict):
            test_stats = {}
        if "totalCases" in stats:
            test_stats["totalCases"] = stats["totalCases"]
        if isinstance(stats.get("bySuite"), dict):
            test_stats["bySuite"] = stats["bySuite"]
        if isinstance(stats.get("runs"), list):
            test_stats["runs"] = stats["runs"]
        if isinstance(stats.get("addedCases"), dict):
            test_stats["addedCases"] = stats["addedCases"]
        if isinstance(stats.get("caseTotals"), dict):
            test_stats["caseTotals"] = stats["caseTotals"]
        report["testStats"] = test_stats

    events, fix_rounds = _extract_fix_events(task_data, reporter)
    if events:
        existing = report.get("fixEvents")
        if not isinstance(existing, list):
            existing = []

        def _dedup_key(entry: dict) -> tuple:
            ts = None if entry.get("tsDerived") else entry.get("ts")
            return (ts, entry.get("kind"), entry.get("detail"))

        seen = {_dedup_key(e) for e in existing if isinstance(e, dict)}
        for event, key in events:
            if key not in seen:
                existing.append(event)
                seen.add(key)
        report["fixEvents"] = existing
    if fix_rounds is not None:
        extra = report.get("extra")
        if not isinstance(extra, dict):
            extra = {}
        extra["fixRounds"] = fix_rounds
        report["extra"] = extra

    lifecycle = _rebuild_lifecycle(task_dir)
    if lifecycle:
        report["lifecycle"] = lifecycle

    report_path = _save_report(task_dir, report)
    print(json.dumps({"ok": True, "command": "record-check", "report": str(report_path)}))
    return 0


def cmd_finish(task_dir: Path) -> int:
    task_data = _load_json(
        task_dir / "task.json",
        on_corrupt="skipping task.json projection this round",
    ) or {}
    report = _load_report(task_dir)

    end_time = task_data.get("completedAtIso")
    if end_time is None:
        end_time = task_data.get("completed_at_iso")
    end_time = _string_or_none(end_time)
    if end_time is None:
        _warn("task.json has no completedAtIso; taskEndTime set to null")
    report["taskEndTime"] = end_time

    # Wall-clock duration when both endpoints are known (missing stays absent).
    start_ts = _parse_ts(report.get("taskStartTime"))
    end_ts = _parse_ts(end_time)
    if start_ts is not None and end_ts is not None and end_ts >= start_ts:
        report["durationMs"] = int((end_ts - start_ts).total_seconds() * 1000)

    lifecycle = _rebuild_lifecycle(task_dir)
    if lifecycle:
        report["lifecycle"] = lifecycle

    report_path = _save_report(task_dir, report)
    print(json.dumps({"ok": True, "command": "finish", "report": str(report_path)}))
    return 0


COMMANDS = {
    "start": cmd_start,
    "record-check": cmd_record_check,
    "finish": cmd_finish,
}


def build_parser() -> argparse.ArgumentParser:
    """Build the command-line parser."""
    parser = argparse.ArgumentParser(
        description="Maintain the per-task report.json projection."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)
    for name, handler in COMMANDS.items():
        sub = subparsers.add_parser(name, help=handler.__doc__)
        sub.add_argument("task", help="Task name or directory")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Run the report store CLI."""
    args = build_parser().parse_args(argv)
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return COMMANDS[args.command](task_dir)


if __name__ == "__main__":
    sys.exit(main())
