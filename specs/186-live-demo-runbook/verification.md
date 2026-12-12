# Verification: Live-demo runbook (#186)

Date 2026-12-09 · branch `feature/186-live-demo-runbook` · Lead-verified

| AC | Status | Evidence |
|---|---|---|
| AC1 dry run reaches every Update #3 step on the dev web app | **Open (pass 1 waits on the owner)** | Needs the owner to promote dev → staging (staging is 14 commits behind dev, so the deployed library still predates #183) and to create and approve the demo account. Then the Lead records the dry run by attaching Playwright to the owner's signed-in Chrome over CDP, like #20 O7. Pass 2 follows after #35, #36, #68 and #33 merge (owner decision 2026-12-09). |
| AC2 runbook names the owner-only approval step and doesn't automate it | Pass | `docs/runbooks/live-demo.md` §2 step 3. The script uses only GET and no `access/` or Firestore path (demo scene 4). |
| AC3 pre-flight fails clearly when the session service or Gemini is unreachable | Pass | Real runs over the network: `unreachable.py gateway` gives FAIL on accounts, session and library with "no answer after 2 tries" and exit 1; `unreachable.py gemini` gives FAIL on Gemini with "Agent Platform didn't answer" and exit 1. Unit tests cover 401/403/404/5xx hints, cold-start retries, and a missing token. |

## Checks run

- `python -m unittest scripts/ci/tests/test_demo_preflight.py`: 36 tests, OK.
- `python -m unittest discover -s scripts/ci/tests` (the CI job): 351 tests, OK.
- `python scripts/ci/check_synthetic_fixtures.py`: passed.
- ruff (line length 100) and `mypy --strict` on the script and its tests: clean.
- Live `python scripts/demo_preflight.py` against dev: 5/5 PASS (web app 200, accounts 200, session 200 after a cold start, library 401, Gemini model lookup 200).

## Demo

`demo/186-live-demo-runbook.gif` (4.9 MB, 1280 px), recorded by `demo-recording.py` from real runs:
healthy dev → gateway unreachable → Gemini unreachable → the owner-only step → unit tests. Frames
checked: captions match, outcomes visible, no token, no local path.
