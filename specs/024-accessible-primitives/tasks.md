# Tasks: 024-accessible-primitives

Status: done · Spec: `spec.md` · Decisions: `build-log.md` Phase 3,
`docs/decisions/a11y-tool-axe-core.md`

## [x] T1 @implementer: Palette tokens and contrast test (R3, R5, AC3)
- Add `apps/student/src/theme/palette.ts` with the Figma Make tokens: ivory #F7F7F2, white #FFFFFF,
  ink #243D39, muted #52645F, teal #216653, tealDark #194F41, sage #E4EDE6, lavender #EDE9F5,
  purple #655384, border #CBD6CE (decorative only), inputBorder #6F817A (new), amber #FAEDCF,
  amberInk #75551B, rose #F9E7E3, red #8C3B34, disabled #E2E7E2. Also export the list of
  foreground/background pairs the components actually use, each tagged `text` (≥4.5) or `ui` (≥3).
- `Page.tsx` `colors` keeps its keys but maps them to these tokens, so existing screens adopt the
  palette without touching their code.
- `tests/palette.test.ts` computes WCAG 2.x relative-luminance contrast for every pair and fails
  below its threshold. A unit test of the contrast function covers known values (#000/#FFF = 21,
  equal colours = 1).

## [x] T2 @implementer: Primitives (R1–R4)
In `apps/student/src/components/`, one file per primitive or a small set, all re-using
`moveFocus` and the focus style from `Page.tsx`:
- `Button`: the `ActionButton` implementation moves here (`ActionButton` stays exported from
  `Page.tsx` as an alias). Tones primary, secondary, danger, quiet; `disabled` and `busy` states
  exposed through `accessibilityState`/`aria-*`; min height 48; visible focus ring
  (3px teal on an ivory gap).
- `TextField`: a visible label tied to the input, an optional hint, and an error announced
  assertively and linked to the input (`aria-describedby` on web). The edge uses `inputBorder`.
- `Checkbox`: role `checkbox`, `checked` state, label as the name, toggles on Space on web, 48px
  target, edge `inputBorder`, check mark plus fill (not colour alone).
- `Banner`: tones info, success, warning, error. Each has a visible text label prefix and role
  `alert` (warning, error) or `status` (info, success). It reuses the `AlertText`/`NoticeText`
  behaviour rather than a second implementation.
- `Dialog`: modal confirmation with a title (its name), a body, and confirm/cancel actions. Focus
  moves to the title or first action on open, is trapped on web, Escape cancels, and focus returns
  to the trigger on close.
- `SessionTimer`: takes `remainingSeconds` as a prop and shows mm:ss with a text label. It's not a
  live region per tick. It announces politely at 5 minutes and 1 minute, and assertively at 0.
  Thresholds are props with these defaults.

## [x] T3 @implementer: Tests (R5, AC1, AC2)
- Add axe-core (approved; `npm@11.19.1 install --ignore-scripts`, then `npm ci`) as a devDependency.
- Split `jest.config.cjs` into `projects`: the existing native project (unchanged tests) and a web
  project (preset `jest-expo/web`, jsdom) for `tests/web/**`.
- Native (RNTL) tests per primitive: role, name, state, announcements and the timer thresholds.
- Web tests render with `react-dom` into jsdom (no extra testing library unless blocked) and run
  axe on each primitive in each state with zero violations. Keyboard tests cover Tab and Shift+Tab
  order, Enter/Space activation, the Checkbox Space toggle, the Dialog Escape, the focus trap and
  focus return.
- Mutation-check at least one axe test (remove a label, confirm it fails, then restore).

## [x] T4 @implementer: Migrate existing screens (R6)
- Account's sign-out and delete confirmation, and any other `ActionButton`/notice use, move onto
  the primitives with no copy or behaviour change. Existing tests pass unchanged.
- No new routes or screens.

## [x] T5 @qa: Verify
- The suite, lint and typecheck; keyboard-only proof on web via Playwright; before and after
  screenshots; the demo GIF; `verification.md`.
