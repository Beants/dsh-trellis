"""Behavioral tests for evidence_posterior.py (UT-011..016 + IT-004)."""
from __future__ import annotations

import hashlib
import io
import json
import math
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import evidence_posterior  # noqa: E402


def make_project(tmp: Path) -> Path:
    """Create a minimal Trellis project layout and return the task dir."""
    task_dir = tmp / ".trellis" / "tasks" / "08-27-demo"
    task_dir.mkdir(parents=True)
    (task_dir / "task.json").write_text(
        json.dumps({"title": "Demo task", "status": "in_progress"}), encoding="utf-8"
    )
    return task_dir


def write_gate_lines(task_dir: Path, events: list[dict]) -> None:
    lines = [json.dumps(e, ensure_ascii=False) for e in events]
    (task_dir / "gate-result.jsonl").write_text(
        "\n".join(lines) + "\n", encoding="utf-8"
    )


def make_event(gate: str, status: str, evidence: list[str] | None = None) -> dict:
    event = {
        "schema": 1,
        "ts": "2026-08-27T00:00:00Z",
        "task": "demo",
        "phase": "implement",
        "gate": gate,
        "command": "cmd",
        "status": status,
        "duration_ms": 1,
        "hard": True,
        "summary": "",
        "evidence": evidence or [],
        "new_failures": 0,
    }
    return event


def run_cli(argv: list[str]) -> tuple[int, str]:
    buf = io.StringIO()
    code = 0
    with redirect_stdout(buf):
        code = evidence_posterior.main(argv)
    return code, buf.getvalue()


class PosteriorTest(unittest.TestCase):
    # UT-011
    def test_posterior_numbers_3pass_1fail(self) -> None:
        stat = {"n": 4, "pass": 3, "fail": 1, "warn": 0, "skipped": 0}
        result = evidence_posterior.posterior(stat)
        self.assertTrue(math.isclose(result["posteriorMean"], 4 / 6, rel_tol=1e-9))
        self.assertEqual(result["ess"], 6)
        expected_sd = math.sqrt(4 * 2 / ((6 ** 2) * 7))
        self.assertTrue(math.isclose(result["posteriorSd"], expected_sd, rel_tol=1e-9))
        self.assertTrue(math.isclose(
            result["conservativeScore"], result["posteriorMean"] - result["posteriorSd"],
            rel_tol=1e-9,
        ))

    def test_posterior_zero_observations_is_beta_prior(self) -> None:
        result = evidence_posterior.posterior({"n": 0, "pass": 0, "fail": 0})
        self.assertEqual(result["ess"], 2)
        self.assertEqual(result["posteriorMean"], 0.5)

    # UT-012
    def test_warn_skipped_excluded_from_posterior_but_counted(self) -> None:
        stat = {"n": 4, "pass": 2, "fail": 0, "warn": 1, "skipped": 1}
        result = evidence_posterior.posterior(stat)
        self.assertTrue(math.isclose(result["posteriorMean"], 3 / 4, rel_tol=1e-9))
        self.assertEqual((stat["warn"], stat["skipped"]), (1, 1))
        self.assertEqual(stat["n"], 4)


