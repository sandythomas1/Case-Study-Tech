# Verification — 265-persona-reply-cut (Issue #265)

QA, 2026-12-20, branch `feature/265-persona-reply-cut` (uncommitted tree on `origin/dev`). Commands run
from `services/session`. No cloud or model calls: every persona call goes to `httpx.MockTransport` with
a synthetic reply.

## Acceptance criteria

| AC | Test(s) or evidence | Command | Result | Evidence |
|---|---|---|---|---|
| 1. Request-shape tests prove LOW thinking and the 1024 cap, and still reject any other key or value | `test_agent_platform.py::test_t4_body_has_three_keys_and_no_banned_key`, `::test_t4_generation_config_is_closed` (6 cases), `::test_t4_request_model_refuses_extra_keys` | `uv run pytest -q tests/test_agent_platform.py` | PASS | The sent body's `generationConfig` is exactly `{candidateCount: 1, maxOutputTokens: 1024, temperature: 0.8, thinkingConfig: {thinkingLevel: LOW}}`. The model refuses `maxOutputTokens` 400 and 8192, `thinkingLevel` HIGH, `thinkingBudget`, `candidateCount` 2 and an unknown key. Mutations below: cap back to 400, `thinkingConfig` dropped, and `thinkingLevel` widened to LOW or HIGH each fail a test. |
| 2. A mid-sentence `MAX_TOKENS` reply ends at its last full sentence | Lead: `::test_265_max_tokens_reply_ends_at_last_full_sentence` (6 cases), `::test_265_stop_reply_is_never_trimmed`. QA: `test_qa_persona_reply_cut.py::test_qa_265_cut_reply_ends_at_last_full_sentence` (10 cases), `::test_qa_265_stop_reply_is_shown_whole` (4 cases) | `uv run pytest -q tests/test_agent_platform.py tests/test_qa_persona_reply_cut.py` | PASS | Curly quotes, an abbreviation in an earlier finished sentence, newlines, runs of spaces, a no-break space, a trailing emoji, `?!`, `...` and `(okay.)` all end at the last full sentence. A `STOP` reply is shown whole, punctuation or not. **Gap found by QA, fixed by the lead:** a title inside the cut sentence ("It's hard. I saw Dr. Lee and he") used to show "It's hard. I saw Dr.". `_SENTENCE_END` now skips a period after a whole-word title (Mr, Mrs, Ms, Dr, Prof, St). `test_qa_265_title_abbreviation_is_not_a_sentence_end` (4 cases, xfail marker removed) passes, and the demo's AC2 shows the fixed case. |
| 3. A `MAX_TOKENS` reply with no full sentence becomes the retryable persona failure | Lead: `::test_265_max_tokens_reply_without_a_full_sentence_is_bad_reply` (3 cases). QA: `::test_qa_265_cut_reply_without_a_full_sentence_is_bad_reply` (3 cases) | same | PASS | A long unpunctuated reply, `$3.50` (decimal point is not a sentence end), `Version 2.0`, `e.g.the` and a lone emoji each raise `PersonaUnavailable(PersonaFailure.BAD_REPLY)`, the same code `lifecycle._reply` already logs and raises for an unusable reply (`lifecycle.py:604`). |
| 4. Session tests, lint and type checks pass | Whole session suite, including the conduct adapter (`test_conduct_agent_platform.py`) and the persona harness (`test_harness_*.py`), which import from the changed module | `uv run pytest -q`; `uv run ruff check .`; `uv run mypy .` | PASS | 2802 passed, 4 skipped, 9 deselected (`live`) after the title fix (QA's run before it: 2798 passed, 2 xfailed). Before the QA file: 2781 passed, 4 skipped, 9 deselected. Conduct plus harness: 544 passed. ruff "All checks passed!". mypy "Success: no issues found in 133 source files" (132 before the QA file). |

## Mutation check

Run against `tests/test_agent_platform.py` and `tests/test_qa_persona_reply_cut.py`. The module was
restored from a copy after each mutation, and `sha256sum -c` matched the original afterwards.

| Mutation | Result |
|---|---|
| Cap back to 400 (`MAX_OUTPUT_TOKENS` and the `Literal`) | 2 failed |
| `thinkingConfig` removed from `GenerationConfig` | 1 failed |
| `thinkingLevel` widened to `Literal["LOW", "HIGH"]` | 1 failed |
| Trim every reply, not only `MAX_TOKENS` | 5 failed |
| No trimming at all | 21 failed |

## Other checks

- R5: `git status` shows only `persona/agent_platform.py` and its test changed under `services/`
  (plus the QA test). The diff touches only the generation config and `_parse_reply`. Model pin,
  region, prompts, filters and `PERSONA_DEADLINE_S` are unchanged.
- The governance doc bullet in `docs/decisions/agent-platform-governance.md` matches the code.

## Demo

`specs/265-persona-reply-cut/demo/265-persona-reply-cut.gif` (about 28 s, 3.6 MB, AC1-AC4; + `.webm`): a transcript of
`e2e/reply_demo.py`, which drives `AgentPlatformPersona` on `httpx.MockTransport` with synthetic
replies, plus the test runs above. See `e2e/README.md`.
