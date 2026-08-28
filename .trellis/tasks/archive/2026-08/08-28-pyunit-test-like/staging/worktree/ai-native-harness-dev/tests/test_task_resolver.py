"""Direct tests for task_resolver.py covering all resolution branches."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import task_resolver  # noqa: E402


def _make_project(tmp: str) -> tuple[Path, Path]:
    """Create a fake Trellis project with .trellis/tasks/ and return (project_root, tasks_dir)."""
    root = Path(tmp)
    tasks_dir = root / ".trellis" / "tasks"
    tasks_dir.mkdir(parents=True)
    return root, tasks_dir


def _make_task(tasks_dir: Path, name: str, with_json: bool = True) -> Path:
    """Create a task directory under tasks_dir with an optional task.json."""
    task_dir = tasks_dir / name
    task_dir.mkdir(parents=True)
    if with_json:
        (task_dir / "task.json").write_text('{"id": "test"}', encoding="utf-8")
    return task_dir


class TaskResolverTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root, self.tasks_dir = _make_project(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    # --- Branch 1: Absolute path ---

    def test_absolute_path_resolves(self) -> None:
        task = _make_task(self.tasks_dir, "07-11-my-task")
        result = task_resolver.resolve_task_dir(str(task))
        self.assertTrue(result.is_absolute())
        self.assertTrue(result.samefile(task))

    def test_absolute_path_rejects_outside_project(self) -> None:
        with tempfile.TemporaryDirectory() as other:
            other_dir = Path(other)
            # Create a directory outside the project root
            external = other_dir / "external-task"
            external.mkdir()
            with self.assertRaises(FileNotFoundError):
                task_resolver.resolve_task_dir(str(external), tasks_dir=self.tasks_dir)

    def test_absolute_path_requires_task_json(self) -> None:
        # Directory inside project but no task.json
        empty_dir = self.root / "empty"
        empty_dir.mkdir()
        with self.assertRaises(FileNotFoundError):
            task_resolver.resolve_task_dir(str(empty_dir), tasks_dir=self.tasks_dir)

    def test_absolute_path_nonexistent_raises(self) -> None:
        with self.assertRaises(FileNotFoundError):
            task_resolver.resolve_task_dir(
                "/nonexistent/path/to/task", tasks_dir=self.tasks_dir
            )

    # --- Branch 2: Relative path ---

    def test_relative_path_with_trellis_prefix(self) -> None:
        _make_task(self.tasks_dir, "07-11-my-task")
        import os
        old_cwd = os.getcwd()
        os.chdir(self.root)
        try:
            result = task_resolver.resolve_task_dir(".trellis/tasks/07-11-my-task")
            self.assertTrue(result.is_dir())
            self.assertEqual(result.name, "07-11-my-task")
        finally:
            os.chdir(old_cwd)

    def test_relative_path_rejects_traversal(self) -> None:
        import os
        old_cwd = os.getcwd()
        os.chdir(self.root)
        try:
            with self.assertRaises(FileNotFoundError):
                task_resolver.resolve_task_dir("../../etc")
        finally:
            os.chdir(old_cwd)

    # --- Branch 3: Bare name (exact match) ---

    def test_bare_name_exact_match(self) -> None:
        _make_task(self.tasks_dir, "07-11-my-task")
        result = task_resolver.resolve_task_dir(
            "07-11-my-task", tasks_dir=self.tasks_dir
        )
        self.assertEqual(result.name, "07-11-my-task")

    def test_bare_name_suffix_match(self) -> None:
        _make_task(self.tasks_dir, "07-11-my-task")
        result = task_resolver.resolve_task_dir(
            "my-task", tasks_dir=self.tasks_dir
        )
        self.assertEqual(result.name, "07-11-my-task")

    def test_bare_name_suffix_match_sorted_deterministic(self) -> None:
        """If multiple matches exist, should raise (not silently pick one)."""
        _make_task(self.tasks_dir, "07-11-my-task")
        _make_task(self.tasks_dir, "07-12-my-task")
        with self.assertRaises(FileNotFoundError) as ctx:
            task_resolver.resolve_task_dir("my-task", tasks_dir=self.tasks_dir)
        self.assertIn("Ambiguous", str(ctx.exception))

    # --- Archive fallback ---

    def test_archive_direct_match(self) -> None:
        archive = self.tasks_dir / "archive" / "2026-06"
        archive.mkdir(parents=True)
        _make_task(archive, "06-15-old-task")
        result = task_resolver.resolve_task_dir(
            "06-15-old-task", tasks_dir=self.tasks_dir
        )
        self.assertEqual(result.name, "06-15-old-task")

    def test_archive_suffix_match(self) -> None:
        archive = self.tasks_dir / "archive" / "2026-06"
        archive.mkdir(parents=True)
        _make_task(archive, "06-15-old-task")
        result = task_resolver.resolve_task_dir(
            "old-task", tasks_dir=self.tasks_dir
        )
        self.assertEqual(result.name, "06-15-old-task")

    def test_archive_suffix_ambiguous_raises(self) -> None:
        archive = self.tasks_dir / "archive" / "2026-06"
        archive.mkdir(parents=True)
        _make_task(archive, "06-15-old-task")
        _make_task(archive, "06-20-old-task")
        with self.assertRaises(FileNotFoundError) as ctx:
            task_resolver.resolve_task_dir("old-task", tasks_dir=self.tasks_dir)
        self.assertIn("Ambiguous", str(ctx.exception))

    # --- Edge cases ---

    def test_empty_input_raises(self) -> None:
        with self.assertRaises(FileNotFoundError):
            task_resolver.resolve_task_dir("", tasks_dir=self.tasks_dir)

    def test_nonexistent_task_raises(self) -> None:
        with self.assertRaises(FileNotFoundError):
            task_resolver.resolve_task_dir(
                "does-not-exist", tasks_dir=self.tasks_dir
            )

    def test_tasks_dir_override(self) -> None:
        """The tasks_dir parameter overrides CWD-based auto-detection."""
        _make_task(self.tasks_dir, "07-11-my-task")
        result = task_resolver.resolve_task_dir(
            "my-task", tasks_dir=self.tasks_dir
        )
        self.assertEqual(result.name, "07-11-my-task")

    def test_detect_tasks_dir_walks_up(self) -> None:
        """_detect_tasks_dir should find .trellis/tasks/ from a subdirectory."""
        _make_task(self.tasks_dir, "07-11-my-task")
        subdir = self.root / "packages" / "cli" / "src"
        subdir.mkdir(parents=True)
        import os
        old_cwd = os.getcwd()
        os.chdir(subdir)
        try:
            found = task_resolver._detect_tasks_dir()
            self.assertTrue(found.samefile(self.tasks_dir))
        finally:
            os.chdir(old_cwd)


def _tree_snapshot(root: Path) -> list[tuple[str, bytes]]:
    """All files under root as (relative path, content) — for zero-write checks."""
    return sorted(
        (str(p.relative_to(root)), p.read_bytes())
        for p in root.rglob("*")
        if p.is_file()
    )


class ReverseSessionLookupTest(unittest.TestCase):
    """UT-306 / UT-307: task → session id reverse mapping."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root, self.tasks_dir = _make_project(self.tmp.name)
        self.sessions_dir = self.root / ".trellis" / ".runtime" / "sessions"
        self.sessions_dir.mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _write_pointer(self, name: str, current_task: object) -> None:
        (self.sessions_dir / name).write_text(
            json.dumps({"current_task": current_task}), encoding="utf-8"
        )

    def test_maps_and_dedupes_across_platform_prefixes(self) -> None:
        task_a = _make_task(self.tasks_dir, "08-27-alpha")
        _make_task(self.tasks_dir, "08-27-beta")
        # Multiple pointers (different platform prefixes) to alpha,
        # plus a relative-style pointer to beta.
        self._write_pointer("dsh_abc123.json", str(task_a))
        self._write_pointer("codex_s-1.json", "08-27-alpha")
        self._write_pointer("zz_9.json", ".trellis/tasks/08-27-beta")
        # Same session pointing twice at alpha via a second file? Not
        # possible (one file per session); but duplicate current_task
        # values across files are distinct sessions and must all appear.

        result = task_resolver.reverse_session_lookup(self.tasks_dir)

        self.assertEqual(
            result,
            {
                "08-27-alpha": ["codex_s-1", "dsh_abc123"],
                "08-27-beta": ["zz_9"],
            },
        )

    def test_stale_pointer_and_corrupt_json_skipped(self) -> None:
        _make_task(self.tasks_dir, "08-27-alpha")
        self._write_pointer("aa-1.json", "01-01-ghost-task")  # stale
        (self.sessions_dir / "bb-2.json").write_text(
            "{not json", encoding="utf-8"
        )  # corrupt
        self._write_pointer("cc-3.json", None)  # invalid shape

        result = task_resolver.reverse_session_lookup(self.tasks_dir)

        self.assertEqual(result, {})

    def test_missing_sessions_dir_returns_empty_dict(self) -> None:
        import shutil

        shutil.rmtree(self.sessions_dir)
        self.assertEqual(
            task_resolver.reverse_session_lookup(self.tasks_dir), {}
        )


