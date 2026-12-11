# Build log: #33 Conduct safeguards

Overnight run 2026-12-10 (run 2), brief `C:/Users/sandy/Desktop/dev/docs/overnight/2026-12-10-2.md`.
Worktree `applied_ai_behavioral_sciences-overnight-33-conduct-safeguards`, branch
`feature/33-conduct-safeguards` from origin/dev 9e6282d.

## Phase 0–1
- Owner, 12:55: "dothis" in reply to "tell me 'put #33 and #68 into Ready'". #33 set Reviewed + Ready, then In Progress with a start comment. #68 Reviewed, kept in Backlog (blocked by #36, no PR).
- Inputs read: Issue #33, POLICY SAF-1..3, ARCHITECTURE flows 3/4/8 and §5–§8, #48 spec/plan/runner/fixture, figma captures 15 and 16, screen-state matrix rows 15/16, D-5, #38 ui.md W65/W76.
- The UX copy is settled by the prototype (capture 15 warning strip, capture 16 + W76 ended card). Not an L2.
- The signed state needs a per-turn warning flag because the handoff checks `sum(conduct_warning) == conduct.warnings`. Internal, opaque to the app, sessions ≤ 10 min: L1.
- **L2 parked: classifier mechanism.** Nothing in the SDD, ARCHITECTURE §6 or agent-platform-governance decides whether a turn is classified by a model call or rules in code, and the choice affects the model-use governance, latency and how the PA-10(b) gate runs (CI vs live). DECISION NEEDED block in the brief. Independent work proceeds behind a classifier port.
- Roster: implementer (T1–T8), qa-tester (T9) later; security-reviewer and policy-reviewer on the diff. No architect (the seams exist), no product-owner (the Issue + fixture define behavior), no ux-language-advocate at design time (copy comes from the prototype).

- Evidence for the L2: `docs/decisions/agent-platform-governance.md` pins models per use ("Personas", "Grader", "Calibration-set drafting"); a conduct classifier is a new use, and the record says "Any other use needs a new owner decision".

## Phase 4
- Implementer batch 1 stopped at its turn limit (PARTIAL); continued via SendMessage.
- Batch 1 DONE (T1–T7). session: 2282 passed / 3 skipped / 9 deselected; ruff, format, mypy clean. accounts: 472 passed / 18 skipped, clean. Live conduct gate skips with a fixed reason (T10).
  Lead dispositions: (1) content-free log allow-list gains `conduct_category`/`conduct_confidence` with fixed value sets, edited in the canonical accounts copy and copied → accepted, goes to security + policy review. (2) `uncertain_recognition` keyword on `turn()` → accepted, text API never sets it. (3) `ConductUnavailable` mapped to the existing 503 `persona_unavailable` → accepted (same student path, distinct log). (6) `NoConductCheck` in the persona harness (not in the image) → accepted; the harness tests personas, not conduct. (8) production startup refuses without a classifier → intended; means #33 can't merge before T10, which the park already implies.
  Known gap, AD-2: a student can resend the pre-termination state to /end or /turns; only the app hides End session. Same class as the accepted rewind risk; noted for the owner.
- Pending dispatch: implementer (fresh), batch 2 = T8 student app. Routing: different code area (Expo app); a fresh agent avoids carrying batch 1's large context.
- Pending dispatch: security-reviewer (audit, backend diff). Routing: the diff changes the logging allow-list that guards DAT-7, the signed-state format and a fail-closed path; mandatory trigger (sensitive logging).
- Pending dispatch: policy-reviewer (backend diff). Routing: the diff touches a service, a contract (signed state, turn response), logging and session-ending behavior under SAF-1..3.
- Security audit (backend): not blocking. MEDIUM, verified with a scratch PoC: a kept pre-termination state can still take turns and reach `grader.submit` via /end; the AD-2 accepted-risk row names warning reset and post-End/persona-failure, not a conduct ending. No impact until #68 grades. → **owner decision** (second DECISION NEEDED in the brief): extend AD-2 vs. a conduct-ended marker in #68's once-per-session grading record. LOW: conduct logs are pseudonymous behaviour labels keyed by session_id → record retention/access (risk note for the owner). LOW: warning logged before persona call over-counts on retry → routed to implementer (fix round 1). INFO: log allow-list, signed state, fail-closed and image composition verified sound; adapter must set its own deadline (port docstring).
- Policy review (backend): ESCALATE (goes to the owner, not settled by the Lead). Rules met: flow 3/8, SAF-1/2, SCO-1/3, DAT-7, AGT-2 (fixture/allow-list untouched), §8 no new processor, #48 wiring honest, T10 not pre-empted. Escalations: (1) AD-2 doesn't name conduct termination (same as security MEDIUM); (2) the startup refusal means #33 must not merge before T10, or staging can't take a session deploy (incl. #186 demo); (3) SAF-3 "further evaluation" has no form in code; settle it with T10. Non-blocking PR-body notes: name the signed-state and TurnResponse contract changes; the bench's STT path passes uncertain_recognition=False (dev, synthetic only).
  Lead synthesis: escalations 1 and 3 + the classifier choice + merge sequencing become one batched DECISION NEEDED set in the brief.