class CliTest(unittest.TestCase):
    def setUp(self) -> None:
        self._old_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory()
        tmp = Path(self._tmp.name)
        os.chdir(tmp)
        self.tmp = tmp

    def tearDown(self) -> None:
        os.chdir(self._old_cwd)
        self._tmp.cleanup()

    # UT-013
    def test_missing_gate_file_empty_aggregates_exit_0(self) -> None:
        task_dir = make_project(self.tmp)
        code, _ = run_cli(["--task", str(task_dir)])
        attribution = json.loads((task_dir / "attribution.json").read_text("utf-8"))
        self.assertEqual(code, 0)
        self.assertEqual(attribution["byGate"], {})
        self.assertEqual(attribution["byEvidence"], {})
        self.assertEqual(attribution["eventCount"], 0)
        self.assertEqual(attribution["schema"], 1)

    def test_empty_gate_file_exit_0(self) -> None:
        task_dir = make_project(self.tmp)
        (task_dir / "gate-result.jsonl").write_text("", encoding="utf-8")
        code, _ = run_cli(["--task", str(task_dir)])
        attribution = json.loads((task_dir / "attribution.json").read_text("utf-8"))
        self.assertEqual(code, 0)
        self.assertEqual(attribution["eventCount"], 0)

    # UT-014
    def test_corrupt_line_skipped_and_counted(self) -> None:
        task_dir = make_project(self.tmp)
        path = task_dir / "gate-result.jsonl"
        good = [make_event("unit", "pass"), make_event("unit", "fail")]
        text = "\n".join(json.dumps(e) for e in good) + "\nnot-json{\n"
        path.write_text(text, encoding="utf-8")
        code, _ = run_cli(["--task", str(task_dir)])
        attribution = json.loads((task_dir / "attribution.json").read_text("utf-8"))
        self.assertEqual(code, 0)
        self.assertEqual(attribution["skippedLines"], 1)
        self.assertEqual(attribution["eventCount"], 2)
        self.assertEqual(attribution["byGate"]["unit"]["pass"], 1)

    def test_non_whitelisted_status_counts_as_skipped_line(self) -> None:
        task_dir = make_project(self.tmp)
        weird = make_event("unit", "PASS")  # wrong case → not whitelisted
        write_gate_lines(task_dir, [weird])
        code, _ = run_cli(["--task", str(task_dir)])
        attribution = json.loads((task_dir / "attribution.json").read_text("utf-8"))
        self.assertEqual(code, 0)
        self.assertEqual(attribution["skippedLines"], 1)
        self.assertNotIn("unit", attribution["byGate"])

    # UT-015
    def test_markdown_prints_stdout_and_writes_nothing(self) -> None:
        task_dir = make_project(self.tmp)
        target = task_dir / "attribution.json"
        if target.exists():
            target.unlink()
        write_gate_lines(task_dir, [
            make_event("lint", "pass"),
            make_event("test", "fail"),
        ])
        code, out = run_cli(["--task", str(task_dir), "--markdown"])
        self.assertEqual(code, 0)
        self.assertIn("lint", out)
        self.assertIn("test", out)
        self.assertFalse(target.exists())

    # UT-016
    def test_gate_result_jsonl_byte_identical_after_run(self) -> None:
        task_dir = make_project(self.tmp)
        path = task_dir / "gate-result.jsonl"
        write_gate_lines(task_dir, [
            make_event("unit", "pass"),
            make_event("unit", "fail"),
            make_event("unit", "warn"),
        ])
        before = hashlib.sha256(path.read_bytes()).hexdigest()
        code, _ = run_cli(["--task", str(task_dir)])
        after = hashlib.sha256(path.read_bytes()).hexdigest()
        self.assertEqual(code, 0)
        self.assertEqual(before, after)

    def test_min_events_must_be_positive_int(self) -> None:
        make_project(self.tmp)
        for bad in ("0", "-1", "abc"):
            with self.assertRaises(SystemExit):
                evidence_posterior.main(["--task", "08-27-demo", "--min-events", bad])

    def test_unresolvable_task_exit_2(self) -> None:
        make_project(self.tmp)
        buf_out = io.StringIO()
        from contextlib import redirect_stderr
        err = io.StringIO()
        code = -1
        with redirect_stdout(buf_out), redirect_stderr(err):
            try:
                code = evidence_posterior.main(["--task", "no-such-task"])
            except SystemExit:
                code = 2
        self.assertEqual(code, 2)
        self.assertIn("error:", err.getvalue())

    def test_min_events_filters_small_groups(self) -> None:
        task_dir = make_project(self.tmp)
        write_gate_lines(task_dir, [
            make_event("unit", "pass"),
            make_event("unit", "fail"),
            make_event("lint", "pass"),
        ])
        run_cli(["--task", str(task_dir), "--min-events", "2"])
        attribution = json.loads((task_dir / "attribution.json").read_text("utf-8"))
        self.assertIn("unit", attribution["byGate"])
        self.assertNotIn("lint", attribution["byGate"])


class IntegrationTest(unittest.TestCase):
    """IT-004: full CLI end-to-end on a make_project-style layout."""

    def setUp(self) -> None:
        self._old_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory()
        tmp = Path(self._tmp.name)
        os.chdir(tmp)
        self.task_dir = make_project(tmp)
        spec_path = ".trellis/spec/guides/x.md"
        events = [
            make_event("unit", "pass", [spec_path]),
            make_event("unit", "pass", [spec_path]),
            make_event("unit", "fail", [spec_path]),
        ]
        write_gate_lines(self.task_dir, events)
        self.spec_path = spec_path

    def tearDown(self) -> None:
        os.chdir(self._old_cwd)
        self._tmp.cleanup()

    def test_end_to_end_and_idempotent_rerun(self) -> None:
        code, _ = run_cli(["--task", str(self.task_dir)])
        self.assertEqual(code, 0)
        attribution = json.loads(
            (self.task_dir / "attribution.json").read_text("utf-8")
        )
        unit = attribution["byGate"]["unit"]
        self.assertEqual(unit["n"], 3)
        self.assertEqual(unit["pass"], 2)
        self.assertEqual(unit["fail"], 1)
        self.assertTrue(math.isclose(unit["posteriorMean"], 3 / 5, rel_tol=1e-9))
        self.assertEqual(unit["ess"], 5)
        token = attribution["byEvidence"][self.spec_path]
        self.assertEqual(token["n"], 3)
        self.assertEqual(token["fail"], 1)
        self.assertEqual(attribution["task"], "08-27-demo")

        first = (self.task_dir / "attribution.json").read_bytes()
        code, _ = run_cli(["--task", str(self.task_dir)])
        self.assertEqual(code, 0)
        second_payload = json.loads(
            (self.task_dir / "attribution.json").read_text("utf-8")
        )
        second_payload.pop("generatedAt")
        original_payload = json.loads(first.decode("utf-8"))
        original_payload.pop("generatedAt")
        self.assertEqual(second_payload, original_payload)


if __name__ == "__main__":
    unittest.main()
