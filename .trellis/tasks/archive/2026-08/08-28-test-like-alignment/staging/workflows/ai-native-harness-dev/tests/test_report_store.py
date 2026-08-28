"""Behavioral tests for the report_store.py runtime."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import report_store  # noqa: E402
import baseline  # noqa: E402


def make_project(tmp: Path, task_data: dict | None = None) -> Path:
    """Create a minimal Trellis project layout and return the task dir."""
    task_dir = tmp / ".trellis" / "tasks" / "08-17-demo"
    task_dir.mkdir(parents=True)
    payload = {
        "title": "Demo task",
        "status": "in_progress",
        "startedAt": "2026-08-17T09:00:00+08:00",
    }
    if task_data:
        payload.update(task_data)
    (task_dir / "task.json").write_text(
        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )
    (tmp / ".trellis" / ".developer").write_text("alice\n", encoding="utf-8")
    return task_dir


class ReportStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self._old_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        os.chdir(self.tmp)

    def tearDown(self) -> None:
        os.chdir(self._old_cwd)
        self._tmp.cleanup()

    def read_report(self, task_dir: Path) -> dict:
        return json.loads((task_dir / "report.json").read_text(encoding="utf-8"))

    def test_start_initializes_report(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["start", "demo"]), 0)

        report = self.read_report(task_dir)
        self.assertEqual(report["schemaVersion"], 1)
        self.assertEqual(report["taskNo"], "08-17-demo")
        self.assertEqual(report["reporter"], "alice")
        self.assertEqual(report["taskDescription"], "Demo task")
        self.assertEqual(report["taskStartTime"], "2026-08-17T09:00:00+08:00")
        self.assertIn("projectUrl", report)
        self.assertIsNone(report["taskEndTime"])
        self.assertEqual(report["testStats"], {})
        self.assertEqual(report["fixEvents"], [])

    def test_start_is_idempotent_and_never_overwrites(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["start", "demo"]), 0)

        report = self.read_report(task_dir)
        report["taskDescription"] = "custom title"
        del report["reporter"]
        (task_dir / "report.json").write_text(
            json.dumps(report), encoding="utf-8"
        )

        self.assertEqual(report_store.main(["start", "demo"]), 0)
        updated = self.read_report(task_dir)
        self.assertEqual(updated["taskDescription"], "custom title")
        self.assertEqual(updated["reporter"], "alice")

    def test_start_warns_when_started_at_missing(self) -> None:
        task_dir = make_project(self.tmp, {"startedAt": None})
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["start", "demo"]), 0)
        self.assertIn("startedAt", stderr.getvalue())
        self.assertIsNone(self.read_report(task_dir)["taskStartTime"])

    def test_normalize_remote_url(self) -> None:
        cases = {
            "git@github.com:group/repo.git": "https://github.com/group/repo",
            "https://github.com/group/repo.git": "https://github.com/group/repo",
            "https://user:pass@example.com/group/repo": "https://example.com/group/repo",
            "ssh://git@git.example.com:22/group/repo.git": "https://git.example.com/group/repo",
            "ssh://git@git.example.com:2222/group/repo.git": "https://git.example.com:2222/group/repo",
            "": None,
        }
        for raw, expected in cases.items():
            self.assertEqual(report_store.normalize_remote_url(raw), expected, raw)
        self.assertIsNone(report_store.normalize_remote_url(None))

    def test_record_check_merges_nested_test_stats(self) -> None:
        task_dir = make_project(
            self.tmp,
            {
                "quality_checks": {
                    "testStats": {
                        "totalCases": 171,
                        "bySuite": {"unit": 147, "e2e": 24},
                        "runs": [{"at": "2026-08-17T10:00:00+08:00", "passed": 171}],
                    }
                }
            },
        )
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["totalCases"], 171)
        self.assertEqual(stats["bySuite"], {"unit": 147, "e2e": 24})
        self.assertEqual(len(stats["runs"]), 1)

    def test_record_check_accepts_flat_three_level_shape(self) -> None:
        task_dir = make_project(
            self.tmp,
            {"quality_checks": {"totalCases": 3, "bySuite": {"unit": 3}, "runs": []}},
        )
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertEqual(self.read_report(task_dir)["testStats"]["totalCases"], 3)

    def test_record_check_is_defensive_against_missing_or_odd_shapes(self) -> None:
        task_dir = make_project(self.tmp)
        base = json.loads((task_dir / "task.json").read_text(encoding="utf-8"))
        for variant in ({}, {"quality_checks": "garbage"}, {"quality_checks": [1, 2]}):
            with self.subTest(variant=variant):
                payload = dict(base)
                payload.update(variant)
                (task_dir / "task.json").write_text(
                    json.dumps(payload), encoding="utf-8"
                )
                stderr = StringIO()
                with redirect_stderr(stderr):
                    self.assertEqual(report_store.main(["record-check", "demo"]), 0)
                report = self.read_report(task_dir)
                self.assertNotIn("totalCases", report.get("testStats", {}))

    def test_record_check_extracts_fix_events_and_dedupes(self) -> None:
        events = [
            {"ts": "2026-08-17T10:00:00+08:00", "kind": "test-failure", "detail": "boom"},
            {"timestamp": "2026-08-17T11:00:00+08:00", "type": "review", "summary": "nit"},
        ]
        task_dir = make_project(self.tmp, {"fix_rounds": events})
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        fix_events = self.read_report(task_dir)["fixEvents"]
        self.assertEqual(len(fix_events), 2)
        self.assertEqual(fix_events[0]["kind"], "test_failure")
        self.assertEqual(fix_events[0]["fixer"], "alice")
        self.assertEqual(fix_events[1]["kind"], "review_issue")
        self.assertEqual(fix_events[1]["detail"], "nit")

    def test_record_check_records_fix_rounds_count(self) -> None:
        task_dir = make_project(self.tmp, {"fix_rounds": 2})
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertEqual(self.read_report(task_dir)["extra"]["fixRounds"], 2)

    def test_record_check_dedupes_events_without_ts(self) -> None:
        task_dir = make_project(
            self.tmp,
            {
                "fix_rounds": [
                    {"kind": "test-failure", "detail": "boom"},
                    {"type": "review", "summary": "nit"},
                ]
            },
        )
        for _ in range(3):
            self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        fix_events = self.read_report(task_dir)["fixEvents"]
        self.assertEqual(len(fix_events), 2)
        self.assertTrue(all(e.get("tsDerived") is True for e in fix_events))
        self.assertTrue(all(e["ts"] for e in fix_events))

    def test_by_suite_is_replaced_not_merged(self) -> None:
        task_dir = make_project(
            self.tmp,
            {"quality_checks": {"bySuite": {"unit": 5, "legacy": 3}}},
        )
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        payload = json.loads((task_dir / "task.json").read_text(encoding="utf-8"))
        payload["quality_checks"] = {"bySuite": {"unit": 5, "e2e": 2}}
        (task_dir / "task.json").write_text(json.dumps(payload), encoding="utf-8")
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        self.assertEqual(
            self.read_report(task_dir)["testStats"]["bySuite"],
            {"unit": 5, "e2e": 2},
        )

    def test_missing_or_array_task_json_does_not_crash(self) -> None:
        task_dir = self.tmp / ".trellis" / "tasks" / "08-17-demo"
        task_dir.mkdir(parents=True)
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["start", "demo"]), 0)
        self.assertIn("task.json", stderr.getvalue())
        self.assertEqual(self.read_report(task_dir)["taskNo"], "08-17-demo")

        (task_dir / "task.json").write_text("[1, 2]", encoding="utf-8")
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertIn("not a JSON object", stderr.getvalue())

    def test_start_after_finish_preserves_task_end_time(self) -> None:
        task_dir = make_project(
            self.tmp, {"completedAtIso": "2026-08-17T12:00:00+08:00"}
        )
        self.assertEqual(report_store.main(["finish", "demo"]), 0)
        self.assertEqual(report_store.main(["start", "demo"]), 0)
        self.assertEqual(
            self.read_report(task_dir)["taskEndTime"], "2026-08-17T12:00:00+08:00"
        )

    def test_finish_writes_task_end_time(self) -> None:
        task_dir = make_project(
            self.tmp, {"completedAtIso": "2026-08-17T12:00:00+08:00"}
        )
        self.assertEqual(report_store.main(["finish", "demo"]), 0)
        self.assertEqual(
            self.read_report(task_dir)["taskEndTime"], "2026-08-17T12:00:00+08:00"
        )

    def test_finish_leaves_null_when_not_completed(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["finish", "demo"]), 0)
        self.assertIsNone(self.read_report(task_dir)["taskEndTime"])

    def test_corrupt_report_self_heals(self) -> None:
        task_dir = make_project(self.tmp)
        (task_dir / "report.json").write_text("{not json", encoding="utf-8")
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["start", "demo"]), 0)
        self.assertIn("corrupt", stderr.getvalue())
        self.assertEqual(self.read_report(task_dir)["taskNo"], "08-17-demo")

    def test_atomic_write_leaves_no_tmp_file(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["start", "demo"]), 0)
        leftovers = [p.name for p in task_dir.iterdir() if p.name.endswith(".tmp")]
        self.assertEqual(leftovers, [])
        self.assertTrue((task_dir / "report.json").is_file())

    def test_unknown_task_exits_two(self) -> None:
        make_project(self.tmp)
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["start", "no-such-task"]), 2)
        self.assertIn("error", stderr.getvalue())

    # ---- jsonl-facts rebuild (testStats from gate-result.jsonl) ----

    @staticmethod
    def _gate_event(gate: str, total: int, ts: str, with_metrics: bool = True) -> dict:
        event = {
            "schema": 1,
            "ts": ts,
            "task": "08-17-demo",
            "phase": "check",
            "gate": gate,
            "command": f"run {gate}",
            "status": "pass",
            "duration_ms": 100,
            "hard": True,
            "summary": "ok",
            "evidence": [],
            "new_failures": 0,
        }
        if with_metrics:
            event["metrics"] = {
                "total": total,
                "passed": total,
                "failed": 0,
                "skipped": 0,
            }
        return event

    def test_record_check_rebuilds_test_stats_from_gate_events(self) -> None:
        task_dir = make_project(self.tmp)
        events = [
            self._gate_event("lint", 0, "2026-08-17T09:00:00Z"),  # non-test: ignored
            self._gate_event("unit", 10, "2026-08-17T09:01:00Z"),
            self._gate_event("e2e", 5, "2026-08-17T09:02:00Z"),
            self._gate_event("typecheck", 0, "2026-08-17T09:03:00Z", with_metrics=False),
        ]
        (task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e, ensure_ascii=False) for e in events) + "\n",
            encoding="utf-8",
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["totalCases"], 15)
        self.assertEqual(stats["bySuite"], {"unit": 10, "e2e": 5})
        self.assertEqual(len(stats["runs"]), 2)
        self.assertEqual([run["suite"] for run in stats["runs"]], ["unit", "e2e"])

    def test_record_check_by_suite_reflects_latest_run(self) -> None:
        task_dir = make_project(self.tmp)
        events = [
            self._gate_event("unit", 10, "2026-08-17T09:01:00Z"),
            self._gate_event("unit", 14, "2026-08-17T10:00:00Z"),
        ]
        (task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e) for e in events) + "\n", encoding="utf-8"
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["bySuite"], {"unit": 14})
        self.assertEqual(stats["totalCases"], 14)
        self.assertEqual(len(stats["runs"]), 2)

    def test_record_check_computes_added_cases_from_baseline_snapshots(self) -> None:
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        snapshot_template = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:00:00Z",
            "commands": {
                "test": {
                    "command": "pnpm test",
                    "exit_code": 0,
                    "failures": [],
                    "duration_ms": 10,
                    "metrics": {"total": 10, "passed": 10, "failed": 0, "skipped": 0},
                }
            },
        }
        after = json.loads(json.dumps(snapshot_template))
        after["commands"]["test"]["metrics"]["total"] = 16
        after["commands"]["test"]["metrics"]["passed"] = 16
        (baseline_dir / "before.json").write_text(
            json.dumps(snapshot_template), encoding="utf-8"
        )
        (baseline_dir / "after.json").write_text(json.dumps(after), encoding="utf-8")
        (task_dir / "gate-result.jsonl").write_text(
            json.dumps(self._gate_event("unit", 16, "2026-08-17T09:05:00Z")) + "\n",
            encoding="utf-8",
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["addedCases"], {"test": 6})

    def test_added_cases_excludes_non_test_commands(self) -> None:
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        entry = {
            "command": "x",
            "exit_code": 0,
            "failures": [],
            "duration_ms": 1,
            "metrics": {"total": 10, "passed": 10, "failed": 0, "skipped": 0},
        }
        before = {"schema": 1, "task": "t", "ts": "2026-08-17T09:00:00Z",
                  "commands": {"typecheck": dict(entry), "unit": dict(entry)}}
        after_payload = json.loads(json.dumps(before))
        after_payload["commands"]["typecheck"]["metrics"]["total"] = 13
        after_payload["commands"]["unit"]["metrics"]["total"] = 12
        (baseline_dir / "before.json").write_text(json.dumps(before), encoding="utf-8")
        (baseline_dir / "after.json").write_text(json.dumps(after_payload), encoding="utf-8")
        (task_dir / "gate-result.jsonl").write_text(
            json.dumps(self._gate_event("unit", 12, "2026-08-17T09:05:00Z")) + "\n",
            encoding="utf-8",
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        added = self.read_report(task_dir)["testStats"]["addedCases"]
        self.assertEqual(added, {"unit": 2})  # typecheck 的假指标不得进入

    # ---- pyunit test-like vocabulary (UT-002/UT-003/UT-008) ----

    def test_pyunit_gate_events_enter_test_stats(self) -> None:  # UT-002
        self.assertTrue(report_store._is_test_like_gate("pyunit"))
        task_dir = make_project(self.tmp)
        events = [self._gate_event("pyunit", 7, "2026-08-17T09:01:00Z")]
        (task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e) for e in events) + "\n", encoding="utf-8"
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["bySuite"], {"pyunit": 7})
        self.assertEqual(stats["totalCases"], 7)
        self.assertEqual(stats["runs"][0]["suite"], "pyunit")

    def test_compute_added_cases_covers_pyunit(self) -> None:  # UT-003
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        entry = {
            "command": "python3 -m unittest discover -s tests",
            "exit_code": 0,
            "failures": [],
            "duration_ms": 10,
        }
        before = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:00:00Z",
            "commands": {
                "pyunit": {
                    **entry,
                    "metrics": {
                        "total": 212,
                        "passed": 212,
                        "failed": 0,
                        "skipped": 0,
                    },
                },
            },
        }
        after = json.loads(json.dumps(before))
        after["commands"]["pyunit"]["metrics"]["total"] = 216
        after["commands"]["pyunit"]["metrics"]["passed"] = 216
        (baseline_dir / "before.json").write_text(
            json.dumps(before), encoding="utf-8"
        )
        (baseline_dir / "after.json").write_text(json.dumps(after), encoding="utf-8")

        added, totals = report_store._compute_added_cases(task_dir)

        self.assertEqual(added, {"pyunit": 4})
        self.assertEqual(totals["pyunit"], {"before": 212, "after": 216})

    def test_is_test_like_gate_truth_table(self) -> None:  # UT-008 (report_store half)
        for gate in ("lint", "typecheck", "build"):
            self.assertFalse(report_store._is_test_like_gate(gate), gate)
        self.assertTrue(report_store._is_test_like_gate("skill-tests"))
        for gate in (
            "unit",
            "api",
            "e2e",
            "integration",
            "test",
            "test-api",
            "pyunit",
        ):
            self.assertTrue(report_store._is_test_like_gate(gate), gate)

    def test_is_test_like_gate_parity_with_baseline(self) -> None:  # UT-001
        for gate in (
            "lint",
            "typecheck",
            "build",
            "pyunit",
            "unit",
            "api",
            "e2e",
            "integration",
            "test",
            "test-api",
            "skill-tests",
        ):
            self.assertEqual(
                report_store._is_test_like_gate(gate),
                baseline._is_test_like_key(gate),
                gate,
            )
        self.assertTrue(report_store._is_test_like_gate("skill-tests"))

    def test_skill_tests_gate_events_enter_test_stats(self) -> None:  # UT-002
        self.assertTrue(report_store._is_test_like_gate("skill-tests"))
        task_dir = make_project(self.tmp)
        events = [self._gate_event("skill-tests", 5, "2026-08-17T09:01:00Z")]
        (task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e) for e in events) + "\n", encoding="utf-8"
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["bySuite"], {"skill-tests": 5})
        self.assertEqual(stats["totalCases"], 5)
        self.assertEqual(stats["runs"][0]["suite"], "skill-tests")

    # ---- metrics_source passthrough + caseTotals (UT-005..UT-008) ----

    def test_run_entry_passes_through_metrics_source(self) -> None:  # UT-005
        event_new = self._gate_event("unit", 25, "2026-08-17T09:01:00Z")
        event_new["metrics_source"] = "parsed"
        run = report_store._run_entry_from_event(event_new)
        self.assertEqual(run["metrics_source"], "parsed")

        event_old = self._gate_event("e2e", 5, "2026-08-17T09:02:00Z")
        run_old = report_store._run_entry_from_event(event_old)
        self.assertNotIn("metrics_source", run_old)

    def test_compute_added_cases_also_returns_case_totals(self) -> None:  # UT-006
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        entry = {
            "command": "pytest -q",
            "exit_code": 0,
            "failures": [],
            "duration_ms": 10,
        }
        before = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:00:00Z",
            "commands": {
                "unit": {
                    **entry,
                    "metrics": {
                        "total": 176,
                        "passed": 176,
                        "failed": 0,
                        "skipped": 0,
                    },
                },
                "lint": dict(entry),  # no metrics on either side
            },
        }
        after = json.loads(json.dumps(before))
        after["commands"]["unit"]["metrics"]["total"] = 178
        after["commands"]["unit"]["metrics"]["passed"] = 178
        (baseline_dir / "before.json").write_text(json.dumps(before), encoding="utf-8")
        (baseline_dir / "after.json").write_text(json.dumps(after), encoding="utf-8")

        added, totals = report_store._compute_added_cases(task_dir)

        self.assertEqual(added, {"unit": 2})
        self.assertEqual(totals, {"unit": {"before": 176, "after": 178}})

    def test_compute_added_cases_skips_suites_missing_either_side(self) -> None:  # UT-007
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        entry = {
            "command": "pytest -q",
            "exit_code": 0,
            "failures": [],
            "duration_ms": 10,
        }
        before = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:00:00Z",
            "commands": {
                "unit": {
                    **entry,
                    "metrics": {"total": 10, "passed": 10, "failed": 0, "skipped": 0},
                },
                "api": dict(entry),  # no before metrics
            },
        }
        after = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:30:00Z",
            "commands": {
                "unit": dict(entry),  # no after metrics
                "api": {
                    **entry,
                    "metrics": {"total": 5, "passed": 5, "failed": 0, "skipped": 0},
                },
            },
        }
        (baseline_dir / "before.json").write_text(json.dumps(before), encoding="utf-8")
        (baseline_dir / "after.json").write_text(json.dumps(after), encoding="utf-8")

        added, totals = report_store._compute_added_cases(task_dir)

        self.assertIsNone(added)
        self.assertIsNone(totals)

    def test_record_check_old_style_event_still_gets_case_totals(self) -> None:  # UT-008
        task_dir = make_project(self.tmp)
        baseline_dir = task_dir / "baseline"
        baseline_dir.mkdir()
        entry = {
            "command": "pytest -q",
            "exit_code": 0,
            "failures": [],
            "duration_ms": 10,
        }
        before = {
            "schema": 1,
            "task": "08-17-demo",
            "ts": "2026-08-17T09:00:00Z",
            "commands": {
                "unit": {
                    **entry,
                    "metrics": {
                        "total": 176,
                        "passed": 176,
                        "failed": 0,
                        "skipped": 0,
                    },
                }
            },
        }
        after = json.loads(json.dumps(before))
        after["commands"]["unit"]["metrics"]["total"] = 178
        after["commands"]["unit"]["metrics"]["passed"] = 178
        (baseline_dir / "before.json").write_text(json.dumps(before), encoding="utf-8")
        (baseline_dir / "after.json").write_text(json.dumps(after), encoding="utf-8")
        # Old-style event: carries metrics but no metrics_source key.
        (task_dir / "gate-result.jsonl").write_text(
            json.dumps(self._gate_event("unit", 178, "2026-08-17T09:05:00Z")) + "\n",
            encoding="utf-8",
        )

        self.assertEqual(report_store.main(["start", "demo"]), 0)
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        report = self.read_report(task_dir)
        self.assertNotIn("metrics_source", report["testStats"]["runs"][0])
        self.assertEqual(report["testStats"]["addedCases"], {"unit": 2})
        self.assertEqual(
            report["testStats"]["caseTotals"], {"unit": {"before": 176, "after": 178}}
        )
        self.assertEqual(report["schemaVersion"], 1)

    def test_record_check_tolerates_corrupt_jsonl_lines(self) -> None:
        task_dir = make_project(self.tmp)
        good = json.dumps(self._gate_event("unit", 7, "2026-08-17T09:01:00Z"))
        (task_dir / "gate-result.jsonl").write_text(
            "{corrupt\n" + good + "\n", encoding="utf-8"
        )
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertIn("corrupt", stderr.getvalue())
        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["totalCases"], 7)

    def test_record_check_tolerates_naive_timestamps_in_events(self) -> None:
        task_dir = make_project(self.tmp)
        events = [
            self._gate_event("unit", 10, "2026-08-17T09:01:00"),  # naive, no tz
            self._gate_event("e2e", 5, "2026-08-17T09:02:00Z"),
        ]
        (task_dir / "gate-result.jsonl").write_text(
            "\n".join(json.dumps(e) for e in events) + "\n", encoding="utf-8"
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["totalCases"], 15)
        self.assertEqual([r["suite"] for r in stats["runs"]], ["unit", "e2e"])

    def test_record_check_falls_back_to_quality_checks_without_jsonl(self) -> None:
        task_dir = make_project(
            self.tmp,
            task_data={
                "quality_checks": {
                    "totalCases": 171,
                    "bySuite": {"unit": 147, "e2e": 24},
                }
            },
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        stats = self.read_report(task_dir)["testStats"]
        self.assertEqual(stats["totalCases"], 171)
        self.assertNotIn("runs", stats)

    # ---- lifecycle aggregation ----

    def _write_lifecycle_events(self, task_dir: Path, events: list[dict]) -> None:
        (task_dir / "lifecycle-events.jsonl").write_text(
            "\n".join(json.dumps(e, ensure_ascii=False) for e in events) + "\n",
            encoding="utf-8",
        )

    def test_record_check_aggregates_lifecycle_section(self) -> None:
        task_dir = make_project(self.tmp)
        self._write_lifecycle_events(
            task_dir,
            [
                {"schema": 1, "ts": "2026-08-17T09:00:00Z", "task": "08-17-demo",
                 "kind": "human-gate", "anchor": "activation-approval"},
                {"schema": 1, "ts": "2026-08-17T09:30:00Z", "task": "08-17-demo",
                 "kind": "human-gate", "anchor": "commit-confirm"},
                {"schema": 1, "ts": "2026-08-17T09:10:00Z", "task": "08-17-demo",
                 "kind": "dispatch", "role": "implement", "status": "DONE",
                 "filesTouched": 4},
                {"schema": 1, "ts": "2026-08-17T09:20:00Z", "task": "08-17-demo",
                 "kind": "dispatch", "role": "check", "status": "BLOCKED"},
                {"schema": 1, "ts": "2026-08-17T08:50:00Z", "task": "08-17-demo",
                 "kind": "review-verdict", "verdict": "APPROVED", "mode": "agent"},
                {"schema": 1, "ts": "2026-08-17T08:55:00Z", "task": "08-17-demo",
                 "kind": "phase-transition", "fromStatus": "planning",
                 "toStatus": "in_progress"},
                {"schema": 1, "ts": "2026-08-17T09:40:00Z", "task": "08-17-demo",
                 "kind": "consult", "channel": "teacher", "topic": "regex"},
            ],
        )

        self.assertEqual(report_store.main(["record-check", "demo"]), 0)

        lifecycle = self.read_report(task_dir)["lifecycle"]
        self.assertEqual(lifecycle["humanGates"]["total"], 2)
        self.assertEqual(
            lifecycle["humanGates"]["byAnchor"],
            {"activation-approval": 1, "commit-confirm": 1},
        )
        self.assertEqual(lifecycle["dispatches"]["total"], 2)
        self.assertEqual(lifecycle["dispatches"]["byRole"], {"implement": 1, "check": 1})
        self.assertEqual(lifecycle["dispatches"]["blocked"], 1)
        self.assertEqual(lifecycle["reviewVerdicts"][0]["verdict"], "APPROVED")
        self.assertEqual(lifecycle["phases"][0]["status"], "in_progress")
        self.assertEqual(lifecycle["consults"]["byChannel"], {"teacher": 1})

    def test_record_check_without_lifecycle_file_omits_section(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["record-check", "demo"]), 0)
        self.assertNotIn("lifecycle", self.read_report(task_dir))

    def test_finish_computes_wall_clock_duration(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["start", "demo"]), 0)
        report = self.read_report(task_dir)
        report["taskStartTime"] = "2026-08-17T09:00:00+08:00"
        (task_dir / "report.json").write_text(json.dumps(report), encoding="utf-8")
        (task_dir / "task.json").write_text(
            json.dumps(
                {
                    "title": "Demo task",
                    "status": "in_progress",
                    "startedAt": "2026-08-17T09:00:00+08:00",
                    "completedAtIso": "2026-08-17T11:30:00+08:00",
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        self.assertEqual(report_store.main(["finish", "demo"]), 0)

        report = self.read_report(task_dir)
        self.assertEqual(report["taskEndTime"], "2026-08-17T11:30:00+08:00")
        self.assertEqual(report["durationMs"], 9_000_000)

    def test_finish_without_end_time_leaves_duration_absent(self) -> None:
        task_dir = make_project(self.tmp)
        self.assertEqual(report_store.main(["start", "demo"]), 0)

        stderr = StringIO()
        with redirect_stderr(stderr):
            self.assertEqual(report_store.main(["finish", "demo"]), 0)

        report = self.read_report(task_dir)
        self.assertIsNone(report["taskEndTime"])
        self.assertNotIn("durationMs", report)


if __name__ == "__main__":
    unittest.main()