- Fix round 1 DONE: `conduct_warning` logged only after the state is signed (new test), port docstring requires an adapter deadline. session: 2283 passed / 3 skipped / 9 deselected; ruff, format, mypy clean. Security LOW (over-count) → fixed.
- (history) Pending dispatch: implementer, batch 1 (T1–T7, backend). Routing: an independent implementer keeps the Lead's context for synthesis and reviews; the uncertainty it reduces is whether the rule engine + port + lifecycle wiring can be made to pass every #48 case with a deterministic double without touching the fixture.

- Batch 2 (T8, student app) DONE: warning strip (capture 15 copy, one alert, survives voice→text), conduct-ended card (W65/W76 via shared RecoveryCard, Return to scenarios, End session/timer/composer gone, held state dropped so /end is never sent). Lead re-ran every check in the worktree at 14:15: session 2283 passed / 3 skipped / 9 deselected; accounts 472 passed / 18 skipped; app 82/82 suites, 1957/1957 tests; ruff, mypy, eslint, tsc clean.
- Not yet done (waits on the decisions): T9 QA + screenshots + Playwright demo, ux-language-advocate and a security pass on the app diff, T10 adapter + live gate, PR.
- Lessons appended: "A 'safeguard' that needs a classifier is a model-use decision, not a detail"; "In a stateless signed-state design, every new 'ending' is client-enforced".
- **PARKED 14:20** on three owner decisions (below). Worktree kept, uncommitted, not pushed. Resume: `/build 33-conduct-safeguards` in this worktree with the answers (e.g. "1A, 2A, 3A").

## Resume 2026-12-10 (owner at the keyboard)
- Owner: "1A, hold the merge until the classifier lands" (decisions 1A and 3A). Decision 2 asked as multiple choice: "Marker in #68 (Recommended)" (2A).
- Recorded: #33 comment issuecomment-7605964508. #68 body gained the conduct-ended marker requirement and AC; #68 Human Review reset to Pending (scope changed, AGT-4) with comment issuecomment-7605964098.
- T10 unparked: Agent Platform conduct adapter on the pinned persona model (`gemini-3.8-flash`) with its own versioned conduct prompt; governance record gains a Conduct row; AD-2 (ARCHITECTURE + POLICY §10) names conduct endings as interim accepted risk until #68's marker.
- Live #48 gate stays owner-run (`uv run pytest -m live`), as decision 1A said.

## Parked decisions (answered 2026-12-10: 1A, 2A, 3A)

