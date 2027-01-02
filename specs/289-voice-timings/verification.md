# Verification: #289 voice timings, the code part

Checked on 2027-01-02, branch head `966782a`, against `dev` at `1eae411`. No cloud service was called.

**Result:** both acceptance criteria in this part pass. At `966782a` one requirement, R5, was only partly met: the script
didn't count every kind of failed turn. That is fixed, see the end. No wrong number got into the percentiles.

## Acceptance criteria and requirements

The commands run from `services/session`.

| Criterion | What proves it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. The log line has numbers and fixed names only | `test_the_voice_line_carries_both_times_and_no_words`, `test_a_voice_turn_logs_numbers_only` | `uv run pytest -q tests/test_turn_timings.py tests/test_voice_turn_api.py` | PASS | The full list of fields is checked. The student's words and the reply aren't in the logs |
| AC2. The percentiles are tested on made-up lines | `tests/test_voice_timings.py`, `tests/test_qa_voice_timings.py` | `uv run pytest -q tests/test_voice_timings.py tests/test_qa_voice_timings.py` | PASS | For 30 turns, p50 is the 15th value and p95 the 29th |
| AC3. The run is recorded | The owner's step | none | Not in this part | |
| AC4. The owner has decided the PA-2 target | The owner's step | none | Not in this part | |
| R1. The line has each call's own time | `test_the_calculated_total_is_what_one_after_the_other_really_takes` | `uv run pytest -q tests/test_qa_voice_timings.py` | PASS | Exact in five timings, including a slow check, a slow persona and a tie, each with and without a warning |
| R2. Numbers only, and the times never reach the app | AC1's tests, `test_the_times_never_reach_the_app` | as AC1 | PASS | Answers are the same as on `dev` in all 861 compared cases |
| R3. An unspoken reply has no speech time | `test_a_reply_that_was_not_spoken_is_left_out_by_the_script` | as R1 | PASS | The real log line is counted as left out |
| R4. p50 and p95, measured and one after the other | The R1 test | as R1 | PASS | The calculated total equals a real run of one call after the other |
| R5. It says how many turns failed or were left out, and prints only numbers from the file | `test_a_call_that_fails_is_counted_once_and_never_timed`, and 29 odd files tried by hand | as R1 | **PARTLY** | It printed only numbers from every file. Some failed turns aren't counted, see below |
| R6. The steps are written down, and the log command was tried | The steps run in Windows PowerShell 5.1 with a stand-in for `gcloud` | as written in `voice-latency.md` | PASS | The local steps work as written. The lead tried the real command; this check didn't |

## Is everything else the same as on `dev`?

Yes, apart from two log lines. 861 made-up turns (416 typed, 445 spoken) ran on both versions with exact, simulated time.
They cover both finishing orders, warnings, endings, each failure of the check, persona and speech, the 26 s limit, the
session time limit and a full session. Answers, signed states, what each call was sent, timing and all other log lines
were the same. The differences:

- `voice_turn` has `conduct_ms`, its `persona_ms` is now the persona alone, and `tts_ms` is missing when nothing was spoken.
- `voice_turn_conduct_ended` has `duration_ms` where it had `persona_ms`. The value is the same.

`dev`'s own tests were also run against this code: 2,900 pass and 3 fail, all expected. One lists the exact log fields,
one compares the logging copies with `dev`'s, and one builds a turn without the two new times.

## Is the calculated total right?

Yes. The same turns also ran on the version before #287, which really made one call after the other. In all 64 spoken
turns that the script would time, "measured plus the faster call" matched that version's total to the millisecond.

It can't show:

- whether the two calls slow each other down when they run together
- that a turn over 26 s in the old order would have failed instead of finishing late
- turns that failed or ended, because they have no total
- the app as it was in December. If #288 and LOW thinking are live, both totals include them

## What was found

1. **Some failed turns aren't counted (R5).** The script says each failed turn writes exactly one of three lines. These
   write none of them, and the log command doesn't fetch what they do write: nothing heard, out of session time or turns,
   text that isn't a valid turn, a busy service, an unexpected error, and audio or a scenario that is refused. A conduct
   ending isn't counted either. So the counts can add up to fewer than 30 with no reason given.
2. **One failed turn can be counted twice,** if the check fails and the 26 s limit then passes while the persona call is
   still stopping. It took a made-up call that needed 3 s to stop, so it is very unlikely live.
3. **Three kinds of odd file end in a Python error** instead of a plain message: an event name that is a list or an
   object, a whole number of 309 to 4,300 digits, and very deep nesting. None of the file's words are printed. `gcloud`
   doesn't write such files.
4. **The total starts after the sign-in and approval check.** A check slowed to 0.4 s added nothing to `total_ms`. The
   steps don't say this.
5. **The steps leave three things open:** which scenario to use, whether to repeat a turn that fails, and noting which
   persona setting (#296) was live.

## Checks

- Session: 2,962 tests pass, 4 skipped, including 22 new ones. `ruff` and `mypy` are clean.
- Accounts: 802 pass, 38 skipped. Grading: 861 pass, 15 skipped. Both are clean in `ruff` and `mypy`, and the three
  logging copies are identical.
- 26 deliberate mistakes were tried. The existing tests missed 5 of the first 18: a wrong check time when the persona is
  slower, a wrong total, decimal times, and two on the ending line. The new tests catch those 5. Each of the 26 is now caught.
- No screenshots, because nothing a student sees changed.
- Not checked: the live log command, and the figures for the 26 December turns.

## Changed after QA (lead)

- **1, fixed.** The script counts every turn that writes a line, by reason, and the log command fetches those lines. A turn
  refused for its audio, its scenario or its text still writes none, so the steps tell the owner to check the total.
- **2, stated** in the script. It is too rare to handle.
- **3, fixed.** All three odd files now get the plain message, or are ignored line by line.
- **4 and 5, fixed** in the steps. They also say that the calculated total isn't the December app.
- The real log command was run on the development project, read-only, and its file read by the script. The 26 December
  turns were all spoken, and the logs show no failed turn.
