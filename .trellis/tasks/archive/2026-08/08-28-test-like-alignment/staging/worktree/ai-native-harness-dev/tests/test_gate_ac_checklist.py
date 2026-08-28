"""Tests for gate_ac_checklist.py (UT-301..UT-305) and its
delivery_checklist / manifest / workflow integration (IT-301..IT-303).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

PKG_ROOT = Path(__file__).resolve().parents[1]
# workflow.md location differs by layout: the source repo keeps it inside the
# bundle dir; installed projects keep it at .trellis/workflow.md (README's
# source→target mapping). Resolve whichever exists.
WORKFLOW_MD = PKG_ROOT / "workflow.md"
if not WORKFLOW_MD.is_file():
    WORKFLOW_MD = PKG_ROOT.parents[1] / "workflow.md"
SCRIPTS_DIR = PKG_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import delivery_checklist  # noqa: E402
import gate_ac_checklist  # noqa: E402


def _run_gate(task_dir: Path, *extra: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [
            sys.executable,
            str(SCRIPTS_DIR / "gate_ac_checklist.py"),
            "--task",
            str(task_dir),
            *extra,
        ],
        capture_output=True,
        text=True,
    )


def _make_task(tmp: str, name: str = "08-27-sample") -> Path:
    root = Path(tmp)
    task_dir = root / ".trellis" / "tasks" / name
    task_dir.mkdir(parents=True)
    (task_dir / "task.json").write_text(
        json.dumps({"id": "sample", "status": "in_progress"}), encoding="utf-8"
    )
    return task_dir


PRD_ALL_CHECKED = (
    "# PRD\n\n## Acceptance Criteria\n\n"
    "- [x] first criterion\n"
    "- [X] second criterion\n"
)

PRD_UNCHECKED = (
    "# PRD\n\n## Acceptance Criteria\n\n"
    "- [x] first criterion\n"
    "- [ ] second criterion with a very long label " + "x" * 200 + "\n"
    "- [ ] third criterion\n"
)


class ParseAcTest(unittest.TestCase):
    """UT-301: three checkbox states + CRLF; fenced lines skipped."""

    def test_three_states_and_crlf(self) -> None:
        text = (
            "# T\r\n\r\n"
            "- [ ] unchecked\r\n"
            "- [x] lower checked\r\n"
            "- [X] upper checked\r\n"
            "plain [ ] no bullet before match\r\n"  # not a match: no bullet
            "* [ ] star bullet\r\n"
            "  - [ ] indented\r\n"
        )
        items = gate_ac_checklist._parse_ac(text)
        self.assertEqual(
            items,
            [
                (False, "unchecked"),
                (True, "lower checked"),
                (True, "upper checked"),
                (False, "star bullet"),
                (False, "indented"),
            ],
        )

    def test_fenced_code_blocks_skipped(self) -> None:
        text = (
            "## Acceptance Criteria\n"
            "- [x] real one\n"
            "```\n"
            "- [ ] inside fence\n"
            "```\n"
            "- [ ] real unchecked\n"
            "```python\n"
            "- [x] inside second fence\n"
            "```\n"
        )
        items = gate_ac_checklist._parse_ac(text)
        self.assertEqual(
            items, [(True, "real one"), (False, "real unchecked")]
        )


class GateCliTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.task_dir = _make_task(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _write_prd(self, text: str) -> None:
        (self.task_dir / "prd.md").write_text(text, encoding="utf-8")

    def test_incomplete_exits_1_with_truncated_list(self) -> None:
        # UT-302
        self._write_prd(PRD_UNCHECKED)
        result = _run_gate(self.task_dir)
        self.assertEqual(result.returncode, 1)
        self.assertIn("AC checklist incomplete (1/3)", result.stdout)
        self.assertIn("second criterion with a very long label", result.stdout)
        # Unchecked line is truncated to 120 chars of the label.
        for line in result.stdout.splitlines():
            if "very long label" in line:
                label = line.strip().lstrip("- ").strip()
                self.assertLessEqual(len(label), 120)
        self.assertIn("third criterion", result.stdout)

    def test_complete_exits_0_and_records_meta(self) -> None:
        # UT-303
        self._write_prd(PRD_ALL_CHECKED)
        result = _run_gate(self.task_dir)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("AC checklist complete (2/2)", result.stdout)
        task = json.loads(
            (self.task_dir / "task.json").read_text(encoding="utf-8")
        )
        self.assertIn("ac_checked_at", task["meta"])
        # Must be a valid ISO 8601 timestamp.
        datetime.fromisoformat(task["meta"]["ac_checked_at"])
        # Only task.json meta is touched — prd.md content unchanged.
        self.assertEqual(
            (self.task_dir / "prd.md").read_text(encoding="utf-8"),
            PRD_ALL_CHECKED,
        )

    def test_missing_prd_exits_1_with_reason(self) -> None:
        # UT-304 (missing prd.md)
        result = _run_gate(self.task_dir)
        self.assertEqual(result.returncode, 1)
        self.assertIn("prd.md", result.stderr)
        self.assertIn("not found", result.stderr)

    def test_zero_checkboxes_exits_1_with_reason(self) -> None:
        # UT-304 (zero checkboxes)
        self._write_prd("# PRD\n\nNo criteria here.\n")
        result = _run_gate(self.task_dir)
        self.assertEqual(result.returncode, 1)
        self.assertIn("no acceptance criteria found", result.stderr)

    def test_status_stale_and_fresh(self) -> None:
        # UT-305
        self._write_prd(PRD_ALL_CHECKED)
        # No meta yet → NOT_CHECKED, exit 1.
        result = _run_gate(self.task_dir, "--status")
        self.assertEqual(result.returncode, 1)
        self.assertIn("NOT_CHECKED", result.stdout)

        assert _run_gate(self.task_dir).returncode == 0
        task = json.loads(
            (self.task_dir / "task.json").read_text(encoding="utf-8")
        )
        before_bytes = (self.task_dir / "task.json").read_bytes()

        # Fresh: ac_checked_at >= prd mtime → exit 0, no write.
        result = _run_gate(self.task_dir, "--status")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("AC_CHECKED", result.stdout)
        self.assertEqual(
            (self.task_dir / "task.json").read_bytes(), before_bytes
        )

        # Stale: push prd.md mtime into the future → exit 1.
        future = datetime.now(timezone.utc) + timedelta(hours=1)
        os.utime(self.task_dir / "prd.md", (future.timestamp(), future.timestamp()))
        result = _run_gate(self.task_dir, "--status")
        self.assertEqual(result.returncode, 1)
        self.assertIn("STALE", result.stdout)
        self.assertEqual(
            (self.task_dir / "task.json").read_bytes(), before_bytes
        )


class DeliveryChecklistIntegrationTest(unittest.TestCase):
    """IT-301 / IT-302: AC entries in delivery_checklist output."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.task_dir = _make_task(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _set_meta(self, checked_at: str | None) -> None:
        task = json.loads(
            (self.task_dir / "task.json").read_text(encoding="utf-8")
        )
        if checked_at is None:
            task.pop("meta", None)
        else:
            task.setdefault("meta", {})["ac_checked_at"] = checked_at
        (self.task_dir / "task.json").write_text(
            json.dumps(task), encoding="utf-8"
        )

    def test_all_checked_with_fresh_meta_passes(self) -> None:
        self._write_prd_all_checked()
        self._set_meta(
            datetime.now(timezone.utc).isoformat(timespec="seconds")
        )
        result = delivery_checklist.check_task(self.task_dir)
        self.assertIn("AC checklist complete (2/2)", result["passed"])
        self.assertFalse(
            any("AC checklist" in item for item in result["missing"])
        )

    def _write_prd_all_checked(self) -> None:
        (self.task_dir / "prd.md").write_text(PRD_ALL_CHECKED, encoding="utf-8")

    def test_unchecked_reports_missing_with_count(self) -> None:
        (self.task_dir / "prd.md").write_text(PRD_UNCHECKED, encoding="utf-8")
        result = delivery_checklist.check_task(self.task_dir)
        self.assertIn("AC checklist incomplete (1/3)", result["missing"])

    def test_zero_ac_reports_missing(self) -> None:
        (self.task_dir / "prd.md").write_text(
            "# PRD\n\n## Acceptance Criteria\n\nNothing enumerated.\n",
            encoding="utf-8",
        )
        result = delivery_checklist.check_task(self.task_dir)
        self.assertTrue(
            any(
                "no acceptance criteria found" in item
                for item in result["missing"]
            )
        )

    def test_stale_meta_missing_with_rerun_hint(self) -> None:
        # IT-302: prd.md modified after the recorded check.
        self._write_prd_all_checked()
        stale_ts = (
            datetime.now(timezone.utc) - timedelta(hours=2)
        ).isoformat(timespec="seconds")
        self._set_meta(stale_ts)
        result = delivery_checklist.check_task(self.task_dir)
        self.assertTrue(
            any(
                "stale" in item and "rerun gate_ac_checklist" in item
                for item in result["missing"]
            )
        )

    def test_all_checked_without_meta_missing_with_hint(self) -> None:
        self._write_prd_all_checked()
        self._set_meta(None)
        result = delivery_checklist.check_task(self.task_dir)
        self.assertTrue(
            any(
                "meta.ac_checked_at not set" in item
                for item in result["missing"]
            )
        )


