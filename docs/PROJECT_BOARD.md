# Project Board Workflow

The full rules for GitHub Issues and Project #1, plus the field IDs and `gh` commands. Read this before
any Issue or board update. `CLAUDE.md` holds the short version.

`git` may also be missing from PATH on Windows. GitHub Desktop bundles a copy at
`%LOCALAPPDATA%\GitHubDesktop\app-*\resources\app\git\cmd\git.exe`, and `gh pr create` needs it on PATH.

## GitHub Project Workflow (mandatory for every feature)

No code is written, changed, or reviewed without a GitHub Issue on Project #1 that reflects the
real state of the work. The board is the shared source of truth between humans and agents.

### 1. Before writing any code — find or create the ticket

1. Search for an existing issue first; never create duplicates:
   `gh issue list -R sandythomas1/Case-Study-Tech --state all --search "<keywords>"`
2. If none exists, create one with this body structure:
   - `## Description` — what and why, in user terms.
   - `## Implementation Requirements` — concrete, checkable bullets.
   - `## Acceptance Criteria` — `- [ ]` checkboxes that can be verified by a test or demo.
3. Add it to the Project and set **every** field (IDs in the reference section below):
   Status, Plan Phase, Stage, Priority, Area, Sequence, Human Review (always **Pending** for a
   new Issue), Review Depth. Field values live on the Project — do not duplicate them in the
   issue body. Record each predecessor as a native **blocked by** link.
4. Large features: split into sub-issues under a parent issue so **Sub-issues progress** tracks
   completion.
5. Create the branch from `dev` as `feature/<issue#>-<short-slug>`.

### 2. Move Status as the work actually moves

| Status | Set it when… |
|---|---|
| Backlog | Issue is captured but not yet refined. |
| Ready | Requirements and acceptance criteria are clear; every blocked-by Issue is merged or in an open PR; no open decision applies. |
| In Progress | **Before the first code change** on the issue. |
| Agent Review | A PR into `dev` is open and awaiting review/verification. |
| Done in Dev | The PR is merged into `dev`. Automatic for each `Refs #<n>` in the PR body (§6). |
| Staging Candidate | The change is merged into `staging` via a promotion PR. |
| Released | The change is merged into `main`. |

Rules:
- Never set a status ahead of reality. Unverified work is never Done in Dev or later.
- If review sends work back, move it from Agent Review to In Progress.
- If work is blocked, keep its status and post a comment explaining the blocker.
- **Start an Issue only when Status is Ready and Human Review is Reviewed.** Only the human decides
  Reviewed. An agent sets it only on the owner's explicit instruction for named Issues and quotes
  that instruction on each Issue (POLICY AGT-4). An agent that changes an Issue's scope or acceptance criteria resets it to Pending.
- When a merge unblocks an Issue, move it from Backlog to Ready and comment which merge did it.

### 3. Post progress every time code is changed

After each working session or logical change that touches code (each commit/push at minimum),
post a comment on the issue:

```markdown
**Progress update — YYYY-MM-DD**
- **Changed:** <what was done, 1–3 bullets>
- **Files:** <key files touched>
- **Tests:** <added/updated; pass/fail with counts>
- **Status:** <old> → <new> (or "unchanged: In Progress")
- **Next:** <next step or blocker>
```

- Tick an acceptance-criteria checkbox in the issue body only once it is verified (test or demo).
- Report failures honestly — a failing test goes in the comment, not under the rug.

### 4. Pull requests

- Feature PRs target `dev` and reference the issue with `Refs #<n>` (closing keywords only fire
  on the default branch, so they do nothing in `dev`).
- A PR that delivers only part of an Issue says `Part of #<n>` instead, so the merge does not
  move the Issue to Done in Dev (§6). The PR that finishes the Issue says `Refs #<n>`.
- Promotion PRs (`dev → staging`, `staging → main`) list every issue they carry. Use
  `Closes #<n>` only on the `staging → main` PR.
