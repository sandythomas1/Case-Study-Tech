"""Tests for scripts/ci/board_sync.py (Issue #184).

The pure parts (Refs parsing, the forward-only rule, the comment) are tested directly. The run is
tested through a fake GitHub, and the HTTP client against a local stub of GitHub's API, so no test
touches the network. Standard library only.
Run from the repository root: python -m unittest discover -s scripts/ci/tests -v
"""

from __future__ import annotations

import importlib.util
import io
import json
import os
import sys
import tempfile
import threading
import unittest
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any, ClassVar
from unittest import mock

_SCRIPT = Path(__file__).resolve().parents[1] / "board_sync.py"
_SPEC = importlib.util.spec_from_file_location("board_sync", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
board_sync = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = board_sync
_SPEC.loader.exec_module(board_sync)

PROJECT_ID = "PVT_project"
FIELD = board_sync.StatusField(
    project_id=PROJECT_ID,
    field_id="FIELD_status",
    options={name: f"OPT_{index}" for index, name in enumerate(board_sync.STATUS_ORDER)},
)
PR = board_sync.MergedPullRequest(
    number=200,
    body="Refs #38",
    merge_sha="abcdef1234567890",
    merged_at="2026-12-10T08:15:00Z",
    url="https://github.com/o/r/pull/200",
)
SECRET = "ghp_" + "x" * 36
UNDERSCOPED = "ghp_" + "u" * 36


class FakeGitHub:
    """Board state in memory. `items` maps Issue number to its Status (None = no Status)."""

    def __init__(self, items: dict[int, str | None], fail_on: set[int] | None = None) -> None:
        self.items = dict(items)
        self.fail_on = fail_on or set()
        self.comments: dict[int, list[str]] = {}
        self.moves: list[tuple[int, str]] = []

    def status_field(self) -> Any:
        return FIELD

    def project_item(self, issue: int, project_id: str) -> Any:
        assert project_id == PROJECT_ID
        if issue in self.fail_on:
            raise board_sync.BoardSyncError("GitHub refused the request: Resource not accessible")
        if issue not in self.items:
            return None
        return board_sync.ProjectItem(item_id=f"ITEM_{issue}", status=self.items[issue])

    def set_status(self, field: Any, item: Any, option_id: str) -> None:
        issue = int(item.item_id.removeprefix("ITEM_"))
        name = next(n for n, o in field.options.items() if o == option_id)
        self.items[issue] = name
        self.moves.append((issue, name))

    def comment(self, issue: int, body: str) -> None:
        self.comments.setdefault(issue, []).append(body)


def write_event(directory: str, merged: bool = True, body: str | None = "Refs #38") -> Path:
    path = Path(directory) / "event.json"
    event = {
        "action": "closed",
        "pull_request": {
            "number": PR.number,
            "merged": merged,
            "body": body,
            "merge_commit_sha": PR.merge_sha if merged else None,
            "merged_at": PR.merged_at if merged else None,
            "html_url": PR.url,
        },
    }
    path.write_text(json.dumps(event), encoding="utf-8")
    return path


def run_main(args: list[str], github: Any = None, env: dict[str, str] | None = None) -> tuple[int, str]:
    out = io.StringIO()
    environ = {k: v for k, v in os.environ.items() if k not in ("PROJECT_TOKEN", "GITHUB_TOKEN", "GITHUB_STEP_SUMMARY")}
    environ.update(env or {})
    with mock.patch.dict(os.environ, environ, clear=True), redirect_stdout(out):
        code = board_sync.main(args, github=github)
    return code, out.getvalue()


class ParseRefsTest(unittest.TestCase):
    def test_single_ref(self) -> None:
        self.assertEqual(board_sync.parse_refs("Refs #184"), [184])

    def test_two_lines(self) -> None:
        self.assertEqual(board_sync.parse_refs("Fix things.\n\nRefs #27\nRefs #63\n"), [27, 63])

    def test_comma_list_colon_and_case(self) -> None:
        self.assertEqual(board_sync.parse_refs("refs: #5, #6,#7"), [5, 6, 7])

    def test_same_line_twice_and_duplicates(self) -> None:
        self.assertEqual(board_sync.parse_refs("Refs #27, Refs #63\nRefs #27"), [27, 63])

    def test_inside_a_sentence(self) -> None:
        self.assertEqual(board_sync.parse_refs("Deliverable 1 of the screen (Refs #38)."), [38])

    def test_part_of_and_bare_numbers_do_not_count(self) -> None:
        self.assertEqual(board_sync.parse_refs("part of #33, see #12 and PR #181"), [])

    def test_closing_keywords_do_not_count(self) -> None:
        self.assertEqual(board_sync.parse_refs("Closes #20\nFixes #21"), [])

    def test_no_body(self) -> None:
        self.assertEqual(board_sync.parse_refs(""), [])

    def test_code_and_comments_are_ignored(self) -> None:
        body = (
            "<!-- Refs #1 -->\n"
            "```\nRefs #2\n```\n"
            "~~~md\nRefs #3\n~~~\n"
            "Write `Refs #4` in the body.\n"
            "Refs #5\n"
        )
        self.assertEqual(board_sync.parse_refs(body), [5])

    def test_word_boundary_and_zero(self) -> None:
        self.assertEqual(board_sync.parse_refs("Prefs #9\nRefs #0\nxRefs #8"), [])

    def test_unclosed_fence_and_comment_hide_the_rest(self) -> None:
        self.assertEqual(board_sync.parse_refs("Refs #1\n```\nRefs #2"), [1])
        self.assertEqual(board_sync.parse_refs("Refs #1 <!-- Refs #2"), [1])

    def test_fence_closes_only_on_a_bare_fence_line(self) -> None:
        self.assertEqual(board_sync.parse_refs("```py\nRefs #2\n```not-a-close\nRefs #3\n```\nRefs #4"), [4])

    def test_hostile_numbers_and_bodies_stay_fast_and_safe(self) -> None:
        self.assertEqual(board_sync.parse_refs("Refs #" + "9" * 5000), [])
        self.assertEqual(board_sync.parse_refs("Refs #1234567"), [])
        board_sync.parse_refs("```a\n" * 13000 + "<!--" * 16000)

    def test_cross_repo_reference_is_ignored(self) -> None:
        self.assertEqual(board_sync.parse_refs("Refs other/repo#9"), [])


class DecideTest(unittest.TestCase):
    def test_before_done_in_dev_moves(self) -> None:
        for status in ("Backlog", "Ready", "In Progress", "Agent Review", None):
            with self.subTest(status=status):
                self.assertIs(board_sync.decide(status), board_sync.Decision.MOVE)

    def test_done_in_dev_and_later_stay(self) -> None:
        for status in ("Done in Dev", "Staging Candidate", "Released"):
            with self.subTest(status=status):
                self.assertIs(board_sync.decide(status), board_sync.Decision.ALREADY_DONE)

    def test_unknown_status_is_left_alone(self) -> None:
        self.assertIs(board_sync.decide("Parked"), board_sync.Decision.UNKNOWN_STATUS)


class CommentTest(unittest.TestCase):
    def test_follows_project_board_section_3(self) -> None:
        body = board_sync.progress_comment(PR, "Agent Review")
        self.assertTrue(body.startswith("**Progress update — 2026-12-10**"))
        for label in ("Changed", "Files", "Tests", "Status", "Next"):
            self.assertIn(f"- **{label}:**", body)
        self.assertIn("PR #200 merged into `dev` as abcdef1", body)
        self.assertIn("Agent Review → Done in Dev", body)

    def test_no_previous_status(self) -> None:
        self.assertIn("no status → Done in Dev", board_sync.progress_comment(PR, None))


class RunTest(unittest.TestCase):
    def test_moves_and_comments(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        outcomes = board_sync.run(github, PR, [38], dry_run=False)
        self.assertEqual(github.items[38], "Done in Dev")
        self.assertEqual(len(github.comments[38]), 1)
        self.assertIn("PR #200", github.comments[38][0])
        self.assertFalse(outcomes[0].failed)

    def test_two_issues_both_move(self) -> None:
        github = FakeGitHub({27: "Agent Review", 63: "In Progress"})
        board_sync.run(github, PR, [27, 63], dry_run=False)
        self.assertEqual(github.moves, [(27, "Done in Dev"), (63, "Done in Dev")])
        self.assertEqual(sorted(github.comments), [27, 63])

    def test_never_backwards_never_past_done(self) -> None:
        github = FakeGitHub({1: "Done in Dev", 2: "Staging Candidate", 3: "Released"})
        outcomes = board_sync.run(github, PR, [1, 2, 3], dry_run=False)
        self.assertEqual(github.moves, [])
        self.assertEqual(github.comments, {})
        self.assertTrue(all(not o.failed for o in outcomes))

    def test_not_on_project_fails_but_others_still_move(self) -> None:
        github = FakeGitHub({27: "Agent Review"})
        outcomes = board_sync.run(github, PR, [999, 27], dry_run=False)
        self.assertTrue(outcomes[0].failed)
        self.assertIn("not on the Project", outcomes[0].message)
        self.assertEqual(github.items[27], "Done in Dev")

    def test_unreadable_issue_fails_but_others_still_move(self) -> None:
        github = FakeGitHub({27: "Agent Review", 5: "Ready"}, fail_on={5})
        outcomes = board_sync.run(github, PR, [5, 27], dry_run=False)
        self.assertTrue(outcomes[0].failed)
        self.assertEqual(github.items[27], "Done in Dev")

    def test_unknown_status_fails_and_is_left_alone(self) -> None:
        github = FakeGitHub({7: "Parked"})
        outcomes = board_sync.run(github, PR, [7], dry_run=False)
        self.assertTrue(outcomes[0].failed)
        self.assertEqual(github.items[7], "Parked")

    def test_comment_failure_after_move_says_to_post_it_by_hand(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        failure = board_sync.BoardSyncError("HTTP 403 while posting the progress comment")
        with mock.patch.object(github, "comment", side_effect=failure):
            outcomes = board_sync.run(github, PR, [38], dry_run=False)
        self.assertTrue(outcomes[0].failed)
        self.assertEqual(github.items[38], "Done in Dev")
        self.assertIn("Post the docs/PROJECT_BOARD.md section 3 comment by hand", outcomes[0].message)

    def test_dry_run_changes_nothing(self) -> None:
        github = FakeGitHub({38: "In Progress"})
        outcomes = board_sync.run(github, PR, [38], dry_run=True)
        self.assertEqual(github.moves, [])
        self.assertIn("would move In Progress -> Done in Dev", outcomes[0].message)

    def test_project_without_done_in_dev_option_stops_everything(self) -> None:
        github = FakeGitHub({38: "In Progress"})
        broken = board_sync.StatusField(PROJECT_ID, "F", {"Backlog": "a"})
        with (
            mock.patch.object(github, "status_field", return_value=broken),
            self.assertRaises(board_sync.BoardSyncError),
        ):
            board_sync.run(github, PR, [38], dry_run=False)
        self.assertEqual(github.moves, [])


class MainTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_closed_without_merging_changes_nothing(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        code, out = run_main(["--event", str(write_event(self.tmp.name, merged=False))], github)
        self.assertEqual(code, 0)
        self.assertIn("closed without merging", out)
        self.assertEqual(github.moves, [])

    def test_no_refs_changes_nothing(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        for body in ("Just a docs fix.", None):
            with self.subTest(body=body):
                code, out = run_main(["--event", str(write_event(self.tmp.name, body=body))], github)
                self.assertEqual(code, 0)
                self.assertIn("nothing to do", out)
        self.assertEqual(github.moves, [])

    def test_missing_token_fails_readably(self) -> None:
        code, out = run_main(["--event", str(write_event(self.tmp.name)), "--repo", "o/r"])
        self.assertEqual(code, 1)
        self.assertIn("PROJECT_BOARD_TOKEN is not set", out)
        self.assertIn("Nothing changed", out)

    def test_failure_exits_non_zero_and_lists_issues(self) -> None:
        github = FakeGitHub({27: "Agent Review"})
        event = write_event(self.tmp.name, body="Refs #27\nRefs #999")
        code, out = run_main(["--event", str(event)], github)
        self.assertEqual(code, 1)
        self.assertIn("#27: Agent Review -> Done in Dev, comment posted [ok]", out)
        self.assertIn("#999: is not on the Project", out)
        self.assertIn("1 of 2 Issues failed: #999", out)

    def test_too_many_refs_changes_nothing(self) -> None:
        github = FakeGitHub({n: "Agent Review" for n in range(1, 30)})
        body = "\n".join(f"Refs #{n}" for n in range(1, 30))
        code, out = run_main(["--event", str(write_event(self.tmp.name, body=body))], github)
        self.assertEqual(code, 1)
        self.assertEqual(github.moves, [])

    def test_not_a_pull_request_event(self) -> None:
        path = Path(self.tmp.name) / "push.json"
        path.write_text(json.dumps({"ref": "refs/heads/dev"}), encoding="utf-8")
        code, out = run_main(["--event", str(path)], FakeGitHub({}))
        self.assertEqual(code, 2)
        self.assertIn("not a pull_request event", out)

    def test_bare_pull_request_object_is_accepted(self) -> None:
        path = Path(self.tmp.name) / "pr.json"
        event = json.loads(write_event(self.tmp.name).read_text(encoding="utf-8"))
        path.write_text(json.dumps(event["pull_request"]), encoding="utf-8")
        github = FakeGitHub({38: "In Progress"})
        code, out = run_main(["--event", str(path), "--dry-run"], github)
        self.assertEqual(code, 0)
        self.assertIn("would move In Progress -> Done in Dev (dry run)", out)
        self.assertEqual(github.moves, [])

    def test_step_summary_is_written(self) -> None:
        summary = Path(self.tmp.name) / "summary.md"
        github = FakeGitHub({38: "Agent Review"})
        code, _ = run_main(
            ["--event", str(write_event(self.tmp.name))], github, {"GITHUB_STEP_SUMMARY": str(summary)}
        )
        self.assertEqual(code, 0)
        self.assertIn("#38: Agent Review -> Done in Dev", summary.read_text(encoding="utf-8"))

    def test_log_lines_are_ascii(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        _, out = run_main(["--event", str(write_event(self.tmp.name))], github)
        out.encode("ascii")

    def test_unexpected_error_is_reported_redacted_not_raised(self) -> None:
        github = FakeGitHub({38: "Agent Review"})
        with mock.patch.object(github, "status_field", side_effect=KeyError(SECRET)):
            code, out = run_main(
                ["--event", str(write_event(self.tmp.name))], github, {"PROJECT_TOKEN": SECRET}
            )
        self.assertEqual(code, 1)
        self.assertIn("unexpected KeyError", out)
        self.assertNotIn(SECRET, out)

    def test_redact(self) -> None:
        self.assertEqual(board_sync.redact(f"token {SECRET} leaked", [SECRET, None]), "token *** leaked")


class _StubGitHub(BaseHTTPRequestHandler):
    """A local stand-in for api.github.com. Class attributes hold the scenario."""

    project_token: ClassVar[str] = SECRET
    statuses: ClassVar[dict[int, str]] = {}
    off_project: ClassVar[set[int]] = set()
    requests: ClassVar[list[tuple[str, str, dict[str, Any]]]] = []
    redirect: ClassVar[bool] = False

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        auth = self.headers.get("Authorization", "")
        type(self).requests.append((self.path, auth, body))
        if self.redirect:
            self.send_response(302)
            self.send_header("Location", "http://127.0.0.1:9/elsewhere")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path == "/graphql":
            self._graphql(auth, body)
        elif self.path.endswith("/comments"):
            self._send(201, {"id": 1})
        else:
            self._send(404, {"message": "Not Found"})

    def _graphql(self, auth: str, body: dict[str, Any]) -> None:
        if auth == f"Bearer {UNDERSCOPED}":
            # GitHub answers 200 with an errors list when a classic token lacks the project scope.
            self._send(200, {"errors": [{"type": "INSUFFICIENT_SCOPES", "message": (
                "Your token has not been granted the required scopes to execute this query. "
                "The 'id' field requires one of the following scopes: ['read:project']")}]})
            return
        if auth != f"Bearer {self.project_token}":
            self._send(401, {"message": "Bad credentials"})
            return
        query = body["query"]
        variables = body["variables"]
        if "projectV2(number" in query:
            options = [{"id": f"OPT_{n}", "name": n} for n in board_sync.STATUS_ORDER]
            self._send(200, {"data": {"user": {"projectV2": {
                "id": PROJECT_ID, "field": {"id": "FIELD_status", "options": options}}}}})
        elif "projectItems" in query:
            number = variables["number"]
            nodes = []
            if number not in self.off_project:
                nodes.append({"id": f"ITEM_{number}", "project": {"id": PROJECT_ID},
                              "fieldValueByName": {"name": self.statuses.get(number, "Agent Review")}})
            self._send(200, {"data": {"repository": {"issue": {"projectItems": {"nodes": nodes}}}}})
        elif "updateProjectV2ItemFieldValue" in query:
            self._send(200, {"data": {"updateProjectV2ItemFieldValue": {"projectV2Item": {"id": "x"}}}})
        else:
            self._send(400, {"message": "unexpected query"})

    def _send(self, code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


class HttpGitHubTest(unittest.TestCase):
    """The real HTTP client, end to end, against a local stub server."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.server = HTTPServer(("127.0.0.1", 0), _StubGitHub)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self) -> None:
        _StubGitHub.requests = []
        _StubGitHub.statuses = {}
        _StubGitHub.off_project = set()

    def client(self, token: str = SECRET) -> Any:
        return board_sync.HttpGitHub("o/r", "owner", 1, token, "ghs_workflowtoken", api_url=self.url)

    def test_moves_and_comments_with_the_right_tokens(self) -> None:
        outcomes = board_sync.run(self.client(), PR, [38], dry_run=False)
        self.assertFalse(outcomes[0].failed, outcomes)
        paths = [(path, auth) for path, auth, _ in _StubGitHub.requests]
        self.assertIn(("/graphql", f"Bearer {SECRET}"), paths)
        self.assertIn(("/repos/o/r/issues/38/comments", "Bearer ghs_workflowtoken"), paths)
        mutation = next(b for p, _, b in _StubGitHub.requests if "updateProjectV2" in b.get("query", ""))
        self.assertEqual(mutation["variables"]["option"], "OPT_Done in Dev")
        self.assertEqual(mutation["variables"]["item"], "ITEM_38")

    def test_bad_token_is_readable_and_never_printed(self) -> None:
        bad = "ghp_" + "y" * 36
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        event = write_event(tmp.name)
        with mock.patch.object(board_sync, "API_URL", self.url):
            code, out = run_main(
                ["--event", str(event), "--repo", "o/r"], env={"PROJECT_TOKEN": bad, "GITHUB_TOKEN": "ghs_t"}
            )
        self.assertEqual(code, 1)
        self.assertIn("HTTP 401", out)
        self.assertIn("Bad credentials", out)
        self.assertIn("lacks the permission", out)
        self.assertNotIn(bad, out)
        self.assertFalse(any("comments" in p for p, _, _ in _StubGitHub.requests))

    def test_underscoped_token_is_readable_and_never_printed(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with mock.patch.object(board_sync, "API_URL", self.url):
            code, out = run_main(
                ["--event", str(write_event(tmp.name)), "--repo", "o/r"],
                env={"PROJECT_TOKEN": UNDERSCOPED, "GITHUB_TOKEN": "ghs_t"},
            )
        self.assertEqual(code, 1)
        self.assertIn("Nothing changed: GitHub refused the request", out)
        self.assertIn("read:project", out)
        self.assertNotIn(UNDERSCOPED, out)
        queries = [b.get("query", "") for _, _, b in _StubGitHub.requests]
        self.assertFalse(any("updateProjectV2" in q for q in queries))

    def test_null_project_node_is_skipped_not_a_crash(self) -> None:
        github = self.client()
        with mock.patch.object(github, "_graphql", return_value={"repository": {"issue": {
                "projectItems": {"nodes": [None, {"id": "I", "project": None}]}}}}):
            self.assertIsNone(github.project_item(38, PROJECT_ID))

    def test_redirect_is_refused(self) -> None:
        _StubGitHub.redirect = True
        self.addCleanup(setattr, _StubGitHub, "redirect", False)
        with self.assertRaises(board_sync.BoardSyncError) as caught:
            self.client().status_field()
        self.assertIn("HTTP 302", str(caught.exception))

    def test_issue_not_on_project(self) -> None:
        _StubGitHub.off_project = {999}
        outcomes = board_sync.run(self.client(), PR, [999], dry_run=False)
        self.assertTrue(outcomes[0].failed)
        self.assertIn("not on the Project", outcomes[0].message)

    def test_two_refs_lines_move_both_end_to_end(self) -> None:
        # AC2 through main() and the real HTTP client: two Refs lines, two moves, two comments.
        _StubGitHub.statuses = {27: "Agent Review", 63: "In Progress"}
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        event = write_event(tmp.name, body="Feature.\n\nRefs #27\nRefs #63\n")
        with mock.patch.object(board_sync, "API_URL", self.url):
            code, out = run_main(
                ["--event", str(event), "--repo", "o/r"],
                env={"PROJECT_TOKEN": SECRET, "GITHUB_TOKEN": "ghs_workflowtoken"},
            )
        self.assertEqual(code, 0, out)
        self.assertIn("#27: Agent Review -> Done in Dev, comment posted [ok]", out)
        self.assertIn("#63: In Progress -> Done in Dev, comment posted [ok]", out)
        moved = [
            b["variables"]["item"]
            for _, _, b in _StubGitHub.requests
            if "updateProjectV2" in b.get("query", "")
        ]
        self.assertEqual(moved, ["ITEM_27", "ITEM_63"])
        comments = [p for p, _, _ in _StubGitHub.requests if p.endswith("/comments")]
        self.assertEqual(comments, ["/repos/o/r/issues/27/comments", "/repos/o/r/issues/63/comments"])
        self.assertNotIn(SECRET, out)
        self.assertNotIn("ghs_workflowtoken", out)

    def test_already_done_makes_no_writes(self) -> None:
        _StubGitHub.statuses = {38: "Done in Dev"}
        board_sync.run(self.client(), PR, [38], dry_run=False)
        queries = [b.get("query", "") for p, _, b in _StubGitHub.requests]
        self.assertFalse(any("updateProjectV2" in q for q in queries))
        self.assertFalse(any("comments" in p for p, _, _ in _StubGitHub.requests))


if __name__ == "__main__":
    unittest.main()
