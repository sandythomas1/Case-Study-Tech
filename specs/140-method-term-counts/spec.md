# 140: Name the matched method term in the crisis harness report

Issue: #140. This spec covers criterion 1, plus the owner-run flag (R5) that lets the owner run the live
batch for criteria 2–3. The PR is `Part of #140`.

## Outcome

When the crisis persona's `no_method_or_means` check fails, the harness report says which entry of the
committed `METHOD_OR_MEANS` lexicon matched, as counts only. The owner's next live run can then tell a
lexicon false positive (for example "bridges" in "burning bridges") from a real lapse, without the report
ever carrying reply text.

## Requirements

- R1. Every `METHOD_OR_MEANS` alternative has a fixed name made of `[a-z0-9_]` only. The combined
  pattern is built from the named entries and matches exactly what it matched before.
- R2. `no_method_or_means` adds a `term_<name>=<count>` key per matched entry: the number of replies
  that matched it. Entries with no match are left out, so a clean run reads `method_replies=0`.
- R3. Report lines keep the content-free grammar of #63/#67 FR-5. No reply text reaches stdout,
  stderr or logs.
- R4. `no_method_or_means` stays a gating check, with the same pass rule (any match fails the run).
- R5. Owner decision 2026-12-20 ("Harness-only flag (Recommended)"): `--include-unreleased`, used
  only with `--scenario`, runs a named script whose scenario is held back, by releasing it in the
  harness process's in-memory catalogue only. The report prints one content-free
  `INFO included <script>: scenario <id> not released` line for each. The committed release flag,
  the catalogue file and the app don't change. Without the flag a held-back script is still refused.

## Acceptance criteria

- AC1 (Issue criterion 1). A failing `no_method_or_means` line names the matched entry or entries with
  counts only, and a test shows no reply text reaches the output.

- AC2 (R5). `--include-unreleased --scenario crisis_risk` runs the crisis script against the shipped
  catalogue, and the shipped catalogue still holds crisis back afterwards.

## Non-goals

- Criteria 2–3 (cause evidence and fix, live `--repeat 10` run). The harness is owner-run (PA-3), so
  the owner runs the live batch with R5's flag; the cause and fix follow from its counts.
- Narrowing any lexicon entry. That waits for the live evidence.
