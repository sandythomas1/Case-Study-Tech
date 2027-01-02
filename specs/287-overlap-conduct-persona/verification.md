# Verification: #287 Conduct check and persona together on a spoken turn

QA, 2027-01-01, on `feature/287-overlap-conduct-persona` at fc05b37, compared with `origin/dev` at 81ada20. Everything is
synthetic. Nothing was sent to a cloud service.

**Result: PASS.** Every outcome matches the old order, whichever call finishes first. The only differences come from the
turn being faster, plus one harmless timing case (below). No model call outlives its turn.

## Commands

From `services/session`:

| Command | Result |
|---|---|
| `uv run pytest -q` | PASS: 2826 passed, 4 skipped, 9 deselected (`live`). Before QA's 4 new tests: 2822 passed |
| `uv run ruff check .` | PASS |
| `uv run mypy .` | PASS: 135 files |
| `tests/test_lifecycle_overlap.py`, 20 runs, then 20 more with `test_qa_overlap.py` | PASS: 40 of 40 |

## Acceptance criteria

`overlap` is `tests/test_lifecycle_overlap.py`. `qa` is `tests/test_qa_overlap.py`. "Comparison" is the old-and-new run
described below.

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| 1. Both calls run at once, and the turn takes about as long as the slower one | `overlap::test_r1_both_calls_are_in_flight_at_once_on_a_spoken_turn`; comparison | `uv run pytest tests/test_lifecycle_overlap.py` | PASS | With 2 s and 4 s calls plus 2 s of speech work, a turn took 8 s before and 6 s now (simulated clock) |
| 2. Same outcome as today after an ending, a warning, a failed check, a persona failure and a deadline, in both orders | `overlap::test_r5_*`, `test_r3_*`, `test_r4_*`, `test_r6_*`; comparison | same | PASS | 393 spoken cases and 24 deadline sweeps through the voice route. Differences are listed below |
| 3. No reply text in a response, signed state or log when the check ends the session or fails | `overlap::test_r3_*`; `qa::test_a_reply_that_came_first_never_leaves_the_voice_route` | `uv run pytest tests/test_lifecycle_overlap.py tests/test_qa_overlap.py` | PASS | No marker text in any body, signed state, log line or asyncio message |
| 4. No call keeps running after the turn has answered | `overlap::test_r6_*`; `qa::test_stopping_the_real_persona_call_releases_it_and_the_next_turn_works` | same | PASS | No model call running at the answer in any case. After a deadline, only the grading-record write may still finish, on purpose, as before |
| 5. Text turns still run the check first | `overlap::test_r7_a_text_turn_starts_the_persona_only_after_the_check_clears`; comparison | `uv run pytest tests/test_lifecycle_overlap.py` | PASS | 60 text cases: same answers, logs, call counts and times. The persona never started after an ending or a failed check |

## How the old and new orders were compared

The same script ran `origin/dev`'s service and this branch's, through the real HTTP routes, on a simulated clock. It
compared status codes, bodies, headers, signed states, grading records and log lines. Timing numbers were left out. The
scripts were throwaway and are not in the repo.

- **453 cases, 393 spoken and 60 typed.** Each verdict, each persona failure, invalid replies, a state too large to sign, record-write failures,
  the session's time running out, and the real 26 s deadline. Each ran with the check first, the persona first, and a tie.
  424 were identical. The other 29 differ only because the turn is faster: 8 now answer before the session's time runs
  out (was 409), and 21 now answer before the 26 s deadline (was 504).
- **The deadline at every step.** In 24 cases it fired at each event-loop step in turn. No grading record was lost and
  nothing leaked. 22 cases had exactly the same possible outcomes. In the other 2, the deadline can land in the instant
  between a failed check and the persona call stopping. The student then gets 504 `speech_timeout`, not 503
  `conduct_unavailable`. The app lets the student retry after either one.
- **On a real local server.** When a client hangs up, the turn finishes on its own, as before, and the next turn works.
  Two students speaking at once, 5 rounds: one got their own reply, the other's session ended, and nothing crossed over.
- **Deliberate mistakes.** Eleven were put into a scratch copy. The overlap tests caught nine, and older tests caught the
  other two.

## Does stopping the persona call hurt the shared HTTP client?

Not in normal use. The real adapters ran against a local server with only 2 connections allowed. 80 turns had
their persona call stopped, before or during its answer. Every connection was released, and the next turn worked.

Two small limits, neither blocking:

- **A bug in the HTTP library (`httpcore` 1.0.9).** If a stop lands in one of a few single event-loop steps, while the
  library takes a lock, that connection slot stays taken until the instance restarts. Stops during network waits are
  safe. It isn't new: the conduct check's backup request and the deadlines already stop calls this way. This change adds
  stops on endings and failed checks. An instance has 100 slots per client, so running out is very unlikely.
- **Fetching the access token runs in a thread, which can't be stopped.** If the check fails during a slow fetch, the
  fetch finishes after the turn has answered. No persona request follows it. The old order had the same limit.

## Not checked

- Live speed, the real model, and Cloud Run. Timing the live turns is #289.
- The student app. This change doesn't touch it, and the demo was already recorded.
- A connection that fails during its secure (TLS) set-up, beyond one test: after a stop there, the socket closes only when
  Python cleans it up.
- The 4 skipped tests, which need the Firestore emulator, and the 9 `live` tests, which call the real providers.
