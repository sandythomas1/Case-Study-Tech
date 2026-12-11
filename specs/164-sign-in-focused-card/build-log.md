# Build log: sign-in-redesign (design exploration, no code)

## Phase 0/1 (2026-12-03)
- Owner request, verbatim: "with another subagent, I want you to rework the sign-in page UI. I don't like how it looks so create some Claude mockups for the design of the app and let's pull up and see what we can do to improve that UI/UX. I want wireframes for the web and the phone builds."
- Scope: mockups only. Code change waits for the owner to pick a direction and for an Issue (CLAUDE.md: a reviewed Issue defines code work).
- Canvas: https://claude.ai/artifact/6mZgwKUyCLans8GdfFMxpp (slug 2eb69070-cef9-4920-a2d4-fddfb562fad1), private to the owner.
- Dispatch: general-purpose design agent. Routing: an independent design pass on the current sign-in (dev, #75) against the Figma reference and tokens, producing 2-3 directions as web + phone wireframes; the Lead stays on #39.

## Phase 2: Consult (design agent) — DONE 2026-12-03
- Canvas filled: Current (web + phone) redrawn from origin/dev; directions A Calm split, B Focused card, C Guided first-run (web + phone each); a states row (signing in, failed, awaiting approval, denied) for A; one rationale sticky per direction.
- Critique of current sign-in: no brand mark (Brand component unused; name shown as plain "Case-Study-Tech"); generic "Sign in" h1; Google button is the teal primary with no G mark, left-aligned; the educational boundary has the same weight as the intro; faculty approval is a surprise on the next screen; busy/error states are scattered (two error positions); 680 px column on an empty 1280 page; Welcome and Sign in are the same panel.
- Recommendation: A (Calm split). Proposed theme refinements: neutral Google button (white, #747775 border, #1F1F1F label, 52 px); tealDark panel with sage text; boundary 13–14 px muted, wording unchanged.
- New copy proposed (needs owner approval before any Issue): product name "CaseStudy Tech" (vs "Case-Study-Tech"), headline "Practice counseling before your first client.", "What to expect" 3 steps, helper "First time here? After you sign in, you'll request access from your instructor.", failed banner split into title/body. Open points: does a smaller boundary still satisfy POLICY ETH-1; B's "never sees your Google password" claim needs a POLICY check.
- Scratch copies: C:\Users\sandy\AppData\Local\Temp\claude\s\770855989788\scratchpad\signin-canvas\project\

## Owner decision (2026-12-03, verbatim)
- Direction: "i want direction B" (Focused card).
- ETH-1 (POLICY §7) requires the boundary be stated on the welcome screen, not a size: a smaller boundary is fine if it stays visible and meets AA contrast (Lead, L1; keep >= 14 px).
- Expo chore PR #163 (owner: "Bump now, chore PR (Recommended)") is green after a second commit restoring the @emnapi lock entries.
- Owner answers (2026-12-03, verbatim): name "CaseStudy Tech (Recommended)"; approval "One helper line (Recommended)"; trust line "Shorter version (Recommended)"; milestone "Milestone 2 (Recommended)".

## Phase 0: Intake (#164)
- The owner's answers, verbatim: "Set Reviewed, build now (Recommended)" for #164, and "You merge it now (Recommended)" for #163. #163 is merged at ce23b96. #161 and #162 were already merged by the owner, and #39 and #43 are set to Done in Dev.
- Gates 0–5 pass. Branch feature/164-sign-in-focused-card from origin/dev. Board: Ready → In Progress.

## Phase 1: Route
- implementer (T1–T5): default. It builds the card from the canvas and the Issue.
- qa-tester (T6): default. It proves AC1–AC6 with screenshots and the demo.
- ux-language-advocate (review) and policy-reviewer at ship: user-visible text and a product-name change (CLAUDE.md Agents table).
- Skipped: architect (no structure change), security-reviewer (no auth logic, tokens or rules change), product-owner and domain-expert (the owner settled scope and copy).
- Dispatch: implementer, T1–T5, one batch.

## Phase 4: Implement
- implementer: DONE, T1–T5. 71 suites and 1692 tests pass; lint, typecheck and the web export are clean. No invented copy. Two points went to the owner.
- Owner answers (2026-12-03, verbatim): web button "Accept 40 px, record why (Recommended)"; app.json "Rename display name only (Recommended)". The Lead renamed expo.name, added the guard test expo.name == productName, and updated the three web title seeds. Recorded on #164.
- L1 accepted: Welcome and Sign in share the heading "Sign in to CaseStudy Tech" (one panel, per the Issue); the breakpoint is the theme's 700 px, not 768; the lock icon was dropped (no icon in the set).

## Phase 5: Verify
- Dispatch qa-tester (T6): default. It proves AC1–AC6 with screenshots next to the canvas and the demo GIF.
- Dispatch policy-reviewer (in parallel with QA): user-visible text, the product-name change and the ETH-1 boundary placement (CLAUDE.md Agents table). It reduces the risk that the smaller or moved boundary, or the new copy, breaches POLICY.
- policy-reviewer: ESCALATE, non-blocking. The helper line names an instructor approver, but POLICY §1 has no instructor role and only the admin decides (ACC-6). All other rules are met (ETH-1, ACC-1..9, DAT-*, ARCHITECTURE §5–§8). The Lead's miss: the option text came from the design agent's draft and wasn't checked against §1.
- Owner answer (2026-12-03, verbatim): "Reword to match policy (Recommended)". Lead changed src/auth/copy.ts:10 and tests/sign-in-card.test.tsx:23, amended the Issue body, and commented. QA told to re-shoot against the new line.
- qa-tester: hit maxTurns once, continued, then PASS 6/6. D1 Medium: the web busy button is 158 px, left-aligned, not full width (GoogleButton.web.tsx:87 wrapper div vs alignSelf stretch). D2 Low pre-existing: no main landmark (axe region). D3 Low pre-existing: flaky voice-session timer regex (tests/web/voice-session.test.tsx:275). GIF and screenshots unpublished.
- Fix round 1: implementer (SendMessage) for D1. ux-language-advocate (review) in parallel on the screenshots; routing: user-visible diff, reviewing layout and copy against the canvas.
- implementer fix round 1: D1 fixed (flex wrapper; the busy box uses the same 200–400 px width rule), verified in jsdom; 71 suites and 1693 tests pass, lint and typecheck clean.
- ux-language-advocate (review): CHANGES_NEEDED. BLOCKING U1: when Google is unreachable the web card is a dead end (no control). NON-BLOCKING: U2 the h1 wraps the product name at 390 (fix: non-breaking space); U3 the refused banner should split into title and body (existing words); U4 the name appears twice (Brand + h1); U5 stale route titles; U6 the Banner/Preview size competes with the action; U7 focus and live region on busy→error (unverified); U8 the not-configured message should be a Banner; U9 no capture of the notice states; U10 "ask your instructor" in access copy.
- Owner answers (2026-12-03, verbatim): U1 ""Try again" button (Recommended)"; blocker hint "No hint for now (Recommended)"; U10 "Follow-up Issue (Recommended)".
- Fix round 2 (implementer): U1, U2, U3, U7, U8. Deferred with reason: U4 (the Issue asks for Brand; follow-up), U5 (derived wording, the tab already shows the product name), U6 (design-system change; follow-up). U9 goes to QA's re-check.
- Follow-up Issue #165 filed (U10, owner's choice): Backlog, HR Pending, Standard, Low, Seq 16.5, Milestone 2; OD-1 asks the owner who students should contact.
- implementer fix round 2: U1, U2, U3, U7, U8 done test-first; 71 suites and 1701 tests pass, lint and typecheck clean, no new wording. L1 accepted: the U7 live region carries busy only, because errors use the Banner's role=alert plus moved focus (avoids a double announcement). Noted: after Try again, the pressed button unmounts and focus isn't moved (QA to check).
- qa-tester re-check (SendMessage): D1 and U1–U3, U8 in a real browser, U9 notice captures, final screenshots and GIF.
- qa-tester re-check: PASS 6/6, D1 fixed in the browser, U1–U3, U7–U9 proven, 1701 tests. New F1 Medium: focus drops after Try again.
- F1: the Lead fixed it directly (one file plus a test, per the one-file rule; no third fix round). 1703/1703 tests, lint and typecheck clean.
- review.md written: no open blocking finding.

## Phase 6: Ship
- Commit 35b62d3, PR #166 into dev; demo on pr-media at 3c31347. Board: In Progress → Agent Review, Stage Testing; AC1–AC6 ticked on #164. The PR was opened from the machine's gh login (sandythomas1), so the owner merges.
- Dispatches: 1 design agent, 3 implementer runs (build + 2 fix rounds), 3 qa-tester runs (incl. 1 maxTurns continuation), 1 policy-reviewer, 1 ux-language-advocate. Roster: design, implementer, qa-tester, policy-reviewer, ux-language-advocate.
