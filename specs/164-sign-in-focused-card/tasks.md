# Tasks: #164 sign-in focused card

| # | Owner | Task | Covers |
|---|---|---|---|
| T1 | @implementer | [x] `productName` â†’ "CaseStudy Tech" (src/access/copy.ts, `EDUCATIONAL_BOUNDARY`, any literal "Case-Study-Tech" in user-visible app strings, document titles); update tests | AC2 |
| T2 | @implementer | [x] Neutral Google button (web + native): white, 1 px #747775 border, #1F1F1F label, â‰¥48 px, full card width, inline react-native-svg G mark, label "Sign in with Google", busy = disabled + spinner + "Signing inâ€¦" inside the button | AC4, AC5 |
| T3 | @implementer | [x] SignInPanel as a centered card (â‰¤ ~480 px, sage page background, centered when it fits; full width with page padding on phone): Brand, h1 "Sign in to CaseStudy Tech", existing intro, button, trust line, helper line; boundary below the card with bold lead sentence, muted â‰¥14 px, AA | AC1â€“AC3 |
| T4 | @implementer | [x] One error banner above the button for both the Google-unreachable error (title/body split, same words) and the session error (existing Banner, caller-written title); remove the separate positions | AC4 |
| T5 | @implementer | [x] Tests: copy, a11y (axe, â‰¥44 px, button accessible name), states, unchanged sign-in behavior | AC2â€“AC6 |
| T6 | @qa | [x] Run all apps/student checks; screenshots at 1280 and 390 (signed out, busy, both errors; Welcome with Preview notice) next to the canvas artboards; demo GIF per pr-demo; verification.md | AC1â€“AC6 |
