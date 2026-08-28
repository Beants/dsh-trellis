"""Behavioral tests for the installed evidence runtime."""
from __future__ import annotations

import json
import importlib.util
import sys
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import baseline  # noqa: E402
import gate_result  # noqa: E402


class EvidenceRuntimeTest(unittest.TestCase):
    def load_evidence_plan_module(self):
        module_path = SCRIPTS_DIR / "evidence_plan.py"
        if not module_path.is_file():
            self.fail("evidence_plan.py is missing")
        spec = importlib.util.spec_from_file_location("evidence_plan_under_test", module_path)
        if spec is None or spec.loader is None:
            self.fail("could not load evidence_plan.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        return module

    def test_evidence_plan_parses_required_commands_and_has_stable_hash(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "mode": "required",
                        "commands": [
                            {"command": "python3 -m unittest discover -v", "id": "test"}
                        ],
                        "schema": 1,
                    }
                ),
                encoding="utf-8",
            )

            plan = evidence_plan.load_evidence_plan(task_dir)
            first_hash = evidence_plan.canonical_plan_sha256(plan)
            plan_path.write_text(
                '{"schema":1,"commands":[{"id":"test","command":"python3 -m unittest discover -v"}],"mode":"required"}\n',
                encoding="utf-8",
            )
            second_hash = evidence_plan.canonical_plan_sha256(
                evidence_plan.load_evidence_plan(task_dir)
            )

            self.assertEqual(plan.mode, "required")
            self.assertEqual(plan.commands[0].id, "test")
            self.assertEqual(first_hash, second_hash)
            self.assertEqual(len(first_hash), 64)

    def test_evidence_plan_parses_not_applicable_reason(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            (task_dir / "evidence-plan.json").write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "not_applicable",
                        "reason": "Documentation-only change",
                    }
                ),
                encoding="utf-8",
            )

            plan = evidence_plan.load_evidence_plan(task_dir)

            self.assertEqual(plan.mode, "not_applicable")
            self.assertEqual(plan.reason, "Documentation-only change")

    def test_evidence_plan_rejects_invalid_contracts(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        invalid_plans = {
            "missing schema": {"mode": "required", "commands": []},
            "duplicate ids": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "test", "command": "python3 -m unittest"},
                    {"id": "test", "command": "python3 -m pytest"},
                ],
            },
            "empty command": {
                "schema": 1,
                "mode": "required",
                "commands": [{"id": "test", "command": "  "}],
            },
            "no-op command": {
                "schema": 1,
                "mode": "required",
                "commands": [{"id": "test", "command": "true"}],
            },
            "missing reason": {"schema": 1, "mode": "not_applicable"},
        }
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            for name, payload in invalid_plans.items():
                with self.subTest(name=name):
                    (task_dir / "evidence-plan.json").write_text(
                        json.dumps(payload), encoding="utf-8"
                    )
                    with self.assertRaises(evidence_plan.EvidencePlanError):
                        evidence_plan.load_evidence_plan(task_dir)

    def test_baseline_blocks_only_new_failures(self) -> None:
        known = {
            "command": "typecheck",
            "exit_code": 1,
            "failures": ["src/old.ts:1:1 - error TS0001 old"],
        }
        changed = {
            "command": "typecheck",
            "exit_code": 1,
            "failures": [
                "src/old.ts:1:1 - error TS0001 old",
                "src/new.ts:2:2 - error TS0002 new",
            ],
        }

        result = baseline.compute_diff(
            before={"commands": {"typecheck": known}},
            after={"commands": {"typecheck": changed}},
            task="sample",
        )

        self.assertTrue(result["blocking"])
        self.assertEqual(len(result["known_failures"]), 1)
        self.assertEqual(len(result["new_failures"]), 1)

    def test_baseline_cli_writes_non_blocking_diff_for_known_failures(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            baseline_dir = task_dir / "baseline"
            baseline_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            payload = {
                "commands": {
                    "typecheck": {
                        "command": "typecheck",
                        "exit_code": 1,
                        "failures": ["known failure"],
                    }
                }
            }
            for phase in ("before", "after"):
                (baseline_dir / f"{phase}.json").write_text(
                    json.dumps(payload), encoding="utf-8"
                )

            return_code = baseline.main(
                ["diff", "--task", str(task_dir)]
            )

            self.assertEqual(return_code, 0)
            diff = json.loads((baseline_dir / "diff.json").read_text(encoding="utf-8"))
            self.assertFalse(diff["blocking"])

    def test_snapshot_if_missing_preserves_the_first_before_baseline(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            baseline_dir = task_dir / "baseline"
            baseline_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            before_path = baseline_dir / "before.json"
            sentinel = '{"schema": 1, "sentinel": "first"}\n'
            before_path.write_text(sentinel, encoding="utf-8")
            marker = root / "command-ran"

            output = StringIO()
            with redirect_stdout(output):
                return_code = baseline.main(
                    [
                        "snapshot",
                        "--task",
                        str(task_dir),
                        "--phase",
                        "before",
                        "--commands",
                        f"touch {marker}",
                        "--cwd",
                        str(root),
                        "--if-missing",
                    ]
                )

            self.assertEqual(return_code, 0)
            self.assertEqual(before_path.read_text(encoding="utf-8"), sentinel)
            self.assertFalse(marker.exists())
            self.assertIn("snapshot kept", output.getvalue())

    def test_snapshot_plan_uses_command_ids_and_persists_plan_hash(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text(
                '{"id": "sample"}', encoding="utf-8"
            )
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "test",
                                "command": f"{sys.executable} -c 'print(\"ok\")'",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            try:
                return_code = baseline.main(
                    [
                        "snapshot",
                        "--task",
                        str(task_dir),
                        "--phase",
                        "before",
                        "--plan",
                        str(plan_path),
                        "--cwd",
                        str(root),
                    ]
                )
            except SystemExit as exc:
                self.fail(f"baseline snapshot --plan is unsupported: {exc}")

            snapshot = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )
            plan = evidence_plan.load_evidence_plan(task_dir)
            self.assertEqual(return_code, 0)
            self.assertEqual(list(snapshot["commands"]), ["test"])
            self.assertEqual(
                snapshot["commands"]["test"]["command"],
                f"{sys.executable} -c 'print(\"ok\")'",
            )
            self.assertEqual(
                snapshot["plan_sha256"], evidence_plan.canonical_plan_sha256(plan)
            )

    def test_snapshot_attaches_metrics_and_declared_coverage(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            coverage_dir = root / "coverage"
            coverage_dir.mkdir()
            (coverage_dir / "coverage-summary.json").write_text(
                json.dumps({"total": {"lines": {"pct": 77.7}}}), encoding="utf-8"
            )
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "test",
                                "command": (
                                    f"{sys.executable} -c "
                                    "'print(\"Ran 12 tests\");print(\"OK\")'"
                                ),
                                "coverage": "coverage/coverage-summary.json",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )

            self.assertEqual(return_code, 0)
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            metrics = snapshot["commands"]["test"]["metrics"]
            self.assertEqual(metrics["total"], 12)
            self.assertEqual(metrics["passed"], 12)
            self.assertEqual(metrics["failed"], 0)
            self.assertEqual(metrics["skipped"], 0)
            self.assertEqual(metrics["coverage"], {"lines": 77.7})

    def test_snapshot_pyunit_command_attaches_metrics(self) -> None:  # UT-001
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "pyunit",
                                "command": (
                                    f"{sys.executable} -c "
                                    "'print(\"Ran 5 tests in 0.1s\");print();print(\"OK\")'"
                                ),
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )

            self.assertEqual(return_code, 0)
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            self.assertEqual(
                snapshot["commands"]["pyunit"]["metrics"],
                {"total": 5, "passed": 5, "failed": 0, "skipped": 0},
            )

    def test_snapshot_pyunit_unparsable_output_has_no_metrics_key(self) -> None:  # UT-004
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "pyunit",
                                "command": f"{sys.executable} -c 'print(\"hello\")'",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )

            self.assertEqual(return_code, 0)
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            self.assertNotIn("metrics", snapshot["commands"]["pyunit"])

    def test_is_test_like_key_truth_table(self) -> None:  # UT-008 (baseline half)
        for key in ("lint", "typecheck", "build"):
            self.assertFalse(baseline._is_test_like_key(key), key)
        for key in (
            "unit",
            "api",
            "e2e",
            "integration",
            "test",
            "test-api",
            "skill-tests",
            "pyunit",
        ):
            self.assertTrue(baseline._is_test_like_key(key), key)

    def test_snapshot_unknown_runner_output_has_no_metrics_key(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "lint",
                                "command": f"{sys.executable} -c 'print(\"all good\")'",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )

            self.assertEqual(return_code, 0)
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            self.assertNotIn("metrics", snapshot["commands"]["lint"])

    def test_snapshot_missing_declared_coverage_warns_but_does_not_block(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "test",
                                "command": (
                                    f"{sys.executable} -c "
                                    "'print(\"Ran 3 tests\");print(\"OK\")'"
                                ),
                                "coverage": "coverage/absent.json",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            stderr_buffer = StringIO()
            with redirect_stderr(stderr_buffer):
                return_code = baseline.main(
                    [
                        "snapshot",
                        "--task",
                        str(task_dir),
                        "--phase",
                        "after",
                        "--plan",
                        str(plan_path),
                        "--cwd",
                        str(root),
                    ]
                )

            self.assertEqual(return_code, 0)
            self.assertIn("coverage artifact not found", stderr_buffer.getvalue())
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            self.assertEqual(snapshot["commands"]["test"]["metrics"]["total"], 3)
            self.assertNotIn("coverage", snapshot["commands"]["test"]["metrics"])

    def test_snapshot_report_artifact_takes_priority_and_merges_coverage(self) -> None:  # UT-006
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            reports_dir = root / "reports"
            coverage_dir = root / "coverage"
            reports_dir.mkdir()
            coverage_dir.mkdir()
            (reports_dir / "junit.xml").write_text(
                '<?xml version="1.0"?>\n'
                '<testsuites tests="30" failures="1" errors="0" skipped="2">'
                '<testsuite name="a"/></testsuites>',
                encoding="utf-8",
            )
            (coverage_dir / "coverage-summary.json").write_text(
                json.dumps({"total": {"lines": {"pct": 77.7}}}), encoding="utf-8"
            )
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "test",
                                "command": (
                                    f"{sys.executable} -c 'print(\"just noise\")'"
                                ),
                                "report": "reports/junit.xml",
                                "coverage": "coverage/coverage-summary.json",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )

            self.assertEqual(return_code, 0)
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            # Counts come from the JUnit artifact (stdout is unparsable noise),
            # coverage from its declared artifact — both merge.
            self.assertEqual(
                snapshot["commands"]["test"]["metrics"],
                {
                    "total": 30,
                    "passed": 27,
                    "failed": 1,
                    "skipped": 2,
                    "coverage": {"lines": 77.7},
                },
            )

    def test_snapshot_missing_report_artifact_warns_and_falls_back_to_stdout(self) -> None:  # UT-007
        import subprocess

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # git init keeps _workspace_sha256 silent so the report WARN is
            # the ONLY stderr WARN (the assertion pins exactly one line).
            subprocess.run(
                ["git", "init", "-q"], cwd=root, check=True, capture_output=True
            )
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "test",
                                "command": (
                                    f"{sys.executable} -c "
                                    "'print(\"3 failed, 20 passed, 2 skipped in 0.5s\")'"
                                ),
                                "report": "reports/missing.xml",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            stderr_buffer = StringIO()
            with redirect_stderr(stderr_buffer):
                return_code = baseline.main(
                    [
                        "snapshot",
                        "--task",
                        str(task_dir),
                        "--phase",
                        "after",
                        "--plan",
                        str(plan_path),
                        "--cwd",
                        str(root),
                    ]
                )

            self.assertEqual(return_code, 0)
            stderr_lines = [
                line
                for line in stderr_buffer.getvalue().splitlines()
                if line.startswith("WARN")
            ]
            self.assertEqual(len(stderr_lines), 1)
            self.assertIn("reports/missing.xml", stderr_lines[0])
            snapshot = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            # Fallback: counts parsed from stdout.
            self.assertEqual(
                snapshot["commands"]["test"]["metrics"],
                {"total": 25, "passed": 20, "failed": 3, "skipped": 2},
            )

    def test_gate_results_append_and_preserve_required_fields(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            event = gate_result.build_event(
                task="sample",
                phase="check",
                gate="typecheck",
                status="pass",
                command="pnpm typecheck",
                duration_ms=25,
                hard=None,
                summary="passed",
                evidence=["logs/typecheck.txt"],
                new_failures=0,
            )
            target = gate_result.append_event(
                task_dir=task_dir, event=event
            )
            gate_result.append_event(task_dir=task_dir, event=event)

            lines = target.read_text(encoding="utf-8").splitlines()
            self.assertEqual(len(lines), 2)
            written = json.loads(lines[0])
            self.assertEqual(written["schema"], 1)
            self.assertTrue(written["hard"])
            self.assertEqual(written["evidence"], ["logs/typecheck.txt"])

    def test_gate_result_rejects_invalid_contract_values(self) -> None:
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.build_event(
                task="sample",
                phase="unknown",
                gate="typecheck",
                status="pass",
                command="x",
                duration_ms=0,
                hard=None,
                summary="x",
                evidence=[],
                new_failures=0,
            )

    def test_gate_event_carries_inline_metrics(self) -> None:
        event = gate_result.build_event(
            task="sample",
            phase="check",
            gate="test",
            status="pass",
            command="pnpm test",
            duration_ms=1200,
            hard=None,
            summary="30 tests OK",
            evidence=[],
            new_failures=0,
            metrics={"total": 30, "passed": 28, "failed": 1, "skipped": 1},
        )
        self.assertEqual(event["metrics"]["total"], 30)
        self.assertEqual(event["metrics"]["failed"], 1)

    def test_gate_metrics_validation_rejects_bad_shapes(self) -> None:
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics("not a dict")
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"total": -1})
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"passed": True})
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"coverage": {"lines": "high"}})
        # Unknown keys are preserved, valid shapes pass through.
        validated = gate_result.validate_metrics(
            {"total": 3, "passed": 3, "failed": 0, "skipped": 0, "custom": {"a": 1}}
        )
        self.assertEqual(validated["custom"], {"a": 1})

    def test_gate_metrics_rejects_nonfinite_or_out_of_range_coverage(self) -> None:
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"coverage": {"lines": float("nan")}})
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"coverage": {"lines": float("inf")}})
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.validate_metrics({"coverage": {"lines": 150}})
        ok = gate_result.validate_metrics({"coverage": {"lines": 0, "branches": 100}})
        self.assertEqual(ok["coverage"]["branches"], 100)

    def test_gate_append_with_parse_output_attaches_counts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            runner_output = Path(tmp) / "runner-output.txt"
            runner_output.write_text("Ran 21 tests in 0.4s\n\nOK\n", encoding="utf-8")

            return_code = gate_result.main(
                [
                    "append",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "check",
                    "--gate",
                    "test",
                    "--status",
                    "pass",
                    "--command",
                    "python -m unittest discover",
                    "--duration-ms",
                    "400",
                    "--summary",
                    "21 tests OK",
                    "--parse-output",
                    str(runner_output),
                ]
            )

            self.assertEqual(return_code, 0)
            line = (task_dir / "gate-result.jsonl").read_text(
                encoding="utf-8"
            ).splitlines()[0]
            written = json.loads(line)
            self.assertEqual(written["metrics"]["total"], 21)
            self.assertEqual(written["metrics"]["passed"], 21)

    def test_gate_append_parse_output_reads_junit_xml_as_parsed(self) -> None:  # UT-008
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            junit_report = Path(tmp) / "junit.xml"
            junit_report.write_text(
                '<?xml version="1.0"?>\n'
                '<testsuites tests="30" failures="1" errors="2" skipped="3">'
                '<testsuite name="a"/></testsuites>',
                encoding="utf-8",
            )

            return_code = gate_result.main(
                [
                    "append",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "check",
                    "--gate",
                    "unit",
                    "--status",
                    "pass",
                    "--command",
                    "node --test",
                    "--duration-ms",
                    "900",
                    "--hard",
                    "--summary",
                    "junit run",
                    "--parse-output",
                    str(junit_report),
                ]
            )

            self.assertEqual(return_code, 0)
            line = (task_dir / "gate-result.jsonl").read_text(
                encoding="utf-8"
            ).splitlines()[0]
            written = json.loads(line)
            self.assertEqual(
                written["metrics"],
                {"total": 30, "passed": 24, "failed": 3, "skipped": 3},
            )
            self.assertEqual(written["metrics_source"], "parsed")

    def test_gate_append_rejects_invalid_inline_metrics_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")

            return_code = gate_result.main(
                [
                    "append",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "check",
                    "--gate",
                    "test",
                    "--status",
                    "pass",
                    "--command",
                    "pnpm test",
                    "--duration-ms",
                    "1",
                    "--summary",
                    "x",
                    "--metrics",
                    "{not json}",
                ]
            )

            self.assertEqual(return_code, 2)
            self.assertFalse((task_dir / "gate-result.jsonl").exists())

    def test_evidence_plan_parses_optional_command_fields_with_defaults(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            (task_dir / "evidence-plan.json").write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {"id": "unit", "command": "python3 -m unittest"},
                            {
                                "id": "e2e",
                                "command": "pnpm test:e2e",
                                "skip_before": True,
                                "timeout_seconds": 1800,
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )

            plan = evidence_plan.load_evidence_plan(task_dir)

            self.assertFalse(plan.commands[0].skip_before)
            self.assertIsNone(plan.commands[0].timeout_seconds)
            self.assertTrue(plan.commands[1].skip_before)
            self.assertEqual(plan.commands[1].timeout_seconds, 1800)

    def test_evidence_plan_optional_fields_do_not_change_plan_sha(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [{"id": "e2e", "command": "pnpm test:e2e"}],
                    }
                ),
                encoding="utf-8",
            )
            base_sha = evidence_plan.canonical_plan_sha256(
                evidence_plan.load_evidence_plan(task_dir)
            )
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "e2e",
                                "command": "pnpm test:e2e",
                                "skip_before": True,
                                "timeout_seconds": 1800,
                                "coverage": "coverage/coverage-summary.json",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            enriched_sha = evidence_plan.canonical_plan_sha256(
                evidence_plan.load_evidence_plan(task_dir)
            )

            self.assertEqual(base_sha, enriched_sha)
            enriched_plan = evidence_plan.load_evidence_plan(task_dir)
            self.assertEqual(
                enriched_plan.commands[0].coverage, "coverage/coverage-summary.json"
            )
            self.assertEqual(
                enriched_plan.commands[0].timeout_seconds, 1800
            )
            payload = evidence_plan.canonical_plan_payload(
                evidence_plan.load_evidence_plan(task_dir)
            )
            self.assertEqual(
                payload["commands"],
                [{"id": "e2e", "command": "pnpm test:e2e"}],
            )

    def test_evidence_plan_report_field_parses_and_keeps_plan_sha(self) -> None:  # UT-005
        evidence_plan = self.load_evidence_plan_module()
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [{"id": "unit", "command": "node --test"}],
                    }
                ),
                encoding="utf-8",
            )
            base_sha = evidence_plan.canonical_plan_sha256(
                evidence_plan.load_evidence_plan(task_dir)
            )
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "unit",
                                "command": "node --test",
                                "report": "reports/junit.xml",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            plan = evidence_plan.load_evidence_plan(task_dir)
            enriched_sha = evidence_plan.canonical_plan_sha256(plan)

            self.assertEqual(plan.commands[0].report, "reports/junit.xml")
            self.assertEqual(base_sha, enriched_sha)

            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {"id": "unit", "command": "node --test", "report": 123}
                        ],
                    }
                ),
                encoding="utf-8",
            )
            with self.assertRaises(evidence_plan.EvidencePlanError):
                evidence_plan.load_evidence_plan(task_dir)

    def test_evidence_plan_rejects_invalid_optional_command_fields(self) -> None:
        evidence_plan = self.load_evidence_plan_module()
        invalid_plans = {
            "skip_before not bool": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "skip_before": "yes"}
                ],
            },
            "timeout zero": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "timeout_seconds": 0}
                ],
            },
            "timeout negative": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "timeout_seconds": -5}
                ],
            },
            "timeout string": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "timeout_seconds": "30m"}
                ],
            },
            "timeout bool": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "timeout_seconds": True}
                ],
            },
            "coverage not string": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "coverage": 123}
                ],
            },
            "coverage empty string": {
                "schema": 1,
                "mode": "required",
                "commands": [
                    {"id": "e2e", "command": "pnpm test:e2e", "coverage": "  "}
                ],
            },
        }
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "sample"
            task_dir.mkdir()
            for name, payload in invalid_plans.items():
                with self.subTest(name=name):
                    (task_dir / "evidence-plan.json").write_text(
                        json.dumps(payload), encoding="utf-8"
                    )
                    with self.assertRaises(evidence_plan.EvidencePlanError):
                        evidence_plan.load_evidence_plan(task_dir)

    def test_normalize_failures_reuses_test_patterns_for_test_like_keys(self) -> None:
        stdout = "FAIL src/a.test.ts > suite > does the thing\n"

        unit = baseline.normalize_failures("unit", stdout, "")
        api = baseline.normalize_failures("api", stdout, "")
        e2e = baseline.normalize_failures("e2e", stdout, "")
        prefixed = baseline.normalize_failures("test-e2e", stdout, "")

        self.assertEqual(unit, ["FAIL > suite > does the thing"])
        self.assertEqual(api, unit)
        self.assertEqual(e2e, unit)
        self.assertEqual(prefixed, unit)

    def test_run_command_honors_custom_timeout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            exit_code, stdout, stderr, duration_ms = baseline.run_command(
                "sleep 30", Path(tmp), timeout=1
            )

            self.assertEqual(exit_code, 124)
            self.assertIn("timeout after 1s", stderr)
            self.assertLess(duration_ms, 30_000)

    def test_snapshot_timeout_synthesizes_blocking_failure_signature(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {
                                "id": "e2e",
                                "command": "sleep 30",
                                "timeout_seconds": 1,
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )
            after = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )

            self.assertEqual(return_code, 0)
            self.assertEqual(after["commands"]["e2e"]["exit_code"], 124)
            self.assertIn("[timeout after 1s]", after["commands"]["e2e"]["failures"])

            before = {
                "commands": {
                    "e2e": {"command": "sleep 30", "exit_code": 0, "failures": []}
                }
            }
            result = baseline.compute_diff(before=before, after=after, task="sample")

            self.assertIn("[e2e] [timeout after 1s]", result["new_failures"])
            self.assertTrue(result["blocking"])

    def test_snapshot_skips_skip_before_commands_during_before_phase(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            task_dir = root / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            marker = root / "e2e-ran"
            plan_path = task_dir / "evidence-plan.json"
            plan_path.write_text(
                json.dumps(
                    {
                        "schema": 1,
                        "mode": "required",
                        "commands": [
                            {"id": "e2e", "command": f"touch {marker}", "skip_before": True}
                        ],
                    }
                ),
                encoding="utf-8",
            )

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "before",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )
            before = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )

            self.assertEqual(return_code, 0)
            self.assertFalse(marker.exists())
            self.assertTrue(before["commands"]["e2e"]["skipped"])
            self.assertIsNone(before["commands"]["e2e"]["exit_code"])
            self.assertEqual(before["commands"]["e2e"]["failures"], [])
            self.assertEqual(before["commands"]["e2e"]["duration_ms"], 0)

            return_code = baseline.main(
                [
                    "snapshot",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "after",
                    "--plan",
                    str(plan_path),
                    "--cwd",
                    str(root),
                ]
            )
            after = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )

            self.assertEqual(return_code, 0)
            self.assertTrue(marker.exists())
            self.assertNotIn("skipped", after["commands"]["e2e"])
            self.assertEqual(after["commands"]["e2e"]["exit_code"], 0)

    def test_compute_diff_skips_commands_skipped_in_either_phase(self) -> None:
        skipped = {
            "command": "pnpm test:e2e",
            "skipped": True,
            "exit_code": None,
            "failures": [],
            "duration_ms": 0,
        }
        executed_after = {
            "command": "pnpm test:e2e",
            "exit_code": 1,
            "failures": ["FAIL > suite > case"],
            "duration_ms": 5,
        }

        result = baseline.compute_diff(
            before={"commands": {"e2e": skipped}},
            after={"commands": {"e2e": executed_after}},
            task="sample",
        )

        self.assertEqual(result["new_failures"], [])
        self.assertEqual(result["known_failures"], [])
        self.assertEqual(result["resolved_failures"], [])
        self.assertFalse(result["blocking"])

    def test_gate_result_accepts_per_suite_test_gates_as_hard(self) -> None:
        # unit/api/e2e/integration: evidence-plan per-suite command ids,
        # accepted since the 2026-08-25 VALID_GATES patch (dsh-trellis chain
        # nodes match gate events by plan command id; recording a unit run as
        # `test` left the unit node dark).
        for gate in ("test", "test-api", "test-e2e", "unit", "api", "e2e", "integration"):
            with self.subTest(gate=gate):
                event = gate_result.build_event(
                    task="sample",
                    phase="check",
                    gate=gate,
                    status="pass",
                    command="pnpm test",
                    duration_ms=10,
                    hard=None,
                    summary="passed",
                    evidence=[],
                    new_failures=0,
                )
                self.assertEqual(event["gate"], gate)
                self.assertTrue(event["hard"])

    def test_gate_result_rejects_unknown_test_gate(self) -> None:
        with self.assertRaises(gate_result.EnumValidationError):
            gate_result.build_event(
                task="sample",
                phase="check",
                gate="test-smoke",
                status="pass",
                command="x",
                duration_ms=0,
                hard=None,
                summary="x",
                evidence=[],
                new_failures=0,
            )

    def test_gate_append_accepts_builtin_pyunit_gate(self) -> None:  # UT-005
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")

            return_code = gate_result.main(
                [
                    "append",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "check",
                    "--gate",
                    "pyunit",
                    "--status",
                    "pass",
                    "--command",
                    "python3 -m unittest discover -s tests",
                    "--duration-ms",
                    "0",
                    "--hard",
                    "--summary",
                    "pyunit suite green",
                ]
            )

            self.assertEqual(return_code, 0)
            line = (task_dir / "gate-result.jsonl").read_text(
                encoding="utf-8"
            ).splitlines()[0]
            written = json.loads(line)
            self.assertEqual(written["gate"], "pyunit")

    def test_gate_pyunit_defaults_to_hard(self) -> None:  # UT-006
        event = gate_result.build_event(
            task="sample",
            phase="check",
            gate="pyunit",
            status="pass",
            command="python3 -m unittest discover -s tests",
            duration_ms=0,
            hard=None,
            summary="s",
            evidence=[],
            new_failures=0,
        )
        self.assertIs(event["hard"], True)

    def test_gate_append_rejects_pyunitx(self) -> None:  # UT-007
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")

            stderr_buffer = StringIO()
            with redirect_stderr(stderr_buffer):
                return_code = gate_result.main(
                    [
                        "append",
                        "--task",
                        str(task_dir),
                        "--phase",
                        "check",
                        "--gate",
                        "pyunitx",
                        "--status",
                        "pass",
                        "--command",
                        "x",
                        "--duration-ms",
                        "0",
                        "--hard",
                        "--summary",
                        "s",
                    ]
                )

            self.assertEqual(return_code, 2)
            self.assertIn("invalid gate", stderr_buffer.getvalue())

    # ---- metrics_source provenance (UT-001..UT-004) ----

    def test_gate_append_parse_output_marks_metrics_source_parsed(self) -> None:  # UT-001
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            runner_output = Path(tmp) / "runner-output.txt"
            runner_output.write_text(
                "3 failed, 20 passed, 2 skipped in 0.5s", encoding="utf-8"
            )

            return_code = gate_result.main(
                [
                    "append",
                    "--task",
                    str(task_dir),
                    "--phase",
                    "check",
                    "--gate",
                    "unit",
                    "--status",
                    "pass",
                    "--command",
                    "pytest -q",
                    "--duration-ms",
                    "1200",
                    "--hard",
                    "--summary",
                    "regression",
                    "--parse-output",
                    str(runner_output),
                ]
            )

            self.assertEqual(return_code, 0)
            line = (task_dir / "gate-result.jsonl").read_text(
                encoding="utf-8"
            ).splitlines()[0]
            written = json.loads(line)
            self.assertEqual(
                written["metrics"],
                {"total": 25, "passed": 20, "failed": 3, "skipped": 2},
            )
            self.assertEqual(written["metrics_source"], "parsed")

    def test_gate_event_inline_metrics_marks_source_inline(self) -> None:  # UT-002
        event = gate_result.build_event(
            task="t",
            phase="check",
            gate="unit",
            status="pass",
            command="pnpm test",
            duration_ms=0,
            hard=None,
            summary="s",
            evidence=[],
            new_failures=0,
            metrics={"total": 14, "passed": 12, "failed": 2, "skipped": 0},
        )
        self.assertEqual(event["metrics_source"], "inline")
        self.assertEqual(event["schema"], 1)

    def test_gate_event_without_metrics_omits_both_keys(self) -> None:  # UT-003
        event = gate_result.build_event(
            task="t",
            phase="check",
            gate="unit",
            status="pass",
            command="pnpm test",
            duration_ms=0,
            hard=None,
            summary="s",
            evidence=[],
            new_failures=0,
            metrics=None,
        )
        self.assertNotIn("metrics", event)
        self.assertNotIn("metrics_source", event)

    def test_gate_append_unparsable_or_missing_parse_output_omits_source(self) -> None:  # UT-004
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            runner_output = Path(tmp) / "runner-output.txt"
            runner_output.write_text(
                "hello world, nothing to see here", encoding="utf-8"
            )
            argv_common = [
                "--task",
                str(task_dir),
                "--phase",
                "check",
                "--gate",
                "unit",
                "--status",
                "pass",
                "--command",
                "pytest -q",
                "--duration-ms",
                "1200",
                "--hard",
                "--summary",
                "regression",
            ]

            return_code = gate_result.main(
                [
                    "append",
                    *argv_common,
                    "--parse-output",
                    str(runner_output),
                ]
            )

            self.assertEqual(return_code, 0)
            written = json.loads(
                (task_dir / "gate-result.jsonl").read_text(encoding="utf-8").splitlines()[0]
            )
            self.assertNotIn("metrics", written)
            self.assertNotIn("metrics_source", written)

            # Unreadable --parse-output path keeps the existing exit-2 behavior.
            return_code = gate_result.main(
                [
                    "append",
                    *argv_common,
                    "--parse-output",
                    str(Path(tmp) / "nonexistent" / "path.txt"),
                ]
            )
            self.assertEqual(return_code, 2)