class ManifestAndWorkflowIntegrationTest(unittest.TestCase):
    """IT-303: manifest + workflow wiring."""

    def test_manifest_registers_new_assets(self) -> None:
        manifest_path = PKG_ROOT / "manifest.json"
        if not manifest_path.is_file():
            # Installed-project layout (trellis init/update): manifest.json is
            # installer-only metadata and has no local counterpart — same
            # dual-layout rule as WORKFLOW_MD above (5ed771e precedent). The
            # manifest contract is exercised by the marketplace-side suite.
            self.skipTest("installed layout: manifest.json not present")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        paths = [asset["path"] for asset in manifest["assets"]]
        self.assertIn("scripts/gate_ac_checklist.py", paths)
        entry = next(
            asset
            for asset in manifest["assets"]
            if asset["path"] == "scripts/gate_ac_checklist.py"
        )
        self.assertTrue(entry.get("executable"))
        self.assertIn("tests/test_gate_ac_checklist.py", paths)
        self.assertIn("tests/test_task_resolver.py", paths)
        # Assets stay alphabetically ordered.
        self.assertEqual(paths, sorted(paths))

    def test_workflow_references_gate_in_command_list(self) -> None:
        workflow = WORKFLOW_MD.read_text(encoding="utf-8")
        self.assertIn("gate_ac_checklist.py --task <task-dir>", workflow)
        # Phase structure untouched: the 3.4 heading is still present once.
        self.assertEqual(workflow.count("#### 3.4 提交变更"), 1)


if __name__ == "__main__":
    unittest.main()
