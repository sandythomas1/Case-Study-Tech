# Build log: 184-board-sync (#184)

## Phase 0: Intake (2026-12-10 00:19, overnight run, brief `C:/Users/sandy/Desktop/dev/docs/overnight/2026-12-10.md`)

- Owner, 2026-12-10 00:19: "go and put the issues you will be working on tonight into ready". #184 moved
  Backlog → Ready (only milestone 3 Issue that was Reviewed and unblocked), comment posted.
- Gates: Ready, HR Reviewed, no blockers, no OD. Gate 0: CLAUDE.md/.claude match origin/dev.
- Worktree `applied_ai_behavioral_sciences-overnight-184-board-sync` on `feature/184-board-sync` from
  origin/dev 9e6282d (project naming `feature/<n>-<slug>` wins over /overnight's `feat/<slug>`).
  Board → In Progress, start comment posted.
- Review Depth: Owner decision. Diff adds `.github/`, so the PR waits for the owner regardless.

## Phase 1: Frame and route

- Surfaces: CI workflow, a CI script, docs. Security-relevant: a repository secret (Projects token) and
  workflow permissions. No app, service, contract, session data or UI.
- Finding (L2, parked): merged PRs show `Refs #n` is used on partial PRs too (#20: #157/#170/#173/#176;
  #67: #141/#142; #38: #194 while #38 stays open). #181 used `part of #33`. A literal build marks partial
  Issues Done in Dev early, against PROJECT_BOARD §2 "never set a status ahead of reality". The code is
  identical under options A and C below, so the build continues; only a doc line depends on the answer.
- Design (L1): the Projects token is used only for the Project mutation; the Issue comment uses the
  workflow's own `GITHUB_TOKEN` (`issues: write`). The PR body and merge SHA come from the event payload,
  so `pull-requests: read` is not needed (the Issue lists it; dropped as least privilege, flagged in PR).
  Field and option IDs are looked up by name at run time, not hard-coded. Stdlib only, no new action
  beyond the already-pinned checkout and setup-python.
- Roster: Lead implements T1–T4 (one small stdlib script + workflow; a cold implementer brief would cost
  more than the code). security-reviewer (audit): mandatory, a secret and workflow permissions change.
  policy-reviewer: AG-9 boundary and board-writing automation. qa-tester: independent AC evidence + GIF.
  Skipped: product-owner (Issue is specific), domain-expert (no domain rule), architect (no structure),
  ux (no UI), devops (Lead writes the one workflow; security audits it), critic (low consequence, reversible).

DECISION NEEDED: Partial PRs and the automatic Done in Dev

Why this matters
Several Issues ship in more than one PR (#20 had four, #67 two, #38 has one merged and one to come), and
each PR says `Refs #n`. The new workflow would move such an Issue to Done in Dev on its first PR.

A. Partial PRs say `Part of #n`; only the PR that finishes an Issue says `Refs #n` (Recommended)
   Practical effect: #38's deliverable-1 PR would have said "Part of #38" and #38 stays In Progress; the
   last PR says "Refs #38" and moves it. One line in PROJECT_BOARD §4 (and CLAUDE.md "Git and PRs").
   Tradeoff: no code change and the ACs stand; an agent that forgets moves the Issue early (visible in
   the bot comment, fixed by hand).

B. A new keyword marks completion (`Completes #n`); `Refs #n` stays informational
   Practical effect: no PR moves anything unless it says "Completes #n".
   Tradeoff: safest against early moves, but changes AC1/AC2 wording (Human Review back to Pending) and
   the parser; forgetting it means the Issue stays in Agent Review, as today.

C. Keep it literal: every `Refs #n` moves the Issue; the owner moves partial ones back
   Practical effect: #38 would show Done in Dev while deliverable 2 is unbuilt.
   Tradeoff: zero process change; the board runs ahead of reality for multi-PR Issues.

## Phase 4: Implement (Lead, 00:20–00:30)

- T1–T4 done: `scripts/ci/board_sync.py`, `scripts/ci/tests/test_board_sync.py` (39 tests: parser,
  forward-only rule, comment format, run with a fake GitHub, and the real HTTP client against a local
  stub API), `.github/workflows/board-sync.yml`, `docs/PROJECT_BOARD.md` (§2 row, §4 partial-PR line,
  new §6), `docs/CI.md` (Board sync section).
- Checks: ci-scripts suite OK (all `scripts/ci/tests`); ruff (session config) clean; mypy --strict clean;
  zizmor 1.32.0 pedantic as CI runs it: no findings. Auditor persona: 1 medium `secrets-outside-env`
  (secret not in a GitHub environment). Kept a repository secret as #184 specifies; flagged for review.
- Read-only dry runs against the real board with the owner's gh token: #132 (`Refs #27`, `Refs #63`) →
  both already Done in Dev, left alone; #176 (`Closes #20`) → nothing to do; #181 (`part of #33, Refs
  #48`) → only #48 considered; #194 (`Refs #38`) → "would move In Progress -> Done in Dev" (the
  partial-PR hazard, live). Bad token → HTTP 401 readable, token not printed; no token → readable, exit 1.
- L0 fixed: Windows cp1252 console crashed on "→" in log lines; log lines are ASCII now (comment keeps →).
- Finding (L2, parked): fine-grained tokens cannot reach Projects owned by a user account (GitHub docs
  list it as unsupported; GITHUB_TOKEN cannot either). #184's "fine-grained token limited to Projects"
  cannot be met as written. Code is token-agnostic; only the owner setup steps depend on the answer.
  Docs are written for the recommended option below.

DECISION NEEDED: Which token can write Project #1

Why this matters
#184 asks for a fine-grained token limited to Projects, but GitHub does not let fine-grained tokens (or
the workflow's own token) reach a Project owned by a personal account. Some token has to be the secret.

A. A classic token of the AiDev account `sandytdev`, `project` scope only, 90-day expiry (Recommended)
   Practical effect: the board moves show as sandytdev; the token can change only Projects sandytdev
   is a collaborator on (Project #1) and cannot push code.
   Tradeoff: narrowest token GitHub allows today; a classic token in a repo secret, rotated by hand.

B. A classic token of the owner account, `project` scope only
   Practical effect: moves show as sandythomas1.
   Tradeoff: same mechanics, but it can change every Project the owner has, and moves look like yours.

C. Move Project #1 to a GitHub organization, then use a fine-grained token or GitHub App
   Practical effect: the Issue's original token design works.
   Tradeoff: a board migration (views, field IDs, docs) for one workflow; much larger than #184.

## Phase 5: Verify

- Dispatch security-reviewer (audit). Routing: a new repository secret, workflow permissions and a
  PR-text parser on a merge trigger are mandatory triggers; it reduces the risk of token exposure,
  injection or over-broad permissions that the Lead's own checks could miss.
- Dispatch policy-reviewer. Routing: automation that writes the shared board must hold AG-9 (never past
  Done in Dev), AGT-4 (never Human Review) and PROJECT_BOARD §2 "never ahead of reality"; independent check.
- policy-reviewer: ESCALATE. 3 blocking findings are the two parked decisions (partial-PR convention, which
  also needs CLAUDE.md:59 "say Refs #<n>" changed in the same PR for both sources to agree; and the token
  type, which also means #184's requirement text changes and Human Review resets to Pending). Both are
  already owner decisions; the §4 line and §6 token text are drafts for the recommended options and stay
  uncommitted. Non-blocking, fixed: workflow comment no longer says "fine-grained"; §6 no longer claims
  sandytdev reaches no other Project (owner confirms first); a comment failure after a move now says
  to post the §3 comment by hand (test added; docs say so). Pass: AG-9, AGT-4, AGT-6, DAT-7, no new
  third-party service. Dropping `pull-requests: read` accepted; call it out in the PR.
- security-reviewer: FINDINGS, none blocking (4 LOW, 2 INFO). Fixed 5, accepted 1 (repository secret,
  revisit when Write access grows). Re-check: 46 feature tests, 361 ci-scripts tests OK; ruff, mypy
  --strict, zizmor pedantic clean; real-board dry runs unchanged. Consolidated in `review.md`.
- Dispatch qa-tester. Routing: independent proof of AC1–AC4 (what can be shown before merge) in
  `verification.md`, and the transcript demo GIF, so the morning resume only commits and opens the PR.
- qa-tester stopped at maxTurns (PARTIAL), continued via SendMessage.
- qa-tester DONE: AC1–AC4 PASS before merge (unit tests + real-board dry runs + live 401/no-token runs);
  AC1/AC2 Actions-run evidence and AC5 NOT YET (post-merge). 369/369 ci-scripts tests; QA added
  `test_board_sync_workflow.py` (7) and one end-to-end test. GIF 25.4 s, 4.3 MB at
  `specs/184-board-sync/demo/184-board-sync.gif` (+ .webm); Lead checked frames 1 and 4 (AC1, AC4).
- Note for the commit: `.gitignore` has no `specs/*/demo/` entry; don't stage `specs/184-board-sync/demo/`.

## Parked (2026-12-10 00:39)

- Parked on DECISION NEEDED 1 (partial PRs) and 2 (token type). Uncommitted, not pushed. Board: In Progress,
  blocker comment posted. Resume: owner's answers → adjust §4/§6 drafts (and CLAUDE.md line for 1A;
  #184 requirement text + Human Review Pending for 2) → commit only this Issue's files → publish GIF
  (pr-demo step 5) → PR into dev (Owner decision depth) → Agent Review.
- Phase 7 lessons: "Fine-grained tokens and GITHUB_TOKEN can't write a user-owned Project"; "Replay real
  past merges before automating status from PR references".
- Roster: Lead (T1–T4), security-reviewer, policy-reviewer, qa-tester (continued once). Dispatches: 4.
- 2026-12-10 00:39 · #184 board-sync: parked on 2 owner decisions (partial-PR convention, token type); built, reviewed, AC1–AC4 proven pre-merge, uncommitted in worktree.

## Resumed (2026-12-10, Lead session started from `/build` "work on another issue in milestone 3")

- No other Milestone 3 Issue was startable (#35 and #36 claimed by other agents; #33, #47, #68, #186 wait
  on the owner; #38 part 2 waits on #35), so the owner chose to finish #184.
- Owner answers, verbatim: "Finish #184 (Recommended)"; partial PRs: "'Part of #n' (Recommended)";
  token: "sandytdev classic token (Recommended)".
- Applied: `CLAUDE.md` "Git and PRs" gets the `Part of #<n>` rule; issue-workflow Ship step 7 now checks
  the automatic move instead of setting it by hand. The PROJECT_BOARD §4/§6 drafts already matched 1A/2A.
- Issue #184: token and permissions requirement text updated, `Part of` requirement added, Human Review
  reset to Pending with the owner's quote (AGT-4). No code change, so no new reviewer dispatch: the
  policy review had already asked for exactly this CLAUDE.md change.
- Committed 4429865, merged origin/dev (1288ce0), ci-scripts 369 OK. Demo published to pr-media
  f03ebd1 (`184-board-sync/184-board-sync.gif`, `.webm`); Lead checked frames for AC2 and AC4 again.
- PR #197 into dev (Owner decision depth; owner merges after creating `PROJECT_BOARD_TOKEN`). Board:
  Agent Review, Human Review Pending. Progress comment posted on #184.
- Roster this session: Lead only (doc and rule edits, no code change). Dispatches: 0. Total: 4.
