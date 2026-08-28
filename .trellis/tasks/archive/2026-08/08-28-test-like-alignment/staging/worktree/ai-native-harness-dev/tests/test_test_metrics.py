"""Behavioral tests for test_metrics.py parsing."""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import test_metrics  # noqa: E402


class ParseCountsTest(unittest.TestCase):
    def test_jest_colon_style(self):
        output = (
            "Test Suites: 5 passed, 5 total\n"
            "Tests:       2 failed, 1 skipped, 27 passed, 30 total\n"
            "Snapshots:   0 total\n"
        )
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 30, "passed": 27, "failed": 2, "skipped": 1},
        )

    def test_vitest_pipe_style_with_paren_total(self):
        output = " Test Files  3 passed (3)\n      Tests  2 failed | 10 passed (14)\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 14, "passed": 10, "failed": 2, "skipped": 0},
        )

    def test_pytest_summary_counts_errors_as_failed(self):
        output = (
            "collected 26 items\n\n"
            "================= SHORT TEST SUMMARY =================\n"
            "=========== 2 failed, 1 error, 20 passed, 3 skipped in 0.52s ===========\n"
        )
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 26, "passed": 20, "failed": 3, "skipped": 3},
        )

    def test_playwright_block(self):
        output = "  7 flaky\n  12 passed (31.2s)\n  2 failed\n  1 skipped\n  3 did not run\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 25, "passed": 12, "failed": 2, "skipped": 1},
        )

    def test_unittest_ok(self):
        output = "Ran 30 tests in 0.268s\n\nOK\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 30, "passed": 30, "failed": 0, "skipped": 0},
        )

    def test_unittest_failed_components(self):
        output = "Ran 30 tests in 0.268s\n\nFAILED (failures=2, errors=1, skipped=3)\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 30, "passed": 24, "failed": 3, "skipped": 3},
        )

    def test_mypy_prose_is_not_a_pytest_summary(self):
        output = (
            "src/foo.py:5: error: bar\n"
            "Found 3 errors in 1 file (checked 1 source file)"
        )
        self.assertIsNone(test_metrics.parse_counts(output))

    def test_eslint_problem_count_is_not_test_metrics(self):
        self.assertIsNone(
            test_metrics.parse_counts("33 problems (0 errors, 33 warnings)")
        )

    def test_playwright_interrupted_and_timed_out_count_toward_total(self):
        output = "  10 passed (5.1s)\n  2 interrupted\n  1 timed out\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 13, "passed": 10, "failed": 0, "skipped": 0},
        )

    def test_unittest_truncated_without_status_returns_none(self):
        self.assertIsNone(test_metrics.parse_counts("Ran 30 tests in 0.2s\n"))

    def test_unknown_output_returns_none(self):
        self.assertIsNone(test_metrics.parse_counts("all good, ship it"))
        self.assertIsNone(test_metrics.parse_counts(""))
        self.assertIsNone(test_metrics.parse_counts("make: *** No rule to make target"))

    # ---- US-001: node:test spec/TAP detection (UT-001..UT-004) ----

    def test_node_test_spec_summary_block(self):  # UT-001
        output = (
            "ℹ tests 14\n"
            "ℹ suites 2\n"
            "ℹ pass 12\n"
            "ℹ fail 2\n"
            "ℹ cancelled 0\n"
            "ℹ skipped 0\n"
            "ℹ todo 0\n"
            "ℹ duration_ms 595\n"
        )
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 14, "passed": 12, "failed": 2, "skipped": 0},
        )

    def test_node_test_tap_summary(self):  # UT-002
        output = "# tests 14\n# pass 12\n# fail 2\n# skipped 0\n"
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 14, "passed": 12, "failed": 2, "skipped": 0},
        )

    def test_node_test_truncated_block_returns_none(self):  # UT-003
        output = "ℹ tests 14\nℹ pass 12\n"  # missing the fail line
        self.assertIsNone(test_metrics.parse_counts(output))

    def test_node_test_todo_and_cancelled_semantics(self):
        output = "ℹ tests 10\nℹ pass 5\nℹ fail 2\nℹ skipped 1\nℹ todo 1\nℹ cancelled 1\n"
        # todo folds into skipped; cancelled counts toward total only
        # (passed = total - failed - skipped - cancelled = 10-2-2-1).
        self.assertEqual(
            test_metrics.parse_counts(output),
            {"total": 10, "passed": 5, "failed": 2, "skipped": 2},
        )

    def test_existing_pytest_sample_unchanged_by_new_detector(self):  # UT-004
        self.assertEqual(
            test_metrics.parse_counts("3 failed, 20 passed, 2 skipped in 0.5s"),
            {"total": 25, "passed": 20, "failed": 3, "skipped": 2},
        )

    # ---- US-002: JUnit XML artifacts (UT-008, parse_counts half) ----

    def test_parse_counts_reads_aggregated_testsuites_xml(self):  # UT-008
        junit = (
            '<?xml version="1.0"?>\n'
            '<testsuites tests="30" failures="1" errors="2" skipped="3">'
            '<testsuite name="a"/></testsuites>'
        )
        self.assertEqual(
            test_metrics.parse_counts(junit),
            {"total": 30, "passed": 24, "failed": 3, "skipped": 3},
        )

    def test_parse_counts_sums_multiple_testsuite_children(self):  # UT-008
        junit = (
            '<?xml version="1.0"?>\n'
            "<testsuites>"
            '<testsuite name="a" tests="10" failures="1" skipped="2"/>'
            '<testsuite name="b" tests="5" failures="0" skipped="1"/>'
            "</testsuites>"
        )
        self.assertEqual(
            test_metrics.parse_counts(junit),
            {"total": 15, "passed": 11, "failed": 1, "skipped": 3},
        )

    def test_parse_counts_non_junit_xml_returns_none(self):  # UT-008
        self.assertIsNone(test_metrics.parse_counts('<?xml version="1.0"?><foo bar="1"/>'))


