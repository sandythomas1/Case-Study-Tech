---
name: issue-workflow
description: Gate checks and steps for starting or shipping a GitHub Issue on Project #1. Use before the first code change on an Issue ("work on #n", "start", "pick up") and when its work is ready for a PR into dev.
---

# Issue workflow

Two procedures: **Start** and **Ship**. The rules they apply live in `CLAUDE.md`. Field IDs, option IDs
and `gh` commands live in `docs/PROJECT_BOARD.md`. This Skill sets the order and the checks.

## Start

Run checks 0–5 before you branch, edit a file or change the board, and run all of them even after
one fails. If any fail, stop. Change nothing, and tell the owner every check that failed, with its
evidence: the field value or the blocker's number and state. Never fix a failed gate yourself.

0. **The session's configuration is current.** Run `git fetch origin`, then stop if any of these
   is true:
   - `CLAUDE.md` or `.claude/` in the working tree differs from `origin/dev`, committed or not
     (`git diff --quiet origin/dev -- CLAUDE.md .claude` fails);
   - there are untracked files under them (`git ls-files --others --exclude-standard -- CLAUDE.md .claude`
     prints anything);
   - a checkout, pull or merge in this session changed them.

   Tell the owner to update the checkout and restart Claude Code in it, because a running session
   may not pick up changed instructions, Skills or agents. Gitignored files such as
   `.claude/settings.local.json` don't count.
1. Read the Issue body, then its gates with "Check an Issue's gates" in `docs/PROJECT_BOARD.md`.
2. **Status is Ready.** Backlog means it is not refined. In Progress or later means someone else may
   own it.
3. **Every blocker is clear.** Each blocked-by Issue is closed or has Status Agent Review or later.
   Run the same query on each open blocker to read its Status. Name each blocker that fails, for
   example "#17 is open and In Progress".
4. **No open decision applies.** The Issue's open decisions (OD-n) are settled, and nothing in it
   conflicts with `docs/POLICY.md` or `docs/ARCHITECTURE.md`. On a conflict, stop and ask
   (POLICY AGT-1).
5. **Cost and approval gates are stated.** This applies when the Issue adds, chooses or benchmarks a
   paid service, model, vendor or always-on resource. Otherwise write "Cost and approval: not
   applicable" in the progress comment and go on. Write this section before any code. Post it on the
   Issue once checks 0–4 pass; if one failed, put it in your report to the owner instead:

   ```markdown
   **Cost and approval — YYYY-MM-DD**
   - **Monthly cost, MVP usage:** <amount, the usage it assumes, the price source and the date read>
   - **Monthly cost, growth case:** <amount and the stated growth, including any idle or minimum-instance cost>
   - **Approval gate:** <the vendor approval, terms or acceptable-use rule the planned content triggers, or "none found" with the terms checked>
   - **Lead time:** <how long the approval takes, against the date the work is needed>
   - **Scope impact:** <none, or what would have to change>
   ```

   Write "unknown" for a figure you can't source, and never guess one. If the cost, the gate or an
   unknown could change scope, stop and ask the owner before step 6. The reason is #20: the approval
   needed for crisis-persona speech and the always-on GPU for an open model (roughly $690 a month)
   both surfaced after the build had started, too late to scope crisis out of the MVP early (CD-6).
6. Run `git fetch origin` and branch from `origin/dev` as `feature/<n>-<short-slug>`.
7. Set Status to In Progress, then post a progress comment that says what you will do first.

## Ship

1. Run the checks in `CLAUDE.md` "Commands" for each component you touched. Fix failures, or report
   them with their output. Never leave a failure out of the report.
2. Get evidence for every acceptance criterion: a test, command output or screenshot. A criterion
   with no evidence stays unticked, and the PR says so.
3. Commit only this Issue's files, then open the PR into `dev` as `CLAUDE.md` "Git and PRs" says.
   The body lists each criterion with its evidence, the checks you ran with pass and fail counts,
   and any decision a reviewer should look at.
4. Set Status to Agent Review.
5. Run the reviewers that the `CLAUDE.md` "Agents" table names for this diff. The diff decides
   which reviewers run; there are no review levels. Who may merge is set in `CLAUDE.md`
   "Git and PRs", and any change to `CLAUDE.md`, `.claude/` or `.github/` always waits for the owner.
6. Post a progress comment with the evidence. Tick only the criteria you verified.
7. After the merge into `dev`, the board-sync workflow sets Done in Dev for each `Refs #<n>` and
   comments (`docs/PROJECT_BOARD.md` §6). Check that it did; if its run failed, fix the cause and
   re-run it. If the merge clears the last blocker on another Issue, move that Issue from Backlog to
   Ready and comment which merge did it.
