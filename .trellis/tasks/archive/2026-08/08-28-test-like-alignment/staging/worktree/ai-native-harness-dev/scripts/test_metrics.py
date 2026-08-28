#!/usr/bin/env python3
"""test_metrics.py — parse test-runner output into structured metrics.

Runner-agnostic extraction of case counts from command stdout/stderr plus
coverage percentages from standard coverage artifact files. Used by
``baseline.py snapshot`` (library import) and available as a CLI so agents
can parse saved output before ``gate_result.py append --metrics``.

Counts formats detected (first match wins):

- vitest / jest  : ``Tests: 2 failed, 10 passed, 2 skipped, 14 total``
                   or vitest pipe style ``Tests  2 failed | 10 passed (14)``
- pytest         : final summary ``3 failed, 20 passed, 2 skipped in 0.5s``
                   (pytest ``errors`` are counted as failed)
- playwright     : ``7 passed (31.2s)`` / ``2 failed`` / ``1 skipped`` /
                   ``1 flaky`` / ``3 did not run`` (flaky kept out of passed)
- python unittest: ``Ran 30 tests in 0.27s`` + ``OK`` /
                   ``FAILED (failures=2, errors=1, skipped=3)``
- node:test      : spec summary ``ℹ tests 14`` / ``ℹ pass 12`` / ``ℹ fail 2``
                    / ``ℹ skipped 0`` / ``ℹ todo 0`` / ``ℹ cancelled 0`` or
                    TAP ``# tests 14`` / ``# pass 12`` / ``# fail 2`` /
                    ``# skipped 0`` (``todo`` counts as skipped; ``cancelled``
                    counts toward total only — neither pass nor fail)

JUnit XML report artifacts (``read_report``, also tried first by
``parse_counts`` when the input is XML): root ``<testsuites>`` aggregates
via its own attributes (or sums its ``<testsuite>`` children when the
root carries no ``tests`` attribute) and top-level ``<testsuite>``
elements sum per-suite; ``failures`` + ``errors`` → failed, ``skipped`` +
``disabled`` → skipped, ``passed = total - failed - skipped`` (floor 0).
A suite without a ``tests`` attribute falls back to counting its
``<testcase>`` structure (node:test's junit reporter variant); a suite
with neither attributes nor testcases does not count (missing = unknown,
never a fabricated zero).

Coverage artifacts detected by content:

- coverage-summary.json (istanbul/v8): ``totals.lines.pct`` ...
- lcov.info: summed LF/LH, BRF/BRH, FNF/FHF across records
- coverage.xml (cobertura): ``line-rate`` / ``branch-rate`` attributes

Output shape (all keys optional, never fabricated):

    {"total": 30, "passed": 28, "failed": 1, "skipped": 1,
     "coverage": {"lines": 85.2, "branches": 71.4}}

Unrecognized input yields ``{}`` — missing means unknown; this module never
invents zeros. Pure stdlib; Python 3.9+.

CLI::

    python3 test_metrics.py parse [--stdin | --file PATH] [--coverage PATH]

Prints one JSON line; exits 0 even when nothing is recognized (argparse
errors exit 2).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

_COUNT_UNIT_RE = re.compile(r"(\d+)\s+(passed|failed|skipped|todo|total)", re.IGNORECASE)
_TESTS_LINE_RE = re.compile(r"^\s*Tests\b[ :]", re.IGNORECASE)
_VITEST_TOTAL_PAREN_RE = re.compile(r"\((\d+)\)\s*$")
_PYTEST_SUMMARY_RE = re.compile(
    r"(\d+)\s+(passed|failed|error|errors|skipped|xfailed|xpassed)", re.IGNORECASE
)
# A pytest summary ends with a wall-clock "in 0.52s"; other tools' prose like
# mypy's "Found 3 errors in 1 file" must not read as a summary.
_PYTEST_TIME_SUFFIX_RE = re.compile(r"in\s+[\d.,]+\s*s\b", re.IGNORECASE)
_PLAYWRIGHT_LINE_RE = re.compile(
    r"^\s*(\d+)\s+(passed|failed|skipped|flaky|interrupted|timed out|did not run)\b\s*(?:\([\d.hms]+\))?\s*$",
    re.IGNORECASE,
)
_UNITTEST_RAN_RE = re.compile(r"Ran\s+(\d+)\s+tests?\b", re.IGNORECASE)
_UNITTEST_STATUS_RE = re.compile(
    r"(?:FAILED|OK)\s*(?:\(([^)]*)\))?", re.IGNORECASE
)
_UNITTEST_COMPONENT_RE = re.compile(r"(\w+)\s*=\s*(\d+)")
# node:test spec reporter summary lines are ``ℹ tests 14`` style; the TAP
# reporter prints the same facts as ``# tests 14``. Both prefixes are
# accepted so either reporter output parses.
_NODE_TEST_LINE_RE = re.compile(
    r"^\s*[ℹ#]\s+(tests|pass|fail|skipped|todo|cancelled)\s+(\d+)\s*$"
)


def _as_count(value) -> int | None:
    """Return value as non-negative int, or None when unusable."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value >= 0:
        return value
    return None