class ReadCoverageTest(unittest.TestCase):
    def setUp(self):
        import tempfile

        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def _write(self, name: str, content: str) -> Path:
        path = self.tmp / name
        path.write_text(content, encoding="utf-8")
        return path

    def test_coverage_summary_json(self):
        path = self._write(
            "coverage-summary.json",
            json.dumps(
                {
                    "total": {
                        "lines": {"pct": 85.22222},
                        "branches": {"pct": 71.4},
                        "functions": {"pct": 90},
                        "statements": {"pct": 85.5},
                    }
                }
            ),
        )
        self.assertEqual(
            test_metrics.read_coverage(path),
            {"lines": 85.22, "branches": 71.4, "functions": 90.0, "statements": 85.5},
        )

    def test_lcov_info_sums_records(self):
        path = self._write(
            "lcov.info",
            "TN:\nSF:a.ts\nLF:10\nLH:8\nBRF:4\nBRH:2\nend_of_record\n"
            "TN:\nSF:b.ts\nLF:10\nLH:6\nend_of_record\n",
        )
        self.assertEqual(
            test_metrics.read_coverage(path),
            {"lines": 70.0, "branches": 50.0},
        )

    def test_cobertura_xml(self):
        path = self._write(
            "coverage.xml",
            '<?xml version="1.0"?>\n<coverage line-rate="0.852" branch-rate="0.714"></coverage>',
        )
        self.assertEqual(
            test_metrics.read_coverage(path), {"lines": 85.2, "branches": 71.4}
        )

    def test_missing_or_garbage_returns_none(self):
        self.assertIsNone(test_metrics.read_coverage(self.tmp / "nope.json"))
        garbage = self._write("garbage.json", "{not json")
        self.assertIsNone(test_metrics.read_coverage(garbage))


