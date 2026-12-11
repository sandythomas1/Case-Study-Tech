# Tasks: 058-figma-visual-tokens
Status: done

All paths under `apps/student/`. Source of values: `docs/design/figma-reference/tokens-assets.md`,
`discrepancies.md`, `screen-state-matrix.md`, `captures/`. Never copy prototype markup (PA-8).

- [x] T1 @implementer (R1, R2) Dependencies via `npx expo install expo-font react-native-svg` and
  `npm install @expo-google-fonts/dm-sans @expo-google-fonts/manrope`; lockfile written with npm 11.19.1
  (README). Fonts loaded in `src/app/_layout.tsx` from the packages' local TTFs (weights per tokens-assets:
  DM Sans 400/500/600/700, Manrope 600/700/800), splash/blank until loaded, a load failure falls back to
  system fonts and never blocks the app. OFL licence text shipped next to the fonts (or documented path in
  node_modules + copied `assets/fonts/OFL.txt`). `allowFontScaling` stays on. Jest mocks for expo-font.
- [x] T2 @implementer (R1) `src/theme/typography.ts`, `spacing.ts` (4 px scale), `radii.ts`, `elevation.ts`
  (web boxShadow / iOS shadow / Android elevation via Platform), `layout.ts` (page max width, header
  heights, min control sizes, 700 px breakpoint + `useLayoutMode()` hook: web ≥700 = wide, else stacked).
  Tests pin values to tokens-assets.md.
- [x] T3 @implementer (R3) `src/components/icons/` : the 14 icons as react-native-svg components, 24×24
  viewBox, stroke 1.8, round caps/joins, `color` prop (default currentColor-equivalent), hidden from AT by
  default (`accessible={false}`, `aria-hidden`, `importantForAccessibility="no-hide-descendants"`); an
  optional `label` makes it a named image. `ClientAvatar` (Alex/Jordan/Sam colourways), decorative by
  default (D-19). Original redraws from the captures. Provenance row in the usage guide.
- [x] T4 @implementer (R4, R8) Restyle the #24 primitives with the type/radii/spacing tokens (Button 48 px min,
  radius 12–14, DM Sans 600; TextField; Checkbox; Banner radius 16–18 + icon from T3; Dialog radius 24,
  padding 32, width min(460,100%), Manrope title; SessionTimer as the sage pill with tabular figures). Extend
  in place; no new semantic/focus/announcement code. Existing behavior tests stay green.
- [x] T5 @implementer (R4) `src/components/presentation/`: `ScenarioCard` (tone sage|lavender|amber, eyebrow,
  client name, objective, badge, action via Button), `Notice` (standard sage / content amber, composes
  Banner), `PageHeader` (eyebrow, h1 by role, intro), `SessionHeader` (client, timer slot, end action slot;
  End can be hidden/disabled per D-5), `TimerPill` if not covered by SessionTimer, navigation presentation:
  web header tabs and native bottom-tab styling with the active tab exposed (web `aria-current="page"`,
  native `accessibilityState.selected`) (D-23), `Brand`.
- [x] T6 @implementer (R5, R6) Report presentation: `ScoreRing` (SVG arc proportional to value/scale max,
  centred, no percent sign, value text = supplied `display` string, never rounded by the app), `ScoreHero`
  (label, display value + "/{max}", optional summary, ring; unavailable variant = plain sentence slot, no
  number, D-35), `CategoryRow` (letter, name, weight as percent, level `n / max` + optional label; unrated
  row), `ReportStatePanel` (loading with polite status, failure, unavailable). Props typed from report
  contract v1 fields; fixtures from `report/fixtures/v1/` in tests only. Geometry tests: arc length,
  centre, start angle, 0 and max edge cases, invalid inputs clamp.
- [x] T7 @implementer (R4) Contrast pairs added to `palette.ts` for every new fg/bg the components draw
  (e.g. amberInk on amber, teal on sage, purple on lavender); palette test stays green.
- [x] T8 @implementer (R1, AC5) Component tests (RNTL) + axe on web (`tests/web/axe.test.tsx` pattern) for
  every new component; existing 307 tests stay green; lint and typecheck clean.
- [x] T9 @implementer (R7) `docs/design/figma-reference/components.md` (usage guide): component → reference
  capture(s) → consuming Issue → props; documented native differences; asset provenance; remaining
  screen-specific work and its owner Issue. Link it from the figma-reference README and the app README.
- [ ] T10 @qa (AC1–AC5) Verification, side-by-side web captures vs reference, demo GIF.