def _counts_from_pairs(pairs: dict) -> dict | None:
    """Build counts from a {unit: number} mapping; None when no passed info."""
    passed = _as_count(pairs.get("passed"))
    if passed is None:
        return None
    failed = _as_count(pairs.get("failed")) or 0
    skipped = (_as_count(pairs.get("skipped")) or 0) + (_as_count(pairs.get("todo")) or 0)
    total = _as_count(pairs.get("total"))
    if total is None:
        total = passed + failed + skipped
    return {"total": total, "passed": passed, "failed": failed, "skipped": skipped}


def _parse_vitest_jest(output: str) -> dict | None:
    """Match ``Tests: ...`` (jest) and ``Tests  a | b (n)`` (vitest) lines."""
    for line in output.splitlines():
        if not _TESTS_LINE_RE.match(line):
            continue
        pairs = {unit.lower(): int(num) for num, unit in _COUNT_UNIT_RE.findall(line)}
        paren_total = _VITEST_TOTAL_PAREN_RE.search(line)
        if paren_total:
            pairs["total"] = int(paren_total.group(1))
        counts = _counts_from_pairs(pairs)
        if counts is not None:
            return counts
    return None


def _parse_pytest(output: str) -> dict | None:
    """Match the final pytest summary line; errors count as failed.

    A candidate line must look like a pytest summary: it contains
    ``passed``, is wrapped in ``===`` banner, or ends with the wall-clock
    ``in <N>s`` suffix — this keeps other tools' prose (mypy's ``Found 3
    errors in 1 file``) from reading as a summary.
    """
    counts = None
    for line in output.splitlines():
        looks_like_summary = (
            "passed" in line
            or "===" in line
            or bool(_PYTEST_TIME_SUFFIX_RE.search(line))
        )
        if not looks_like_summary:
            continue
        pairs = {}
        for num, unit in _PYTEST_SUMMARY_RE.findall(line):
            unit = unit.lower()
            if unit == "error":
                unit = "errors"
            pairs[unit] = pairs.get(unit, 0) + int(num)
        if "passed" not in pairs and "failed" not in pairs and "errors" not in pairs:
            continue
        passed = _as_count(pairs.get("passed")) or 0
        failed = (_as_count(pairs.get("failed")) or 0) + (_as_count(pairs.get("errors")) or 0)
        skipped = (_as_count(pairs.get("skipped")) or 0) + (_as_count(pairs.get("xfailed")) or 0)
        xpassed = _as_count(pairs.get("xpassed")) or 0
        counts = {
            "total": passed + failed + skipped + xpassed,
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
        }
    return counts


def _parse_playwright(output: str) -> dict | None:
    """Match playwright's trailing summary block of standalone count lines."""
    found = {}
    matched = False
    for line in output.splitlines():
        m = _PLAYWRIGHT_LINE_RE.match(line)
        if m is None:
            continue
        matched = True
        num, unit = int(m.group(1)), m.group(2).lower()
        key = {"did not run": "did_not_run", "timed out": "timed_out"}.get(unit, unit)
        found[key] = found.get(key, 0) + num
    if not matched or ("passed" not in found and "failed" not in found):
        return None
    passed = found.get("passed", 0)
    failed = found.get("failed", 0)
    skipped = found.get("skipped", 0)
    # flaky eventually passed but is kept out of `passed` (conservative);
    # interrupted / timed out / did-not-run runs are neither pass nor fail —
    # they still count toward total so a broken run never reads as all-green.
    total = (
        passed
        + failed
        + skipped
        + found.get("flaky", 0)
        + found.get("interrupted", 0)
        + found.get("timed_out", 0)
        + found.get("did_not_run", 0)
    )
    return {"total": total, "passed": passed, "failed": failed, "skipped": skipped}


def _parse_unittest(output: str) -> dict | None:
    """Match ``Ran N tests`` + OK / ``FAILED (failures=F, errors=E)``.

    Truncated output (``Ran N tests`` without a final status line) yields
    None — an unknown outcome must not read as all-green.
    """
    ran = _UNITTEST_RAN_RE.search(output)
    if ran is None:
        return None
    status = _UNITTEST_STATUS_RE.search(output)
    if status is None:
        return None
    total = int(ran.group(1))
    failed = 0
    skipped = 0
    if status.group(1):
        for name, num in _UNITTEST_COMPONENT_RE.findall(status.group(1)):
            key = name.lower()
            if key in ("failures", "errors"):
                failed += int(num)
            elif key == "skipped":
                skipped += int(num)
    return {
        "total": total,
        "passed": max(0, total - failed - skipped),
        "failed": failed,
        "skipped": skipped,
    }


