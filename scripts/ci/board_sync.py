"""Move the Issues a merged pull request names to Done in Dev on Project #1 (Issue #184).

Feature PRs into dev say `Refs #<n>`, and closing keywords only fire on the default branch, so
nothing moved an Issue when its PR merged into dev. `.github/workflows/board-sync.yml` runs this
script on every merged PR into dev, whichever agent or person merged it.

For each `Refs #<n>` in the PR body it:

- sets the Issue's Status on the Project to Done in Dev, but only when the current Status comes
  before Done in Dev. Status never moves backwards and never past Done in Dev: staging and main
  stay manual (AG-9);
- posts the docs/PROJECT_BOARD.md section 3 progress comment, naming the PR and the merge commit.

An Issue that is not on the Project, an Issue that cannot be read, or a missing or under-scoped
token fails the run with a readable message. Every other Issue is still processed first. A PR with
no `Refs` line, or one closed without merging, changes nothing.

Two tokens, each with the least it needs:
- PROJECT_TOKEN (repository secret PROJECT_BOARD_TOKEN): reads the Project and sets Status.
  GITHUB_TOKEN cannot write to a Project owned by a user account.
- GITHUB_TOKEN (the workflow's own, issues: write): posts the comment.
Neither token is ever printed.

Standard library only. Run from the repository root:
    python scripts/ci/board_sync.py --event "$GITHUB_EVENT_PATH" [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Any, Protocol

DONE_IN_DEV = "Done in Dev"
# Status options in board order (docs/PROJECT_BOARD.md section 2).
STATUS_ORDER = (
    "Backlog",
    "Ready",
    "In Progress",
    "Agent Review",
    DONE_IN_DEV,
    "Staging Candidate",
    "Released",
)
STATUS_FIELD = "Status"
MAX_REFS = 20
API_URL = "https://api.github.com"
HTTP_TIMEOUT_SECONDS = 20

# `Refs #12`, `Refs: #12`, `Refs #12, #13`. A bare `#12` or `part of #12` is not a Refs line.
_REFS = re.compile(r"\bRefs:?[ \t]+(#\d+(?:[ \t]*,[ \t]*#\d+)*)", re.IGNORECASE)
# Issue numbers are short; a cap keeps int() and the regex linear on hostile input.
_NUMBER = re.compile(r"#(\d{1,6})(?!\d)")
_FENCE = re.compile(r"[ \t]*(```|~~~)")
_INLINE_CODE = re.compile(r"`[^`\n]*`")


class BoardSyncError(Exception):
    """A failure that is reported for one Issue, or for the whole run."""


class Decision(Enum):
    MOVE = "move"
    ALREADY_DONE = "already at or past Done in Dev"
    UNKNOWN_STATUS = "unknown status"


@dataclass(frozen=True)
class MergedPullRequest:
    number: int
    body: str
    merge_sha: str
    merged_at: str  # ISO 8601, UTC
    url: str


@dataclass(frozen=True)
class StatusField:
    project_id: str
    field_id: str
    options: Mapping[str, str]  # option name -> option id


@dataclass(frozen=True)
class ProjectItem:
    item_id: str
    status: str | None


@dataclass(frozen=True)
class Outcome:
    issue: int
    message: str
    failed: bool = False


class GitHub(Protocol):
    def status_field(self) -> StatusField: ...

    def project_item(self, issue: int, project_id: str) -> ProjectItem | None: ...

    def set_status(self, field: StatusField, item: ProjectItem, option_id: str) -> None: ...

    def comment(self, issue: int, body: str) -> None: ...


def parse_refs(body: str) -> list[int]:
    """Issue numbers from `Refs #n` lines, in order, without duplicates.

    Code blocks, inline code and HTML comments are ignored, so a PR template or an example
    in the body never moves an Issue.
    """
    text = _strip_html_comments(_strip_fenced_blocks(body))
    text = _INLINE_CODE.sub("", text)
    numbers: list[int] = []
    for match in _REFS.finditer(text):
        for number in _NUMBER.findall(match.group(1)):
            value = int(number)
            if value > 0 and value not in numbers:
                numbers.append(value)
    return numbers


def _strip_fenced_blocks(text: str) -> str:
    """Drop fenced code blocks, line by line (linear; an unclosed fence runs to the end)."""
    kept: list[str] = []
    fence: str | None = None
    for line in text.splitlines():
        match = _FENCE.match(line)
        if fence is None:
            if match:
                fence = match.group(1)
            else:
                kept.append(line)
        elif match and match.group(1) == fence and not line.strip()[3:].strip():
            fence = None
    return "\n".join(kept)


def _strip_html_comments(text: str) -> str:
    """Drop `<!-- ... -->` (linear; an unclosed comment runs to the end)."""
    parts: list[str] = []
    position = 0
    while True:
        start = text.find("<!--", position)
        if start < 0:
            parts.append(text[position:])
            return "".join(parts)
        parts.append(text[position:start])
        end = text.find("-->", start + 4)
        if end < 0:
            return "".join(parts)
        position = end + 3


def decide(current: str | None) -> Decision:
    """Forward only, and never past Done in Dev. An Item with no Status counts as before Backlog."""
    if current is None:
        return Decision.MOVE
    if current not in STATUS_ORDER:
        return Decision.UNKNOWN_STATUS
    if STATUS_ORDER.index(current) < STATUS_ORDER.index(DONE_IN_DEV):
        return Decision.MOVE
    return Decision.ALREADY_DONE


def progress_comment(pr: MergedPullRequest, previous: str | None) -> str:
    """The docs/PROJECT_BOARD.md section 3 progress comment."""
    date = pr.merged_at[:10]
    short_sha = pr.merge_sha[:7]
    return "\n".join(
        [
            f"**Progress update — {date}**",
            f"- **Changed:** PR #{pr.number} merged into `dev` as {short_sha}.",
            f"- **Files:** see PR #{pr.number}",
            f"- **Tests:** see the checks on PR #{pr.number}",
            f"- **Status:** {previous or 'no status'} → {DONE_IN_DEV} "
            "(automatic: board-sync workflow, #184)",
            "- **Next:** promotion to `staging` stays manual (AG-9)",
        ]
    )


def sync_issue(
    github: GitHub, field: StatusField, pr: MergedPullRequest, issue: int, dry_run: bool
) -> Outcome:
    item = github.project_item(issue, field.project_id)
    if item is None:
        return Outcome(issue, "is not on the Project. Add it, then re-run this job.", failed=True)
    decision = decide(item.status)
    if decision is Decision.ALREADY_DONE:
        return Outcome(issue, f"already {item.status}; left alone")
    if decision is Decision.UNKNOWN_STATUS:
        return Outcome(
            issue,
            f"has Status '{item.status}', which this script does not know; left alone",
            failed=True,
        )
    previous = item.status or "no status"
    if dry_run:
        return Outcome(issue, f"would move {previous} -> {DONE_IN_DEV} (dry run)")
    github.set_status(field, item, field.options[DONE_IN_DEV])
    try:
        github.comment(issue, progress_comment(pr, item.status))
    except BoardSyncError as error:
        # A re-run skips an Issue that is already Done in Dev, so it would never post this comment.
        raise BoardSyncError(
            f"moved {previous} -> {DONE_IN_DEV}, but the progress comment failed ({error}). "
            "Post the docs/PROJECT_BOARD.md section 3 comment by hand; a re-run will not."
        ) from None
    return Outcome(issue, f"{previous} -> {DONE_IN_DEV}, comment posted")


def run(github: GitHub, pr: MergedPullRequest, issues: Sequence[int], dry_run: bool) -> list[Outcome]:
    field = github.status_field()
    if DONE_IN_DEV not in field.options:
        raise BoardSyncError(f"the Project's {STATUS_FIELD} field has no '{DONE_IN_DEV}' option")
    outcomes: list[Outcome] = []
    for issue in issues:
        try:
            outcomes.append(sync_issue(github, field, pr, issue, dry_run))
        except BoardSyncError as error:
            outcomes.append(Outcome(issue, str(error), failed=True))
    return outcomes


class HttpGitHub:
    """GitHub's GraphQL API (Project, with PROJECT_TOKEN) and REST API (comment, GITHUB_TOKEN)."""

    def __init__(
        self,
        repo: str,
        project_owner: str,
        project_number: int,
        project_token: str,
        comment_token: str | None,
        api_url: str = API_URL,
    ) -> None:
        self._owner, self._name = repo.split("/", 1)
        self._project_owner = project_owner
        self._project_number = project_number
        self._project_token = project_token
        self._comment_token = comment_token
        self._api_url = api_url.rstrip("/")

    def status_field(self) -> StatusField:
        query = """
        query($login: String!, $number: Int!) {
          user(login: $login) {
            projectV2(number: $number) {
              id
              field(name: "Status") {
                ... on ProjectV2SingleSelectField { id options { id name } }
              }
            }
          }
        }"""
        data = self._graphql(query, {"login": self._project_owner, "number": self._project_number})
        project = (data.get("user") or {}).get("projectV2")
        if not project:
            raise BoardSyncError(
                f"cannot read Project #{self._project_number} of {self._project_owner}. "
                "Check that PROJECT_BOARD_TOKEN can read and write that Project."
            )
        field = project.get("field") or {}
        if "id" not in field:
            raise BoardSyncError(f"Project #{self._project_number} has no {STATUS_FIELD} field")
        options = {option["name"]: option["id"] for option in field.get("options", [])}
        return StatusField(project_id=project["id"], field_id=field["id"], options=options)

    def project_item(self, issue: int, project_id: str) -> ProjectItem | None:
        query = """
        query($owner: String!, $name: String!, $number: Int!) {
          repository(owner: $owner, name: $name) {
            issue(number: $number) {
              projectItems(first: 20) {
                nodes {
                  id
                  project { id }
                  fieldValueByName(name: "Status") {
                    ... on ProjectV2ItemFieldSingleSelectValue { name }
                  }
                }
              }
            }
          }
        }"""
        data = self._graphql(query, {"owner": self._owner, "name": self._name, "number": issue})
        found = ((data.get("repository") or {}).get("issue")) or None
        if found is None:
            raise BoardSyncError(f"is not an Issue in {self._owner}/{self._name}, or cannot be read")
        for node in (found.get("projectItems") or {}).get("nodes") or []:
            project = (node or {}).get("project") or {}
            if project.get("id") == project_id and node.get("id"):
                value = node.get("fieldValueByName") or {}
                return ProjectItem(item_id=node["id"], status=value.get("name"))
        return None

    def set_status(self, field: StatusField, item: ProjectItem, option_id: str) -> None:
        mutation = """
        mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
          updateProjectV2ItemFieldValue(input: {
            projectId: $project, itemId: $item, fieldId: $field,
            value: { singleSelectOptionId: $option }
          }) { projectV2Item { id } }
        }"""
        self._graphql(
            mutation,
            {
                "project": field.project_id,
                "item": item.item_id,
                "field": field.field_id,
                "option": option_id,
            },
        )

    def comment(self, issue: int, body: str) -> None:
        if not self._comment_token:
            raise BoardSyncError("GITHUB_TOKEN is not set, so the progress comment was not posted")
        url = f"{self._api_url}/repos/{self._owner}/{self._name}/issues/{issue}/comments"
        self._request(url, {"body": body}, self._comment_token, "posting the progress comment")

    def _graphql(self, query: str, variables: Mapping[str, Any]) -> dict[str, Any]:
        url = f"{self._api_url}/graphql"
        payload = {"query": query, "variables": dict(variables)}
        response = self._request(url, payload, self._project_token, "calling the GraphQL API")
        errors = response.get("errors")
        if errors:
            messages = "; ".join(str(error.get("message", "unknown error")) for error in errors)
            raise BoardSyncError(f"GitHub refused the request: {messages}")
        data = response.get("data")
        if not isinstance(data, dict):
            raise BoardSyncError("GitHub returned no data")
        return data

    def _request(self, url: str, payload: Mapping[str, Any], token: str, action: str) -> dict[str, Any]:
        request = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/json",
                "User-Agent": "case-study-tech-board-sync",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        try:
            with _OPENER.open(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
                raw = response.read()
        except urllib.error.HTTPError as error:
            raise BoardSyncError(_http_error_message(error, action)) from None
        except (urllib.error.URLError, TimeoutError) as error:
            raise BoardSyncError(f"network error while {action}: {error}") from None
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            raise BoardSyncError(f"GitHub sent a response that is not JSON while {action}") from None
        return parsed if isinstance(parsed, dict) else {}


class _RefuseRedirects(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: it would carry the Authorization header to another URL."""

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        raise urllib.error.HTTPError(req.full_url, code, f"refused redirect: {msg}", headers, fp)


_OPENER = urllib.request.build_opener(_RefuseRedirects)


def _http_error_message(error: urllib.error.HTTPError, action: str) -> str:
    detail = ""
    try:
        body = json.loads(error.read() or b"{}")
        if isinstance(body, dict) and body.get("message"):
            detail = f": {body['message']}"
    except (json.JSONDecodeError, OSError):
        pass
    finally:
        error.close()
    hint = ""
    if error.code in (401, 403):
        hint = " The token is missing, expired or lacks the permission (see docs/PROJECT_BOARD.md)."
    return f"HTTP {error.code} while {action}{detail}.{hint}"


def load_pull_request(event_path: Path) -> MergedPullRequest | None:
    """The merged PR from a `pull_request` event payload, or None if it closed without merging.

    A bare pull request object, as `gh api repos/<owner>/<repo>/pulls/<n>` prints it, is accepted
    too, so a dry run can replay any past merge.
    """
    event = json.loads(event_path.read_text(encoding="utf-8"))
    if not isinstance(event, dict):
        raise BoardSyncError("the event is not a pull_request event")
    pr = event.get("pull_request")
    if pr is None and "merged" in event and "number" in event:
        pr = event
    if not isinstance(pr, dict):
        raise BoardSyncError("the event is not a pull_request event")
    if not pr.get("merged"):
        return None
    return MergedPullRequest(
        number=int(pr["number"]),
        body=pr.get("body") or "",
        merge_sha=str(pr.get("merge_commit_sha") or ""),
        merged_at=str(pr.get("merged_at") or ""),
        url=str(pr.get("html_url") or ""),
    )


def redact(text: str, secrets: Sequence[str | None]) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")
    return text


def write_summary(lines: Sequence[str]) -> None:
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write("\n".join(lines) + "\n")


def main(argv: Sequence[str] | None = None, github: GitHub | None = None) -> int:
    try:
        return _main(argv, github)
    except Exception as error:  # noqa: BLE001 - last resort: report through redact(), never a traceback
        secrets = (os.environ.get("PROJECT_TOKEN"), os.environ.get("GITHUB_TOKEN"))
        message = redact(f"board-sync: unexpected {type(error).__name__}: {error}", secrets)
        sys.stdout.write(message + "\n")
        write_summary([message])
        return 1


def _main(argv: Sequence[str] | None, github: GitHub | None) -> int:
    # Log lines are ASCII; this keeps a non-UTF-8 console (Windows cp1252) from crashing on
    # anything else, such as an API error message.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--event", type=Path, required=True, help="pull_request event payload (JSON)")
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    parser.add_argument("--project-owner", default="sandythomas1")
    parser.add_argument("--project-number", type=int, default=1)
    parser.add_argument("--dry-run", action="store_true", help="read the board, change nothing")
    args = parser.parse_args(argv)

    project_token = os.environ.get("PROJECT_TOKEN")
    comment_token = os.environ.get("GITHUB_TOKEN")
    secrets = (project_token, comment_token)

    def report(lines: Sequence[str]) -> None:
        safe = [redact(line, secrets) for line in lines]
        sys.stdout.write("\n".join(safe) + "\n")
        write_summary(safe)

    try:
        pr = load_pull_request(args.event)
    except (OSError, ValueError, KeyError, BoardSyncError) as error:
        report([f"board-sync: cannot read the event: {error}"])
        return 2
    if pr is None:
        report(["board-sync: the pull request closed without merging; nothing to do."])
        return 0

    issues = parse_refs(pr.body)
    header = f"board-sync: PR #{pr.number} merged into dev as {pr.merge_sha[:7]}."
    if not issues:
        report([header, "No `Refs #<n>` line in the PR body; nothing to do."])
        return 0
    if len(issues) > MAX_REFS:
        report([header, f"The PR names {len(issues)} Issues; the limit is {MAX_REFS}. Nothing changed."])
        return 1

    if github is None:
        if not project_token:
            report(
                [
                    header,
                    "PROJECT_TOKEN is empty: the repository secret PROJECT_BOARD_TOKEN is not set. "
                    "Nothing changed. Create it as docs/PROJECT_BOARD.md describes, then re-run "
                    "this job.",
                ]
            )
            return 1
        if not args.repo or "/" not in args.repo:
            report([header, "No repository given (--repo or GITHUB_REPOSITORY)."])
            return 2
        github = HttpGitHub(
            args.repo,
            args.project_owner,
            args.project_number,
            project_token,
            comment_token,
            api_url=API_URL,
        )

    try:
        outcomes = run(github, pr, issues, args.dry_run)
    except BoardSyncError as error:
        report([header, f"Nothing changed: {error}"])
        return 1

    lines = [header]
    for outcome in outcomes:
        mark = "FAILED" if outcome.failed else "ok"
        lines.append(f"- #{outcome.issue}: {outcome.message} [{mark}]")
    failed = [outcome.issue for outcome in outcomes if outcome.failed]
    if failed:
        lines.append(f"{len(failed)} of {len(outcomes)} Issues failed: " + ", ".join(f"#{n}" for n in failed))
    report(lines)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
