# Verification: #296 Choose the prompted or the tuned persona by a setting

QA, 2027-01-02, on `feature/296-persona-setting` at d0e4311, compared with `origin/dev` at b0f4c78. Everything is
synthetic. Nothing was sent to a cloud service, and no Terraform plan or apply was run against one.

**Result: PASS, with one limit on criterion 3.** With no setting, every request is the same as on `dev`. With `tuned`,
only the address of the persona's request changes. The service can't tell at startup that a well-formed number names no
endpoint. No production code needs a change. The runbook has four small gaps, listed at the end.

## Commands

| Where | Command | Result |
|---|---|---|
| `services/session` | `uv run pytest -q` | PASS: 2901 passed, 4 skipped, 9 deselected (`live`). Before QA's 41 new tests: 2860 passed |
| `services/session` | The same on Python 3.12, which CI uses | PASS: 2901 passed, 4 skipped |
| `services/session` | `uv run ruff check .` and `uv run mypy .` | PASS: 137 files |
| Repo root | `terraform -chdir=infra/session-grading validate` and `test` | PASS: 26 of 26 |
| Repo root | `terraform fmt -check -recursive infra/session-grading` | PASS |
| Repo root | `python -m unittest discover -s infra/session-grading -p "test_*.py"` | PASS: 45 |

## Acceptance criteria

`dev` is `tests/test_persona_backend.py`. `qa` is `tests/test_qa_persona_backend.py`. Both run with
`uv run pytest tests/test_persona_backend.py tests/test_qa_persona_backend.py`.

| AC | Test or check that proves it | Command | Result | Evidence |
|---|---|---|---|---|
| 1. With no setting, every request is the same as today | Comparison with `dev` (below). `dev::test_r1_r5_*`, `qa::test_whole_sessions_*` | pytest, as above, and a throwaway comparison script | PASS | 406 requests in 226 calls to the service. Address, headers, body, timeout, answer, log lines and grading record are all equal |
| 2. With `tuned`, only the persona call changes | The same comparison. `dev::test_r2_*`, `qa::test_whole_sessions_*`, `qa::test_a_bad_answer_*`, `qa::test_the_speech_routes_*`, `qa::test_the_conduct_checks_second_try_*` | The same | PASS | 138 of the 406 requests differ, all from the persona, and only in the address. The 142 conduct checks and 8 grading calls are equal |
| 3. A wrong or missing endpoint stops the service at start, with a clear message | `dev::test_r4_*`, `dev::test_r3_*`, `qa::test_a_refused_setting_*`. The real server was also started with four refused settings | The same, and `uvicorn cst_session.main:app_factory --factory` | PASS, with a limit | Exit code 1 each time. The message names the setting and hides its value. No cloud client is created first. **Limit:** a number with the right shape that names no endpoint does start |
| 4. Changing the setting back is the whole rollback, and the runbook says how | `dev::test_r1_r5_*` and `qa::test_whole_sessions_*` with a leftover number, `qa::test_a_running_session_carries_on_*`. Terraform check in a scratch copy (below) | pytest and `terraform test` | PASS | Going back gives the first set of settings again. A session started with one persona carries on with the other. Runbook section 7 says how |

**The limit on criterion 3.** Startup makes no network call, so it can't check that the endpoint exists. If the number is
wrong, each turn fails with `persona_unavailable` (503), and the log says `persona_http_error` with status 404. The
runbook's made-up session after the switch would show it.

## The questions, one by one

1. **No setting.** The same script ran the whole service from `dev` and from this branch. It covered typed and spoken turns, both
   released scenarios, four turns in a row, a warning, both kinds of ending, live grading, a second end, the speech
   bench and 25 kinds of bad persona answer. The results were equal with no setting, with `prompted`, and with a
   leftover number, even a junk one. The one addition is the startup log line `persona_backend_prompted`.
2. **`tuned`.** Only the address changes. The persona still gets one try and 12 seconds. Blocked, empty and cut-off
   replies, and every error code, are handled the same way. The voice and bench routes give the same answers.
3. **Mixed settings.** 78,120 mixes were tried. Only these start: no setting or exactly `prompted`, with any number; and
   exactly `tuned` with 1 to 20 plain digits in the development project, in `us`. All others are refused, including
   `TUNED`, `tuned` with a space, and an empty `CST_PERSONA_BACKEND`. With `tuned`, a bad model name is still refused,
   because the conduct check needs it.
4. **Leaks.** No message showed a value in any mix. No log line held the endpoint's number or anything a student or a model said,
   even with debug logging on.
5. **`endpoint_url`.** The model is now checked before the location. Only the message differs, and only when both are
   wrong. Nothing starts or stops differently. It can't matter to the conduct check, which gets the same settings after the persona.
   The harness refuses any model but the pinned one before it gets that far.
6. **Terraform.** In a scratch copy with a made-up number, `tuned` added `CST_PERSONA_BACKEND` and
   `CST_PERSONA_TUNED_ENDPOINT` to `session`. Nothing else in the 35 planned resources changed, apart from random values
   that the mock provider makes up on each run. `grading` got no new setting. Going back removed both. `tuned` was refused in
   another project, and with each of 8 badly shaped pins. The harness still read the right model and location.
7. **Runbook.** The steps match what Terraform does. The gaps are below.

## Tests QA added

`tests/test_qa_persona_backend.py`, 41 tests. The author's tests cover one good turn. These cover whole sessions with live
grading, bad answers, the deadline, the conduct check's second try, a switch during a session, startup through the
real entry point, the voice and bench routes, the logs, and the harness's pins.

15 deliberate mistakes were made in a scratch copy, and these tests caught all 15. The author's tests caught 6 of them.

## Gaps in the runbook, section 7

None of them blocks the merge, because Terraform refuses `tuned` today. They should be closed before #297 uses these steps.

- **Later plans.** It doesn't say that every later plan needs `"-var=persona_backend=tuned"`. Section 6.3 says so for live
  grading. The full plan commands in 6.3 and in `accounts-iam-rollout.md` don't have it, so a routine apply would quietly
  bring back the prompted persona.
- **Switching back.** It gives no expected result. The line under "Rollback" says only "plan without `persona_backend`".
  A plan that also leaves out the live flags removes the signing key and the three grading settings, and the service then
  can't start. "Expect two settings removed from `session` and nothing else" would catch that.
- **The image.** It doesn't say that the live session image must include #296. An older image ignores both settings and
  runs the prompted persona with no error. The log check in the steps does catch this.
- **"One made-up session with each persona."** After the switch only the tuned persona runs. It probably means each scenario.

## Not verified

- A real call to a tuned endpoint. None exists before #297, so the address format is checked only against the plan.
- A real Terraform plan against the development project. Only the owner runs those.
- The demo. The Lead recorded and published it.

## Changed after QA (lead)

- The four runbook gaps are fixed, and the governance record names the pin and the switch.
- New rule R8: `tuned` is refused while a crisis scenario is released.
  `test_r8_tuned_is_refused_while_a_crisis_scenario_is_released` failed before the change and passes now.
- CI's tests now fail if Terraform's development-only check is removed.
- 2,902 tests pass, 4 skipped. `ruff`, `mypy`, `terraform validate` and all 26 Terraform tests pass.