def _parse_node_test(output: str) -> dict | None:
    """Match node:test spec (``ℹ tests N``) and TAP (``# tests N``) summaries.

    ``tests`` / ``pass`` / ``fail`` lines are all required — truncated
    output yields None so an unknown outcome never reads as all-green
    (same rule as the unittest detector). ``todo`` counts as skipped;
    ``cancelled`` counts toward total only (neither pass nor fail).
    """
    found: dict[str, int] = {}
    for line in output.splitlines():
        m = _NODE_TEST_LINE_RE.match(line)
        if m is not None:
            found[m.group(1)] = int(m.group(2))
    if not ("tests" in found and "pass" in found and "fail" in found):
        return None
    total = found["tests"]
    failed = found["fail"]
    skipped = found.get("skipped", 0) + found.get("todo", 0)
    cancelled = found.get("cancelled", 0)
    return {
        "total": total,
        "passed": max(0, total - failed - skipped - cancelled),
        "failed": failed,
        "skipped": skipped,
    }


_DETECTORS = (
    _parse_vitest_jest,
    _parse_playwright,
    _parse_pytest,
    _parse_unittest,
    _parse_node_test,
)


def _structural_suite_counts(elem) -> tuple[int, int, int] | None:
    """Count a suite's ``<testcase>`` elements directly; None when it has none.

    Fallback for suites without a ``tests`` attribute (e.g. node:test's
    ``--test-reporter=junit`` prints a bare ``<testsuites>`` with flat
    ``<testcase>`` children and summary comments instead of attributes):
    ``total`` = testcase count (nested included); a testcase with a
    ``<failure>`` or ``<error>`` child is failed, one with a ``<skipped>``
    child is skipped.
    """
    cases = list(elem.iter("testcase"))
    if not cases:
        return None
    failed = sum(
        1
        for case in cases
        if any(child.tag in ("failure", "error") for child in case)
    )
    skipped = sum(1 for case in cases if any(child.tag == "skipped" for child in case))
    return len(cases), failed, skipped


def _counts_from_junit_root(root) -> dict | None:
    """Sum counts from a parsed JUnit XML root; None when nothing counts.

    ``<testsuites>`` with its own ``tests`` attribute is the aggregated
    form (root attributes win); without one, its ``<testsuite>`` children
    are summed — or, when there are none, the root's own ``<testcase>``
    elements are counted structurally (node junit reporter variant). A
    root ``<testsuite>`` counts directly. Per suite, judged independently:
    with a ``tests`` attribute, ``failures`` + ``errors`` → failed and
    ``skipped`` + ``disabled`` → skipped; without one, its ``<testcase>``
    structure is counted. A suite with neither attributes nor testcases
    does not count (missing = unknown).
    """
    if root.tag == "testsuites":
        if root.get("tests") is not None:
            suites = [root]
        else:
            suites = [child for child in root if child.tag == "testsuite"]
            if not suites:
                suites = [root]
    elif root.tag == "testsuite":
        suites = [root]
    else:
        return None
    total = failed = skipped = 0
    counted = False
    for suite in suites:
        tests_attr = suite.get("tests")
        if tests_attr is not None:
            try:
                suite_total = int(tests_attr)
                suite_failed = int(suite.get("failures") or 0) + int(
                    suite.get("errors") or 0
                )
                suite_skipped = int(suite.get("skipped") or 0) + int(
                    suite.get("disabled") or 0
                )
            except ValueError:
                continue
        else:
            structural = _structural_suite_counts(suite)
            if structural is None:
                continue
            suite_total, suite_failed, suite_skipped = structural
        total += suite_total
        failed += suite_failed
        skipped += suite_skipped
        counted = True
    if not counted:
        return None
    return {
        "total": total,
        "passed": max(0, total - failed - skipped),
        "failed": failed,
        "skipped": skipped,
    }


def read_report(artifact_path) -> dict | None:
    """Read a JUnit XML report artifact; None when unreadable or unrecognized.

    Only JUnit XML counts: the file head must start with ``<?xml`` (or a
    leading ``<testsuites>`` / ``<testsuite>`` tag) and the root must be a
    ``testsuites``/``testsuite`` element. Any other XML or non-XML input
    yields None — missing means unknown, never a fabricated zero.
    """
    try:
        path = Path(artifact_path)
        if not path.is_file():
            return None
        head = path.read_text(encoding="utf-8", errors="replace")[:512].lstrip()
        if not (
            head.startswith("<?xml")
            or head.startswith("<testsuites")
            or head.startswith("<testsuite")
        ):
            return None
        return _counts_from_junit_root(ET.parse(str(path)).getroot())
    except (OSError, ET.ParseError, ValueError):
        return None


