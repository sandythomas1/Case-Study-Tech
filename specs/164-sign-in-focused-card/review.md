# Review: #164 sign-in screen as a focused card

> Review Depth: Standard review · Date: 2026-12-03 · Reviewers: policy-reviewer, ux-language-advocate, qa-tester (Lead consolidation)

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| P1 | policy-reviewer | ESCALATE (non-blocking) | The helper line named an instructor approver; POLICY §1 has no instructor role, and ACC-6 says only the admin decides | **Fixed** by owner decision "Reword to match policy (Recommended)": "First time here? After you sign in, you'll request access. You can start once it's approved." |
| U1 | ux-language-advocate | BLOCKING | Google unreachable on web was a dead end, with no control | **Fixed** by owner decision ""Try again" button (Recommended)": a secondary Try again (existing `accessCopy.error.action`) reloads the GSI script |
| D1 | qa-tester | Medium | The web busy button was 158 px wide and left-aligned | **Fixed** (fix round 1): 400 px at 1280, 354 at 390, centred |
| F1 | qa-tester | Medium | Keyboard focus dropped to `<body>` after Try again (WCAG 2.4.3) | **Fixed** (Lead, test-first): focus moves to the heading on retry and to the banner if Google fails again. Proven in jsdom (tests/web/sign-in-card.test.tsx); not re-recorded in a browser |
| U2 | ux | Non-blocking | The h1 split the product name at 390 | **Fixed**: no-break space in the name |
| U3 | ux | Non-blocking | The refused banner was all title | **Fixed**: title plus body, existing words split, session.ts untouched |
| U7 | ux | Non-blocking | Live region and focus on busy→error | **Fixed**: one always-mounted polite region for busy; errors use the Banner's role=alert plus moved focus (L1: avoids a double announcement) |
| U8 | ux | Non-blocking | "Not configured" was plain text in the button slot | **Fixed**: an error Banner in the one message slot, same words |
| U9 | ux | Evidence gap | No capture of the notice states in the card | **Fixed**: notice-expired-*, notice-deletion-* screenshots |
| U4 | ux | Non-blocking | The product name appears twice (Brand + h1) | **Deferred**: the Issue asks for Brand; follow-up suggestion |
| U5 | ux | Non-blocking | Stale route titles "Welcome"/"Sign in" | **Deferred**: the tab shows the product name; `documentTitle('Sign in')` would be new derived wording |
| U6 | ux | Non-blocking | Preview/error banners are larger than the intro | **Deferred**: shared design-system change; follow-up suggestion |
| U10 | ux | Non-blocking | Access copy says "ask your instructor" | **Deferred** to Issue #165 (owner: "Follow-up Issue (Recommended)") |
| D2 | qa | Low, pre-existing | No `<main>` landmark (axe best-practice `region`) | **Deferred**: pre-existing, not WCAG A/AA; follow-up suggestion |
| D3 | qa | Low, pre-existing | Flaky timer regex, tests/web/voice-session.test.tsx:275 | **Deferred**: pre-existing, outside #164; follow-up suggestion |
| I1 | qa | Info | At 390 the unreachable banner title breaks at "sign- / in." | Accepted: browser hyphen break, the words are unchanged |

Owner decisions during review are quoted verbatim in build-log.md and on #164. No open blocking finding.