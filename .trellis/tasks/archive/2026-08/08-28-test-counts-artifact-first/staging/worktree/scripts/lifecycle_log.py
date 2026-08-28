#!/usr/bin/env python3
"""lifecycle_log.py — append-only lifecycle event log per task.

Records process/collaboration facts that gate-result.jsonl deliberately
does not hold: human interventions, sub-agent dispatch outcomes, plan
review verdicts, phase transitions, and multi-model consultations. One
JSON line per call to ``<task-root>/<task>/lifecycle-events.jsonl``;
append-only, never overwrites.

Schema (v0, ``schema: 1``): common fields ``schema`` / ``ts`` / ``task`` /
``kind`` plus kind-specific fields validated loosely (type checks only).
Unknown fields are preserved. Invalid ``kind`` or mis-typed fields exit 2.

Kinds and their fields:

- ``human-gate``      : ``anchor`` (triage-consent | prd-confirm |
                        activation-approval | breaker-help | commit-confirm |
                        other), optional ``question`` / ``answer``
- ``dispatch``        : ``role`` (implement | check | research | verify |
                        builder), ``status`` (DONE | DONE_WITH_CONCERNS |
                        BLOCKED | NEEDS_CONTEXT), optional ``filesTouched`` int
- ``review-verdict``  : ``verdict`` (APPROVED | CONDITIONAL | REJECTED),
                        ``mode`` (inline | agent)
- ``phase-transition``: ``fromStatus`` / ``toStatus`` strings
- ``consult``         : ``channel`` string (e.g. teacher), optional ``topic``

CLI::

    python3 lifecycle_log.py append --task <task-dir> --kind <kind>
        [--anchor A] [--role R] [--status S] [--files-touched N]
        [--verdict V] [--mode M] [--from-status S] [--to-status S]
        [--channel C] [--topic T] [--question Q] [--answer A]
        [--summary "..."] [--data '<json>'] [--task-root <path>]

Schema reference: the companion spec guide
``lifecycle-events-protocol.md``.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import task_resolver

SCHEMA_VERSION = 1
LOG_FILENAME = "lifecycle-events.jsonl"

VALID_KINDS = (
    "human-gate",
    "dispatch",
    "review-verdict",
    "phase-transition",
    "consult",
)
VALID_ANCHORS = (
    "triage-consent",
    "prd-confirm",
    "activation-approval",
    "breaker-help",
    "commit-confirm",
    "other",
)
VALID_ROLES = ("implement", "check", "research", "verify", "builder")
VALID_DISPATCH_STATUSES = ("DONE", "DONE_WITH_CONCERNS", "BLOCKED", "NEEDS_CONTEXT")
VALID_VERDICTS = ("APPROVED", "CONDITIONAL", "REJECTED")
VALID_REVIEW_MODES = ("inline", "agent")


class LifecycleValidationError(ValueError):
    """Raised when an event violates its kind contract."""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _require_enum(value: object, field: str, allowed: tuple[str, ...]) -> str:
    if not isinstance(value, str) or value not in allowed:
        raise LifecycleValidationError(
            f"{field} must be one of {allowed}, got {value!r}"
        )
    return value


def _optional_int(value: object, field: str) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise LifecycleValidationError(
            f"{field} must be a non-negative int, got {value!r}"
        )
    return value


def _optional_str(value: object, field: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise LifecycleValidationError(f"{field} must be a string, got {value!r}")
    return value


def build_event(
    *,
    task: str,
    kind: str,
    anchor: str | None = None,
    role: str | None = None,
    status: str | None = None,
    files_touched: int | None = None,
    verdict: str | None = None,
    mode: str | None = None,
    from_status: str | None = None,
    to_status: str | None = None,
    channel: str | None = None,
    topic: str | None = None,
    question: str | None = None,
    answer: str | None = None,
    summary: str | None = None,
    data: dict | None = None,
) -> dict:
    """Validate inputs and build one lifecycle event dict."""
    if kind not in VALID_KINDS:
        raise LifecycleValidationError(
            f"invalid kind {kind!r}; expected one of {VALID_KINDS}"
        )
    event: dict = {
        "schema": SCHEMA_VERSION,
        "ts": _utc_now_iso(),
        "task": task,
        "kind": kind,
    }

    if kind == "human-gate":
        event["anchor"] = _require_enum(anchor, "anchor", VALID_ANCHORS)
        for key, value in (("question", question), ("answer", answer)):
            text = _optional_str(value, key)
            if text:
                event[key] = text
    elif kind == "dispatch":
        event["role"] = _require_enum(role, "role", VALID_ROLES)
        event["status"] = _require_enum(status, "status", VALID_DISPATCH_STATUSES)
        touched = _optional_int(files_touched, "filesTouched")
        if touched is not None:
            event["filesTouched"] = touched
    elif kind == "review-verdict":
        event["verdict"] = _require_enum(verdict, "verdict", VALID_VERDICTS)
        if mode is not None:
            event["mode"] = _require_enum(mode, "mode", VALID_REVIEW_MODES)
    elif kind == "phase-transition":
        from_text = _optional_str(from_status, "fromStatus")
        to_text = _optional_str(to_status, "toStatus")
        if from_text:
            event["fromStatus"] = from_text
        if to_text:
            event["toStatus"] = to_text
        if not from_text and not to_text:
            raise LifecycleValidationError(
                "phase-transition requires --from-status and/or --to-status"
            )
    elif kind == "consult":
        event["channel"] = _optional_str(channel, "channel") or "unknown"
        text = _optional_str(topic, "topic")
        if text:
            event["topic"] = text

    if summary:
        event["summary"] = summary
    if data is not None:
        if not isinstance(data, dict):
            raise LifecycleValidationError("--data must be a JSON object")
        event["data"] = data
    return event


def append_event(*, task_dir: Path, event: dict) -> Path:
    """Append one JSON line to <task-dir>/lifecycle-events.jsonl (append-only)."""
    task_dir.mkdir(parents=True, exist_ok=True)
    target = task_dir / LOG_FILENAME
    line = json.dumps(event, ensure_ascii=False, separators=(",", ":"))
    with target.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
    return target


def read_events(task_dir: Path) -> list[dict]:
    """Read all events defensively; corrupt lines are skipped with a WARN."""
    path = task_dir / LOG_FILENAME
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
            print(
                f"WARN: {LOG_FILENAME} has a corrupt line; skipping it",
                file=sys.stderr,
            )
            continue
        if isinstance(data, dict):
            events.append(data)
    return events


def cmd_append(args: argparse.Namespace) -> int:
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    data = None
    if args.data:
        try:
            data = json.loads(args.data)
        except json.JSONDecodeError as exc:
            print(f"error: --data is not valid JSON: {exc}", file=sys.stderr)
            return 2

    try:
        event = build_event(
            task=task_dir.name,
            kind=args.kind,
            anchor=args.anchor,
            role=args.role,
            status=args.status,
            files_touched=args.files_touched,
            verdict=args.verdict,
            mode=args.mode,
            from_status=args.from_status,
            to_status=args.to_status,
            channel=args.channel,
            topic=args.topic,
            question=args.question,
            answer=args.answer,
            summary=args.summary,
            data=data,
        )
    except LifecycleValidationError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    written = append_event(task_dir=task_dir, event=event)
    print(f"appended → {written}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="lifecycle_log.py",
        description=(
            "Append-only lifecycle event log. One JSON line per call to "
            "<task-root>/<task>/lifecycle-events.jsonl."
        ),
    )
    sub = parser.add_subparsers(dest="command", required=True)
    p_append = sub.add_parser("append", help="Append one lifecycle event.")
    p_append.add_argument("--task", required=True, help="Task name or directory")
    p_append.add_argument("--kind", required=True, choices=VALID_KINDS)
    p_append.add_argument("--anchor", help="human-gate anchor")
    p_append.add_argument("--role", help="dispatch role")
    p_append.add_argument("--status", help="dispatch status")
    p_append.add_argument("--files-touched", type=int, help="dispatch files count")
    p_append.add_argument("--verdict", help="review verdict")
    p_append.add_argument("--mode", help="review mode (inline|agent)")
    p_append.add_argument("--from-status", help="phase-transition from")
    p_append.add_argument("--to-status", help="phase-transition to")
    p_append.add_argument("--channel", help="consult channel (e.g. teacher)")
    p_append.add_argument("--topic", help="consult topic")
    p_append.add_argument("--question", help="human-gate question")
    p_append.add_argument("--answer", help="human-gate answer")
    p_append.add_argument("--summary", help="One-line note")
    p_append.add_argument("--data", help="Inline JSON object with extra fields")
    p_append.add_argument("--task-root", help=argparse.SUPPRESS)
    p_append.set_defaults(func=cmd_append)
    return parser


def main(argv: list[str] | None = None) -> int:
    task_resolver.force_utf8_stdio()
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
