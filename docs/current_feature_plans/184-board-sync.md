# Move an Issue to Done in Dev when its PR merges into dev (#184)
Branch: feature/184-board-sync · Lead run: 2026-12-10 00:25 (overnight) · Status: ready (owner decisions 1A, 2A on 2026-12-10; PR into dev, owner merges)
Intent: a merge into dev moves each `Refs #n` Issue to Done in Dev with a comment; never backwards, never
past Done in Dev; readable failure on a missing token or an Issue off the Project.
Change surfaces: CI (new workflow), a repository secret, board conventions.
Likely touch points: .github/workflows/board-sync.yml, scripts/ci/board_sync.py, scripts/ci/tests/,
docs/PROJECT_BOARD.md, docs/CI.md
Coordination: none (no other plan touches .github/ or PROJECT_BOARD.md).
