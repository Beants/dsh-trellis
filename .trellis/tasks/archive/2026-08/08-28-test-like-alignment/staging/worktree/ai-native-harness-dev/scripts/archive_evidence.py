#!/usr/bin/env python3
"""after_archive hook — record the work commit + phase-transition event.

Wired via .trellis/config.yaml:

    hooks:
      after_archive:
        - "python3 .trellis/workflows/ai-native-harness-dev/scripts/archive_evidence.py"

task.py invokes after_archive hooks AFTER the task dir has moved to
.trellis/tasks/archive/<yyyy-mm>/ and AFTER its auto-commit (when enabled),
with cwd=repo_root and TASK_JSON_PATH pointing at the ARCHIVED task.json.
This hook closes two evidence gaps at that moment:

1. task.json.commit — the work commit sha. No core producer writes it
   (2026-08-26 audit: every sample had commit:null), while the dashboard's
   3.4 anchor and finish note consume it. Derived from git history: when
   HEAD is the archive auto-commit ("chore(task): archive ..." by subject
   prefix), the work commit is HEAD~1; otherwise (—no-commit archive, or
   the user's own commit on top) HEAD itself is the best candidate.

2. lifecycle-events.jsonl — the phase-transition(in_progress→completed)
   event the lifecycle protocol defines for archive but no core writer
   emits; without it report.json's phases timeline ends at activation.
   Written in the canonical TOP-LEVEL field shape
   (lifecycle-events-protocol.md).

When HEAD is the archive commit, both file writes are amended INTO that
commit (net tree stays clean — evidence rides the archive commit). When
not (--no-commit path), files are written with a WARN: evidence outranks
tree cleanliness, resolve manually.

Best-effort throughout: any failure prints a WARN to stderr and exits 0 —
a hook must never break the archive flow itself.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ARCHIVE_COMMIT_RE = re.compile(r"^chore\(task\): archive\b", re.IGNORECASE)


def _git(args: list[str], cwd: Path) -> tuple[int, str]:
    """Run git; return (rc, stdout). Never raises."""
    try:
        r = subprocess.run(
            ["git", *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        return r.returncode, r.stdout.strip()
    except Exception:
        return 1, ""


def main() -> int:
    task_json_raw = os.environ.get("TASK_JSON_PATH", "")
    repo_root = Path(os.environ.get("TRELLIS_HOOK_CWD") or Path.cwd()).resolve()
    if not task_json_raw:
        print("[archive_evidence] TASK_JSON_PATH not set; nothing to do", file=sys.stderr)
        return 0
    task_json_path = Path(task_json_raw).resolve()
    task_dir = task_json_path.parent

    # --- 1. work-commit derivation --------------------------------------
    head_sha = _git(["rev-parse", "HEAD"], repo_root)[1]
    work_sha = ""
    amend_into_archive = False
    if head_sha:
        head_subject = _git(["log", "-1", "--pretty=%s"], repo_root)[1]
        if head_subject and ARCHIVE_COMMIT_RE.match(head_subject):
            amend_into_archive = True
            work_sha = _git(["rev-parse", "HEAD~1"], repo_root)[1]
        else:
            # --no-commit archive (or a commit already landed on top): HEAD
            # is the best candidate for the work commit
            work_sha = head_sha

    # --- 2. task.json.commit ---------------------------------------------
    data: dict = {}
    try:
        data = json.loads(task_json_path.read_text(encoding="utf-8"))
    except Exception:
        print(f"[archive_evidence] WARN: unreadable {task_json_path}; skip commit field", file=sys.stderr)
        data = {}
    task_name = str(data.get("id") or data.get("name") or task_dir.name)
    touched: list[Path] = []
    if isinstance(data, dict) and data and work_sha and not data.get("commit"):
        data["commit"] = work_sha
        try:
            task_json_path.write_text(
                json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            touched.append(task_json_path)
        except Exception as e:
            print(f"[archive_evidence] WARN: failed writing task.json.commit: {e}", file=sys.stderr)

    # --- 3. lifecycle phase-transition event ------------------------------
    short = work_sha[:7] if work_sha else ""
    event = {
        "schema": 1,
        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "task": task_name,
        "kind": "phase-transition",
        "fromStatus": "in_progress",
        "toStatus": "completed",
        "summary": "task archived; status completed"
        + (f"; commit {short}" if short else ""),
    }
    lifecycle_path = task_dir / "lifecycle-events.jsonl"
    try:
        with lifecycle_path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")
        touched.append(lifecycle_path)
    except Exception as e:
        print(f"[archive_evidence] WARN: failed appending lifecycle event: {e}", file=sys.stderr)

    # --- 4. fold into the archive commit when possible --------------------
    if touched and amend_into_archive:
        rels = " ".join(f'"{p.relative_to(repo_root)}"' if p.is_relative_to(repo_root) else f'"{p}"' for p in touched)
        rc_add, _ = _git(["add", "--"] + [str(p) for p in touched], repo_root)
        rc_amend, _ = _git(["commit", "--amend", "--no-edit", "--quiet"], repo_root)
        if rc_add != 0 or rc_amend != 0:
            print(
                "[archive_evidence] WARN: could not amend evidence into the archive "
                "commit; tree is dirty — resolve manually (git status)",
                file=sys.stderr,
            )
    elif touched:
        print(
            "[archive_evidence] note: archive auto-commit not on HEAD (--no-commit "
            "path or a later commit); evidence written, tree is dirty by design",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
