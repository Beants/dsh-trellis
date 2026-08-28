#!/usr/bin/env python3
"""gate_ac_checklist.py — Acceptance-criteria checkbox gate.

Checks that every acceptance-criteria checkbox in the task's prd.md is
checked, upgrading "task done" from file-existence evidence to
content-level evidence. On success, records an ISO timestamp in
task.json ``meta.ac_checked_at`` (same pattern as ``meta.prd_confirmed``
in gate_prd_confirm.py).

Usage:
    python3 scripts/gate_ac_checklist.py --task <task-dir>
        # Parse prd.md AC checkboxes; exit 0 only when all are checked
        # (writes meta.ac_checked_at); exit 1 with the unchecked list.

    python3 scripts/gate_ac_checklist.py --task <task-dir> --status
        # Read-only: check meta.ac_checked_at is not older than prd.md
        # mtime (staleness semantics mirror gate_prd_confirm --status).

The checkbox parsing pattern (three-state ``- [ ]``/``- [x]``/``- [X]``
recognition, CRLF tolerance, fenced-code-block skipping via a ``` state
machine, and per-line truncation) is borrowed from
QianziTech/dsh-trellis-dashboard (MIT license).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import task_resolver

TASK_JSON = "task.json"
PRD_MD = "prd.md"
TRUNCATE = 120

# Three-state Markdown checkbox; tolerates leading whitespace, `-`/`*`
# bullets, and CRLF line endings (the \r is stripped before matching).
CHECKBOX_RE = re.compile(r"^\s*[-*]\s*\[( |x|X)\]\s*(.+)$")


def _parse_ac(text: str) -> list[tuple[bool, str]]:
    """Parse AC checkboxes from *text* into ``(checked, label)`` pairs.

    Lines inside fenced code blocks (``` state machine) are skipped so
    that code samples containing checkbox-looking lines never count as
    acceptance criteria.
    """
    items: list[tuple[bool, str]] = []
    in_fence = False
    for raw in text.splitlines():
        line = raw.rstrip("\r")
        if line.strip().startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        match = CHECKBOX_RE.match(line)
        if match:
            items.append((match.group(1).lower() == "x", match.group(2).strip()))
    return items


def _read_task_json(task_dir: Path) -> dict:
    p = task_dir / TASK_JSON
    if not p.is_file():
        print(f"Error: {p} not found", file=sys.stderr)
        sys.exit(1)
    return json.loads(p.read_text(encoding="utf-8"))


def _write_task_json(task_dir: Path, data: dict) -> None:
    p = task_dir / TASK_JSON
    p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _parse_timestamp(value: str) -> datetime:
    """Parse an ISO 8601 string into an aware UTC datetime."""
    ts = datetime.fromisoformat(value)
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts.astimezone(timezone.utc)


def is_stale(checked_at: str, prd_path: Path) -> bool:
    """True when *checked_at* predates prd.md's mtime.

    Raises ``ValueError`` when *checked_at* is not a valid ISO timestamp.
    The mtime is truncated to whole seconds because recorded timestamps
    use ``timespec="seconds"`` (sub-second prd writes must not read as
    newer than a check performed within the same second).
    """
    prd_mtime = datetime.fromtimestamp(
        prd_path.stat().st_mtime, tz=timezone.utc
    ).replace(microsecond=0)
    return _parse_timestamp(checked_at) < prd_mtime


def main() -> int:
    task_resolver.force_utf8_stdio()
    parser = argparse.ArgumentParser(description="Acceptance-criteria checkbox gate")
    parser.add_argument("--task", required=True, help="Task name, relative path, or absolute path.")
    parser.add_argument("--status", action="store_true", help="Read-only staleness check of meta.ac_checked_at vs prd.md mtime")
    args = parser.parse_args()

    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1

    data = _read_task_json(task_dir)
    meta = data.setdefault("meta", {})
    prd_path = task_dir / PRD_MD

    # Read-only staleness check: no parsing, no writing.
    if args.status:
        checked_at = meta.get("ac_checked_at")
        if not checked_at:
            print("NOT_CHECKED")
            return 1
        if not prd_path.is_file():
            print(f"Error: {prd_path} not found", file=sys.stderr)
            return 1
        try:
            stale = is_stale(str(checked_at), prd_path)
        except ValueError:
            print(f"Error: meta.ac_checked_at is not a valid ISO timestamp: {checked_at!r}", file=sys.stderr)
            return 1
        if stale:
            print(f"STALE: prd.md modified after last AC check ({checked_at}) — rerun without --status")
            return 1
        print(f"AC_CHECKED at {checked_at}")
        return 0

    # Check mode: parse prd.md acceptance checkboxes.
    if not prd_path.is_file():
        print(f"Error: {prd_path} not found", file=sys.stderr)
        return 1
    try:
        items = _parse_ac(prd_path.read_text(encoding="utf-8", errors="replace"))
    except OSError as exc:
        print(f"Error: cannot read {prd_path}: {exc}", file=sys.stderr)
        return 1

    if not items:
        print("Error: no acceptance criteria found in prd.md (zero checkboxes — completion standard undefined)", file=sys.stderr)
        return 1

    unchecked = [label for checked, label in items if not checked]
    total = len(items)
    if unchecked:
        print(f"AC checklist incomplete ({total - len(unchecked)}/{total}):")
        for label in unchecked:
            print(f"  - {label[:TRUNCATE]}")
        return 1

    meta["ac_checked_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    _write_task_json(task_dir, data)
    print(f"AC checklist complete ({total}/{total})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
