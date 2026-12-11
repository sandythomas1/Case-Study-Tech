# Build log: 029-preparation-screen (#29)

- 2026-11-30 21:35 Overnight run (brief `C:/Users/sandy/Desktop/dev/docs/overnight/2026-11-30-2.md`). Worktree `../applied_ai_behavioral_sciences-overnight-029-preparation-screen`, branch `feature/29-preparation-screen` from origin/dev 853deb7. The gates pass: Ready, HR Reviewed, blocker #28 closed, config matches origin/dev. Board set to In Progress, and the start comment is posted.
- Change surfaces: UI/language (the Preparation screen), domain (SES-1/2/3), and a client-side dependency question (connectivity). No backend, contract or rules change.
- Roster: implementer, to build the decision-independent slice. Routing: "It reduces the risk of the screen diverging from the #28 patterns (load states, focus, a11y) across ~5 new files." ux-language-advocate, qa-tester and policy-reviewer are deferred until D-8 is settled: reviewing a screen with no start controls would be redone.
- L2 found at framing. Both are parked in the brief.
  - D-8: the format-choice pattern. figma-reference/discrepancies.md says "Needs a UX decision in #29", and #57 review.md lists it as an open owner item.
  - C-1: native connectivity detection needs a new dependency (CLAUDE.md: a new dependency means stop and ask).
### #29 Preparation screen: 2 decisions (parked)
Feature: #29 · worktree `C:/Users/sandy/Desktop/dev/applied_ai_behavioral_sciences-overnight-029-preparation-screen` (uncommitted) ·
branch `feature/29-preparation-screen` · resume: answer below, then `/build 029-preparation-screen` in that worktree.

```
DECISION NEEDED: How the student picks Voice or Text (Figma D-8)

Why this matters
Fig. 4 shows Voice/Text radio buttons AND two start buttons, and in the prototype the radios do
nothing. The design reference marks this "Needs a UX decision in #29", and the SDD doesn't settle it.
It decides what the student taps to begin a practice.

A. Two start buttons, no radios (Recommended)
   Practical effect: "Start voice practice" and "Start in text" sit side by side. One tap starts the
   chosen format, and both are disabled until the crisis opt-in is ticked and while offline.
   Tradeoff: fewest controls and matches the matrix's two destinations (voice check / text session).
   Drops the Fig. 4 radios.

B. Radios choose the format, one Start button
   Practical effect: the student picks Voice or Text, then presses a single "Start voice practice" /
   "Start in text" button whose label follows the choice.
   Tradeoff: closest to Fig. 4's format group. One extra tap, and a radio group that only relabels a button.

C. Radios plus both buttons, the radio highlights the matching button
   Practical effect: exactly the Fig. 4 layout, with the chosen format's button styled as primary.
   Tradeoff: no deviation from the figure, but two controls do one job, which is confusing for
   screen-reader users.

Reply with A/B/C, or tell me a different direction.
```

```
DECISION NEEDED: How the app detects offline on iOS/Android (C-1, new dependency)

Why this matters
SES-3 / RC-07 require start to be disabled offline. On web the browser reports it for free
(navigator.onLine, built tonight). React Native has no built-in equivalent, and CLAUDE.md says a
new dependency needs your approval.

A. expo-network (Recommended)
   Practical effect: an Expo first-party module, installed with `npx expo install expo-network` and
   pinned to SDK 58. Its useNetworkState hook updates live on iOS, Android and web.
   Tradeoff: one small first-party dependency, versioned with the SDK we already use.

B. @react-native-community/netinfo
   Practical effect: the widely used community module, with optional internet-reachability checks.
   Tradeoff: more features than we need, and it's a community package outside the Expo SDK.

C. No new dependency: probe our API
   Practical effect: on load and on "Retry connection", the app makes a light call to the accounts
   API and treats a network failure as offline.
   Tradeoff: no dependency, but no live updates, an extra server call per visit, and a slow-network
   case that looks offline.

Reply with A/B/C, or tell me a different direction.
```

