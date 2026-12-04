# Access-screen contact wording (#165)
Branch: feature/165-access-contact-wording · Lead run: 2026-12-03 · Status: building
Intent: the denied and can't-request screens say "contact your program administrator" instead of "ask your instructor" (OD-1). AC1: no instructor contact/approver string except ETH-1. AC2: approved wording shown (tests + screenshots at 1280/390).
Change surfaces: user-visible copy only.
Likely touch points: apps/student/src/access/copy.ts; tests/access-screens.test.tsx; tests/web/access-screen.test.tsx.
Coordination: none (#20 is the only other active plan, speech service only).
