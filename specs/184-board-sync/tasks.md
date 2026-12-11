# Tasks: 184-board-sync
Status: done (owner decisions 1A and 2A, 2026-12-10)

- [x] T1 @implementer: `scripts/ci/board_sync.py` (stdlib): Refs parser, forward-only status rule, GitHub client (GraphQL + REST), run summary, exit codes. FR-2..FR-6.
- [x] T2 @implementer: `scripts/ci/tests/test_board_sync.py` unit tests (parser, decision, fake client: move, skip, not on project, missing token, under-scoped token, no Refs). FR-2..FR-6.
- [x] T3 @implementer: `.github/workflows/board-sync.yml` (pull_request closed on dev, merged only, pinned actions, least permissions, secret via env). FR-1, FR-7. zizmor pedantic clean.
- [x] T4 @implementer: `docs/PROJECT_BOARD.md` §2 + owner setup steps; `docs/CI.md` entry. FR-8.
- [x] T6 Lead: `Part of #<n>` rule in `CLAUDE.md` "Git and PRs"; issue-workflow Ship step 7 points at the automatic move (decision 1A).
- [x] T5 @qa: AC evidence (unit tests, local end-to-end run against a stub GitHub API, read-only dry run against the real board), transcript demo GIF, `verification.md`.
