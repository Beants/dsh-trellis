#!/usr/bin/env python3
"""readiness_check.py — recompute workflow 1.5 exit conditions from primary facts.

Workflow 1.5 is Phase 1's exit checklist. This script recomputes each row
from the authoritative artifacts (task.json / files / gate-result.jsonl)
and appends ONE event (phase=plan, gate=readiness) per run — an append-only
event, never a derived snapshot file. Invoked automatically at the end of a
successful evidence_activate.py activation, and runnable standalone any time.

Exit codes: 0 = pass, 1 = fail, 2 = input error.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import evidence_plan
import gate_result
import task_resolver


def _jsonl_real_entries(path: Path) -> bool:
    """≥1 non-empty line that is not a seed ``_example`` row.

    Mirrors delivery_checklist's filter verbatim: the seed row a fresh
    ``task.py create`` writes must never count as curated context.
    """
    if not path.is_file():
        return False
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped and '"_example"' not in stripped:
            return True
    return False


def _read_gate_events(task_dir: Path) -> list[dict]:
    path = task_dir / "gate-result.jsonl"
    if not path.is_file():
        return []
    events: list[dict] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return events


def check_readiness(task_dir: Path) -> tuple[bool, list[str], list[str]]:
    """Recompute the 1.5 rows from primary facts.

    Returns ``(passed, missing, warnings)``; ``missing`` rows are hard 1.5
    conditions, ``warnings`` are recommended-only (research/).
    """
    missing: list[str] = []
    warnings: list[str] = []
    try:
        data = json.loads((task_dir / "task.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise evidence_plan.EvidencePlanError(f"task.json unreadable: {exc}") from exc
    if not isinstance(data, dict):
        raise evidence_plan.EvidencePlanError("task.json must be a JSON object")

    if not (task_dir / "prd.md").is_file():
        missing.append("prd.md missing")

    meta = data.get("meta")
    if not (isinstance(meta, dict) and meta.get("prd_confirmed")):
        missing.append("meta.prd_confirmed not set")

    try:
        plan = evidence_plan.load_evidence_plan(task_dir)
    except evidence_plan.EvidencePlanError as exc:
        plan = None
        missing.append(f"evidence-plan.json invalid: {exc}")

    status = data.get("status")
    if status != "in_progress":
        missing.append(f"status is {status!r}, expected 'in_progress'")

    events = _read_gate_events(task_dir)
    skipped = any(
        isinstance(e, dict)
        and e.get("gate") == "baseline"
        and e.get("status") == "skipped"
        and not e.get("hard")
        and e.get("command") == ""
        for e in events
    )
    has_before = (task_dir / "baseline" / "before.json").is_file()
    if isinstance(plan, evidence_plan.RequiredEvidencePlan) and not has_before:
        missing.append("baseline/before.json missing (required plan)")
    if isinstance(plan, evidence_plan.NotApplicableEvidencePlan) and not skipped:
        missing.append("not_applicable skipped gate event missing")

    # Complex-task rows use delivery_checklist's caliber: design.md's
    # presence IS the complexity signal.
    if (task_dir / "design.md").is_file() and not (task_dir / "implement.md").is_file():
        missing.append("implement.md missing (complex task)")

    if not any((task_dir / "research").glob("*")):
        warnings.append("research/ has no artifact (recommended, not blocking)")

    # Platform-conditional row (1.5): sub-agent-capable platforms seed these
    # files on `task.py create`, so file presence is the applicability
    # signal. Inline platforms never receive them — skip, don't fail.
    for name in ("implement.jsonl", "check.jsonl"):
        path = task_dir / name
        if not path.is_file():
            warnings.append(f"{name} absent (inline platform — row skipped)")
        elif not _jsonl_real_entries(path):
            missing.append(f"{name} has no real entries (seed _example only)")

    return (not missing), missing, warnings


def record_readiness_event(task_dir: Path) -> int:
    """Recompute 1.5 and append one ``gate=readiness`` event. Returns exit code."""
    try:
        passed, missing, warnings = check_readiness(task_dir)
    except evidence_plan.EvidencePlanError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if passed:
        summary = "1.5 all hard conditions met"
        status = "pass"
    else:
        summary = "1.5 unmet: " + "; ".join(missing)
        status = "fail"
    if warnings:
        summary += "; warn: " + "; ".join(warnings)

    event = gate_result.build_event(
        task=task_dir.name,
        phase="plan",
        gate="readiness",
        status=status,
        command="",
        duration_ms=0,
        hard=None,  # DEFAULT_HARD_BY_GATE: readiness is soft by design
        summary=summary,
        evidence=["prd.md", "task.json", "evidence-plan.json"],
        new_failures=0,
    )
    gate_result.append_event(task_dir=task_dir, event=event)
    print(("PASS: " if passed else "FAIL: ") + summary)
    return 0 if passed else 1


def build_parser() -> argparse.ArgumentParser:
    """Build the command-line parser."""
    parser = argparse.ArgumentParser(
        description=(
            "Recompute workflow 1.5 exit conditions and append one "
            "gate=readiness event to gate-result.jsonl."
        )
    )
    parser.add_argument("--task", required=True, help="Task name or directory")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Run the readiness check CLI."""
    args = build_parser().parse_args(argv)
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except Exception as exc:  # resolver error shapes vary; normalize to 2
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return record_readiness_event(task_dir)


if __name__ == "__main__":
    sys.exit(main())
