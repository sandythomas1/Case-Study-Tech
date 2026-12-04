# Build log: 043-voice-mode-ui

## Phase 0: Intake (2026-12-03)
- Input: "Build out two GitHub issues in Milestone 2." Milestone 2's open Issues: #20 (Agent Review, waits on owner O1–O9), #43 (Backlog, parked by owner), #39 (Backlog, blocked by #43).
- DECISION NEEDED sent: which two. Owner answer, verbatim: "#43 UI slice + #39 text audit (Recommended)".
- Gates for #43: 0 pass (config matches origin/dev); 2 pass (HR Reviewed); 3 Backlog, moved to Ready on the owner's answer above (it un-parks #43); 4 pass (#32 closed, #20 Agent Review); 5 OQ-01 open, but the slice uses controlled adapters only, which the Issue body allows and the owner chose.
- Board: #43 Backlog → Ready → In Progress; comment 7387962005. Branch feature/43-voice-ui from origin/dev.

## Phase 1: Frame and route
- Surfaces: UI/language (new screens), architecture (a client voice port, voice/text hand-off in one conversation), privacy (mic permission, no audio persisted).
- Roster:
  - architect (plan → tasks): reduces the uncertainty about the client voice port, where the low-confidence flag lives when STT is server-side, how voice and text share one conversation, and whether react-native-audio-api (already a dependency) covers mic permission without a new one.
  - ux-language-advocate (design): reduces UX uncertainty for rows 08–11, D-16/D-24, and the "voice not available yet" wording in a build without a live adapter.
  - implementer, qa-tester: default. policy-reviewer at ship (user-visible text, session data).
  - Skipped: security-reviewer (no auth, rules or secrets; mic permission is a client OS prompt, and the policy-reviewer covers no-persistence), product-owner (scope fixed by owner), domain-expert (no domain rules change).

## Phase 2: Consult
- ux-language-advocate (design) returned PASS; wrote ui.md. Decisions: reuse #32 SessionHeader; D-16 hidden announcer for real turn changes only; D-24 changing label, no pressed state; "Use text instead" always enabled and one-way; synthesis-unavailable shows a banner + latest-reply card (no running captions); a no-adapter build shows "Voice practice isn't available yet." before any mic prompt. Ship-blocking: about 17 NEW strings (incl. replacing the prototype-only "Prototype input ready") need owner sign-off (L2). Non-blocking: "Client is speaking" vs "{name} is replying…" naming; timer warnings over the client's voice; the wide side card needs scenario title/limit in the start request.
- architect (plan, then tasks) returned DONE: plan.md + tasks.md (implementer 7, qa 2). Stages check|voice|text inside /library/session over one extracted useConversation controller; VoicePort (turn-level, opaque audio, no transport) with a fake behind EXPO_PUBLIC_VOICE_DEMO; default build has no port → "voice isn't available yet". No new dependency, no contract change. Lead L1 decisions folded: SessionTimer `holdAnnouncements` (opt-in), StartRequest side-card fields in memory only, fake-only mic.

## Phase 3: Owner decisions (2026-12-03, verbatim)
- S6 low-confidence flag: "Defer to live voice (Recommended)". S6 is out of this slice; the Issue requirement stays open.
- Mic permission: "Controlled adapter only (Recommended)". Issue AC2 stays unticked until a real adapter exists.
- Copy: "Approve + \"{name} is speaking\" (Recommended)". All ui.md NEW strings approved; the pill says "{name} is speaking" instead of Figma's "Client is speaking".

## Phase 4: Implement
- Dispatch: implementer, one batch, tasks T1–T7 (T1–T3 parallel-safe in one checkout). Routing: default; the plan is fixed, and the implementer reduces the build risk of the #32 controller extraction under test.
- implementer: hit maxTurns once (PARTIAL), continued via SendMessage, then DONE. T1–T7 done; jest 65/65 suites, 1575/1575 tests; lint and typecheck clean; #32 session tests and #20 bench guards unedited and green; no dependency or config change. Deviations: spoken turn retryable/rejected → back to listening with the turn-failed banner and no "Try again" (spoken words can't be resent); new `unreachable` check state using existing words only; preparation test expectation extended for the side-card fields.