- 2026-11-30 21:50 implementer DONE T1–T5. The lead re-ran the checks in the worktree: lint clean, typecheck clean, jest 37/37 suites and 862/862 tests passing. Nothing is committed. Notes for T6:
  - `PreparationScreen` has `startControls?: (StartState) => ReactNode`. Every start is disabled while `gate !== null`.
  - On native, `online` stays 'unknown' until C-1, so the gate is closed but no false "You're offline." banner appears.
  - Deviations from Fig. 4 for the ux review: no intro line, no fixed "Stay present…" line, a "Back to library" link instead of a top-bar arrow on mobile, and Retry sits below the Banner. Follow-up: the session preview's "Back to Preparation" now lands on "not available" (#32 replaces it).
- 2026-11-30 21:52 PARKED on D-8 and C-1 (L2). The worktree is left uncommitted and not pushed. Resume: answer both, then run `/build 029-preparation-screen` in the worktree. That covers T6, T7, then ux-language-advocate, qa-tester (the demo GIF) and policy-reviewer.
- Lessons appended: "Check the design reference's open UX decisions before an Issue goes Ready", "jest --testPathPatterns also matches the worktree folder name". Dispatches: 1 (implementer).
- 2026-11-30 Sandy's decisions, verbatim: "1 - A, 2 - A,". So D-8 = A (two start buttons, no radios) and C-1 = A (expo-network). Resumed in the worktree. spec R7/R8 and tasks T6/T7 updated.
- Pending dispatch: implementer, T6 + T7 in one batch (with SendMessage if a fix round is needed). Routing: "It reduces the risk that the start hand-off and the native connectivity seam diverge from the T1–T5 structure (gate, context, tests) it already built."
- Dispatched implementer (T6 + T7). Dispatch 2.
- implementer stopped at its 60-turn limit (PARTIAL). Continued with SendMessage to finish T6/T7.
- implementer DONE T6 + T7. Lead re-ran: lint clean, typecheck clean, jest 39/39 suites, 904/904 tests. expo-network ~58.0.6 (lockfile +11 lines only). Android merges ACCESS_NETWORK_STATE + ACCESS_WIFI_STATE (normal, install-time); no config plugin; getIpAddressAsync never called. Deviations: buttons side by side (D-8 = A), sticky bottom bar on stacked layouts (matrix row 04).
- Pending dispatch: qa-tester (T8: verification.md, screenshots, Playwright demo GIF). Routing: "It produces the evidence for AC1–AC3 and the screenshots the UX review needs."
- Pending dispatch: policy-reviewer. Routing: "The diff adds a dependency with two Android permissions and an opt-in hand-off (SES-2/SES-3); it checks those against ARCHITECTURE §5–§8 and POLICY."
- ux-language-advocate waits for QA's screenshots. security-reviewer skipped: no auth, rules, secrets or stored student data change; the start request holds an opt-in flag in memory only.
- policy-reviewer: PASS WITH NOTES, no escalation. Notes: (P1) the start request is never cleared in src, so an opted-in request outlives the visit; (P2) suggest a lint guard against expo-network getIpAddressAsync (calls ipify on web); (P3) name the two Android permissions in the PR body. Plan: fix P1 (clear on Preparation mount, and on sign-out if there's a single seam) and P2 in one implementer round after QA and UX, so they don't edit files while QA runs. P3 goes in the PR body.
- qa-tester (40-turn limit once, continued): PASS, AC 3/3. lint/typecheck clean, jest 39/39 suites 911/911, Playwright 16/16 + demo 3/3 (harness in scratchpad per #24). 12 screenshots, demo GIF 25.7 s / 6.9 MB. Notes O1–O4 (axe region note, Notice live region, starts below fold offline at 1280x800, notice below fold at 390).
- Pending dispatch: ux-language-advocate (review). Routing: "It judges the deviations from Fig. 4, the side-by-side buttons, the unexplained disabled state and the Library/library casing from the screenshots, which no other reviewer covers."
- ux-language-advocate: APPROVE WITH CHANGES, nothing blocking. SHOULD 1: on wide screens "Start voice practice" wraps and the buttons differ in height; stack them full-width as Fig. 4 does. SHOULD 2: disabled starts don't say why; on a phone the crisis opt-in is below the fold (owner UX decision on hint wording). SHOULD 3: on a phone the content notice can be below the fold while starts are enabled (routed back to policy-reviewer for the SES-1 reading). NITs: "Back to Library" → "Back to library"; Notice role=status (shared component, out of scope); offline clipping at 1280x800 (cosmetic).
- L2 to Sandy, batched: the disabled-start hint (SHOULD 2), and wide-screen stacking (SHOULD 1), because the D-8 option text promised "side by side".
- Sandy's decisions (question UI), verbatim: start hint = "Hint while opt-in blocks (Recommended)"; wide layout = "Stack on wide, side by side on phone (Recommended)".
- policy-reviewer follow-up on SES-1: AMBIGUOUS → owner. Rules say "shows", but RC-13 is "Informed Session Start" and US-02 fails "if a scenario begins without that information". On phones the sticky start bar lets routine/resistant start before the notice is on screen. Asking Sandy.
- Sandy's decision (question UI), verbatim: SES-1 notice = "Yes: starts inline after setup (Recommended)". The sticky phone start bar from matrix row 04 is dropped; the starts always come after the notice.
- Fix round 1 sent to implementer (SendMessage): inline starts, stacked on wide/side by side on phone, the opt-in hint, P1 clear start request, P2 lint guard, back-link casing.
- implementer fix round 1 DONE. Lead re-ran: lint clean, typecheck clean, jest 39/39 suites, 929/929. auth/session.ts gains one line (signOut clears the in-memory start request); no authn/authz decision changes, so security-reviewer stays skipped; policy-reviewer re-checks P1/P2 and that line.
- Next: qa-tester re-capture (SendMessage) and policy-reviewer re-check (SendMessage), in parallel.
- policy-reviewer re-check: PASS WITH NOTES; SES-1, P1, P2, hint copy and link labels RESOLVED. New non-blocking finding P4 (suspected): system back to Preparation reuses the mounted screen, so the mount-time clear doesn't rerun and the opt-in keeps its tick. Lead decision (L1): a return by back gesture counts as a new visit (matrix row 03, "The crisis opt-in resets each time"). Fix with useFocusEffect after QA finishes, so files don't change under its run; no visual change, so no re-capture.
- qa-tester re-check: PASS 3/3, jest 929/929, Playwright 17/17 + demo 3/3, 12 screenshots re-captured, GIF 26.0 s / 7.3 MB. Fix round 2 (P4, reset on focus) sent to implementer.
- Lead frame check of the demo GIF (pr-demo step 4, 1 fps contact sheet): captions match their states for AC1 (routine, resistant, crisis), AC2 (hint, ticked, unticked) and AC3 (offline, back online); transitions show Library/sign-in for under 1 s; synthetic personas only. review.md written.
- implementer fix round 2 DONE (P4: useFocusEffect clears the start request and resets the opt-in on every focus). Lead re-ran: lint and typecheck clean, jest 39/39 suites, 931/931.
- qa-tester (SendMessage) for an e2e re-run only. Routing: the Playwright run predates the focus change, and browser back on web is the path P4 is about; no re-capture.
- qa-tester e2e re-run: PASS, Playwright 18/18 (adds the browser-back reset test). No defects.
- Phase 5 closed: verification 3/3 PASS; review.md has no open blocking finding.
- Phase 6: ship via issue-workflow Ship. Commit #29's files (specs/029 except demo/, which goes to pr-media), push, PR into dev.
- Phase 6: demo published to pr-media at 58c2067. Committed 0a78a0f, pushed, PR #153 into dev (https://github.com/sandythomas1/Case-Study-Tech/pull/153). Board: #29 → Agent Review. Progress comment: issuecomment-7304035189. The PR was opened as sandythomas1 (the gh login on this machine), not AiDev, so the AiDev self-merge rule doesn't apply; it waits for the owner.
- Phase 7: lessons appended: "A sticky action bar can skip a 'see it before you act' rule" and "'Reset on every visit' needs useFocusEffect, not a mount effect, in a stack".

## Close
Final roster: implementer, qa-tester, policy-reviewer, ux-language-advocate. Skipped: security-reviewer (no authn/authz, rules, secrets or stored data change), architect, product-owner, domain-expert, critic, devops.
Dispatches: 11. implementer ×4 (build + continue, fix round 1, fix round 2), qa-tester ×4 (verify + continue, re-capture, e2e re-run), policy-reviewer ×3 (review, SES-1 follow-up, re-check), ux-language-advocate ×1 (review). Fix rounds: 2 of 2. Owner decisions: 5 (D-8, C-1, start hint, button layout, SES-1).
