#!/usr/bin/env python3
"""gate_result.py — Evidence Runtime v0 helper.

Appends one JSON line to <task-root>/<task>/gate-result.jsonl per call.
Validates enum values; exits 2 on invalid enum. Never overwrites existing
lines (append-only).

Schema reference: the companion spec guide
`baseline-and-gate-result-protocol.md`.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import task_resolver
import test_metrics

SCHEMA_VERSION = 1

VALID_PHASES = ("plan", "implement", "check", "finish")
VALID_GATES = (
    "prd",
    "design",
    "baseline",
    "lint",
    "typecheck",
    "test",
    "test-api",
    "test-e2e",
    # Per-suite evidence-plan command ids (workflow 2.1b: unit/api/e2e).
    # report_store._TEST_LIKE_GATES and baseline._TEST_LIKE_KEYS already treat
    # these as test-like, and dsh-trellis's status card matches gate events to
    # verification-chain nodes by `e.gate === <plan command id>` — recording a
    # unit run as `test` left the `unit` node dark (2026-08-25 incident). The
    # set stays closed: unknown ids (e.g. "test-smoke") are still rejected.
    "unit",
    "api",
    "e2e",
    "integration",
    # Python unittest suite id (dsh-trellis evidence-plan pyunit command);
    # the protocol guide Gate Enum table already lists pyunit as hard=true.
    "pyunit",
    "self-review",
    "soft-gate",
    # Workflow 1.5 exit-condition recompute (readiness_check.py). Soft by
    # default: hard-blocking belongs to evidence_activate's precheck; the
    # event is the evidence projection (08-27 readiness-anchors).
    "readiness",
)
VALID_STATUSES = ("pass", "fail", "warn", "skipped")

DEFAULT_HARD_BY_GATE = {
    "prd": False,
    "design": False,
    "baseline": True,
    "lint": True,
    "typecheck": True,
    "test": True,
    "test-api": True,
    "test-e2e": True,
    "unit": True,
    "api": True,
    "e2e": True,
    "integration": True,
    "pyunit": True,
    "self-review": True,
    "soft-gate": False,
    "readiness": False,
}


class EnumValidationError(ValueError):
    """Raised when an enum value is invalid."""


_METRIC_COUNT_KEYS = ("total", "passed", "failed", "skipped")


def validate_metrics(metrics: object) -> dict:
    """Validate an inline metrics object; raise EnumValidationError on bad shape.

    Counts (``total`` / ``passed`` / ``failed`` / ``skipped``) must be
    non-negative ints (bool excluded). ``coverage``, when present, must be an
    object of finite numbers. Unknown keys are preserved as-is.
    """
    if not isinstance(metrics, dict):
        raise EnumValidationError("metrics must be a JSON object")
    for key in _METRIC_COUNT_KEYS:
        if key in metrics:
            value = metrics[key]
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise EnumValidationError(
                    f"metrics.{key} must be a non-negative int, got {value!r}"
                )
    coverage = metrics.get("coverage")
    if coverage is not None:
        if not isinstance(coverage, dict):
            raise EnumValidationError("metrics.coverage must be an object")
        for key, value in coverage.items():
            if (
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not math.isfinite(value)
            ):
                raise EnumValidationError(
                    f"metrics.coverage.{key} must be a finite number, got {value!r}"
                )
            if not 0 <= value <= 100:
                raise EnumValidationError(
                    f"metrics.coverage.{key} must be within 0-100, got {value!r}"
                )
    return metrics


def _normalize_hard(gate: str, hard_flag: str | None) -> bool:
    """Resolve `--hard` / `--soft` against the gate default.

    `None` (neither flag passed) → use gate default.
    Explicit flag wins over default.
    """
    if hard_flag == "hard":
        return True
    if hard_flag == "soft":
        return False
    # Unknown ids are evidence-plan command ids (validated against the
    # task's plan in cmd_append); they are test-like by construction → hard.
    return DEFAULT_HARD_BY_GATE.get(gate, True)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_event(
    *,
    task: str,
    phase: str,
    gate: str,
    status: str,
    command: str,
    duration_ms: int,
    hard: str | None,
    summary: str,
    evidence: Iterable[str] | None,
    new_failures: int,
    metrics: dict | None = None,
    metrics_source: str | None = None,
    allowed_gates: tuple[str, ...] | None = None,
) -> dict:
    """Validate inputs and build the event dict. Raises EnumValidationError on bad enum."""
    if phase not in VALID_PHASES:
        raise EnumValidationError(
            f"invalid phase {phase!r}; expected one of {VALID_PHASES}"
        )
    allowed = allowed_gates if allowed_gates is not None else VALID_GATES
    if gate not in allowed:
        raise EnumValidationError(
            f"invalid gate {gate!r}; expected one of {allowed}"
        )
    if status not in VALID_STATUSES:
        raise EnumValidationError(
            f"invalid status {status!r}; expected one of {VALID_STATUSES}"
        )
    if duration_ms < 0:
        raise EnumValidationError(
            f"duration_ms must be >= 0, got {duration_ms}"
        )
    if new_failures < 0:
        raise EnumValidationError(
            f"new_failures must be >= 0, got {new_failures}"
        )

    resolved_hard = _normalize_hard(gate, hard)
    event = {
        "schema": SCHEMA_VERSION,
        "ts": _utc_now_iso(),
        "task": task,
        "phase": phase,
        "gate": gate,
        "command": command,
        "status": status,
        "duration_ms": duration_ms,
        "hard": resolved_hard,
        "summary": summary,
        "evidence": list(evidence) if evidence else [],
        "new_failures": new_failures,
    }
    if metrics is not None:
        event["metrics"] = validate_metrics(metrics)
        # Provenance: parsed = counts extracted from real saved runner output
        # (--parse-output); inline = agent self-reported JSON (--metrics or a
        # direct build_event call). Direct callers default to "inline".
        event["metrics_source"] = metrics_source or "inline"
    return event


def append_event(
    *,
    task_dir: Path,
    event: dict,
) -> Path:
    """Append `event` as one JSON line to <task-dir>/gate-result.jsonl.

    Creates the file (and parent directory) if missing. Never overwrites existing
    content. Returns the path written to.
    """
    task_dir.mkdir(parents=True, exist_ok=True)
    target = task_dir / "gate-result.jsonl"
    # allow_nan=False: a NaN that slipped past validation must fail loud
    # instead of poisoning the append-only file with non-strict JSON.
    line = json.dumps(event, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    # Append mode: never truncate.
    with target.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
    return target


def _parse_evidence(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [piece.strip() for piece in raw.split(",") if piece.strip()]


def _resolve_metrics(args: argparse.Namespace) -> tuple[dict | None, str | None]:
    """Resolve metrics from --metrics (inline JSON) or --parse-output (file).

    Returns ``(metrics, metrics_source)`` — ``"inline"`` for ``--metrics``,
    ``"parsed"`` for ``--parse-output`` — or ``(None, None)`` when neither
    flag produces metrics. Raises EnumValidationError on invalid JSON or an
    unparsable/misshapen payload.
    """
    if getattr(args, "metrics", None):
        try:
            parsed = json.loads(args.metrics)
        except json.JSONDecodeError as exc:
            raise EnumValidationError(f"--metrics is not valid JSON: {exc}") from exc
        return validate_metrics(parsed), "inline"
    parse_output = getattr(args, "parse_output", None)
    if parse_output:
        try:
            output = Path(parse_output).read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            raise EnumValidationError(f"--parse-output unreadable: {exc}") from exc
        counts = test_metrics.parse_counts(output)
        if counts:
            return dict(counts), "parsed"
        return None, None
    return None, None


def _allowed_gate_ids(task_dir: Path) -> tuple[str, ...]:
    """Built-in enum ∪ this task's evidence-plan command ids.

    2026-08-25 incident added unit/api/e2e to a CLOSED enum after a `unit`
    run recorded as `test` left the verification-chain node dark; the class
    recurred on 2026-08-26 (`bundle` rejected → hand-written JSONL line).
    Structural fix: the single source of truth for command ids IS the
    task's evidence-plan.json — any id it declares is recordable.
    """
    ids = list(VALID_GATES)
    try:
        import evidence_plan

        plan = evidence_plan.load_evidence_plan(task_dir)
        if isinstance(plan, evidence_plan.RequiredEvidencePlan):
            for command in plan.commands:
                if command.id not in ids:
                    ids.append(command.id)
    except Exception:
        # no plan / malformed plan → enum-only (behavior identical to before)
        pass
    return tuple(ids)


def cmd_append(args: argparse.Namespace) -> int:
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    allowed = _allowed_gate_ids(task_dir)
    if args.gate not in allowed:
        print(
            f"error: invalid gate {args.gate!r}; expected a built-in kind "
            f"({', '.join(VALID_GATES)}) or an evidence-plan command id "
            f"of this task ({', '.join(i for i in allowed if i not in VALID_GATES) or 'none declared'})",
            file=sys.stderr,
        )
        return 2

    # Mutually exclusive group ensures hard_flag is "hard", "soft", or None.
    hard_flag: str | None = None
    if args.hard:
        hard_flag = "hard"
    elif args.soft:
        hard_flag = "soft"

    try:
        metrics, metrics_source = _resolve_metrics(args)
        event = build_event(
            task=task_dir.name,
            phase=args.phase,
            gate=args.gate,
            status=args.status,
            command=args.command,
            duration_ms=args.duration_ms,
            hard=hard_flag,
            summary=args.summary,
            evidence=_parse_evidence(args.evidence),
            new_failures=args.new_failures,
            metrics=metrics,
            metrics_source=metrics_source,
            allowed_gates=allowed,
        )
    except EnumValidationError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    written = append_event(task_dir=task_dir, event=event)
    print(f"appended → {written}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="gate_result.py",
        description=(
            "Evidence Runtime v0 helper. Appends one JSON line to "
            "<task-root>/<task>/gate-result.jsonl per call."
        ),
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_append = sub.add_parser(
        "append", help="Append one gate-result.jsonl event."
    )
    p_append.add_argument("--task", required=True, help="Task name, relative path, or absolute path.")
    p_append.add_argument(
        "--phase", required=True, choices=VALID_PHASES, help="Plan/Implement/Check/Finish"
    )
    p_append.add_argument(
        "--gate",
        required=True,
        help=(
            "Gate kind: a built-in kind ("
            + ", ".join(VALID_GATES)
            + ") or any command id declared in the task's evidence-plan.json."
        ),
    )
    p_append.add_argument(
        "--status", required=True, choices=VALID_STATUSES, help="Outcome status."
    )
    p_append.add_argument(
        "--command", required=True, help="Shell command that was run (empty string allowed)."
    )
    p_append.add_argument(
        "--duration-ms",
        required=True,
        type=int,
        help="Wall-clock duration in milliseconds. Use 0 for non-command gates.",
    )
    hard_group = p_append.add_mutually_exclusive_group()
    hard_group.add_argument(
        "--hard",
        action="store_true",
        help="Mark as hard gate (can block). Overrides gate default.",
    )
    hard_group.add_argument(
        "--soft",
        action="store_true",
        help="Mark as soft gate (scar only). Overrides gate default.",
    )
    p_append.add_argument(
        "--summary", required=True, help="One-line result summary."
    )
    p_append.add_argument(
        "--evidence",
        help="Comma-separated relative paths or source IDs.",
    )
    p_append.add_argument(
        "--new-failures",
        type=int,
        default=0,
        help="Count from baseline diff. Default 0.",
    )
    metrics_group = p_append.add_mutually_exclusive_group()
    metrics_group.add_argument(
        "--metrics",
        help="Inline metrics JSON object (counts + optional coverage).",
    )
    metrics_group.add_argument(
        "--parse-output",
        help="Path to saved runner output; parse case counts from it.",
    )
    p_append.add_argument(
        "--task-root",
        help=argparse.SUPPRESS,
    )
    p_append.set_defaults(func=cmd_append)
    return parser


def main(argv: list[str] | None = None) -> int:
    task_resolver.force_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
