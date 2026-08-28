"""Behavioral tests for gates used while developing with the workflow."""
from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


BUNDLE_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = BUNDLE_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import delivery_checklist  # noqa: E402
import evidence_plan  # noqa: E402
import gate_result  # noqa: E402
import plan_contract_check  # noqa: E402
import scar_summary  # noqa: E402
import verification_contract_check as verification  # noqa: E402


def valid_contract() -> dict:
    return {
        "schema": 1,
        "spec_revision": 1,
        "freeze": {
            "status": "frozen",
            "approved_by": "product-owner",
            "approved_at": "2026-07-10T04:00:00Z",
        },
        "requirements": [
            {
                "id": "REQ-DEMO-001",
                "title": "Demonstrate traceability",
                "applicability": "applicable",
            }
        ],
        "cases": [
            {
                "id": "BC-DEMO-001",
                "level": "business",
                "title": "Observe the outcome",
                "requirement_ids": ["REQ-DEMO-001"],
                "priority": "P0",
                "applicability": "applicable",
                "automatable": False,
                "manual_reason": "A product owner checks the outcome",
            }
        ],
    }


class WorkflowRuntimeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.task_dir = self.root / ".trellis" / "tasks" / "sample"
        self.task_dir.mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write_task(self, status: str = "in_progress", prd_confirmed: bool = True) -> None:
        task: dict = {"name": "sample", "status": status, "branch": "feature/sample"}
        if prd_confirmed:
            # gate_prd_confirm.py records an ISO timestamp string here;
            # 08-26 delivery hardening blocks without it.
            task["meta"] = {"prd_confirmed": "2026-08-27T00:00:00+00:00"}
        (self.task_dir / "task.json").write_text(
            json.dumps(
                task
            ),
            encoding="utf-8",
        )

    def write_required_evidence_chain(self) -> None:
        plan_payload = {
            "schema": 1,
            "mode": "required",
            "commands": [{"id": "test", "command": "python3 -m unittest"}],
        }
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(plan_payload), encoding="utf-8"
        )
        plan = evidence_plan.load_evidence_plan(self.task_dir)
        plan_sha256 = evidence_plan.canonical_plan_sha256(plan)
        baseline_dir = self.task_dir / "baseline"
        baseline_dir.mkdir(exist_ok=True)
        snapshot = {
            "schema": 1,
            "task": "sample",
            "plan_sha256": plan_sha256,
            "commands": {
                "test": {
                    "command": "python3 -m unittest",
                    "exit_code": 0,
                    "failures": [],
                }
            },
        }
        for phase in ("before", "after"):
            phase_snapshot = dict(snapshot)
            if phase == "before":
                phase_snapshot["captured_task_status"] = "planning"
                phase_snapshot["workspace_sha256"] = "a" * 64
            (baseline_dir / f"{phase}.json").write_text(
                json.dumps(phase_snapshot), encoding="utf-8"
            )
        (baseline_dir / "diff.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "task": "sample",
                    "new_failures": [],
                    "known_failures": [],
                    "resolved_failures": [],
                    "blocking": False,
                }
            ),
            encoding="utf-8",
        )
        event = gate_result.build_event(
            task="sample",
            phase="implement",
            gate="baseline",
            status="pass",
            command="python3 -m unittest",
            duration_ms=1,
            hard="hard",
            summary="new_failures=0",
            evidence=["baseline/diff.json"],
            new_failures=0,
        )
        gate_result.append_event(task_dir=self.task_dir, event=event)
        test_event = gate_result.build_event(
            task="sample",
            phase="check",
            gate="test",
            status="pass",
            command="python3 -m unittest",
            duration_ms=1,
            hard="hard",
            summary="passed",
            evidence=[],
            new_failures=0,
        )
        gate_result.append_event(task_dir=self.task_dir, event=test_event)
        # check_ran=True above obligates the 2.2 contract artifacts
        # (contracts/check.md) — the 08-26 hardening blocks delivery without them.
        for report in ("test-report-unit.md", "test-report-integration.md"):
            (self.task_dir / report).write_text(
                f"# {report}\n", encoding="utf-8"
            )

        # 2.2 contract artifacts (2026-08-26 hardening): the chain helper
        # models a COMPLETE evidence chain, reports included
        (self.task_dir / "test-report-unit.md").write_text("# unit\n", encoding="utf-8")
        (self.task_dir / "test-report-integration.md").write_text(
            "# integration\n", encoding="utf-8"
        )

    def run_script(self, name: str, *args: str) -> subprocess.CompletedProcess[str]:
        env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
        return subprocess.run(
            [sys.executable, str(SCRIPTS_DIR / name), *args],
            cwd=self.root,
            text=True,
            encoding="utf-8",
            errors="replace",
            capture_output=True,
            check=False,
            env=env,
        )

    def load_evidence_activate_module(self):
        module_path = SCRIPTS_DIR / "evidence_activate.py"
        if not module_path.is_file():
            self.fail("evidence_activate.py is missing")
        spec = importlib.util.spec_from_file_location(
            "evidence_activate_under_test", module_path
        )
        if spec is None or spec.loader is None:
            self.fail("could not load evidence_activate.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        return module

    def init_git_project(self) -> None:
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        subprocess.run(
            ["git", "config", "user.email", "test@example.com"],
            cwd=self.root,
            check=True,
        )
        subprocess.run(
            ["git", "config", "user.name", "Test"], cwd=self.root, check=True
        )
        (self.root / "README.md").write_text("# fixture\n", encoding="utf-8")
        subprocess.run(["git", "add", "README.md"], cwd=self.root, check=True)
        subprocess.run(
            ["git", "commit", "-q", "-m", "init"], cwd=self.root, check=True
        )

    def test_evidence_activation_captures_before_prior_to_task_start(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="planning")
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [
                        {
                            "id": "test",
                            "command": f"{sys.executable} -c 'print(\"baseline\")'",
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )
        task_script = self.root / "task.py"
        task_script.write_text(
            "from pathlib import Path\n"
            "import json, sys\n"
            "task = Path(sys.argv[2])\n"
            "before = task / 'baseline' / 'before.json'\n"
            "if not before.is_file():\n"
            "    raise SystemExit(9)\n"
            "data = json.loads((task / 'task.json').read_text())\n"
            "data['status'] = 'in_progress'\n"
            "(task / 'task.json').write_text(json.dumps(data))\n",
            encoding="utf-8",
        )

        return_code = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )

        self.assertEqual(return_code, 0)
        before = json.loads(
            (self.task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
        )
        self.assertEqual(before["evidence_plan"]["sha256"], before["plan_sha256"])
        self.assertEqual(before["captured_task_status"], "planning")
        self.assertEqual(
            json.loads((self.task_dir / "task.json").read_text())["status"],
            "in_progress",
        )

    def test_evidence_activation_records_not_applicable_before_start(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="planning")
        reason = "Documentation-only change"
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {"schema": 1, "mode": "not_applicable", "reason": reason}
            ),
            encoding="utf-8",
        )
        task_script = self.root / "task.py"
        task_script.write_text(
            "from pathlib import Path\n"
            "import json, sys\n"
            "task = Path(sys.argv[2])\n"
            "if not (task / 'gate-result.jsonl').is_file():\n"
            "    raise SystemExit(9)\n"
            "data = json.loads((task / 'task.json').read_text())\n"
            "data['status'] = 'in_progress'\n"
            "(task / 'task.json').write_text(json.dumps(data))\n",
            encoding="utf-8",
        )

        return_code = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )

        self.assertEqual(return_code, 0)
        events = [
            json.loads(line)
            for line in (self.task_dir / "gate-result.jsonl")
            .read_text(encoding="utf-8")
            .splitlines()
        ]
        baseline_events = [e for e in events if e["gate"] == "baseline"]
        self.assertEqual(len(baseline_events), 1)
        # 08-27 wiring: a successful start also records one readiness event
        # (this fixture lacks prd.md, so it lands as a fail — existence
        # is what this test pins, not its status).
        self.assertEqual(
            len([e for e in events if e["gate"] == "readiness"]), 1
        )
        event = baseline_events[0]
        self.assertEqual(event["gate"], "baseline")
        self.assertEqual(event["status"], "skipped")
        self.assertFalse(event["hard"])
        self.assertEqual(event["command"], "")
        self.assertEqual(event["summary"], reason)
        self.assertEqual(event["evidence"], ["evidence-plan.json"])

    def test_not_applicable_activation_retry_keeps_one_skipped_event(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="planning")
        reason = "Documentation-only change"
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {"schema": 1, "mode": "not_applicable", "reason": reason}
            ),
            encoding="utf-8",
        )
        task_script = self.root / "task.py"
        task_script.write_text("raise SystemExit(7)\n", encoding="utf-8")

        first = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )
        second = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "not_applicable",
                    "reason": "Different reason",
                }
            ),
            encoding="utf-8",
        )
        changed_plan = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )

        self.assertEqual((first, second, changed_plan), (7, 7, 2))
        events = [
            json.loads(line)
            for line in (self.task_dir / "gate-result.jsonl")
            .read_text(encoding="utf-8")
            .splitlines()
        ]
        self.assertEqual(len(events), 1)

    def test_evidence_activation_rejects_in_progress_before_backfill(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="in_progress")
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [{"id": "test", "command": "python3 -m unittest"}],
                }
            ),
            encoding="utf-8",
        )
        task_script = self.root / "task.py"
        task_script.write_text("raise SystemExit(9)\n", encoding="utf-8")

        return_code = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )

        self.assertEqual(return_code, 2)
        self.assertFalse((self.task_dir / "baseline" / "before.json").exists())

    def test_evidence_activation_retry_requires_unchanged_plan_and_workspace(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="planning")
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [
                        {
                            "id": "test",
                            "command": f"{sys.executable} -c 'print(\"baseline\")'",
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )
        task_script = self.root / "task.py"
        task_script.write_text(
            "from pathlib import Path\n"
            "import sys\n"
            "task = Path(sys.argv[2])\n"
            "attempts = task / 'baseline' / 'start-attempts'\n"
            "count = int(attempts.read_text()) + 1 if attempts.exists() else 1\n"
            "attempts.write_text(str(count))\n"
            "raise SystemExit(7)\n",
            encoding="utf-8",
        )

        first = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )
        before_path = self.task_dir / "baseline" / "before.json"
        first_before = before_path.read_text(encoding="utf-8")
        before = json.loads(first_before)
        second = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )
        (self.root / "README.md").write_text("changed\n", encoding="utf-8")
        third = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=task_script,
        )

        self.assertEqual((first, second, third), (7, 7, 2))
        self.assertEqual(before_path.read_text(encoding="utf-8"), first_before)
        self.assertEqual(len(before["workspace_sha256"]), 64)
        self.assertEqual(
            (self.task_dir / "baseline" / "start-attempts").read_text(), "2"
        )

    def test_prd_confirmation_persists(self) -> None:
        self.write_task(status="planning", prd_confirmed=False)
        (self.task_dir / "prd.md").write_text(
            "# Goal\n\nShip an observable workflow.\n", encoding="utf-8"
        )

        before = self.run_script("gate_prd_confirm.py", "--task", "sample", "--status")
        confirm = self.run_script("gate_prd_confirm.py", "--task", "sample", "--confirm")
        after = self.run_script("gate_prd_confirm.py", "--task", "sample", "--status")

        self.assertEqual((before.returncode, confirm.returncode, after.returncode), (1, 0, 0))
        task = json.loads((self.task_dir / "task.json").read_text(encoding="utf-8"))
        self.assertIn("prd_confirmed", task["meta"])

    def test_plan_contract_is_advisory_and_reports_missing_sections(self) -> None:
        (self.task_dir / "prd.md").write_text("# Small plan\n", encoding="utf-8")
        result = plan_contract_check.check_task(self.task_dir)

        self.assertTrue(result["warnings"])
        self.assertEqual(plan_contract_check.main(["--task", str(self.task_dir)]), 0)

    def test_delivery_blocks_hard_failures_and_accepts_clean_baseline(self) -> None:
        self.write_task()
        for name in ("prd.md", "design.md", "implement.md"):
            (self.task_dir / name).write_text(f"# {name}\n", encoding="utf-8")
        self.write_required_evidence_chain()
        (self.task_dir / "gate-result.jsonl").write_text(
            json.dumps({"status": "fail", "hard": True, "gate": "tests"}) + "\n",
            encoding="utf-8",
        )
        blocked = delivery_checklist.check_task(self.task_dir)
        self.assertIn("1 hard-gate failures in gate-result.jsonl", blocked["missing"])

        (self.task_dir / "gate-result.jsonl").unlink()
        self.write_required_evidence_chain()
        clean = delivery_checklist.check_task(self.task_dir)
        self.assertEqual(clean["missing"], [])

    def test_delivery_blocks_missing_evidence_plan(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")

        result = delivery_checklist.check_task(self.task_dir)

        self.assertTrue(
            any(
                item.startswith("evidence-plan.json missing or invalid:")
                for item in result["missing"]
            )
        )

    def test_delivery_accepts_complete_required_evidence_chain(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()

        result = delivery_checklist.check_task(self.task_dir)

        self.assertEqual(result["missing"], [])

    def test_delivery_blocks_required_command_and_plan_mismatch(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        after_path = self.task_dir / "baseline" / "after.json"
        after = json.loads(after_path.read_text(encoding="utf-8"))
        after["commands"]["test"]["command"] = "python3 -m pytest"
        after["plan_sha256"] = "0" * 64
        after_path.write_text(json.dumps(after), encoding="utf-8")

        result = delivery_checklist.check_task(self.task_dir)

        self.assertTrue(any("command set mismatch" in item for item in result["missing"]))
        self.assertTrue(any("plan SHA mismatch" in item for item in result["missing"]))

    def test_delivery_blocks_required_before_without_activation_metadata(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        before_path = self.task_dir / "baseline" / "before.json"
        before = json.loads(before_path.read_text(encoding="utf-8"))
        before.pop("captured_task_status")
        before.pop("workspace_sha256")
        before_path.write_text(json.dumps(before), encoding="utf-8")

        result = delivery_checklist.check_task(self.task_dir)

        self.assertIn("baseline before was not captured during planning", result["missing"])
        self.assertIn("baseline before workspace SHA missing or invalid", result["missing"])

    def _write_midtask_before(self) -> None:
        """Flip the fixture before-snapshot to a mid-task capture."""
        before_path = self.task_dir / "baseline" / "before.json"
        before = json.loads(before_path.read_text(encoding="utf-8"))
        before["captured_task_status"] = "in_progress"
        before_path.write_text(json.dumps(before), encoding="utf-8")

    def _write_human_gate(self) -> None:
        (self.task_dir / "lifecycle-events.jsonl").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "ts": "2026-08-27T00:00:00Z",
                    "task": "sample",
                    "kind": "human-gate",
                    "anchor": "other",
                    "question": "2.1b diff adjudication + before status",
                    "answer": "mid-task instruction; diff corroborates pre-change state",
                }
            )
            + "\n",
            encoding="utf-8",
        )

    def test_delivery_downgrades_midtask_before_with_adjudication(self) -> None:
        # sync guide §7.1: in_progress + clean diff + human-gate → WARN, not block
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        self._write_midtask_before()
        self._write_human_gate()

        result = delivery_checklist.check_task(self.task_dir)

        self.assertNotIn(
            "baseline before was not captured during planning", result["missing"]
        )
        self.assertTrue(
            any("adjudicated downgrade" in w for w in result["warnings"]),
            result["warnings"],
        )

    def test_delivery_midtask_before_without_human_gate_still_blocks(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        self._write_midtask_before()

        result = delivery_checklist.check_task(self.task_dir)

        self.assertIn(
            "baseline before was not captured during planning", result["missing"]
        )

    def test_delivery_midtask_before_with_dirty_diff_still_blocks(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        self._write_midtask_before()
        self._write_human_gate()
        diff_path = self.task_dir / "baseline" / "diff.json"
        diff = json.loads(diff_path.read_text(encoding="utf-8"))
        diff["new_failures"] = ["[test] boom"]
        diff["blocking"] = True
        diff_path.write_text(json.dumps(diff), encoding="utf-8")

        result = delivery_checklist.check_task(self.task_dir)

        self.assertIn(
            "baseline before was not captured during planning", result["missing"]
        )

    def test_delivery_blocks_required_chain_without_passing_baseline_gate(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        (self.task_dir / "gate-result.jsonl").unlink()

        result = delivery_checklist.check_task(self.task_dir)

        self.assertIn("required baseline pass gate not found", result["missing"])

    def test_delivery_test_gate_requires_zero_new_failures(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        events_path = self.task_dir / "gate-result.jsonl"
        events = [
            json.loads(line)
            for line in events_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]

        def rewrite_test_gate_new_failures(value: int) -> None:
            for event in events:
                if event.get("gate") in ("test", "test-api", "test-e2e"):
                    event["new_failures"] = value
            events_path.write_text(
                "\n".join(json.dumps(event) for event in events) + "\n",
                encoding="utf-8",
            )

        rewrite_test_gate_new_failures(2)
        blocked = delivery_checklist.check_task(self.task_dir)
        # 2026-08-26 hardening: a pass event with new_failures > 0 does NOT
        # count as coverage — the plan id stays uncovered (exact-id contract)
        self.assertIn(
            "evidence-plan command id(s) without an exact-id pass gate event: test",
            blocked["missing"],
        )

        rewrite_test_gate_new_failures(0)
        clean = delivery_checklist.check_task(self.task_dir)
        self.assertEqual(clean["missing"], [])

    # ------------------------------------------------------------------
    # 08-28 artifact-first probe (US-003): WARN when test-like plan ids'
    # latest pass gate event has unknown/inline-only metrics.

    PROBE_WARN_MARK = "测试门禁计数仅自报/未知"

    def _has_probe_warning(self, result: dict) -> bool:
        return any(self.PROBE_WARN_MARK in w for w in result["warnings"])

    def _rewrite_test_gate_event(self, **fields) -> None:
        """Rewrite the LAST pass event of the plan id `test` in place."""
        events_path = self.task_dir / "gate-result.jsonl"
        events = [
            json.loads(line)
            for line in events_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        for event in reversed(events):
            if event.get("gate") == "test" and event.get("status") == "pass":
                event.update(fields)
                break
        events_path.write_text(
            "\n".join(json.dumps(event) for event in events) + "\n",
            encoding="utf-8",
        )

    def test_delivery_probe_warns_when_test_gate_counts_unknown(self) -> None:  # UT-009
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()  # plan id `test`, pass event has no metrics

        result = delivery_checklist.check_task(self.task_dir)

        self.assertTrue(self._has_probe_warning(result), result["warnings"])
        self.assertTrue(any("test" in w for w in result["warnings"]))

    def test_delivery_probe_warns_when_test_gate_counts_inline(self) -> None:  # UT-009
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        self._rewrite_test_gate_event(
            metrics={"total": 14, "passed": 12, "failed": 2, "skipped": 0},
            metrics_source="inline",
        )

        result = delivery_checklist.check_task(self.task_dir)

        self.assertTrue(self._has_probe_warning(result), result["warnings"])

    def test_delivery_probe_silent_when_test_gate_counts_parsed(self) -> None:  # UT-010
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        self.write_required_evidence_chain()
        self._rewrite_test_gate_event(
            metrics={"total": 14, "passed": 12, "failed": 2, "skipped": 0},
            metrics_source="parsed",
        )

        result = delivery_checklist.check_task(self.task_dir)

        self.assertFalse(self._has_probe_warning(result), result["warnings"])

    def test_delivery_probe_silent_without_test_like_commands(self) -> None:  # UT-011
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [{"id": "lint-only", "command": "pnpm lint"}],
                }
            ),
            encoding="utf-8",
        )
        (self.task_dir / "gate-result.jsonl").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "ts": "2026-08-28T00:00:00Z",
                    "task": "sample",
                    "phase": "check",
                    "gate": "lint-only",
                    "command": "pnpm lint",
                    "status": "pass",
                    "duration_ms": 10,
                    "hard": True,
                    "summary": "",
                    "evidence": [],
                    "new_failures": 0,
                }
            )
            + "\n",
            encoding="utf-8",
        )

        result = delivery_checklist.check_task(self.task_dir)

        self.assertFalse(self._has_probe_warning(result), result["warnings"])

    def test_delivery_requires_exact_soft_not_applicable_gate(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        reason = "Documentation-only change"
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {"schema": 1, "mode": "not_applicable", "reason": reason}
            ),
            encoding="utf-8",
        )
        invalid_event = gate_result.build_event(
            task="sample",
            phase="plan",
            gate="baseline",
            status="skipped",
            command="",
            duration_ms=0,
            hard="hard",
            summary=reason,
            evidence=["evidence-plan.json"],
            new_failures=0,
        )
        gate_result.append_event(task_dir=self.task_dir, event=invalid_event)

        invalid = delivery_checklist.check_task(self.task_dir)
        (self.task_dir / "gate-result.jsonl").unlink()
        valid_event = dict(invalid_event, hard=False)
        gate_result.append_event(task_dir=self.task_dir, event=valid_event)
        valid = delivery_checklist.check_task(self.task_dir)

        self.assertIn("valid not_applicable baseline gate not found", invalid["missing"])
        self.assertEqual(valid["missing"], [])

    def test_delivery_blocks_not_applicable_event_with_invalid_evidence_type(self) -> None:
        self.write_task()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        reason = "Documentation-only change"
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {"schema": 1, "mode": "not_applicable", "reason": reason}
            ),
            encoding="utf-8",
        )
        event = gate_result.build_event(
            task="sample",
            phase="plan",
            gate="baseline",
            status="skipped",
            command="",
            duration_ms=0,
            hard="soft",
            summary=reason,
            evidence=[],
            new_failures=0,
        )
        event["evidence"] = None
        gate_result.append_event(task_dir=self.task_dir, event=event)

        result = delivery_checklist.check_task(self.task_dir)

        self.assertIn("valid not_applicable baseline gate not found", result["missing"])

    def test_scar_summary_keeps_warn_and_skipped_events_visible(self) -> None:
        (self.task_dir / "gate-result.jsonl").write_text(
            "not-json\n"
            + json.dumps({"status": "warn", "gate": "lint"})
            + "\n"
            + json.dumps({"status": "skipped", "gate": "smoke"})
            + "\n",
            encoding="utf-8",
        )

        scars = scar_summary.extract_scars(scar_summary._read_gates(self.task_dir))
        self.assertEqual([scar["gate"] for scar in scars], ["lint", "smoke"])

    def test_rollback_counter_trips_then_resets(self) -> None:
        self.write_task()
        results = [
            self.run_script(
                "rollback_counter.py", "--task", "sample", "--record", "--phase", "2.1"
            )
            for _ in range(3)
        ]
        reset = self.run_script("rollback_counter.py", "--task", "sample", "--reset")

        self.assertEqual([result.returncode for result in results], [0, 0, 2])
        self.assertEqual(reset.returncode, 0)

    def test_verification_requires_current_passing_evidence(self) -> None:
        contract = valid_contract()
        result = verification.check_contract(
            contract, [], require_frozen=True, require_results=True
        )
        self.assertTrue(any("has no execution result" in issue for issue in result["issues"]))

        event = {
            "schema": 1,
            "case_id": "BC-DEMO-001",
            "spec_revision": 1,
            "status": "PASS",
            "ts": "2026-07-10T04:30:00Z",
            "command": "manual",
            "evidence": ["evidence/outcome.txt"],
        }
        passed = verification.check_contract(
            contract, [event], require_frozen=True, require_results=True
        )
        self.assertEqual(passed["issues"], [])

    # ------------------------------------------------------------------
    # 08-27 readiness-anchors: gate=readiness enum, prd_confirmed
    # activation precheck, readiness_check.py recomputing workflow 1.5.

    def test_gate_result_accepts_readiness_gate(self) -> None:
        event = gate_result.build_event(
            task="sample",
            phase="plan",
            gate="readiness",
            status="pass",
            command="",
            duration_ms=0,
            hard=None,
            summary="1.5 all conditions met",
            evidence=["prd.md"],
            new_failures=0,
        )
        self.assertEqual(event["phase"], "plan")
        self.assertEqual(event["gate"], "readiness")
        # soft by default: hard-blocking belongs to activate()'s precheck;
        # the event is the evidence projection, not a fuse.
        self.assertFalse(event["hard"])
        gate_result.append_event(task_dir=self.task_dir, event=event)

    def test_evidence_activation_rejects_unconfirmed_prd(self) -> None:
        evidence_activate = self.load_evidence_activate_module()
        self.init_git_project()
        self.write_task(status="planning", prd_confirmed=False)
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [
                        {"id": "test", "command": f"{sys.executable} -c 'print(1)'"}
                    ],
                }
            ),
            encoding="utf-8",
        )
        # The delegated task script must never run when the precheck fires.
        tripwire = self.root / "task.py"
        tripwire.write_text("raise SystemExit(9)\n", encoding="utf-8")

        return_code = evidence_activate.activate(
            task_dir=self.task_dir,
            project_root=self.root,
            task_script=tripwire,
        )

        self.assertEqual(return_code, 2)
        self.assertEqual(
            json.loads((self.task_dir / "task.json").read_text())["status"],
            "planning",
        )
        self.assertFalse((self.task_dir / "baseline").exists())
        self.assertFalse((self.task_dir / "gate-result.jsonl").exists())

    def write_readiness_green_task(self) -> None:
        self.write_task(status="in_progress")
        self.write_required_evidence_chain()
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        for name in ("implement.jsonl", "check.jsonl"):
            (self.task_dir / name).write_text(
                '{"file":"spec/x.md","reason":"r"}\n', encoding="utf-8"
            )

    def read_gate_events(self) -> list[dict]:
        path = self.task_dir / "gate-result.jsonl"
        return [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]

    def test_readiness_check_green_task_passes(self) -> None:
        self.write_readiness_green_task()
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        readiness = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ]
        self.assertEqual(len(readiness), 1)
        event = readiness[0]
        self.assertEqual(event["phase"], "plan")
        self.assertEqual(event["status"], "pass")
        self.assertFalse(event["hard"])

    def test_readiness_check_seed_only_jsonl_fails(self) -> None:
        self.write_readiness_green_task()
        (self.task_dir / "implement.jsonl").write_text(
            '{"_example": {"file": "...", "reason": "..."}}\n', encoding="utf-8"
        )
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 1, result.stdout)
        event = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertEqual(event["status"], "fail")
        self.assertIn("implement.jsonl", event["summary"])

    def test_readiness_check_inline_no_jsonl_files_passes(self) -> None:
        self.write_readiness_green_task()
        for name in ("implement.jsonl", "check.jsonl"):
            (self.task_dir / name).unlink()
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 0, result.stdout)
        event = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertEqual(event["status"], "pass")
        self.assertIn("inline platform", event["summary"])

    def test_readiness_check_missing_prd_confirmation_fails(self) -> None:
        self.write_readiness_green_task()
        self.write_task(status="in_progress", prd_confirmed=False)
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 1, result.stdout)
        event = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertEqual(event["status"], "fail")
        self.assertIn("prd_confirmed", event["summary"])

    def test_readiness_check_complex_missing_implement_md_fails(self) -> None:
        self.write_readiness_green_task()
        (self.task_dir / "design.md").write_text("# Design\n", encoding="utf-8")
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 1, result.stdout)
        event = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertIn("implement.md", event["summary"])

    def test_readiness_check_missing_research_is_warn_only(self) -> None:
        self.write_readiness_green_task()
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 0, result.stdout)
        event = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertEqual(event["status"], "pass")
        self.assertIn("research", event["summary"])

    def test_readiness_check_not_applicable_skipped_satisfies_baseline(self) -> None:
        self.write_task(status="in_progress")
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        reason = "Docs-only task"
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps({"schema": 1, "mode": "not_applicable", "reason": reason}),
            encoding="utf-8",
        )
        event = gate_result.build_event(
            task="sample",
            phase="plan",
            gate="baseline",
            status="skipped",
            command="",
            duration_ms=0,
            hard="soft",
            summary=reason,
            evidence=["evidence-plan.json"],
            new_failures=0,
        )
        gate_result.append_event(task_dir=self.task_dir, event=event)
        for name in ("implement.jsonl", "check.jsonl"):
            (self.task_dir / name).write_text(
                '{"file":"spec/x.md","reason":"r"}\n', encoding="utf-8"
            )
        result = self.run_script("readiness_check.py", "--task", "sample")
        self.assertEqual(result.returncode, 0, result.stdout)
        readiness = [
            e for e in self.read_gate_events() if e.get("gate") == "readiness"
        ][-1]
        self.assertEqual(readiness["status"], "pass")


