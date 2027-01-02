# Verification: #296 Choose the prompted or the tuned persona by a setting

QA, 2027-01-02, on `feature/296-persona-setting` at f1a2736, compared with `origin/dev` at b0f4c78. The first check was at
d0e4311. The comparison, the settings and the Terraform check were all run again at f1a2736. Everything is
synthetic. Nothing was sent to a cloud service, and no Terraform plan or apply was run against one.

**Result: PASS, with one limit on criterion 3.** With no setting, every request is the same as on `dev`. With `tuned`,
only the address of the persona's request changes. The service can't tell at startup that a well-formed number names no
endpoint. No production code needs a change. The four gaps found in the runbook are closed.

## Commands

| Where | Command | Result |
|---|---|---|
| `services/session` | `uv run pytest -q` | PASS: 2903 passed, 4 skipped, 9 deselected (`live`). QA wrote 42 of them |
| `services/session` | The same on Python 3.12, which CI uses | PASS: 2903 passed, 4 skipped |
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
| 3. A wrong or missing endpoint stops the service at start, with a clear message | `dev::test_r4_*`, `dev::test_r3_*`, `qa::test_a_refused_setting_*`. The real server was also started with five refused settings | The same, and `uvicorn cst_session.main:app_factory --factory` | PASS, with a limit | Exit code 1 each time. The message names the setting and hides its value. No cloud client is created first. **Limit:** a number with the right shape that names no endpoint does start |
| 4. Changing the setting back is the whole rollback, and the runbook says how | `dev::test_r1_r5_*` and `qa::test_whole_sessions_*` with a leftover number, `qa::test_a_running_session_carries_on_*`. Terraform check in a scratch copy (below) | pytest and `terraform test` | PASS | Going back gives the first set of settings again. A session started with one persona carries on with the other. Runbook section 7 says how |

**The limit on criterion 3.** Startup makes no network call, so it can't check that the endpoint exists. If the number is
wrong, each turn fails with `persona_unavailable` (503), and the log says `persona_http_error` with status 404. The
runbook's made-up session after the switch would show it.

## The questions, one by one

1. **No setting.** The same script ran the whole service from `dev` and from this branch. It covered typed and spoken turns, both
   released scenarios, four turns in a row, a warning, both kinds of ending, live grading, a second end, the speech
   bench and 25 kinds of bad persona answer. The results were equal with no setting, with `prompted`, and with a
   leftover number, even a junk one. The one addition is the startup log line `persona_backend_prompted`.
   **Startup errors** were compared over 1,024 mixes of ten faults (key, grading, model, region, project, speech,
   origins, catalogue, prompts, conduct prompt). Every fault on its own gives the same error as on `dev`, and the same
   mixes start. Two orders changed. A bad catalogue is now reported before a bad model, region or project. A bad
   model is now reported before a bad region. Both need two faults at once, and the service is refused either way.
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
   another project, and with each of 8 badly shaped pins. The harness still read the right model and location. (The bad
   pins and the harness were checked at d0e4311. Since then only comments changed in `main.tf`, and the harness didn't change.)
7. **Runbook.** The steps match what Terraform does.
8. **Crisis guard (R8, added after the first check).** With the real catalogue, `tuned` starts, because `crisis_risk` isn't
   released. 320 mixes of released flags, crisis flags and settings gave no wrong result: `tuned` is refused exactly when
   a released scenario is a crisis one, and `prompted` never is. The real server, with `released = true` in
   the real config file, stopped with a message that names the setting. With it released, a crisis session on the
   prompted persona sends the same requests as on `dev`.

## Tests QA added

`tests/test_qa_persona_backend.py`, 42 tests. The author's tests cover one good turn. These cover whole sessions with live
grading, bad answers, the deadline, the conduct check's second try, a switch during a session, startup through the
real entry point, the voice and bench routes, the logs, the harness's pins, and a released crisis scenario.

15 deliberate mistakes were made in a scratch copy, and these tests caught all 15. The author's tests caught 6 of them.
Six more were made in the crisis guard. These tests caught all six, and the author's caught four.

## The four runbook gaps, section 7

All four are closed at f1a2736.

| Gap at d0e4311 | Now |
|---|---|
| It didn't say that later plans need `"-var=persona_backend=tuned"` | It does, and it names the accounts runbook. That runbook also says to stop if a plan removes a setting |
| Switching back gave no expected result and didn't mention the live flags | It says to keep them, and to expect two settings removed from `session` and nothing else. The scratch Terraform check shows both are true |
| It didn't say that the live image must include #296 | It is now a condition before switching on |
| "One made-up session with each persona" was unclear | It now says one in each released scenario, and that this also shows a wrong number |

## Not verified

- A real call to a tuned endpoint. None exists before #297, so the address format is checked only against the plan.
- A real Terraform plan against the development project. Only the owner runs those.
- The demo. The Lead recorded and published it.

## Changed after QA (lead)

- The four runbook gaps are fixed, and the governance record names the pin and the switch.
- New rule R8: `tuned` is refused while a crisis scenario is released.
  `test_r8_tuned_is_refused_while_a_crisis_scenario_is_released` failed before the change and passes now.
- CI's tests now fail if Terraform's development-only check is removed.
- 2,903 tests pass, 4 skipped. `ruff`, `mypy`, `terraform validate` and all 26 Terraform tests pass.
