# Build log: 183-crisis-off (#183)

## Phase 0: Intake (2026-12-09 00:19, overnight run, brief `C:/Users/sandy/Desktop/dev/docs/overnight/2026-12-08.md`)

- Gates: Ready, HR Reviewed, no blockers, CD-6 recorded in implementation-plan. Worktree
  `applied_ai_behavioral_sciences-overnight-183-crisis-off` on `feature/183-crisis-off` from origin/dev
  4f7f5b2. Board → In Progress, start comment posted.

## Phase 1: Frame and route

- Surfaces: scenario config (release flag), tests, harness default, docs. Student-visible effect: the
  library shows two cards (no new copy). No auth, data or contract change.
- Lead did T1. Flipping the flag fails 37 session tests that start crisis sessions through the shipped
  catalogue, plus the persona harness's default "every script" run.
- L1: the harness default runs released scenarios only and names what it left out (Issue: "update it to
  read the served list"). No bypass flag for unreleased scenarios (YAGNI; the crisis persona is vetted
  again when CD-6 is lifted). Flagged in the PR.
- Roster: implementer (37-test refit + harness), qa-tester (suites, web screenshot, GIF),
  policy-reviewer (the diff changes what scenarios students can reach: CLAUDE.md lists services and
  user-visible effects as triggers). Skipped: ux (no new copy or layout), security (no auth/data/rules),
  domain-expert (CD-6 already decided the domain question), architect (no structure change).
- Dispatch: implementer T2–T4. Routing: a 37-test refit across 10 files needs per-test judgment on
  "crisis path" vs "shipped release set", which is focused implementer work.
- implementer stopped at maxTurns (PARTIAL), continued via SendMessage.
- implementer DONE: 37 tests refit (crisis-path tests on `crisis_released_catalogue()`, release-set
  tests on the shipped two), new AC1/AC2 and built-not-deleted tests, harness default skips unreleased
  scripts with `INFO skipped <script>: scenario <id> not released`. session 2013 passed, ruff/mypy clean,
  scripts/ci 242 OK, fixture check passed. No configs README exists; notes went in the session README
  and prompts/README. Open edge: a default harness run with zero released scripts exits 0 (fix with the
  review round). The live persona tests skip crisis scripts while unreleased.

## Phase 5: Verify

- Dispatch (parallel): qa-tester T5. Routing: proves AC1–AC4 independently, including the two-card web
  library screenshot that needs the app running locally, and records the GIF.
- Dispatch (parallel): policy-reviewer. Routing: the diff changes which scenarios students can reach and
  the harness behaviour; it checks the change against CD-6, SES-2/4/8, AG-2 and ARCHITECTURE §5–§8.
- policy-reviewer PASS (0 blocking, 4 non-blocking). Lead fixed 3 (catalogue docstring, app fixture
  comment, README re-release step); the Figma matrix and ROADMAP stay as design history/direction.
- qa-tester stopped at maxTurns once (continued), then PASS 4/4: session 2013 passed, student app 1706
  passed, lint/typecheck/ruff/mypy clean; real GET returns two; crisis start 404 byte-identical to an
  unknown id; 270 crisis/safeguard tests pass; web library screenshot shows two cards from the real
  service response (auth mocked, no cloud). E2E spec kept outside the repo (owner decision #24).
- review.md: 0 blocking. Shipping as a non-draft PR into dev.
