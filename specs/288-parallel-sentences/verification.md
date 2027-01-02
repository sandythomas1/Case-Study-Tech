# Verification: #288

QA, 2027-01-01, commit `f9a888b` plus `tests/test_qa_parallel_speech.py`. Commands run from `services/session`. No
cloud service was called, and `make_speech_samples` was not run against Google.

## Acceptance criteria

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| 1. Several sentences are synthesized in parallel, in the right order, with tests | `test_qa_parallel_speech.py`: `test_a_turn_gives_the_audio_of_one_whole_call_in_the_time_of_a_part`, `test_every_order_of_finishing_gives_the_same_audio`, `test_full_turns_at_once_keep_their_own_audio_and_the_call_limit`. `test_voice_parallel_speech.py`: the `r1` and `r4` tests | `uv run pytest -q tests/test_qa_parallel_speech.py tests/test_voice_parallel_speech.py` | PASS | Through the real route, three sentences take the time of one, and six take two rounds of four. The audio equals the audio of one whole call, byte for byte, in 40 random finishing orders. Four full turns at once open 16 calls, and each turn gets its own audio. |
| 2. One failed sentence gives the reply as text, never half in speech | `test_one_bad_part_gives_the_reply_as_text_and_the_next_turn_works` (16 cases), `test_a_late_part_gives_text_one_second_before_the_deadline`, `test_a_google_part_of_an_odd_length_never_shifts_the_ones_after_it`, and the `r5` tests | same | PASS | A part that fails at once, fails mid-stream, times out or is silent gives status 200, the whole reply as text, a usable state and no audio. A late part gives up at 25 s, inside the 26 s deadline. |
| 3. The owner has listened to at least 3 joined replies and accepts how they sound | None. Only the owner can do this | `uv run python -m scripts.make_speech_samples --quota-project <dev project id>` (owner) | **OPEN** | Not done yet. No test can judge how a join sounds. Don't deploy before it is done (R7). |
| 4. The number of characters sent doesn't grow | `test_random_replies_keep_every_word_in_order`, `test_a_turn_gives_the_audio_of_one_whole_call_in_the_time_of_a_part`, `test_r2_a_reply_sends_no_more_characters_than_it_has` | same | PASS | In 3,000 random replies the parts never hold more characters than the reply, and no word is lost, repeated or moved. |

**3 of 4 are proven. Criterion 3 stays open.**

Whole suite: 2897 passed, 4 skipped, 9 deselected (`live`). It was 2854 before the 43 QA tests. `ruff check` and `mypy`
pass. Coverage was not measured: the project has no coverage tool.

## What was checked beyond the criteria

The comparisons ran in throwaway scripts. They loaded `voice.py` from `origin/dev` (`9ccc19f`) next to the new one.

**1. Is the turn the same, apart from speed?** Yes, with three differences. 54 turns went through the route on a
simulated clock, old and new. They covered one to six sentences, every kind of failure at each position, a slow persona
around the deadline, a warning, an ending and a client that hung up. Status, body and logs (times aside) matched in 51. The others:

- **A reply with no audio (2 turns).** The body is the same. The log line is now an error with the code
  `speech_unavailable`. It was a warning with no code.
- **A persona that took 23 s (1 turn).** The reply is now spoken. Before, speech ran out of time and it came back as
  text.

A hang-up changes nothing: old and new both finish the turn, and the student's next turn is refused (503) until then.
This was also run on a real local `uvicorn` server.

**2. Can the audio be out of order, half a reply, or an odd length?** No case found. 4,000 more random replies with
random timing all gave the right audio. Both speech adapters refuse a part with an odd length, so all the audio is
dropped.

**3. Does a speech call outlive the turn?** No.

- A turn was stopped at 594 different moments. No call or task was left, and the student could start again each time.
- The real Google adapter ran over real local TLS connections. Parts were refused, left hanging or cut by the deadline.
  When checked 0.05 s after the reply, every unfinished speech connection was closed and the pool had nothing waiting.
- If a provider were slow to close a call, the turn would wait for it, up to the 26 s deadline. Google's adapter closed
  at once.

**4. Where does the splitter go wrong?** It never loses a word. It can pause in the middle of a sentence, but only when
there are at least 40 characters on each side:

| Text | Split | Matters? |
|---|---|---|
| "... are you okay?" Maya said | before "Maya" | Yes, a little. A client may quote a friend or a parent. |
| my U.S. History class; eight a.m. Mondays | after "U.S."; after "a.m." | Yes, a little. Both fit a student's life. |
| J. R. Smith; Maria T. Lopez | after the initial | Rare. The personas seldom give full names. |
| e.g. Chemistry; i.e. I quit; vs. Tech; Mt. Hood; No. 5; Jan. 5 | after the period | Rare in speech. |
| 1. Chemistry. 2. Sleep. | after "1." | Rare. The prompts ask for one to three spoken sentences. |
| fine. . . I do; fine…. I do | at the dots | Rare. "..." and "…" are handled. |

These are sound problems only, and none blocks. One small rule in `_is_a_pause` would fix the initials, "U.S.", "a.m.",
"e.g." and "i.e.": don't break after a single letter and a period. How often real replies hit these is unknown, because
no real replies were used. None of the three owner samples contains one.

These work well: "?!", closing quotes, newlines, emoji, prices, times, "Dr. Lee" and "St. Clair". A reply with no
punctuation, one very long sentence, and Chinese text stay whole, so they are as slow as before.

**5. Is the cut-off reply (#265) unchanged?** Yes. The pattern is identical. Old and new gave the same result for
200,000 random texts and 60,000 parsed replies.

**6. Is reply text ever logged?** No. `test_no_log_or_loop_message_holds_the_reply_when_every_part_fails` uses a
provider whose own errors hold the sentence, with asyncio's debug mode on. Nothing said appears in the logs, the error
body or asyncio's messages.

## Do the QA tests catch mistakes?

15 deliberate mistakes were made in a copy of the service, such as joining in finishing order, keeping the good parts,
not stopping the other calls and losing the last part. All 15 failed at least one QA test. On the old code 30 of the 43
pass, which is the behavior that should not change, and 13 fail.

## Not verified

- How a join sounds, and the real time saved (#289).
- Google's limit on requests per minute for this voice. A turn now makes up to one call per part, four at a time.

## Demo

Already recorded and published by the lead: `demo/demo.gif`. Nothing on screen changed, so there are no screenshots.

## Changed after QA (lead)

- The rule QA suggested is in: no break after a single letter and a period. It covers "J. R.", "U.S.", "a.m.", "e.g." and
  "i.e.", with three new test cases and one more deliberate mistake caught. The other rows in the table above stand.
- `make_speech_samples.py` no longer imports from the bench clip script, and its cost is corrected to about $0.03.
- After merging `dev` (#287): 2,926 tests pass, 4 skipped. `ruff` and `mypy` pass.
