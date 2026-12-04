# Review: 043-voice-mode-ui (#43 presentation slice)

Review Depth: Standard review. Reviewers: policy-reviewer, ux-language-advocate (design + review), qa-tester.
security-reviewer was not routed: no auth, access rules, secrets or network exposure, and the microphone is fake-only.

No open blocking finding.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| D1 | QA | Medium | Control row scrolled below the fold at 390 when the reply-as-text card showed (S3/R4) | Fixed: fixed footer outside the scroll view; native + web tests |
| D2 | QA | Low | Web: held timer warning announced before "Listening to you." | Fixed: release one commit later; web MutationObserver test |
| D3 | QA | Medium | Regression from the D1 footer: the reply-as-text card sat under the footer (390) and the stage failed axe `scrollable-region-focusable` | Fixed (round 3): card above the avatar, stage scrolls to new cards/banners, web stage is a focusable "Your session" region (existing words). e2e 20/20, axe clean |
| F1 | UX | Non-blocking | `unreachable` check state said "Not connected" while online, with no announcement | Fixed with owner-approved words |
| F2 | UX | Non-blocking | Failed spoken turn reused text wording ("message wasn't sent… try again") | Fixed with owner-approved voice banner |
| F3 | UX | Non-blocking | Native settings line named "CaseStudy Tech"; the OS lists "Case-Study-Tech" | Fixed: built from `productName`; owner approved |
| F4 | UX | Non-blocking | Voice ignored going offline; mic kept listening | Fixed: listening held, "You're offline." banner with owner-approved body |
| F5 | UX | Non-blocking | Mute shown after time-up | Fixed: Mute only while the student can talk |
| F6 | UX | Cosmetic | Check rows wrapped inconsistently at 390 | Fixed: stacked at compact width |
| P1 | Policy | Non-blocking | "Begin session" has no busy label (ui.md said one) | Accepted: the stage switches at once and #32's start status shows; ui.md updated |
| P2 | Policy | Non-blocking | A demo build pointed at a real backend creates real (text-modality) sessions; once grading is wired, a demo end could write a score for a test account | Accepted for now, follow-up: limit the demo to a mocked backend before grading (#35/#68) lands. No deploy path sets `EXPO_PUBLIC_VOICE_DEMO` |
| P3 | Policy | Non-blocking | D-39 "Only scores are retained." becomes untrue when saved transcripts take effect | Deferred: tracked with the transcript-storage SDD change note |
| U1 | UX | Info | Brand spelling: Figma "CaseStudy Tech" vs app "Case-Study-Tech" | Deferred: owner question, outside this slice |

Owner decisions (2026-12-03, verbatim in build-log.md): S6 deferred to live voice; controlled-adapter mic only (Issue AC2 stays unticked); copy approved with "{name} is speaking"; review copy F1–F4 approved.
