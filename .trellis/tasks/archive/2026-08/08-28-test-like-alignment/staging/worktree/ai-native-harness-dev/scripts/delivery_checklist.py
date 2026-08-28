#!/usr/bin/env python3
"""delivery_checklist.py — Delivery completion checklist.

Checks whether all required deliverables are present before Phase 3.5 wrap-up.
Reports missing items; exit 0=ready, 1=not ready, 2=no active task.

Usage:
    python3 scripts/delivery_checklist.py --task <task-dir>
    python3 scripts/delivery_checklist.py --task <task-dir> --json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import baseline
import evidence_plan
import gate_ac_checklist
import task_resolver

# baseline._is_test_like_key is the single source of truth for "does this
# command id behave like a test suite" (baseline.py shares the rule with
# snapshot metrics parsing).

TASK_JSON = "task.json"


def _read_task_json(task_dir: Path) -> dict:
    p = task_dir / TASK_JSON
    if not p.is_file():
        return {}
    return json.loads(p.read_text(encoding="utf-8"))


def _read_json_object(path: Path, label: str, missing: list[str]) -> dict | None:
    if not path.is_file():
        missing.append(f"{label} missing")
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        missing.append(f"{label} unreadable: {exc}")
        return None
    if not isinstance(value, dict):
        missing.append(f"{label} must contain a JSON object")
        return None
    return value


def _read_gate_events(path: Path, warnings: list[str]) -> list[dict]:
    if not path.is_file():
        return []
    events: list[dict] = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            warnings.append(f"gate-result.jsonl line {line_number} is malformed")
            continue
        if isinstance(event, dict):
            events.append(event)
        else:
            warnings.append(f"gate-result.jsonl line {line_number} is not an object")
    return events


def _command_contract(snapshot: dict) -> dict[str, object] | None:
    commands = snapshot.get("commands")
    if not isinstance(commands, dict):
        return None
    contract: dict[str, object] = {}
    for command_id, result in commands.items():
        if not isinstance(command_id, str) or not isinstance(result, dict):
            return None
        contract[command_id] = result.get("command")
    return contract


def _read_lifecycle_events(task_dir: Path) -> list[dict]:
    """Parse lifecycle-events.jsonl tolerantly into a list of event dicts.

    2026-08-27: shared by the human-gate coverage probe and the mid-task
    before-snapshot adjudication below — malformed lines are skipped and
    unreadable files degrade to an empty list (advisory inputs, never hard
    requirements).
    """
    path = task_dir / "lifecycle-events.jsonl"
    if not path.is_file():
        return []
    events: list[dict] = []
    try:
        for raw_line in path.read_text(
            encoding="utf-8", errors="replace"
        ).splitlines():
            stripped = raw_line.strip()
            if not stripped:
                continue
            try:
                parsed_line = json.loads(stripped)
            except ValueError:
                continue
            if isinstance(parsed_line, dict):
                events.append(parsed_line)
    except OSError:
        return []
    return events


def _lifecycle_has_human_gate(events: list[dict]) -> bool:
    return any(e.get("kind") == "human-gate" and e.get("anchor") for e in events)


def _check_required_evidence(
    *,
    task_dir: Path,
    plan: evidence_plan.RequiredEvidencePlan,
    events: list[dict],
    passed: list[str],
    missing: list[str],
    warnings: list[str] | None = None,
) -> None:
    # Optional advisory channel (2026-08-27 hardening): callers that track a
    # review-only list get WARN-level notes; None degrades to silent skip so
    # existing callers/tests stay compatible.
    warn = warnings if warnings is not None else []
    baseline_dir = task_dir / "baseline"
    before = _read_json_object(
        baseline_dir / "before.json", "baseline/before.json", missing
    )
    after = _read_json_object(
        baseline_dir / "after.json", "baseline/after.json", missing
    )
    diff = _read_json_object(
        baseline_dir / "diff.json", "baseline/diff.json", missing
    )

    current_plan_sha = evidence_plan.canonical_plan_sha256(plan)
    if before is not None:
        if before.get("captured_task_status") != "planning":
            # 2026-08-27 (sync guide §7.1 downgrade path): mid-task tasks
            # (fix/补齐-type instructions arriving after activation) can
            # never produce a planning-time before snapshot. When the
            # machine-checkable adjudication trio holds — status is exactly
            # in_progress, the baseline diff is clean, and a human-gate
            # event is on record — the blocker downgrades to WARN instead
            # of blocking delivery.
            diff_clean = (
                diff is not None
                and isinstance(diff.get("new_failures"), list)
                and not diff["new_failures"]
                and diff.get("blocking") is False
            )
            if (
                before.get("captured_task_status") == "in_progress"
                and diff_clean
                and _lifecycle_has_human_gate(
                    _read_lifecycle_events(task_dir)
                )
            ):
                warn.append(
                    "baseline before captured mid-task (in_progress) — "
                    "adjudicated downgrade: clean diff + human-gate on "
                    "record; review the adjudication before wrap-up"
                )
            else:
                missing.append("baseline before was not captured during planning")
        workspace_sha = before.get("workspace_sha256")
        if not (
            isinstance(workspace_sha, str)
            and len(workspace_sha) == 64
            and all(
                character in "0123456789abcdef"
                for character in workspace_sha.lower()
            )
        ):
            missing.append("baseline before workspace SHA missing or invalid")
    if before is not None and after is not None:
        if (
            before.get("plan_sha256") != current_plan_sha
            or after.get("plan_sha256") != current_plan_sha
        ):
            missing.append("baseline plan SHA mismatch")
        before_commands = _command_contract(before)
        after_commands = _command_contract(after)
        if before_commands is None or after_commands is None:
            missing.append("baseline command contract malformed")
        elif before_commands != after_commands:
            missing.append("baseline command set mismatch")

    if diff is not None:
        new_failures = diff.get("new_failures")
        if not isinstance(new_failures, list):
            missing.append("baseline/diff.json new_failures must be a list")
        elif new_failures or diff.get("blocking") is not False:
            missing.append("baseline diff is blocking or contains new failures")

    pass_events = [
        event
        for event in events
        if event.get("gate") == "baseline"
        and event.get("status") == "pass"
        and event.get("hard") is True
        and event.get("new_failures") == 0
    ]
    if not pass_events:
        missing.append("required baseline pass gate not found")
    elif before is not None and after is not None and diff is not None:
        passed.append("required baseline evidence chain complete")

    # 2026-08-26 hardening (flowglass-borrow incident): the verification chain
    # matches gate events to evidence-plan command ids EXACTLY
    # (status-source.js loadGatesNodes / evaluateChain), while this checklist
    # used to accept the enum trio test/test-api/test-e2e — so recording a run
    # as `test` satisfied the checklist while the panel node stayed dark.
    # Single source of truth here too: every plan command id must have a pass
    # gate event under the exact same id.
    plan_ids = [command.id for command in plan.commands]
    passed_ids = {
        str(event.get("gate"))
        for event in events
        if event.get("status") == "pass"
        and event.get("new_failures") == 0
    }
    uncovered = [i for i in plan_ids if i not in passed_ids]
    if uncovered:
        missing.append(
            "evidence-plan command id(s) without an exact-id pass gate event: "
            + ", ".join(uncovered)
        )
    else:
        passed.append(
            "every evidence-plan command id has a pass gate event: "
            + ",".join(plan_ids)
        )

    test_pass_events = [
        event
        for event in events
        if event.get("gate") in ("test", "test-api", "test-e2e")
        and event.get("status") == "pass"
        and event.get("hard") is True
        and event.get("new_failures") == 0
    ]
    plan_covered = bool(plan_ids) and not uncovered
    if not test_pass_events and not plan_covered:
        missing.append(
            "required test gate not found (need >=1 pass of test/test-api/test-e2e"
            " or full exact-id coverage of the evidence-plan command ids)"
        )
    elif test_pass_events:
        passed.append(
            "test gate pass recorded: "
            + ",".join(
                sorted({str(event.get("gate")) for event in test_pass_events})
            )
        )

    # 2026-08-26 hardening: 2.2's contract artifacts (contracts/check.md) must
    # exist once the check phase actually ran — they were previously enforced
    # nowhere at delivery time.
    check_ran = any(event.get("phase") == "check" for event in events)
    if check_ran:
        for report in ("test-report-unit.md", "test-report-integration.md"):
            if (task_dir / report).is_file():
                passed.append(f"{report} exists")
            else:
                missing.append(
                    f"{report} missing (contracts/check.md 2.2 artifact; check phase already ran)"
                )

    # 2026-08-27 hardening (audit anomaly ③): report.json is the workflow's
    # 2.2 record-check output (report_store.py) — previously requested by the
    # workflow but enforced nowhere, so 4/6 archived tasks shipped without it.
    # WARN-level by design: no consumer in dsh-trellis's panel today; loud
    # absence would punish lightweight tasks. Add to `warnings` (review list),
    # not `missing` (blocking).
    if check_ran and not (task_dir / "report.json").is_file():
        warn.append(
            "report.json missing — run `report_store.py start <task>` at 2.2 "
            "(workflow record-check step; no panel consumer today, presence "
            "keeps future consumers honest)"
        )
    elif check_ran:
        passed.append("report.json exists")

    # 2026-08-27 hardening (audit anomaly ④): the lifecycle protocol's
    # anchor-class events (prd-confirm / triage-consent / commit-confirm) are
    # agent-voluntary appends (accepted trust model) — recorded rarely in
    # practice. WARN-level coverage probe, ONLY when a lifecycle log already
    # exists (never forces creating one): for a completed delivery, expect at
    # least one human-gate anchor event. Complement to the hard gates, not a
    # replacement for voluntary logging.
    lifecycle_path = task_dir / "lifecycle-events.jsonl"
    if lifecycle_path.is_file():
        anchor_events = _read_lifecycle_events(task_dir)
        anchors_hit = [
            str(e.get("anchor"))
            for e in anchor_events
            if e.get("kind") == "human-gate" and e.get("anchor")
        ]
        if anchors_hit:
            passed.append(
                "lifecycle human-gate anchors recorded: "
                + ",".join(sorted(set(anchors_hit)))
            )
        else:
            warn.append(
                "lifecycle-events.jsonl exists but has no human-gate anchor "
                "events (prd-confirm / activation-approval / commit-confirm) — "
                "log decision gates per workflow.md §lifecycle"
            )

    # 2026-08-28 artifact-first probe (US-003, read-only — same pattern as
    # the lifecycle WARN probe above): test-like plan command ids whose
    # LATEST pass gate event has no metrics or only inline self-reported
    # counts (metrics_source != "parsed"), including ids with no gate event
    # at all, get one non-blocking WARN naming them — the fallback being
    # visible is the push toward report artifacts (JUnit XML) or verified
    # runner output formats. Reads only gate-result.jsonl + evidence-plan.
    # JS mirror: lib/status-source.js synthesizeAttention "test-count-provenance"
    # probe — change one, check the other.
    test_like_ids = [
        command.id for command in plan.commands if baseline._is_test_like_key(command.id)
    ]
    flagged_ids: list[str] = []
    for command_id in test_like_ids:
        pass_events = [
            event
            for event in events
            if event.get("gate") == command_id and event.get("status") == "pass"
        ]
        if not pass_events:
            flagged_ids.append(command_id)
            continue
        latest = pass_events[-1]
        if not isinstance(latest.get("metrics"), dict) or (
            latest.get("metrics_source") != "parsed"
        ):
            flagged_ids.append(command_id)
    if flagged_ids:
        warn.append(
            "测试门禁计数仅自报/未知: "
            + ", ".join(flagged_ids)
            + " — 建议接 report 产物（JUnit XML）或核对 runner 输出格式"
        )


def _check_not_applicable_evidence(
    *,
    plan: evidence_plan.NotApplicableEvidencePlan,
    events: list[dict],
    passed: list[str],
    missing: list[str],
) -> None:
    matching = [
        event
        for event in events
        if event.get("gate") == "baseline"
        and event.get("status") == "skipped"
        and event.get("hard") is False
        and event.get("command") == ""
        and event.get("summary") == plan.reason
        and isinstance(event.get("evidence"), list)
        and evidence_plan.PLAN_FILENAME in event.get("evidence", [])
        and event.get("new_failures") == 0
    ]
    if len(matching) != 1:
        missing.append("valid not_applicable baseline gate not found")
    else:
        passed.append("baseline explicitly marked not applicable")


def _declares_ac_section(text: str) -> bool:
    """True when prd.md text declares an acceptance-criteria section.

    Matches both English (``Acceptance Criteria``) and Chinese (``验收``)
    markers in headings or bold labels.
    """
    return "acceptance criteria" in text.lower() or "验收" in text


def _check_ac_complete(task_dir: Path, passed: list[str], missing: list[str]) -> None:
    """Content-level AC gate: every prd.md acceptance checkbox must be
    checked AND meta.ac_checked_at must be fresher than prd.md's mtime
    (2026-08-27: upgrades "task done" from file-existence to content
    evidence; reuses the gate module's parser via import, no subprocess).
    """
    prd_path = task_dir / "prd.md"
    if not prd_path.is_file():
        return  # prd.md existence is reported by its own check above.

    try:
        text = prd_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return

    # Scope reconciliation (2026-08-27): the standalone gate enforces
    # "zero checkboxes anywhere → fail" (US-001 AC3), but this checklist
    # only fires when prd.md actually declares an acceptance-criteria
    # section — lightweight fixture-style prds (a bare title, no AC
    # section) have no completion standard to audit and stay untouched,
    # preserving the pre-existing checklist contract for such tasks.
    if not _declares_ac_section(text):
        return
    items = gate_ac_checklist._parse_ac(text)

    if not items:
        missing.append(
            "AC checklist: no acceptance criteria found in prd.md "
            "(zero checkboxes — completion standard undefined)"
        )
        return

    total = len(items)
    done = sum(1 for checked, _ in items if checked)
    if done < total:
        missing.append(f"AC checklist incomplete ({done}/{total})")
        return

    data = _read_task_json(task_dir)
    meta = data.get("meta") if isinstance(data, dict) else None
    checked_at = meta.get("ac_checked_at") if isinstance(meta, dict) else None
    if not checked_at:
        missing.append(
            "AC checklist complete but meta.ac_checked_at not set — "
            "run gate_ac_checklist.py --task <task-dir>"
        )
        return
    try:
        stale = gate_ac_checklist.is_stale(str(checked_at), prd_path)
    except ValueError:
        missing.append(
            "meta.ac_checked_at is not a valid ISO timestamp — "
            "rerun gate_ac_checklist.py"
        )
        return
    if stale:
        missing.append(
            "AC checklist stale: prd.md modified after the last check — "
            "rerun gate_ac_checklist.py --task <task-dir>"
        )
        return
    passed.append(f"AC checklist complete ({total}/{total})")


def check_task(task_dir: Path) -> dict:
    """Return {"passed": [...], "missing": [...], "warnings": [...]}."""
    data = _read_task_json(task_dir)
    is_complex = (task_dir / "design.md").is_file()
    passed: list[str] = []
    missing: list[str] = []
    warnings: list[str] = []

    try:
        plan = evidence_plan.load_evidence_plan(task_dir)
    except evidence_plan.EvidencePlanError as exc:
        plan = None
        missing.append(f"evidence-plan.json missing or invalid: {exc}")

    # Required for all tasks
    if (task_dir / "prd.md").is_file():
        passed.append("prd.md exists")
    else:
        missing.append("prd.md missing")

    # Content-level AC completeness (2026-08-27): appended right after the
    # prd.md existence check so delivery blocks on unchecked criteria.
    _check_ac_complete(task_dir, passed, missing)

    # Required for complex tasks
    if is_complex:
        for f in ("design.md", "implement.md"):
            if (task_dir / f).is_file():
                passed.append(f"{f} exists")
            else:
                missing.append(f"{f} missing (complex task)")

    # implement.jsonl / check.jsonl should have real entries
    for jf in ("implement.jsonl", "check.jsonl"):
        path = task_dir / jf
        if path.is_file():
            lines = [
                line
                for line in path.read_text().splitlines()
                if line.strip() and '"_example"' not in line
            ]
            if lines:
                passed.append(f"{jf} has {len(lines)} real entries")
            else:
                warnings.append(f"{jf} exists but has no real entries (only _example)")
        else:
            warnings.append(f"{jf} not found")

    # Evidence runtime
    gr = task_dir / "gate-result.jsonl"
    events = _read_gate_events(gr, warnings)
    if gr.is_file():
        count = len(events)
        passed.append(f"gate-result.jsonl has {count} events")
        # Check for any fail status
        fails = 0
        warns = 0
        for evt in events:
            if evt.get("status") == "fail" and evt.get("hard"):
                fails += 1
            elif evt.get("status") == "warn":
                warns += 1
        if fails > 0:
            missing.append(f"{fails} hard-gate failures in gate-result.jsonl")
        if warns > 0:
            warnings.append(f"{warns} soft-gate warnings (scars) — review before wrap-up")
    else:
        warnings.append("gate-result.jsonl not found (no evidence trail)")

    # 2026-08-26 hardening: once implementation evidence exists, the formal
    # PRD confirmation must be recorded (gate_prd_confirm.py --confirm) — a
    # verbal "go ahead" in chat leaves meta empty and the panel stays red.
    implement_ran = any(
        event.get("phase") in ("implement", "check") for event in events
    )
    meta = data.get("meta") if isinstance(data, dict) else None
    if implement_ran:
        if isinstance(meta, dict) and meta.get("prd_confirmed"):
            passed.append("PRD confirmation recorded (meta.prd_confirmed)")
        else:
            missing.append(
                "meta.prd_confirmed not set — run gate_prd_confirm.py --confirm "
                "after the user approves the plan"
            )

    # Baseline
    baseline_diff = task_dir / "baseline" / "diff.json"
    if baseline_diff.is_file():
        try:
            diff = json.loads(baseline_diff.read_text(encoding="utf-8"))
            new_fails = len(diff.get("new_failures", []))
            if new_fails > 0:
                missing.append(f"baseline diff shows {new_fails} new failures")
            else:
                passed.append("baseline diff clean (no new failures)")
        except json.JSONDecodeError:
            warnings.append("baseline/diff.json malformed")
    else:
        warnings.append("baseline/diff.json not found")

    if isinstance(plan, evidence_plan.RequiredEvidencePlan):
        _check_required_evidence(
            task_dir=task_dir,
            plan=plan,
            events=events,
            passed=passed,
            missing=missing,
            warnings=warnings,
        )
    elif isinstance(plan, evidence_plan.NotApplicableEvidencePlan):
        _check_not_applicable_evidence(
            plan=plan,
            events=events,
            passed=passed,
            missing=missing,
        )

    # Optional traceability becomes a hard delivery contract when selected.
    verification_path = task_dir / "verification-contract.json"
    if verification_path.is_file():
        try:
            import verification_contract_check
        except ImportError:
            missing.append(
                "verification contract selected but verification_contract_check.py is unavailable"
            )
        else:
            results_path = task_dir / "case-results.jsonl"
            try:
                contract = json.loads(verification_path.read_text(encoding="utf-8"))
                if not isinstance(contract, dict):
                    raise verification_contract_check.ContractInputError(
                        "contract root must be a JSON object"
                    )
                result_lines = (
                    results_path.read_text(encoding="utf-8").splitlines()
                    if results_path.is_file()
                    else []
                )
                case_results = verification_contract_check.parse_results(result_lines)
                verification = verification_contract_check.check_contract(
                    contract,
                    case_results,
                    require_frozen=True,
                    require_results=True,
                )
            except (
                OSError,
                json.JSONDecodeError,
                verification_contract_check.ContractInputError,
            ) as exc:
                missing.append(f"verification contract unreadable: {exc}")
            else:
                if verification["issues"]:
                    missing.extend(
                        f"verification contract: {issue}"
                        for issue in verification["issues"]
                    )
                else:
                    passed.append(
                        "verification contract frozen with complete current results"
                    )

    # Task status should be in_progress (not planning)
    status = data.get("status", "unknown")
    if status == "completed":
        warnings.append("task already completed")
    elif status != "in_progress":
        warnings.append(f"task status is '{status}', expected 'in_progress'")

    # Branch info
    if data.get("branch"):
        passed.append(f"branch set: {data['branch']}")
    else:
        warnings.append("no git branch recorded in task.json")

    # Research artifacts (recommended for complex)
    research_dir = task_dir / "research"
    if research_dir.is_dir():
        files = list(research_dir.glob("*.md"))
        if files:
            passed.append(f"research/ has {len(files)} files")
        else:
            warnings.append("research/ dir exists but empty")
    elif is_complex:
        warnings.append("research/ not found (recommended for complex tasks)")

    return {"passed": passed, "missing": missing, "warnings": warnings}


def main() -> int:
    task_resolver.force_utf8_stdio()
    parser = argparse.ArgumentParser(description="Delivery completion checklist")
    parser.add_argument("--task", required=True, help="Task name, relative path, or absolute path.")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    args = parser.parse_args()

    try:
        task_dir = task_resolver.resolve_task_dir(args.task)
    except FileNotFoundError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 2

    result = check_task(task_dir)

    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        print("=" * 60)
        print("Delivery Checklist")
        print("=" * 60)
        if result["passed"]:
            print("\n✓ Passed:")
            for item in result["passed"]:
                print(f"  ✓ {item}")
        if result["missing"]:
            print("\n✗ Missing (blocks delivery):")
            for item in result["missing"]:
                print(f"  ✗ {item}")
        if result["warnings"]:
            print("\n⚠ Warnings (review before wrap-up):")
            for item in result["warnings"]:
                print(f"  ⚠ {item}")

        if result["missing"]:
            print(f"\nNOT READY: {len(result['missing'])} blocking issue(s)")
        else:
            print("\nREADY: all checks passed")

    return 1 if result["missing"] else 0


if __name__ == "__main__":
    sys.exit(main())
