"""Behavioral tests for lifecycle_log.py."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from io import StringIO
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import lifecycle_log  # noqa: E402


class BuildEventTest(unittest.TestCase):
    def test_human_gate_event(self) -> None:
        event = lifecycle_log.build_event(
            task="sample",
            kind="human-gate",
            anchor="activation-approval",
            question="approve prd?",
            answer="ok",
        )
        self.assertEqual(event["kind"], "human-gate")
        self.assertEqual(event["anchor"], "activation-approval")
        self.assertEqual(event["question"], "approve prd?")
        self.assertEqual(event["schema"], 1)
        self.assertTrue(event["ts"])

    def test_dispatch_event(self) -> None:
        event = lifecycle_log.build_event(
            task="sample",
            kind="dispatch",
            role="implement",
            status="DONE_WITH_CONCERNS",
            files_touched=7,
            summary="impl done",
        )
        self.assertEqual(event["role"], "implement")
        self.assertEqual(event["status"], "DONE_WITH_CONCERNS")
        self.assertEqual(event["filesTouched"], 7)
        self.assertEqual(event["summary"], "impl done")

    def test_review_verdict_event(self) -> None:
        event = lifecycle_log.build_event(
            task="sample", kind="review-verdict", verdict="CONDITIONAL", mode="inline"
        )
        self.assertEqual(event["verdict"], "CONDITIONAL")
        self.assertEqual(event["mode"], "inline")

    def test_phase_transition_event(self) -> None:
        event = lifecycle_log.build_event(
            task="sample", kind="phase-transition", from_status="planning", to_status="in_progress"
        )
        self.assertEqual(event["fromStatus"], "planning")
        self.assertEqual(event["toStatus"], "in_progress")

    def test_consult_event(self) -> None:
        event = lifecycle_log.build_event(
            task="sample", kind="consult", channel="teacher", topic="regex strategy"
        )
        self.assertEqual(event["channel"], "teacher")
        self.assertEqual(event["topic"], "regex strategy")

    def test_invalid_kind_rejected(self) -> None:
        with self.assertRaises(lifecycle_log.LifecycleValidationError):
            lifecycle_log.build_event(task="sample", kind="step-enter")

    def test_invalid_anchor_role_status_verdict_rejected(self) -> None:
        cases = [
            dict(kind="human-gate", anchor="coffee-break"),
            dict(kind="dispatch", role="intern", status="DONE"),
            dict(kind="dispatch", role="check", status="MAYBE"),
            dict(kind="review-verdict", verdict="SHRUG"),
            dict(kind="review-verdict", verdict="APPROVED", mode="psychic"),
        ]
        for payload in cases:
            with self.subTest(payload=payload):
                with self.assertRaises(lifecycle_log.LifecycleValidationError):
                    lifecycle_log.build_event(task="sample", **payload)

    def test_phase_transition_requires_from_or_to(self) -> None:
        with self.assertRaises(lifecycle_log.LifecycleValidationError):
            lifecycle_log.build_event(task="sample", kind="phase-transition")

    def test_negative_files_touched_rejected(self) -> None:
        with self.assertRaises(lifecycle_log.LifecycleValidationError):
            lifecycle_log.build_event(
                task="sample", kind="dispatch", role="check", status="DONE",
                files_touched=-1,
            )

    def test_data_must_be_object(self) -> None:
        with self.assertRaises(lifecycle_log.LifecycleValidationError):
            lifecycle_log.build_event(
                task="sample", kind="consult", channel="teacher", data=["nope"]
            )


class AppendAndReadTest(unittest.TestCase):
    def test_cli_append_writes_jsonl_and_is_append_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")

            def run(*extra):
                buffer = StringIO()
                with redirect_stdout(buffer):
                    code = lifecycle_log.main(["append", "--task", str(task_dir), *extra])
                return code

            self.assertEqual(
                run("--kind", "human-gate", "--anchor", "commit-confirm"), 0
            )
            self.assertEqual(
                run("--kind", "dispatch", "--role", "check", "--status", "BLOCKED"), 0
            )

            events = lifecycle_log.read_events(task_dir)
            self.assertEqual([e["kind"] for e in events], ["human-gate", "dispatch"])
            self.assertEqual(events[0]["anchor"], "commit-confirm")

    def test_read_events_tolerates_corrupt_lines(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "lifecycle-events.jsonl").write_text(
                "{broken\n" + json.dumps({"kind": "consult", "channel": "teacher"}) + "\n",
                encoding="utf-8",
            )
            stderr = StringIO()
            with redirect_stderr(stderr):
                events = lifecycle_log.read_events(task_dir)
            self.assertEqual(len(events), 1)
            self.assertIn("corrupt", stderr.getvalue())

    def test_cli_rejects_bad_enum_with_exit_two(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            stderr = StringIO()
            with redirect_stderr(stderr):
                with self.assertRaises(SystemExit) as ctx:
                    lifecycle_log.main(
                        ["append", "--task", str(task_dir), "--kind", "vibes"]
                    )
            self.assertEqual(ctx.exception.code, 2)
            self.assertFalse((task_dir / "lifecycle-events.jsonl").exists())

    def test_cli_rejects_invalid_data_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            task_dir = Path(tmp) / ".trellis" / "tasks" / "sample"
            task_dir.mkdir(parents=True)
            (task_dir / "task.json").write_text('{"id": "sample"}', encoding="utf-8")
            stderr = StringIO()
            with redirect_stderr(stderr):
                code = lifecycle_log.main(
                    [
                        "append", "--task", str(task_dir),
                        "--kind", "consult", "--channel", "teacher",
                        "--data", "{nope",
                    ]
                )
            self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
