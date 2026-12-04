# Sign-in screen as a focused card (#164)
Branch: feature/164-sign-in-focused-card · Lead run: 2026-12-03 · Status: building
Intent: direction B sign-in card on web and phone; "CaseStudy Tech" name; neutral Google button; boundary below the card; states in one place.
Change surfaces: UI and copy only (apps/student auth + access copy). No auth behavior change.
Likely touch points: src/auth/SignInPanel.tsx, GoogleButton(.web).tsx, src/app/sign-in.tsx, src/app/index.tsx, src/access/copy.ts, components/presentation/Brand.tsx, tests.
Coordination: none (#39 and #43 merged into dev).