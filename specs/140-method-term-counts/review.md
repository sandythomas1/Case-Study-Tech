# Review: 140-method-term-counts

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | policy-reviewer (round 1) | — | CLEAR: `term_<name>` counts meet DAT-1, DAT-7, #67 FR-5 / #63 grammar; gate and pass rule unchanged (R4); CD-6 untouched. | n/a |
| 2 | policy-reviewer (round 2) | BLOCKING | The owner decision behind R5 wasn't recorded on #140, and R5 amends #67 FR-7. | **Fixed**: owner's verbatim answer and the FR-7 amendment (owner-run harness, named `--scenario` plus `--include-unreleased` only) posted on #140 (issuecomment-7898562463). |
| 3 | policy-reviewer (round 2) | Non-blocking | `from dataclasses import replace as with_fields` gets past the name-based write-path guard; others might copy the pattern. | **Accepted with reason**: it writes no file, the import comment says why, and the guard and its tests are unchanged. Teaching `file_writes()` about `dataclasses` imports belongs in a separate change to the guard. |
| 4 | policy-reviewer (round 2) | Non-blocking | Spec scope line said "criterion 1 only". | **Fixed**: scope line names R5. |

No Critical or High security findings. `security-reviewer` wasn't routed: the diff changes no auth, access rules, secrets or student data, and the harness isn't in the service image.