- Merge method: squash feature PRs into `dev`. Merge promotion PRs with **Create a merge commit**,
  so each promotion only adds commits on top. The `promotion-gate` Ruleset allows only that method
  on `staging` and `main`. A squash promotion puts a commit on the target branch that `dev` lacks,
  and the next promotion then shows old changes again (#95).
- Sync PRs, which merge `staging` or `main` back into `dev` to repair history, also use
  **Create a merge commit**. A squash or rebase drops the history they exist to add.
- After the `main` merge closes an issue, **confirm its Status is Released** and set it if not —
  the Project's built-in "Item closed" automation may move it elsewhere.

### 5. If the board can't be updated

If `gh` lacks the `project` scope or a board update fails, **stop and tell the user** — do not
continue coding with a stale board. Fix with `gh auth refresh -s project`.

### 6. Board sync: Done in Dev is automatic

`.github/workflows/board-sync.yml` runs on every pull request merged into `dev`, whoever merged it
(#184). For each `Refs #<n>` in the PR body it sets that Issue's Status to **Done in Dev** and posts
the §3 progress comment naming the PR and the merge commit.

- It only moves an Issue forward from Backlog, Ready, In Progress or Agent Review. An Issue already at
  Done in Dev, Staging Candidate or Released is left alone. Staging and main moves stay manual (AG-9).
- It reads `Refs #12`, `Refs: #12` and `Refs #12, #13`, on any number of lines. It ignores
  `Part of #12`, `Closes #12`, a bare `#12`, and anything inside code or an HTML comment.
- A PR closed without merging, or with no `Refs` line, changes nothing.
- The job fails, with the reason in its log and run summary, when an Issue is not on the Project,
  cannot be read, or has a Status it does not know, or when the token is missing or lacks access.
  The other Issues are still moved. Fix the cause, then re-run the job: Issues already moved are
  skipped, so a re-run never comments twice. If an Issue moved but its comment failed, the log says
  so; post that §3 comment by hand, because a re-run skips the Issue.
- It never changes Human Review (POLICY AGT-4).

**Token (owner step).** GitHub's own `GITHUB_TOKEN` cannot write to a Project owned by a user
account, and fine-grained tokens cannot reach user-owned Projects either. The workflow therefore
reads the repository secret `PROJECT_BOARD_TOKEN`: a classic token with only the `project` scope,
created by the AiDev account `sandytdev`. A classic `project` scope reaches every Project the account
can access, so first confirm `sandytdev` is a collaborator on Project #1 and on no other Project.
Then the token can change only this board, and without `repo` scope it cannot push code.
The progress comment is posted with the workflow's own `GITHUB_TOKEN` (`issues: write`).

1. Signed in as `sandytdev`: **Settings → Developer settings → Personal access tokens → Tokens
   (classic) → Generate new token**. Note `Case-Study-Tech board sync`, an expiry of 90 days or
   less, and only the `project` scope.
2. Signed in as the owner: **Case-Study-Tech → Settings → Secrets and variables → Actions → New
   repository secret**, name `PROJECT_BOARD_TOKEN`, value the token.
3. Check it without changing anything. Save a merged PR, for example
   `gh api repos/sandythomas1/Case-Study-Tech/pulls/194 > pr.json`. Read the token without echo, so
   it stays out of shell history (bash: `read -rs PROJECT_TOKEN && export PROJECT_TOKEN`), run
   `python scripts/ci/board_sync.py --event pr.json --repo sandythomas1/Case-Study-Tech --dry-run`,
   then `unset PROJECT_TOKEN`. It prints what it would move and changes nothing.
4. Before the token expires, repeat steps 1 and 2. An expired token fails the job with
   `HTTP 401 ... Bad credentials`.

---

## Project #1 Reference

| Item | ID |
|---|---|
| Project | `PVT_kwHOCK80dM4BnqMQ` |
| Status field | `PVTSSF_lAHOCK80dM4BnqMQzhmNu0Y` |
| Stage field (SDLC; named "Phase" until 2026-10-31) | `PVTSSF_lAHOCK80dM4BnqMQzhmNu-s` |
| Plan Phase field (Implementation Plan phase) | `PVTSSF_lAHOCK80dM4BnqMQzhoEHQQ` |
| Priority field | `PVTSSF_lAHOCK80dM4BnqMQzhmNu-4` |
| Area field | `PVTSSF_lAHOCK80dM4BnqMQzhmNu-8` |
| Sequence field (number) | `PVTF_lAHOCK80dM4BnqMQzhmNu_A` |
| Human Review field | `PVTSSF_lAHOCK80dM4BnqMQzhoEHQI` |
| Review Depth field | `PVTSSF_lAHOCK80dM4BnqMQzhoEHQM` |

| Field | Option IDs |
|---|---|
| Status | Backlog `f75ad846` · Ready `5daf57af` · In Progress `47fc9ee4` · Agent Review `4e1b35d9` · Done in Dev `98236657` · Staging Candidate `a8546aec` · Released `81727993` |
| Stage | Planning `95094290` · Design `8f692b70` · Implementation `4346f106` · Testing `c17022e6` · Deployment `2f147ee7` |
| Plan Phase | 1 Foundation & access `fd68a56d` · 2 Provider & compliance spike `0bc19d69` · 3 Practice session `8fcdfe7f` · 4 Safety & recovery `52bef647` · 5 Grading & report `efbc9bfd` · 6 History & release `bcb5992c` |
| Priority | Critical `1c0c1737` · High `e68906f0` · Medium `fa3e95de` · Low `a0d7eb8a` |
| Area | Frontend `487e38a4` · Backend `eb3eed31` · AI/ML `f40e696c` · Infrastructure `964aa312` · Documentation `0ebe01b1` |
| Human Review | Pending `de66efff` · Reviewed `4cbb57be` |
| Review Depth | Owner decision `4c5f0aaf` · Deep review `cfa8f276` · Standard review `e73ecfc2` |

If an ID stops working, re-read them with `gh project field-list 1 --owner sandythomas1 --format json`.

### Commands

```sh
# Create an issue, then add it to the Project (prints the project item ID)
gh issue create -R sandythomas1/Case-Study-Tech --title "<title>" --body-file <file.md> --label enhancement
gh project item-add 1 --owner sandythomas1 --url <issue-url> --format json

# Find the project item ID for an existing issue
gh project item-list 1 --owner sandythomas1 --format json

# Check an Issue's gates: state, blocked-by Issues (with their state), and every single-select field
# including Status and Human Review. Also prints the project item ID.
gh api graphql -F query=@docs/issue-gates.graphql -F n=<n>

# Set a single-select field (Status, Plan Phase, Stage, Priority, Area, Human Review, Review Depth)
gh project item-edit --project-id PVT_kwHOCK80dM4BnqMQ --id <item-id> --field-id <field-id> --single-select-option-id <option-id>

# Set Sequence
gh project item-edit --project-id PVT_kwHOCK80dM4BnqMQ --id <item-id> --field-id PVTF_lAHOCK80dM4BnqMQzhmNu_A --number <n>

# Add a native dependency (issue node IDs, not numbers; write the mutation to a file on Windows)
#   mutation { addBlockedBy(input:{issueId:"<blocked>", blockingIssueId:"<blocker>"}) { issue { number } } }
gh api graphql -F query=@<mutation.graphql>

# Post a progress comment
gh issue comment <n> -R sandythomas1/Case-Study-Tech --body-file <comment.md>
```

### Windows gotchas

- `gh` may not be on PATH; call `"C:\Program Files\GitHub CLI\gh.exe"` directly.
- Windows PowerShell 5.1 mangles quotes in inline GraphQL. Write the query to a file and pass
  `gh api graphql -F query=@<file>`. Use `--body-file` instead of inline `--body` for multi-line text.
