# Build log: 075-access-state-screens

## Phase 0
- Request (verbatim): "/build I want you to build out the next milestone: two issues on GitHub. I want you to build out
  a maximum of two of the open issues in the milestone." Owner chose "#58 then #75 (Recommended)".
- Gates 0–5 pass (config current; HR Reviewed; Ready; #72 closed, #58 Agent Review via PR #148; no OD applies — OD-3
  is #74). Branch stacked on #58. #75 → In Progress with comment.
- Finding at intake: Session.accept() calls GET /v1/me, which #72 gated, so unapproved accounts cannot sign in today.

## Phase 1 roster
- security-reviewer (threat-model, mandatory: auth/authz client state). Routing: the access state machine decides
  whether protected routes mount; I need its failure modes (stale approval, late responses, revoke, error fallback,
  token handling) before code.
- ux-language-advocate (design). Routing: the Issue leaves the five states' wording to UX review and the reference has
  no access screens; I need final copy, layout from #58 components, focus and announcement plan.
- implementer, then qa-tester (default). policy-reviewer + security-reviewer (audit) on the diff.
- Skipped: architect (no new service/contract; existing endpoints, client-only), domain-expert (POLICY ACC rules are
  explicit), product-owner (Issue is specific), critic, devops (no infra).

## Dispatches
- D1 RUNNING security-reviewer threat-model · D2 RUNNING ux-language-advocate design (parallel).
- D1 DONE security-reviewer threat-model → threat-model.md (T1–T12, controls C*). 2 HIGH design-time controls (no /v1/me in
  accept, strict approved match; access in the generation-scoped snapshot), 6 MEDIUM, 1 LOW. Lead decisions (L1):
  D1 drop uid from SessionState (unused in src/). D2 a re-check error while approved keeps the current screen; every
  protected API still enforces approval server-side and a 403 revoke re-checks. D3 show no email or name (avoids the
  DAT-7 L2 entirely).
- D2 DONE ux-language-advocate design → ui.md, VERDICT PASS. Two owner questions asked (L2, UX not settled by the Issue).
  Owner decisions 2026-11-30 (verbatim): Check again → "Add 'Check again' (Recommended)"; Denied help →
  "'Ask your instructor' line (Recommended)". Folded into ui.md.
  Lead (L1): profile_unusable follows threat-model C12.2 (stay on Request access, fixed non-retryable alert), not
  the error screen ui.md proposed; copy added to ui.md for UX review on the diff. Product name: keep the string the
  app already uses (pre-existing mismatch, out of scope).
- Phase 3: Lead wrote tasks.md (no architect: client-only, no new service/contract/dependency; the server API
  is shipped by #72). No critic: the two consults agree except profile_unusable, resolved above.
- Phase 4 dispatch plan: one implementer run, Batch 1 (T1–T5 session/transport) then Batch 2 (T6–T9 routing,
  screens, shared account actions, matrix), continued via SendMessage if it hits maxTurns.
  Routing: implementer reduces the uncertainty of reworking Session.accept and the root guards without
  regressing #72/#24/#58 tests. D3 PENDING implementer T1–T9.
- D3 PARTIAL implementer hit maxTurns (60); continued via SendMessage.
- D3 DONE implementer T1–T9: 638/638 tests, lint, typecheck, expo check clean; no new deps. Deviation: the boot
  screen renders outside the router until the first access check settles (keeps deep links for approved students,
  account actions reachable while checking). New: session.protectedRequest seam, AccountActions, src/access/*.
- Phase 5 dispatch (parallel, 3 agents):
  D4 RUNNING qa-tester: proves AC1–AC6 in the running web app, screenshots, demo GIF; reduces "tests pass but
     the screens/focus don't behave in a browser".
  D5 RUNNING security-reviewer audit: the diff changes auth/session handling and access gating (mandatory trigger);
     checks C1–C12 actually hold, incl. the boot-outside-router deviation.
  D6 RUNNING policy-reviewer: diff touches access and user-visible text (ACC-*, DAT-*, ETH-1).
  ux-language-advocate review follows once QA's screenshots exist.
- D6 DONE policy-reviewer: no blocking. P-1 matrix named "instructor" as the decider (POLICY §1: only the admin) —
  Lead fixed in screen-state-matrix.md rows 142-143. P-2 delete dialog says "account and saved scores" but DAT-3
  also deletes the access request; copy predates #75 → follow-up Issue, not this scope.
- D5 DONE security-reviewer audit: not blocking, 4 LOW. Boot deviation verified safe; C1–C12 hold.
  S-1 poll budget resets on every foreground/inactive bounce → fix (budget in a ref per account; inactive counts as
  foreground). S-2 late POST answer can overwrite a newer read → fix (sequence check). S-3 no Sign out while restore's
  refresh is in flight → accept (pre-existing, bounded by the 15 s timeout, outside C9.1). S-4 deep-link test should
  assert a call allowlist → fix. Fixes batched with QA's defects into one implementer round after D4 returns.
- D4 PARTIAL qa-tester hit maxTurns (40); continued via SendMessage.
- D4 DONE qa-tester: FAIL on AC5 only. Suite 638/638, lint/typecheck/expo clean, Playwright 48 (5 expected-fail
  pins for D1–D3), axe 0 except pre-existing `region`. 30 screenshots, demo GIF + webm in demo/ (unpublished).
  Q-D1 Medium focus drops to body after a failed busy action; Q-D2 Low web title not per state; Q-D3 Low
  "Your access is approved." not announced on web; O2 a revoke found by a re-read shows no "access changed"
  notice; O3 = S-1. O1 axe `region` on every screen incl. pre-#75 → accept, shared frame (#24 scope).
- Fix round 1 dispatch (parallel):
  D7 RUNNING implementer (continued): Q-D1, Q-D2, Q-D3, O2, S-1, S-2, S-4.
  D8 RUNNING ux-language-advocate review of screenshots/ + ui.md conformance; reduces wording/flow drift QA
  doesn't judge. Read-only, runs alongside the fixes.
- D7 DONE implementer fix round 1: all 7 fixed test-first; 660/660, lint, typecheck, expo clean. Q-D1 fixed in
  AccessScreen (focus back to the pressed button on web), Button untouched (#24 Tab-order test).
- D8 DONE ux-language-advocate review: PASS, 7 non-blocking. Copy matches ui.md word for word.
  Owner decision 2026-11-30 (verbatim) on the profile_unusable next step: "Both (Recommended)".
  Lead (L1): hide Request access for profile_unusable (closes the focus gap D7 reported); "access changed" and
  "still waiting" notices drop the success tick (neutral Notice variant, no new glyph); demo captions/flow fixed
  by QA. Accepted/deferred: PageFrame vs PageHeader header mismatch (follow-up Issue), secondary vs quiet button
  weight (#58 tones), Checking h1/status repetition (accepted, from ui.md).
- Fix round 2 dispatch: D9 PENDING implementer (profile_unusable copy + hide, neutral notices), then D10 qa-tester
  re-check of D1–D3, O2, the round-2 items, refreshed screenshots and a re-recorded demo.
- D9 DONE implementer fix round 2: 665/665, lint, typecheck, expo clean. Neutral Notice = info tone's sparkle mark
  instead of the tick (Banner has no no-icon option; Lead accepts, no Banner change).
- D10 PENDING qa-tester re-check (continued): reduces "fixes pass in jsdom but not in the browser".
- D10 DONE qa-tester re-check: PASS, AC1–AC6 proven. 665/665, lint, typecheck clean; Playwright 52/52; axe 0 (O1
  region accepted). Screenshots refreshed (32), demo re-recorded with the UX fixes.
- Lead re-ran npm test (665/665), lint (exit 0), typecheck (exit 0) before commit. review.md written; no blocking.

## Close (2026-11-30)
- Shipped: PR #150 into dev (b73a079), stacked on #148 (#58). Demo on pr-media 774c876. #75 set to Agent Review,
  ACs ticked, progress comment posted.
- Final roster: security-reviewer (D1, D5), ux-language-advocate (D2, D8), implementer (D3, D7, D9),
  qa-tester (D4, D10), policy-reviewer (D6). 10 dispatches, 2 fix rounds. maxTurns continuations: implementer 2,
  qa-tester 3, ux-language-advocate 1. No critic, architect, domain-expert or devops (no structural, domain or
  infra change).
