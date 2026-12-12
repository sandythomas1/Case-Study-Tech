"""Invariants of .github/workflows/board-sync.yml that Issue #184 (FR-1, FR-6, FR-7, AC3, AC4) relies on.

The workflow cannot run offline, but its file can be checked. These tests fail if a change adds a
trigger, lets an unmerged PR through, widens the token permissions, unpins an action, or moves the
secret or PR text into the shell script, where it could leak or inject.

Standard library only. Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path
from typing import ClassVar

_ROOT = Path(__file__).resolve().parents[3]
_WORKFLOW = _ROOT / ".github" / "workflows" / "board-sync.yml"


def _top_level_block(lines: list[str], key: str) -> list[str]:
    """The lines under a column-0 YAML key, up to the next column-0 key."""
    start = lines.index(f"{key}:")
    block: list[str] = []
    for line in lines[start + 1 :]:
        if line and not line[0].isspace() and not line.startswith("#"):
            break
        block.append(line)
    return block


def _uncommented(lines: list[str]) -> list[str]:
    return [line.split(" #", 1)[0].rstrip() for line in lines if not line.lstrip().startswith("#")]


class BoardSyncWorkflowTest(unittest.TestCase):
    lines: ClassVar[list[str]]
    code: ClassVar[list[str]]
    text: ClassVar[str]

    @classmethod
    def setUpClass(cls) -> None:
        cls.lines = _WORKFLOW.read_text(encoding="utf-8").splitlines()
        cls.code = _uncommented(cls.lines)
        cls.text = "\n".join(cls.code)

    def test_only_closed_pull_requests_into_dev_trigger_it(self) -> None:
        trigger = "\n".join(_uncommented(_top_level_block(self.lines, "on")))
        self.assertRegex(trigger, r"(?m)^  pull_request:$")
        self.assertRegex(trigger, r"(?m)^    types: \[closed\]$")
        self.assertRegex(trigger, r"(?m)^    branches: \[dev\]$")
        for event in (
            "pull_request_target",
            "push",
            "workflow_dispatch",
            "workflow_run",
            "workflow_call",
            "schedule",
            "issue_comment",
            "repository_dispatch",
        ):
            with self.subTest(event=event):
                self.assertNotRegex(trigger, rf"(?m)^  {event}:")

    def test_the_job_runs_only_for_a_merged_pull_request(self) -> None:
        self.assertRegex(self.text, r"(?m)^    if: github\.event\.pull_request\.merged == true$")

    def test_workflow_token_has_no_default_permissions(self) -> None:
        self.assertIn("permissions: {}", self.code)

    def test_job_permissions_are_exactly_contents_read_and_issues_write(self) -> None:
        start = self.code.index("    permissions:")
        granted: list[str] = []
        for line in self.code[start + 1 :]:
            if not line.startswith("      ") or line.startswith("      - "):
                break
            granted.append(line.strip())
        self.assertEqual(sorted(granted), ["contents: read", "issues: write"])

    def test_every_action_is_pinned_to_a_full_commit_sha(self) -> None:
        uses = re.findall(r"uses:\s*(\S+)", self.text)
        self.assertTrue(uses)
        for action in uses:
            with self.subTest(action=action):
                self.assertRegex(action, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")

    def test_checkout_does_not_persist_credentials(self) -> None:
        self.assertIn("persist-credentials: false", self.text)

    def test_secret_and_pr_text_reach_the_script_only_through_env_and_the_event_file(self) -> None:
        # Step scripts only; `defaults: run:` (the shell) has nothing after the colon.
        run_lines = [line for line in self.code if line.strip().startswith("run: ")]
        self.assertEqual(len(run_lines), 1)
        run = run_lines[0]
        self.assertNotIn("${{", run)
        self.assertIn('--event "$GITHUB_EVENT_PATH"', run)
        self.assertNotIn("--dry-run", run)
        self.assertRegex(self.text, r"(?m)^          PROJECT_TOKEN: \$\{\{ secrets\.PROJECT_BOARD_TOKEN \}\}$")
        self.assertEqual(self.text.count("secrets."), 1)
        for field in ("pull_request.body", "pull_request.title", "head_ref", "head.ref"):
            with self.subTest(field=field):
                self.assertNotIn(field, self.text)


if __name__ == "__main__":
    unittest.main()
