# One command runs every test suite (#185)
Branch: feature/185-test-all · Lead run: 2026-12-08 23:40 (overnight) · Status: ready
Intent: `python scripts/test_all.py` runs all suites and prints suite/passed/failed/skipped/duration; non-zero exit on any failure or missing tool ("not run"); `--only`.
Change surfaces: dev tooling only.
Likely touch points: scripts/test_all.py, scripts/ci/tests/, docs/CI.md.
Coordination: none (other agents are on services/grading, voice recovery, calibration).