DECISION NEEDED: How a student turn gets classified (#33, T10)

Why this matters
The safeguard has to recognise a threat, slur, harassment or demeaning remark before it can act. Nothing in the SDD, ARCHITECTURE or the Agent Platform governance record decides how, and that record says any new model use needs your decision. Everything else is built and waits behind a classifier port.

A. A model call on Agent Platform, using the already-pinned persona model with its own versioned conduct prompt (Recommended)
   Practical effect: each student turn makes one more Gemini call before the client replies (latency not yet measured; likely well under a second). Paraphrased threats and harassment are caught, not just listed words. The model reports category, confidence, target and quotation; rules in code decide the action. SAF-3's "further evaluation" is the model weighing the conversation's context, so it needs no extra mechanism. The #48 gate runs as an owner-run live test (like the persona harness), and CI keeps running the rules against every case.
   Tradeoff: best real-world coverage and no new vendor (Agent Platform already sees these turns as persona input). But the call costs money and time on every turn, and its answers can drift, so the live gate must pass before each release. It also adds a "Conduct" row to the governance record.

B. Rules in code: word lists and patterns, plus quote and target detection
   Practical effect: no extra call and the same answer every time, and the #48 gate runs in CI on every PR.
   Tradeoff: the 11 approved cases pass almost by construction, but new wording slips through. A slur list lives in the repo, and tuning it to the fixture edges toward what AGT-2 forbids.

C. Both: rules end the unmistakable cases instantly, and the model judges the rest
   Practical effect: instant ends for the clearest abuse, with model judgement on the borderline cases.
   Tradeoff: the best coverage and the lowest latency on clear cases, but the most code and two things to keep calibrated.

Reply with A/B/C, or tell me a different direction.

DECISION NEEDED: Does the accepted rewind risk (AD-2) cover a session ended for conduct? (#33)

Why this matters
Two reviewers independently showed that a modified app can keep the signed state from just before the abusive turn, carry on, and later be graded (once #68 grades). The abusive turn itself never reaches the persona, a signed state or the grader. The recorded AD-2 acceptance names warning reset and continuing after End session or a persona failure, but not a conduct ending. AD-2's own rationale says threats "still end the session at once".

A. Record a conduct-ended marker in #68's once-per-session grading record, so /end refuses to grade that session; meanwhile name the case in AD-2 (Recommended)
   Practical effect: an ended-for-conduct attempt can never be scored, even from a modified app. It costs no extra work per turn: one write when a session ends for conduct, reusing the store #68 already plans.
   Tradeoff: adds a requirement to #68 (its scope changes, so its Human Review goes back to Pending) and a write on the conduct path.

B. Extend the AD-2 accepted risk to name conduct endings, and ship as built
   Practical effect: no new code. A tampered app could still get a score for a conduct-ended attempt, graded on a transcript without the offending turn.
   Tradeoff: simplest. It affects only that student's own score, which is the same reasoning as AD-2, but SAF-1's "no score" then holds only for honest clients.

C. A server-side termination record checked on every turn and end
   Practical effect: closes the gap fully, including further turns.
   Tradeoff: this is the per-turn store AD-1/AD-2 rejected: latency on every turn, a new dependency, and a data-store decision.

Reply with A/B/C, or tell me a different direction.

DECISION NEEDED: When #33 may merge into dev (#33)

Why this matters
To keep the safeguard from being skipped silently, the session service now refuses to start without a real classifier. If #33 merged before the classifier exists, staging couldn't take a session-service deploy, and that includes the #186 live demo.

A. Hold #33's PR until the classifier from decision 1 is built, then merge them together (Recommended)
   Practical effect: dev and staging stay deployable, and #33 lands complete with its live gate.
   Tradeoff: #33 waits for decision 1 and the adapter work, roughly one more session.

B. Merge now and accept that the session service can't be deployed until the classifier lands
   Practical effect: the code is on dev sooner, and the service fails closed.
   Tradeoff: every other session change is blocked from staging meanwhile, and the demo too.

Reply with A/B, or tell me a different direction.


## Live gate and timeouts (2026-12-10 evening)
- Owner: "You run it now (Recommended)" for the live #48 gate.
- Live runs (`gemini-3.8-flash`, `us`, prompt 1.0.0):
  - The first two runs got 6/11 and 7/11. Every failure was `conduct_timeout`.
  - After thinking LOW plus the hedged second call: 10/11, then 9/11, still only timeouts.
  - Every verdict returned matched its label (19/19).
- Latency probe, pooled adapter, 42 turns: 7% timeouts at 5 s (median 2.1 s, p90 3.7 s) and 2.4% at 8 s.
- **Owner L2, timeout behaviour: "Both".** A conduct failure becomes a retryable 503 `conduct_unavailable` (amends R7), and the turn budget splits 8 s conduct / 12 s persona. Recorded on #33.
- UX review: two blockers, both settled by existing copy, routed to an app implementer. (1) REC-4: the ended card gets W79 "Your conversation has been cleared and wasn't saved." (2) The native screen-reader announcement for the warning strip.
- Policy N1–N4 doc notes applied.
- Security LOWs go to the PR body: an adversarial live fixture as a follow-up, the thinking/timeout rate (now addressed), and the bench's `uncertain_recognition`.
- PR #196 opened 2026-12-11 (commit 1cfbc94). Demo: pr-media e7761ff 33-conduct-safeguards/33-conduct-safeguards.gif. Board: Agent Review. Deep review: owner merges.
