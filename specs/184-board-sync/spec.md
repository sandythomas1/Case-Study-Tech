# Spec: Move an Issue to Done in Dev when its PR merges into dev (#184)

> **Phase:** Specify · **Status:** clarified · **Owner:** sandythomas1 · **Date:** 2026-12-10
> Source of truth for scope: GitHub Issue #184 (Human Review: Reviewed 2026-12-08). This file restates it.

## Problem
Feature PRs say `Refs #n`, and closing keywords only fire on `main`, so nothing moves an Issue when its
PR merges into `dev`. Three agents (Claude, Codex, Gemini) and the owner merge, so a sync inside one
agent's Skill would miss the others. Issues sit in Agent Review until someone moves them by hand
(#48 after PR #181).

## Goals
- Every merge into `dev` moves the Issues its PR names with `Refs #n` to Done in Dev, whoever merged it.
- The board never moves backwards and never past Done in Dev (AG-9).

## Non-Goals
- Status moves for staging or main promotions.
- Changing Human Review (owner only, POLICY AGT-4).
- Creating the Projects token or repository secret (owner step).

## Functional Requirements
1. FR-1: A workflow runs on `pull_request: closed` for base `dev`, and does nothing unless the PR merged.
2. FR-2: It reads every `Refs #<n>` from the PR body (one or more per line, several lines).
3. FR-3: For each referenced Issue on Project #1 whose Status is before Done in Dev, it sets Status to
   Done in Dev and posts the `docs/PROJECT_BOARD.md` §3 progress comment naming the PR and merge commit.
4. FR-4: An Issue already at Done in Dev or later is left alone (no move, no comment).
5. FR-5: An Issue not on the Project, an unreadable Issue, or a missing or under-scoped token fails the
   job with a readable message. The other Issues are still processed. No secret is printed.
6. FR-6: A PR with no `Refs` line, or one closed without merging, changes nothing.
7. FR-7: Actions pinned to full SHAs; the workflow token gets only the permissions it needs.
8. FR-8: `docs/PROJECT_BOARD.md` §2 says the merge into `dev` is now automatic.

## Acceptance Criteria (verbatim from #184)
- [ ] AC1: A PR merged into `dev` with `Refs #n` moves Issue #n to Done in Dev within the run, with a comment linking the PR. Show the Actions run and the board.
- [ ] AC2: A PR with two `Refs` lines moves both Issues.
- [ ] AC3: A PR with no `Refs` line, or one closed without merging, changes nothing.
- [ ] AC4: A missing or under-scoped token fails the run with a readable error and exposes no secret in logs.
- [ ] AC5: At Update #3, the owner can count merged Issues that reached Done in Dev without being asked (the experiment's measure).

## Owner decisions (2026-12-10)
- Partial PRs (an Issue delivered over several PRs, e.g. #20, #67, #38): "'Part of #n' (Recommended)".
  A partial PR says `Part of #<n>`, which the workflow ignores; the PR that finishes the Issue says
  `Refs #<n>`. Recorded in `docs/PROJECT_BOARD.md` §4 and `CLAUDE.md` "Git and PRs".
- Token: "sandytdev classic token (Recommended)". A classic `sandytdev` token with only the `project`
  scope, 90 days or less, as the `PROJECT_BOARD_TOKEN` secret. The Issue's requirement text was updated
  and Human Review reset to Pending.

## References
- Issue #184; `docs/PROJECT_BOARD.md` §2–§4; guardrail AG-9 (`docs/lab3/implementation-plan.md`).
