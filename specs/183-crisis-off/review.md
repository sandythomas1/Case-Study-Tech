# Review: 183-crisis-off (#183)

Review depth: Standard. Reviewers: policy-reviewer (PASS, 4 non-blocking), QA (see verification.md).
Skipped: security-reviewer (no auth, access rules, secrets or student data), ux-language-advocate (no
new copy or layout; the library already says "Two scenarios are ready." for two).

| # | Source | Finding | Severity | Disposition |
|---|---|---|---|---|
| 1 | policy | `catalogue.py:3` docstring said the MVP ships exactly three scenarios | Non-blocking | Fixed: three configured, a flag may hold one back (CD-3), the MVP releases two (CD-6). |
| 2 | policy | `apps/student/tests/support/scenarios.ts:1` comment said the fixture is today's server body (three) | Non-blocking | Fixed: the comment now says it is an all-released body and the shipped service releases two. |
| 3 | policy | `docs/design/figma-reference/screen-state-matrix.md:42,121` and `docs/ROADMAP.md:36` describe three cards / three scenarios | Non-blocking | Accepted: the first is the Figma reference (design history), the second is direction, not behaviour. Neither describes the running app. |
| 4 | policy | Live crisis persona checks are skipped while unreleased, so the crisis persona can't be re-vetted live until the flag flips | Non-blocking | Fixed in docs: the session README says to run `pytest -m live` on the re-release branch before merge. AC3 evidence names the fake-backed crisis tests that pass and the live ones that skip. |
| 5 | implementer | A default harness run on a catalogue that releases nothing would run zero scripts and exit 0 | Info | Accepted: impossible with the shipped config (two released); noted for the owner. |

No blocking findings. No escalations.