## Phase 5: Verify
- qa-tester (T8, T9, verification.md, screenshots, demo GIF): default after a code change; reduces the risk that S1–S5/S7 aren't proven in the running app and that the demo fake leaks into the default bundle.
- policy-reviewer (parallel): the diff touches user-visible text and session-data handling; reduces the risk of a POLICY/ARCHITECTURE breach (no persistence, SES-6, D-39 wording).
- ux-language-advocate (review) after QA screenshots: user-visible diff.
- security-reviewer skipped: no auth, rules, secrets or network exposure; mic is fake-only.
- policy-reviewer: FINDINGS, none blocking (unreachable state not in ui.md; Begin has no busy label; a demo build pointed at a real backend creates real sessions; D-39 sentence goes stale when saved transcripts land).
- qa-tester: hit maxTurns once, continued, then PASS. S1–S5 and S7 proven (jest 1575/1575, Playwright 15/15 + demo 3/3, default-bundle grep clean); S6 deferred. Defects: D1 Medium (control row below the fold at 390 when the reply-as-text card shows), D2 Low (web announcement order). GIF at specs/043-voice-mode-ui/demo/043-voice-mode-ui.gif.
- Fix round 1: implementer (SendMessage) for D1 + D2. ux-language-advocate (review) in parallel on the screenshots; routing: user-visible diff.
- ux-language-advocate (review): PASS, no new blocking findings. Accepted the unreachable state (with new words), "Begin session" without a busy label, and the "Case-Study-Tech" title. NON-BLOCKING: F1 unreachable wording, F2 voice turn-failed wording, F3 settings line names the wrong app name, F4 offline handling in voice, F5 Mute after time-up, F6 check-row layout at 390.
- Fix round 1 (implementer): D1, D2, F5, F6 done test-first; jest 1582/1582, lint and typecheck clean.
- DECISION NEEDED (copy F1–F4). Owner answer, verbatim: "Approve all four drafts (Recommended)".
- Fix round 2 (implementer): F1, F2, F3, F4 with the approved strings.
- Fix round 2 (implementer): F1–F4 done test-first with the approved words; jest 1588/1588.
- qa-tester re-verify: FAIL on S4 only. D1, D2 closed; F1–F6 confirmed. New D3 Medium, a regression from the D1 footer: the reply-as-text card sits under the footer (390) or is clipped by 3 px (1280), and axe `scrollable-region-focusable` fires on the stage. Two GIFs recorded (043-voice-check.gif, 043-voice-session.gif); S4 left out of them while D3 is open.
- Lead: fix round 3 for D3 only. The cap is 2 defect rounds; round 2 carried owner-decided copy rather than defect fixes, and D3 is a narrow regression with a known fix, so it isn't escalated. If D3 survives this round, it goes to the owner as L2.
- Fix round 3 (implementer): D3 fixed test-first; jest 1594/1594. The reply card moved above the avatar; the stage scrolls to the top on a new card or banner (reduced motion respected); on web the stage is a focusable region named "Your session" (existing copy), adding one tab stop. Lead accepts the focus-order change as L1: it's the #32 thread pattern and adds no words.
- qa-tester: re-check of D3 plus the final S4 GIF.
- qa-tester final: PASS. S1–S5, S7 proven (jest 1594/1594, e2e 20/20, axe clean); S6 deferred; D1–D3 closed. Issue AC1–AC3 unticked by design.
- Demo published to pr-media at c10251b: 043-voice-check.gif, 043-voice-session.gif (+ webm).

## Phase 6: Ship
- Standard review, no open blocking finding → standing rule: commit, push, PR into dev. The PR is opened with the machine's gh login (sandythomas1), so the owner merges.