class ReadJournalSummaryTest(unittest.TestCase):
    """UT-308 / UT-309: journal index + latest-3 excerpts."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.trellis = self.root / ".trellis"
        self.ws = self.trellis / "workspace" / "dev"
        self.ws.mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_summary_shape(self) -> None:
        (self.ws / "index.md").write_text(
            "I" * 2000, encoding="utf-8"
        )
        for n in range(1, 6):
            body = "\n".join(f"line {i}" for i in range(n * 10))
            (self.ws / f"journal-{n}.md").write_text(body, encoding="utf-8")

        result = task_resolver.read_journal_summary(self.trellis, "dev")

        self.assertIsInstance(result, dict)
        self.assertEqual(len(result["index"]), 1200)  # truncated
        self.assertEqual(
            [entry["file"] for entry in result["journals"]],
            ["journal-5.md", "journal-4.md", "journal-3.md"],  # N desc, 3
        )
        for entry, expected_lines in zip(
            result["journals"], (50, 40, 30)
        ):
            self.assertEqual(entry["line_count"], expected_lines)
            self.assertLessEqual(len(entry["excerpt"]), 1500)
            self.assertTrue(entry["excerpt"].startswith("line 0"))

    def test_missing_workspace_returns_none(self) -> None:
        self.assertIsNone(
            task_resolver.read_journal_summary(self.trellis, "nobody")
        )
        self.assertIsNone(
            task_resolver.read_journal_summary(self.trellis, "")
        )

    def test_traversal_name_sanitized_to_basename(self) -> None:
        # "../../etc" must collapse to basename "etc", never escape
        # .trellis/workspace/.
        result = task_resolver.read_journal_summary(
            self.trellis, "../../etc"
        )
        self.assertIsNone(result)  # .trellis/workspace/etc does not exist
        self.assertFalse((self.root / "etc").exists())


class PureReadZeroWriteTest(unittest.TestCase):
    """UT-310: reverse_session_lookup + read_journal_summary never write."""

    def test_no_files_created_or_modified(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_project(tmp)
            sessions = root / ".trellis" / ".runtime" / "sessions"
            sessions.mkdir(parents=True)
            (sessions / "dsh-x1.json").write_text(
                json.dumps({"current_task": "08-27-alpha"}), encoding="utf-8"
            )
            ws = root / ".trellis" / "workspace" / "dev"
            ws.mkdir(parents=True)
            (ws / "index.md").write_text("idx", encoding="utf-8")
            (ws / "journal-1.md").write_text("j1\nj1\n", encoding="utf-8")

            before = _tree_snapshot(root)
            task_resolver.reverse_session_lookup(
                root / ".trellis" / "tasks"
            )
            task_resolver.read_journal_summary(root / ".trellis", "dev")
            after = _tree_snapshot(root)

            self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
