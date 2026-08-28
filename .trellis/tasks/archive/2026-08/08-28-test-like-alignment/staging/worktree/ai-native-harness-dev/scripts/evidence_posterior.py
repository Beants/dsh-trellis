#!/usr/bin/env python3
"""evidence_posterior.py — Evidence attribution ledger (read-only consumer).

Reads ``<task>/gate-result.jsonl`` and aggregates pass/fail outcomes per gate
id and per evidence token into a Beta posterior, then writes
``<task>/attribution.json`` atomically (tmp + os.replace). This script is a
READ-ONLY consumer of gate-result.jsonl: it never modifies any existing file;
the only write is attribution.json.

Usage:
    python3 evidence_posterior.py --task <task-dir-or-id> [--task-root <path>]
                                  [--markdown] [--min-events N]

Exit codes:
    0  success (including empty/missing gate-result.jsonl → empty aggregates)
    2  bad arguments (--min-events not a positive int) or task unresolvable

Schema reference: `.trellis/spec/guides/attribution-protocol.md`.
Aggregation whitelist mirrors the JS-side normalizeGateEvent drop behavior:
lines whose status is outside {pass,fail,warn,skipped} are counted as skipped
lines, never into the aggregate.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import task_resolver

SCHEMA_VERSION = 1

VALID_STATUSES = ("pass", "fail", "warn", "skipped")


def _new_stat() -> dict:
    return {"n": 0, "pass": 0, "fail": 0, "warn": 0, "skipped": 0}


def _bump(stat: dict, status: str) -> None:
    stat["n"] += 1
    stat[status] += 1


def aggregate(events: list[dict]) -> dict[str, dict]:
    """Group events by their `gate` field: key → {n,pass,fail,warn,skipped}."""
    groups: dict[str, dict] = {}
    for event in events:
        gate = event.get("gate")
        if not isinstance(gate, str) or not gate:
            continue
        groups.setdefault(gate, _new_stat())
        _bump(groups[gate], event["status"])
    return groups


def evidence_tokens(events: list[dict]) -> dict[str, dict]:
    """Group events by each non-empty string in their `evidence` array."""
    groups: dict[str, dict] = {}
    for event in events:
        tokens = event.get("evidence")
        if not isinstance(tokens, list):
            continue
        seen: set[str] = set()
        for token in tokens:
            if not isinstance(token, str) or not token or token in seen:
                continue
            seen.add(token)
            groups.setdefault(token, _new_stat())
            _bump(groups[token], event["status"])
    return groups


def posterior(stat: dict) -> dict:
    """Beta(1,1)-prior posterior from a {pass,fail,...} stat.

    α = pass+1, β = fail+1; only pass/fail drive the posterior — warn/skipped
    stay as raw counts.
    """
    alpha = stat.get("pass", 0) + 1
    beta = stat.get("fail", 0) + 1
    total = alpha + beta
    mean = alpha / total
    variance = (alpha * beta) / ((total ** 2) * (total + 1))
    sd = math.sqrt(variance)
    return {
        "posteriorMean": mean,
        "posteriorSd": sd,
        "ess": total,
        "conservativeScore": mean - sd,
    }


def load_events(task_dir: Path) -> tuple[list[dict], int]:
    """Parse gate-result.jsonl → (events, skippedLines).

    Malformed JSON lines AND lines with out-of-whitelist status are skipped and
    counted (mirrors normalizeGateEvent drop behavior on the JS side).
    """
    path = task_dir / "gate-result.jsonl"
    if not path.is_file():
        return [], 0
    events: list[dict] = []
    skipped = 0
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                skipped += 1
                continue
            if not isinstance(event, dict) or event.get("status") not in VALID_STATUSES:
                skipped += 1
                continue
            events.append(event)
    return events, skipped


def build_attribution(
    *,
    task_name: str,
    events: list[dict],
    skipped_lines: int,
    min_events: int,
) -> dict:
    by_gate = aggregate(events)
    by_evidence = evidence_tokens(events)
    if min_events > 1:
        by_gate = {k: v for k, v in by_gate.items() if v["n"] >= min_events}
        by_evidence = {k: v for k, v in by_evidence.items() if v["n"] >= min_events}
    groups = {"byGate": by_gate, "byEvidence": by_evidence}
    enriched = {
        name: {key: {**stat, **posterior(stat)} for key, stat in table.items()}
        for name, table in groups.items()
    }
    return {
        "schema": SCHEMA_VERSION,
        "task": task_name,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "eventCount": len(events),
        "skippedLines": skipped_lines,
        "byGate": enriched["byGate"],
        "byEvidence": enriched["byEvidence"],
    }


def render_markdown(attribution: dict) -> str:
    lines = [
        "# Evidence Attribution",
        "",
        f"task: {attribution['task']} | events: {attribution['eventCount']}"
        f" | skippedLines: {attribution['skippedLines']}",
        "",
        "| gate | n | pass | fail | warn | skipped | mean | conservative |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for gate, stat in sorted(attribution["byGate"].items()):
        lines.append(
            f"| {gate} | {stat['n']} | {stat['pass']} | {stat['fail']} "
            f"| {stat['warn']} | {stat['skipped']} "
            f"| {round(stat['posteriorMean'], 3)} "
            f"| {round(stat['conservativeScore'], 3)} |"
        )
    return "\n".join(lines)


def write_attribution(task_dir: Path, attribution: dict) -> Path:
    """Atomic write (tmp + os.replace), same pattern as report_store.py."""
    target = task_dir / "attribution.json"
    tmp_path = target.with_name(target.name + ".tmp")
    tmp_path.write_text(
        json.dumps(attribution, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    os.replace(tmp_path, target)
    return target


def cmd_run(args: argparse.Namespace) -> int:
    try:
        tasks_dir = (
            Path(args.task_root) / ".trellis" / "tasks"
            if args.task_root
            else None
        )
        task_dir = task_resolver.resolve_task_dir(args.task, tasks_dir=tasks_dir)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    events, skipped = load_events(task_dir)
    attribution = build_attribution(
        task_name=task_dir.name,
        events=events,
        skipped_lines=skipped,
        min_events=args.min_events,
    )

    if args.markdown:
        print(render_markdown(attribution))
        return 0

    written = write_attribution(task_dir, attribution)
    print(f"wrote → {written} (events={attribution['eventCount']},"
          f" skippedLines={attribution['skippedLines']})")
    return 0


def _positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError:
        raise argparse.ArgumentTypeError(f"--min-events must be a positive int, got {value!r}")
    if parsed < 1:
        raise argparse.ArgumentTypeError(f"--min-events must be >= 1, got {parsed}")
    return parsed


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="evidence_posterior.py",
        description=(
            "Aggregate gate-result.jsonl into a Beta-posterior attribution "
            f"ledger (attribution.json). Read-only consumer; exit 2 on bad args/task."
        ),
    )
    parser.add_argument("--task", required=True,
                        help="Task name, relative path, or absolute path.")
    parser.add_argument("--task-root", help="Project root override (default: auto-detect).")
    parser.add_argument("--markdown", action="store_true",
                        help="Print a human-readable table to stdout; write no files.")
    parser.add_argument("--min-events", type=_positive_int, default=1,
                        help="Drop groups with fewer than N events (default 1 = no filter).")
    parser.set_defaults(func=cmd_run)
    return parser


def main(argv: list[str] | None = None) -> int:
    task_resolver.force_utf8_stdio()
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
