# Figma visual fidelity and cross-screen navigation (#60)
Branch: feature/60-figma-fidelity · Lead run: 2026-12-14 · Status: verifying
Intent: every reference screen/state captured or a justified difference; navigation, recovery and report-exit transitions pass with no dead controls; regressions covered; mismatches fixed, accepted or linked; fixture vs real evidence separated.
Change surfaces: presentation (wide-web header nav, Account layout, leave-dialog emphasis, recovery cards), one owner-approved copy change (Preview notice), docs (discrepancies D-40..D-48).
Likely touch points: apps/student/src/app/(student)/_layout.tsx, account/*, report/ReportScreen.tsx, session/SessionCard.tsx, components/PreviewScreen.tsx, docs/design/figma-reference/discrepancies.md.
Coordination: #45 (PR #230) adds role=main to PageFrame/screens; this branch moves Account off PageFrame and adds its own main. #228 owns the grading-wait screen. No merge into dev before promotion PR #227 lands.