class ReadReportTest(unittest.TestCase):
    """US-002 UT-008 — JUnit XML report artifact semantics (read_report half)."""

    def setUp(self):
        import tempfile

        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def _write(self, name: str, content: str) -> Path:
        path = self.tmp / name
        path.write_text(content, encoding="utf-8")
        return path

    def test_aggregated_testsuites_attributes(self):
        path = self._write(
            "junit-aggregated.xml",
            '<?xml version="1.0"?>\n'
            '<testsuites tests="30" failures="1" errors="2" skipped="3">'
            '<testsuite name="a" tests="30" failures="9"/></testsuites>',
        )
        # Root aggregate attrs win over child attrs.
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 30, "passed": 24, "failed": 3, "skipped": 3},
        )

    def test_multiple_testsuite_children_sum(self):
        path = self._write(
            "junit-parallel.xml",
            '<?xml version="1.0"?>\n'
            "<testsuites>"
            '<testsuite name="a" tests="10" failures="1" skipped="2"/>'
            '<testsuite name="b" tests="5" failures="0" skipped="1"/>'
            "</testsuites>",
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 15, "passed": 11, "failed": 1, "skipped": 3},
        )

    def test_single_top_level_testsuite(self):
        path = self._write(
            "junit-single.xml",
            '<?xml version="1.0"?>\n<testsuite name="a" tests="7" failures="2"/>',
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 7, "passed": 5, "failed": 2, "skipped": 0},
        )

    def test_disabled_counts_as_skipped(self):
        path = self._write(
            "junit-disabled.xml",
            '<?xml version="1.0"?>\n<testsuite name="a" tests="4" failures="0" disabled="2"/>',
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 4, "passed": 2, "failed": 0, "skipped": 2},
        )

    def test_non_junit_xml_returns_none(self):
        path = self._write("not-junit.xml", '<?xml version="1.0"?><foo bar="1"/>')
        self.assertIsNone(test_metrics.read_report(path))

    def test_missing_tests_attribute_returns_none(self):
        path = self._write(
            "no-tests-attr.xml",
            '<?xml version="1.0"?>\n<testsuite name="a" failures="1"/>',
        )
        self.assertIsNone(test_metrics.read_report(path))

    def test_missing_or_garbage_file_returns_none(self):
        self.assertIsNone(test_metrics.read_report(self.tmp / "nope.xml"))
        garbage = self._write("garbage.xml", '<?xml version="1.0"?><testsuites>')
        self.assertIsNone(test_metrics.read_report(garbage))

    def test_plain_text_returns_none(self):
        path = self._write("runner.txt", "Ran 4 tests in 0.01s\n\nOK\n")
        self.assertIsNone(test_metrics.read_report(path))

    # ---- node:test junit reporter variant (no attrs, flat testcases) ----

    def test_node_junit_reporter_structural_counts(self):
        # Byte-level fixture of real `node --test --test-reporter=junit`
        # output: attribute-less <testsuites> root, flat <testcase>
        # children, summary as XML comments.
        path = self._write(
            "node-junit.xml",
            '<?xml version="1.0" encoding="utf-8"?>\n'
            "<testsuites>\n"
            '\t<testcase name="ok" time="0.000289" classname="test"/>\n'
            "\t<!-- tests 1 -->\n"
            "\t<!-- suites 0 -->\n"
            "\t<!-- pass 1 -->\n"
            "\t<!-- fail 0 -->\n"
            "</testsuites>\n",
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 1, "passed": 1, "failed": 0, "skipped": 0},
        )

    def test_node_junit_reporter_failure_and_skipped_case(self):
        path = self._write(
            "node-junit-mixed-case.xml",
            '<?xml version="1.0" encoding="utf-8"?>\n'
            "<testsuites>\n"
            '\t<testcase name="ok" time="0.001" classname="test"/>\n'
            '\t<testcase name="bad" time="0.001" classname="test">'
            "<failure message='assert'>boom</failure></testcase>\n"
            '\t<testcase name="later" time="0.001" classname="test">'
            "<skipped message='todo'/></testcase>\n"
            "</testsuites>\n",
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 3, "passed": 1, "failed": 1, "skipped": 1},
        )

    def test_mixed_attribute_and_structural_suites(self):
        # One attribute-style suite (tests=10, failures=1, skipped=1) + one
        # attribute-less suite with 2 testcases (1 failure, 1 skipped) —
        # judged independently per suite, then summed.
        path = self._write(
            "junit-mixed-styles.xml",
            '<?xml version="1.0"?>\n'
            "<testsuites>"
            '<testsuite name="attrs" tests="10" failures="1" skipped="1"/>'
            "<testsuite name=\"structural\">"
            '<testcase name="a" classname="t"><failure>boom</failure></testcase>'
            '<testcase name="b" classname="t"><skipped/></testcase>'
            "</testsuite>"
            "</testsuites>",
        )
        self.assertEqual(
            test_metrics.read_report(path),
            {"total": 12, "passed": 8, "failed": 2, "skipped": 2},
        )

    def test_empty_testsuites_still_returns_none(self):
        # No attributes AND no testcases anywhere → unknown, not zero.
        path = self._write(
            "junit-empty.xml",
            '<?xml version="1.0"?>\n<testsuites><!-- nothing --></testsuites>',
        )
        self.assertIsNone(test_metrics.read_report(path))


