#!/usr/bin/env python3
"""Parse and validate the Harness evidence-plan contract."""
from __future__ import annotations

import hashlib
import json
import shlex
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Union


SCHEMA_VERSION = 1
PLAN_FILENAME = "evidence-plan.json"
NO_OP_COMMANDS = {":", "echo", "printf", "true"}


class EvidencePlanError(ValueError):
    """Raised when an evidence plan is missing or violates its contract."""


@dataclass(frozen=True)
class EvidenceCommand:
    """One named validation command in a required evidence plan.

    ``coverage`` optionally declares a coverage artifact path (relative to
    the project root) produced by this command, e.g.
    ``"coverage/coverage-summary.json"``. Like ``skip_before`` /
    ``timeout_seconds`` it is metadata only: it never participates in the
    canonical plan SHA (see ``canonical_plan_payload``). ``report`` is the
    same mechanism for test-report artifacts (JUnit XML): counts parse
    from the machine artifact before falling back to stdout regexes.
    """

    id: str
    command: str
    skip_before: bool = False
    timeout_seconds: int | None = None
    coverage: str | None = None
    report: str | None = None


@dataclass(frozen=True)
class RequiredEvidencePlan:
    """Evidence plan that requires before/after baseline execution."""

    commands: tuple[EvidenceCommand, ...]
    schema: int = SCHEMA_VERSION
    mode: Literal["required"] = "required"


@dataclass(frozen=True)
class NotApplicableEvidencePlan:
    """Evidence plan that records why baseline execution does not apply."""

    reason: str
    schema: int = SCHEMA_VERSION
    mode: Literal["not_applicable"] = "not_applicable"


EvidencePlan = Union[RequiredEvidencePlan, NotApplicableEvidencePlan]


def _require_object(value: object, label: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise EvidencePlanError(f"{label} must be a JSON object")
    return value


def _require_non_empty_string(value: object, label: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise EvidencePlanError(f"{label} must be a non-empty string")
    return value.strip()


def _validate_command(command: str) -> None:
    try:
        words = shlex.split(command)
    except ValueError as exc:
        raise EvidencePlanError(f"command is not valid shell syntax: {exc}") from exc
    if not words:
        raise EvidencePlanError("command must not be empty")
    if words[0] in NO_OP_COMMANDS:
        raise EvidencePlanError(f"command must perform validation, got no-op {words[0]!r}")


def _parse_required(data: dict[str, object]) -> RequiredEvidencePlan:
    raw_commands = data.get("commands")
    if not isinstance(raw_commands, list) or not raw_commands:
        raise EvidencePlanError("required evidence plan must contain commands")

    commands: list[EvidenceCommand] = []
    seen_ids: set[str] = set()
    for index, raw_command in enumerate(raw_commands):
        item = _require_object(raw_command, f"commands[{index}]")
        command_id = _require_non_empty_string(item.get("id"), f"commands[{index}].id")
        command = _require_non_empty_string(
            item.get("command"), f"commands[{index}].command"
        )
        if command_id in seen_ids:
            raise EvidencePlanError(f"duplicate command id: {command_id}")
        _validate_command(command)
        seen_ids.add(command_id)
        skip_before = item.get("skip_before", False)
        if skip_before is None:
            skip_before = False
        if not isinstance(skip_before, bool):
            raise EvidencePlanError(
                f"commands[{index}].skip_before must be a boolean"
            )
        timeout_seconds = item.get("timeout_seconds", None)
        if timeout_seconds is not None and (
            not isinstance(timeout_seconds, int)
            or isinstance(timeout_seconds, bool)
            or timeout_seconds <= 0
        ):
            raise EvidencePlanError(
                f"commands[{index}].timeout_seconds must be a positive integer or null"
            )
        coverage = item.get("coverage", None)
        if coverage is not None:
            if not isinstance(coverage, str) or not coverage.strip():
                raise EvidencePlanError(
                    f"commands[{index}].coverage must be a non-empty string or null"
                )
            coverage = coverage.strip()
        report = item.get("report", None)
        if report is not None:
            if not isinstance(report, str) or not report.strip():
                raise EvidencePlanError(
                    f"commands[{index}].report must be a non-empty string or null"
                )
            report = report.strip()
        commands.append(
            EvidenceCommand(
                id=command_id,
                command=command,
                skip_before=skip_before,
                timeout_seconds=timeout_seconds,
                coverage=coverage,
                report=report,
            )
        )
    return RequiredEvidencePlan(commands=tuple(commands))


def load_evidence_plan_path(path: Path) -> EvidencePlan:
    """Load and validate an evidence plan from an explicit path."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise EvidencePlanError(f"{PLAN_FILENAME} not found") from exc
    except json.JSONDecodeError as exc:
        raise EvidencePlanError(f"{PLAN_FILENAME} is invalid JSON: {exc}") from exc

    data = _require_object(raw, PLAN_FILENAME)
    if data.get("schema") != SCHEMA_VERSION:
        raise EvidencePlanError(f"schema must be {SCHEMA_VERSION}")

    mode = data.get("mode")
    if mode == "required":
        return _parse_required(data)
    if mode == "not_applicable":
        reason = _require_non_empty_string(data.get("reason"), "reason")
        return NotApplicableEvidencePlan(reason=reason)
    raise EvidencePlanError("mode must be 'required' or 'not_applicable'")


def load_evidence_plan(task_dir: Path) -> EvidencePlan:
    """Load and validate ``evidence-plan.json`` from ``task_dir``."""
    return load_evidence_plan_path(task_dir / PLAN_FILENAME)


def canonical_plan_payload(plan: EvidencePlan) -> dict[str, object]:
    """Return the normalized JSON payload used for hashing and snapshots."""
    if isinstance(plan, RequiredEvidencePlan):
        return {
            "schema": plan.schema,
            "mode": plan.mode,
            "commands": [
                {"id": command.id, "command": command.command}
                for command in plan.commands
            ],
        }
    return {"schema": plan.schema, "mode": plan.mode, "reason": plan.reason}


def canonical_plan_sha256(plan: EvidencePlan) -> str:
    """Return SHA-256 for canonical sorted-key UTF-8 plan JSON."""
    encoded = json.dumps(
        canonical_plan_payload(plan),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
