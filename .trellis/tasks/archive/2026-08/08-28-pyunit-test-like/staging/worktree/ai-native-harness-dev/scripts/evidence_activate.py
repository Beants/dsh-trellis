#!/usr/bin/env python3
"""Capture pre-implementation evidence, then activate a Trellis task."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import baseline
import evidence_plan
import gate_result
import readiness_check
import task_resolver


def _task_status(task_dir: Path) -> str:
    task_path = task_dir / "task.json"
    try:
        data = json.loads(task_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise evidence_plan.EvidencePlanError(f"task.json is unreadable: {exc}") from exc
    status = data.get("status")
    if not isinstance(status, str):
        raise evidence_plan.EvidencePlanError("task.json status must be a string")
    return status


def _prd_confirmed(task_dir: Path) -> bool:
    """Whether ``gate_prd_confirm.py --confirm`` recorded meta.prd_confirmed."""
    try:
        data = json.loads((task_dir / "task.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    meta = data.get("meta") if isinstance(data, dict) else None
    return isinstance(meta, dict) and bool(meta.get("prd_confirmed"))


def _run_git(project_root: Path, args: list[str]) -> bytes:
    result = subprocess.run(
        ["git", *args],
        cwd=str(project_root),
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        message = result.stderr.decode("utf-8", errors="replace").strip()
        raise evidence_plan.EvidencePlanError(f"git {' '.join(args)} failed: {message}")
    return result.stdout


def _evidence_relative_paths(project_root: Path, task_dir: Path) -> tuple[str, str]:
    try:
        task_relative = task_dir.resolve().relative_to(project_root.resolve()).as_posix()
    except ValueError as exc:
        raise evidence_plan.EvidencePlanError(
            "task directory must be inside the project root"
        ) from exc
    return f"{task_relative}/baseline/", f"{task_relative}/gate-result.jsonl"


def workspace_sha256(project_root: Path, task_dir: Path) -> str:
    """Hash Git HEAD plus dirty tracked data and untracked file contents."""
    baseline_prefix, gate_path = _evidence_relative_paths(project_root, task_dir)
    head = _run_git(project_root, ["rev-parse", "HEAD"]).strip()
    tracked_diff = _run_git(
        project_root,
        [
            "diff",
            "--binary",
            "HEAD",
            "--",
            ".",
            f":(exclude){baseline_prefix}**",
            f":(exclude){gate_path}",
        ],
    )
    untracked_output = _run_git(
        project_root, ["ls-files", "--others", "--exclude-standard", "-z"]
    )

    digest = hashlib.sha256()
    digest.update(b"HEAD\0" + head + b"\0DIFF\0" + tracked_diff)
    for raw_path in sorted(piece for piece in untracked_output.split(b"\0") if piece):
        relative = raw_path.decode("utf-8", errors="surrogateescape")
        normalized = relative.replace("\\", "/")
        if normalized.startswith(baseline_prefix) or normalized == gate_path:
            continue
        path = project_root / relative
        digest.update(b"\0PATH\0" + raw_path + b"\0")
        if path.is_symlink():
            digest.update(path.readlink().as_posix().encode("utf-8"))
        elif path.is_file():
            digest.update(path.read_bytes())
    return digest.hexdigest()


def _record_activation_metadata(
    task_dir: Path,
    project_root: Path,
    plan: evidence_plan.EvidencePlan,
) -> None:
    before_path = task_dir / "baseline" / "before.json"
    payload = json.loads(before_path.read_text(encoding="utf-8"))
    plan_sha256 = evidence_plan.canonical_plan_sha256(plan)
    payload["evidence_plan"] = {"sha256": plan_sha256}
    payload["plan_sha256"] = plan_sha256
    payload["captured_task_status"] = "planning"
    payload["workspace_sha256"] = workspace_sha256(project_root, task_dir)
    # 2026-08-27: the snapshot-time note describes baseline.py's provenance
    # fingerprint; after activation overwrites the field with the change-guard
    # hash, the note must describe THAT algorithm instead — a note that lies
    # about its own value is worse than no note.
    payload["workspace_sha256_note"] = (
        "SHA-256 over HEAD + tracked diff + untracked contents (excluding "
        "this task's baseline/ and gate-result.jsonl); stamped by "
        "evidence_activate at activation, superseding the snapshot-time "
        "provenance fingerprint"
    )
    before_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _before_is_reusable(
    task_dir: Path,
    project_root: Path,
    plan: evidence_plan.RequiredEvidencePlan,
) -> bool:
    before_path = task_dir / "baseline" / "before.json"
    try:
        payload = json.loads(before_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    return (
        payload.get("captured_task_status") == "planning"
        and payload.get("plan_sha256") == evidence_plan.canonical_plan_sha256(plan)
        and payload.get("workspace_sha256") == workspace_sha256(project_root, task_dir)
    )


def _record_not_applicable(
    task_dir: Path, plan: evidence_plan.NotApplicableEvidencePlan
) -> bool:
    gate_path = task_dir / "gate-result.jsonl"
    activation_events: list[dict[str, object]] = []
    if gate_path.is_file():
        try:
            for line in gate_path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                event = json.loads(line)
                if not isinstance(event, dict):
                    return False
                if (
                    event.get("phase") == "plan"
                    and event.get("gate") == "baseline"
                    and event.get("status") == "skipped"
                    and evidence_plan.PLAN_FILENAME in event.get("evidence", [])
                ):
                    activation_events.append(event)
        except (OSError, json.JSONDecodeError, TypeError):
            return False

    matching = [
        event
        for event in activation_events
        if event.get("hard") is False
        and event.get("command") == ""
        and event.get("summary") == plan.reason
        and event.get("new_failures") == 0
    ]
    if len(matching) == 1 and len(activation_events) == 1:
        return True
    if activation_events:
        return False

    event = gate_result.build_event(
        task=task_dir.name,
        phase="plan",
        gate="baseline",
        status="skipped",
        command="",
        duration_ms=0,
        hard="soft",
        summary=plan.reason,
        evidence=[evidence_plan.PLAN_FILENAME],
        new_failures=0,
    )
    gate_result.append_event(task_dir=task_dir, event=event)
    return True


def activate(*, task_dir: Path, project_root: Path, task_script: Path) -> int:
    """Capture required before evidence, then delegate to ``task.py start``."""
    if _task_status(task_dir) != "planning":
        return 2
    # 08-27 hardening: activation is the 1.4 human gate's machine boundary —
    # a task without recorded PRD confirmation must not enter Phase 2.
    if not _prd_confirmed(task_dir):
        print(
            "error: meta.prd_confirmed not set — run "
            "gate_prd_confirm.py --confirm before activating",
            file=sys.stderr,
        )
        return 2

    plan = evidence_plan.load_evidence_plan(task_dir)
    if isinstance(plan, evidence_plan.RequiredEvidencePlan):
        before_path = task_dir / "baseline" / "before.json"
        if before_path.exists():
            if not _before_is_reusable(task_dir, project_root, plan):
                return 2
        else:
            baseline.snapshot(
                task_dir=task_dir,
                phase="before",
                commands=[command.id for command in plan.commands],
                cwd=project_root,
                command_templates={
                    command.id: command.command for command in plan.commands
                },
                command_options=baseline.command_options_from_plan(plan),
                plan_sha256=evidence_plan.canonical_plan_sha256(plan),
            )
            _record_activation_metadata(task_dir, project_root, plan)
    else:
        if not _record_not_applicable(task_dir, plan):
            return 2

    result = subprocess.run(
        [sys.executable, str(task_script), "start", str(task_dir)],
        cwd=str(project_root),
        check=False,
    )
    if result.returncode == 0:
        # 1.5 exit-condition evidence (08-27): best-effort readiness event.
        # Never rolls back activation; failures leave a fail event + WARN.
        try:
            readiness_check.record_readiness_event(task_dir)
        except Exception as exc:  # noqa: BLE001 — best-effort by contract
            print(f"WARN: readiness_check failed: {exc}", file=sys.stderr)
    return result.returncode


def build_parser() -> argparse.ArgumentParser:
    """Build the command-line parser."""
    parser = argparse.ArgumentParser(
        description="Capture Harness before evidence and start a Trellis task."
    )
    parser.add_argument("--task", required=True, help="Task name or directory")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Run the evidence activation CLI."""
    args = build_parser().parse_args(argv)
    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
        project_root = Path.cwd().resolve()
        task_script = project_root / ".trellis" / "scripts" / "task.py"
        return activate(
            task_dir=task_dir,
            project_root=project_root,
            task_script=task_script,
        )
    except (evidence_plan.EvidencePlanError, OSError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