class BuildMetricsTest(unittest.TestCase):
    def setUp(self):
        import tempfile

        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def test_counts_plus_coverage(self):
        artifact = self.tmp / "coverage-summary.json"
        artifact.write_text(json.dumps({"total": {"lines": {"pct": 80}}}), encoding="utf-8")
        self.assertEqual(
            test_metrics.build_metrics("Ran 10 tests in 0.1s\n\nOK\n", coverage_artifact=artifact),
            {
                "total": 10,
                "passed": 10,
                "failed": 0,
                "skipped": 0,
                "coverage": {"lines": 80.0},
            },
        )

    def test_counts_only_when_no_artifact(self):
        self.assertEqual(
            test_metrics.build_metrics("Ran 10 tests in 0.1s\n\nOK\n"),
            {"total": 10, "passed": 10, "failed": 0, "skipped": 0},
        )

    def test_declared_but_missing_artifact_keeps_counts(self):
        missing = self.tmp / "absent.json"
        self.assertEqual(
            test_metrics.build_metrics("Ran 10 tests in 0.1s\n\nOK\n", coverage_artifact=missing),
            {"total": 10, "passed": 10, "failed": 0, "skipped": 0},
        )

    def test_nothing_recognized_returns_none(self):
        self.assertIsNone(test_metrics.build_metrics("", ""))
        self.assertIsNone(test_metrics.build_metrics("nothing here"))


class CliTest(unittest.TestCase):
    def _run_cli(self, argv, stdin_text=""):
        import io
        from contextlib import redirect_stdout

        real_stdin = sys.stdin
        out_buffer = io.StringIO()
        try:
            sys.stdin = io.StringIO(stdin_text)
            with redirect_stdout(out_buffer):
                code = test_metrics.main(argv)
        finally:
            sys.stdin = real_stdin
        return code, out_buffer.getvalue()

    def test_cli_parse_stdin(self):
        code, output = self._run_cli(["parse", "--stdin"], "Ran 4 tests in 0.01s\n\nOK\n")
        self.assertEqual(code, 0)
        self.assertEqual(
            json.loads(output),
            {"total": 4, "passed": 4, "failed": 0, "skipped": 0},
        )

    def test_cli_prints_empty_object_for_unknown(self):
        code, output = self._run_cli(["parse", "--file", "/nonexistent-runner-output.txt"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(output), {})


if __name__ == "__main__":
    unittest.main()
