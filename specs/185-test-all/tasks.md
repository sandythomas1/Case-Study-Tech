# Tasks: 185-test-all

Status: done (AC1 rules-suite rerun pending, see review.md #1)

- [x] T1 @implementer Parsers (pytest, jest, node:test, terraform test, unittest) as pure functions with unit tests in `scripts/ci/tests/` (FR-2, FR-3, AC4).
- [x] T2 @implementer `scripts/test_all.py`: suite registry, tool detection (`shutil.which`), subprocess with arg lists, timing, table, exit code, `--only` (FR-1..FR-5). Unit tests for registry, tool-missing path, exit-code rules, `--only` validation with a fake runner.
- [x] T3 @implementer `docs/CI.md` section "Run every suite locally" (FR-6).
- [x] T4 @qa Real runs for AC1–AC3 (full run; a temporary failing test that is reverted; PATH without terraform), `verification.md`, transcript demo GIF per pr-demo.