if __name__ == "__main__":
    unittest.main()


class BaselineSnapshotFieldsTest(unittest.TestCase):
    """UT-001..005 — snapshot provenance fields (workspace_sha256 / captured_task_status)."""

    def _make_layout(self, tmp: Path, task_json: str) -> tuple[Path, Path]:
        root = tmp / "repo"
        root.mkdir()
        task_dir = root / ".trellis" / "tasks" / "sample"
        task_dir.mkdir(parents=True)
        (task_dir / "task.json").write_text(task_json, encoding="utf-8")
        plan_path = task_dir / "evidence-plan.json"
        plan_path.write_text(
            json.dumps(
                {
                    "schema": 1,
                    "mode": "required",
                    "commands": [
                        {
                            "id": "test",
                            "command": f"{sys.executable} -c 'print(\"ok\")'",
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )
        return root, task_dir

    def _git_init(self, root: Path) -> None:
        import subprocess  # local: keep the module header untouched

        subprocess.run(["git", "init", "-q"], cwd=root, check=True, capture_output=True)
        subprocess.run(["git", "add", "-A"], cwd=root, check=True, capture_output=True)

    def test_snapshot_carries_provenance_fields(self) -> None:  # UT-001
        import baseline as baseline_mod

        with tempfile.TemporaryDirectory() as tmp:
            root, task_dir = self._make_layout(
                Path(tmp), '{"id": "sample", "status": "planning"}'
            )
            (root / "a.txt").write_text("one", encoding="utf-8")
            (root / "b.txt").write_text("two", encoding="utf-8")
            self._git_init(root)
            rc = baseline_mod.main(
                [
                    "snapshot", "--task", str(task_dir), "--phase", "before",
                    "--plan", str(task_dir / "evidence-plan.json"), "--cwd", str(root),
                ]
            )
            self.assertEqual(rc, 0)
            snap = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )
            self.assertRegex(snap["workspace_sha256"], r"^[0-9a-f]{64}$")
            self.assertEqual(snap["captured_task_status"], "planning")
            self.assertIn("workspace_sha256_note", snap)

    def test_snapshot_corrupt_task_json_degrades_to_null(self) -> None:  # UT-002
        import baseline as baseline_mod

        with tempfile.TemporaryDirectory() as tmp:
            root, task_dir = self._make_layout(Path(tmp), "not-json")
            (root / "a.txt").write_text("one", encoding="utf-8")
            self._git_init(root)
            rc = baseline_mod.main(
                [
                    "snapshot", "--task", str(task_dir), "--phase", "before",
                    "--plan", str(task_dir / "evidence-plan.json"), "--cwd", str(root),
                ]
            )
            self.assertEqual(rc, 0)
            snap = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )
            self.assertIsNone(snap["captured_task_status"])

    def test_snapshot_non_git_degrades_with_warn(self) -> None:  # UT-003
        import baseline as baseline_mod

        with tempfile.TemporaryDirectory() as tmp:
            root, task_dir = self._make_layout(
                Path(tmp), '{"id": "sample", "status": "planning"}'
            )
            with redirect_stderr(StringIO()) as captured:
                rc = baseline_mod.main(
                    [
                        "snapshot", "--task", str(task_dir), "--phase", "before",
                        "--plan", str(task_dir / "evidence-plan.json"), "--cwd", str(root),
                    ]
                )
            self.assertEqual(rc, 0)
            self.assertIn("WARN", captured.getvalue())
            snap = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )
            self.assertIsNone(snap["workspace_sha256"])

    def test_workspace_sha_is_content_sensitive(self) -> None:  # UT-004
        import baseline as baseline_mod

        with tempfile.TemporaryDirectory() as tmp:
            root, task_dir = self._make_layout(
                Path(tmp), '{"id": "sample", "status": "in_progress"}'
            )
            (root / "a.txt").write_text("one", encoding="utf-8")
            self._git_init(root)
            argv_common = [
                "--task", str(task_dir), "--plan", str(task_dir / "evidence-plan.json"),
                "--cwd", str(root),
            ]
            self.assertEqual(
                baseline_mod.main(["snapshot", "--phase", "before", *argv_common]), 0
            )
            (root / "a.txt").write_text("CHANGED", encoding="utf-8")
            self.assertEqual(
                baseline_mod.main(["snapshot", "--phase", "after", *argv_common]), 0
            )
            before = json.loads(
                (task_dir / "baseline" / "before.json").read_text(encoding="utf-8")
            )
            after = json.loads(
                (task_dir / "baseline" / "after.json").read_text(encoding="utf-8")
            )
            self.assertIsNotNone(before["workspace_sha256"])
            self.assertNotEqual(before["workspace_sha256"], after["workspace_sha256"])

    def test_if_missing_keeps_existing_snapshot(self) -> None:  # UT-005
        import baseline as baseline_mod

        with tempfile.TemporaryDirectory() as tmp:
            root, task_dir = self._make_layout(
                Path(tmp), '{"id": "sample", "status": "planning"}'
            )
            (root / "a.txt").write_text("one", encoding="utf-8")
            self._git_init(root)
            argv = [
                "--task", str(task_dir), "--plan", str(task_dir / "evidence-plan.json"),
                "--cwd", str(root), "--if-missing",
            ]
            self.assertEqual(baseline_mod.main(["snapshot", "--phase", "before", *argv]), 0)
            first = (task_dir / "baseline" / "before.json").read_bytes()
            stamp = (task_dir / "baseline" / "before.json").stat().st_mtime_ns
            (root / "a.txt").write_text("CHANGED", encoding="utf-8")
            self.assertEqual(baseline_mod.main(["snapshot", "--phase", "before", *argv]), 0)
            self.assertEqual((task_dir / "baseline" / "before.json").read_bytes(), first)
            self.assertEqual(
                (task_dir / "baseline" / "before.json").stat().st_mtime_ns, stamp
            )