if __name__ == "__main__":
    unittest.main()


class DeliveryHardeningTest(unittest.TestCase):
    """2026-08-26/27 hardening: exact-id gate coverage, report.json and
    lifecycle-anchor WARN probes (dsh-trellis audit anomalies ③④)."""

    def setUp(self) -> None:
        import tempfile

        self.root = Path(tempfile.mkdtemp(prefix="dc-hardening-"))
        self.task_dir = self.root / ".trellis" / "tasks" / "sample"
        self.task_dir.mkdir(parents=True)
        (self.task_dir / "prd.md").write_text("# PRD\n", encoding="utf-8")
        for name in ("design.md", "implement.md"):
            (self.task_dir / name).write_text(f"# {name}\n", encoding="utf-8")
        (self.task_dir / "task.json").write_text(
            json.dumps({"id": "sample", "status": "in_progress"}), encoding="utf-8"
        )

    def tearDown(self) -> None:
        import shutil

        shutil.rmtree(self.root, ignore_errors=True)

    def _write_chain(self, gate_ids=("test",)) -> None:
        plan_payload = {
            "schema": 1,
            "mode": "required",
            "commands": [
                {"id": cid, "command": f"run {cid}"} for cid in gate_ids
            ],
        }
        (self.task_dir / "evidence-plan.json").write_text(
            json.dumps(plan_payload), encoding="utf-8"
        )
        plan = evidence_plan.load_evidence_plan(self.task_dir)
        plan_sha256 = evidence_plan.canonical_plan_sha256(plan)
        baseline_dir = self.task_dir / "baseline"
        baseline_dir.mkdir(exist_ok=True)
        snapshot = {
            "schema": 1,
            "task": "sample",
            "plan_sha256": plan_sha256,
            "commands": {
                cid: {"command": f"run {cid}", "exit_code": 0, "failures": []}
                for cid in gate_ids
            },
        }
        before = dict(snapshot)
        before["captured_task_status"] = "planning"
        before["workspace_sha256"] = "a" * 64
        (baseline_dir / "before.json").write_text(json.dumps(before), encoding="utf-8")
        (baseline_dir / "after.json").write_text(json.dumps(snapshot), encoding="utf-8")
        (baseline_dir / "diff.json").write_text(
            json.dumps(
                {
                    "schema": 1,
                    "task": "sample",
                    "new_failures": [],
                    "known_failures": [],
                    "resolved_failures": [],
                    "blocking": False,
                }
            ),
            encoding="utf-8",
        )
        events = [
            {
                "schema": 1,
                "ts": "2026-08-27T00:00:00Z",
                "task": "sample",
                "phase": "plan",
                "gate": "baseline",
                "command": "baseline.py snapshot",
                "status": "pass",
                "duration_ms": 5,
                "hard": True,
                "summary": "",
                "evidence": [],
                "new_failures": 0,
            },
        ] + [
            {
                "schema": 1,
                "ts": f"2026-08-27T0{i + 1}:00:00Z",
                "task": "sample",
                "phase": "check",
                "gate": cid,
                "command": f"run {cid}",
                "status": "pass",
                "duration_ms": 10,
                "hard": True,
                "summary": "",
                "evidence": [],
                "new_failures": 0,
            }
            for i, cid in enumerate(gate_ids)
        ]
        (self.task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e) for e in events) + "\n", encoding="utf-8"
        )
        (self.task_dir / "meta.prd_confirmed.marker").unlink(missing_ok=True)
        task = json.loads((self.task_dir / "task.json").read_text(encoding="utf-8"))
        task.setdefault("meta", {})["prd_confirmed"] = True
        (self.task_dir / "task.json").write_text(json.dumps(task), encoding="utf-8")

    def test_exact_id_coverage_blocks_wrong_id_pass(self) -> None:
        self._write_chain(gate_ids=("unit", "api"))
        # a pass under the WRONG id (test) must NOT cover the plan ids
        events = [
            line
            for line in (self.task_dir / "gate-result.jsonl")
            .read_text(encoding="utf-8")
            .splitlines()
        ]
        rewritten = []
        for line in events:
            parsed = json.loads(line)
            parsed["gate"] = "test"  # collapse both to a foreign id
            rewritten.append(json.dumps(parsed))
        (self.task_dir / "gate-result.jsonl").write_text(
            "\n".join(rewritten) + "\n", encoding="utf-8"
        )
        result = delivery_checklist.check_task(self.task_dir)
        self.assertTrue(
            any("without an exact-id pass gate event" in item for item in result["missing"])
        )

    def test_report_json_gap_is_warn_not_block(self) -> None:
        self._write_chain()
        (self.task_dir / "test-report-unit.md").write_text("x", encoding="utf-8")
        (self.task_dir / "test-report-integration.md").write_text("x", encoding="utf-8")
        result = delivery_checklist.check_task(self.task_dir)
        self.assertEqual(result["missing"], [])
        self.assertTrue(any("report.json missing" in w for w in result["warnings"]))
        # providing it clears the warn
        (self.task_dir / "report.json").write_text("{}", encoding="utf-8")
        result2 = delivery_checklist.check_task(self.task_dir)
        self.assertFalse(any("report.json" in w for w in result2["warnings"]))
        self.assertTrue(any("report.json exists" in p for p in result2["passed"]))

    def test_lifecycle_anchor_probe_warns_only_when_log_exists(self) -> None:
        self._write_chain()
        (self.task_dir / "test-report-unit.md").write_text("x", encoding="utf-8")
        (self.task_dir / "test-report-integration.md").write_text("x", encoding="utf-8")
        (self.task_dir / "report.json").write_text("{}", encoding="utf-8")
        # no lifecycle log → no warn (never forces creating one)
        result = delivery_checklist.check_task(self.task_dir)
        self.assertFalse(any("human-gate" in w for w in result["warnings"]))
        # log WITHOUT anchor events → warn
        (self.task_dir / "lifecycle-events.jsonl").write_text(
            json.dumps({"schema": 1, "ts": "t", "task": "sample", "kind": "dispatch", "role": "implement", "status": "DONE"})
            + "\n",
            encoding="utf-8",
        )
        result2 = delivery_checklist.check_task(self.task_dir)
        self.assertTrue(any("no human-gate anchor" in w for w in result2["warnings"]))
        # log WITH an anchor event → passed line, no warn
        (self.task_dir / "lifecycle-events.jsonl").write_text(
            json.dumps({"schema": 1, "ts": "t", "task": "sample", "kind": "human-gate", "anchor": "activation-approval"})
            + "\n",
            encoding="utf-8",
        )
        result3 = delivery_checklist.check_task(self.task_dir)
        self.assertFalse(any("human-gate" in w for w in result3["warnings"]))
        self.assertTrue(
            any("anchors recorded: activation-approval" in p for p in result3["passed"])
        )
