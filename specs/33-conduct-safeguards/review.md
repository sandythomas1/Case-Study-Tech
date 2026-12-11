# Review: #33 Conduct safeguards

Review depth: Deep review. Reviewers on the backend diff: security-reviewer (audit), policy-reviewer.
The student-app diff (T8) has not been reviewed yet: ux-language-advocate (screenshots) and a security
pass on the app's state handling run on resume, together with T9 QA.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | security, policy | MEDIUM / ESCALATE | A kept pre-termination signed state can still take turns and reach the grader via `/end` (scratch PoC). The AD-2 accepted risk names warning reset and post-End/persona-failure, not a conduct ending. No impact until #68 grades. | **Owner decision** (brief, decision 2) |
| 2 | policy | ESCALATE | Production startup refuses to run without a classifier, so merging before T10 blocks session deploys to staging (incl. the #186 demo). | **Owner decision** (brief, decision 3) |
| 3 | policy | ESCALATE | SAF-3 "further evaluation" has no form in code; exempt turns simply get no action. | **Owner decision**, folded into decision 1 |
| 4 | security | LOW | Warning logged before the persona call, so a retry over-counts. | Fixed (logged after signing; test added) |
| 5 | security | LOW | `conduct_*` events are pseudonymous behaviour labels keyed by session_id. | Accepted for now (R6 sanctions the metadata); retention/access to be recorded at #70. Noted for the owner |
| 6 | security | INFO | A real adapter must enforce its own deadline. | Fixed (port docstring) |
| 7 | policy | note | Signed-state format and TurnResponse shape change inside a feature PR. | PR body will name both contract changes |
| 8 | security, policy | note | The dev-only speech bench passes `uncertain_recognition=False` on STT turns; the bench client doesn't map the new 409 `conduct_ended`. | Accepted (dev, synthetic only); a future voice route must carry the recognizer's flag |

Verified sound: content-free log allow-list (closed vocabularies, byte-identical copies), signed-state
strictness and MAC, fail-closed classifier path, no test double or harness class in the image, fixture and
allow-list untouched (AGT-2), no new dependency or model API.

## Second round (after decisions 1A, 2A, 3A), 2026-12-10

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 8 | security | LOW | A student could talk the classifier out of acting (semantic injection: a fake "quoted" framing or an embedded "label none"). The impact is limited to the student's own session. | Follow-up: an owner-approved adversarial live fixture, kept separate from #48. Named in the PR. |
| 9 | security | LOW | Classifier latency could lose attempts | Fixed: thinking LOW, the hedged second call, the 8 s / 12 s split and a retryable `conduct_unavailable` (owner "Both") |
| 10 | security | LOW | The dev bench passes no `uncertain_recognition` for STT turns | Noted in the PR. Dev only, synthetic data. |
| 11 | security | INFO | The abuse-monitoring exemption is still Pending, so the synthetic-only rule stays | No change |
| 12 | policy | N1–N4 | Governance bullet: separate the owner decision from the implementation choices. AD-2 wording, ARCH §3 row, governance owner-decision log. | Fixed (docs) |
| 13 | policy | N5 / UX 1 | The ended card didn't say what happened to the conversation (REC-4) | Fixed: W79 body line |
| 14 | UX | BLOCKING | The warning strip is never announced on iOS and Android | Fixed: announced once on the change to warned, with tests |
| 15 | UX | minor | The strip was inset on desktop | Fixed |
| 16 | policy | N6 | The #68 marker must be checked against DAT-2 (what the server keeps per student) | Forward note for #68 |