def parse_counts(stdout: str, stderr: str = "") -> dict | None:
    """Parse case counts from runner output; None when nothing recognized."""
    combined = "\n".join(part for part in (stdout or "", stderr or "") if part)
    if not combined.strip():
        return None
    # XML input (e.g. gate_result.py append --parse-output <junit.xml>) tries
    # the JUnit reader first; non-JUnit XML falls through to the text
    # detectors, which will return None for it anyway.
    if combined.lstrip().startswith("<?xml") and (
        "<testsuites" in combined or "<testsuite" in combined
    ):
        try:
            counts = _counts_from_junit_root(ET.fromstring(combined))
        except ET.ParseError:
            counts = None
        if counts is not None:
            return counts
    for detector in _DETECTORS:
        counts = detector(combined)
        if counts is not None:
            return counts
    return None


def _read_coverage_summary(path: Path) -> dict | None:
    data = json.loads(path.read_text(encoding="utf-8"))
    totals = None
    if isinstance(data, dict):
        # istanbul/v8 json-summary uses "total"; be lenient with "totals".
        totals = data.get("total") if isinstance(data.get("total"), dict) else data.get("totals")
    if not isinstance(totals, dict):
        return None
    coverage = {}
    for key in ("lines", "branches", "functions", "statements"):
        entry = totals.get(key)
        if isinstance(entry, dict) and isinstance(entry.get("pct"), (int, float)):
            coverage[key] = round(float(entry["pct"]), 2)
    return coverage or None


def _read_lcov(path: Path) -> dict | None:
    lf = lh = brf = brh = fnf = fh = 0
    seen = False
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        parts = line.split(":")
        if len(parts) != 2:
            continue
        key, value = parts[0], parts[1].strip()
        if key == "LF":
            lf += int(value)
            seen = True
        elif key == "LH":
            lh += int(value)
        elif key == "BRF":
            brf += int(value)
        elif key == "BRH":
            brh += int(value)
        elif key == "FNF":
            fnf += int(value)
        elif key == "FFH":
            fh += int(value)
    if not seen or lf == 0:
        return None
    coverage = {"lines": round(lh / lf * 100, 2)}
    if brf > 0:
        coverage["branches"] = round(brh / brf * 100, 2)
    if fnf > 0:
        coverage["functions"] = round(fh / fnf * 100, 2)
    return coverage


def _read_cobertura(path: Path) -> dict | None:
    root = ET.parse(str(path)).getroot()
    line_rate = root.get("line-rate")
    if line_rate is None:
        return None
    coverage = {"lines": round(float(line_rate) * 100, 2)}
    branch_rate = root.get("branch-rate")
    if branch_rate is not None:
        coverage["branches"] = round(float(branch_rate) * 100, 2)
    return coverage


def read_coverage(artifact_path) -> dict | None:
    """Read a coverage artifact; None when unreadable or unrecognized."""
    try:
        path = Path(artifact_path)
        if not path.is_file():
            return None
        text_head = path.read_text(encoding="utf-8", errors="replace")[:512]
        if text_head.lstrip().startswith("{"):
            return _read_coverage_summary(path)
        if text_head.startswith("<?xml") or text_head.lstrip().startswith("<coverage"):
            return _read_cobertura(path)
        if "end_of_record" in text_head or text_head.startswith("TN:"):
            return _read_lcov(path)
        return None
    except (OSError, ValueError, json.JSONDecodeError, ET.ParseError):
        return None


def build_metrics(stdout: str, stderr: str = "", coverage_artifact=None) -> dict | None:
    """Combine parsed counts and optional coverage; None when both absent."""
    metrics = parse_counts(stdout, stderr)
    if coverage_artifact:
        coverage = read_coverage(coverage_artifact)
        if coverage:
            metrics = dict(metrics or {})
            metrics["coverage"] = coverage
    return metrics or None


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Parse test output into metrics JSON.")
    sub = parser.add_subparsers(dest="command", required=True)
    parse_cmd = sub.add_parser("parse", help="Parse counts (and coverage) to one JSON line")
    source = parse_cmd.add_mutually_exclusive_group()
    source.add_argument("--stdin", action="store_true", help="Read runner output from stdin")
    source.add_argument("--file", help="Read runner output from a file")
    parse_cmd.add_argument("--coverage", help="Coverage artifact path (optional)")
    args = parser.parse_args(argv)

    if args.stdin:
        output = sys.stdin.read()
    elif args.file:
        try:
            output = Path(args.file).read_text(encoding="utf-8", errors="replace")
        except OSError:
            output = ""
    else:
        output = ""

    metrics = build_metrics(output, coverage_artifact=args.coverage) or {}
    print(json.dumps(metrics, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
