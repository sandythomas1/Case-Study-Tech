# Component usage guide

What #58 built from this handoff, and which Issue uses each piece. Values come from
[tokens-assets.md](tokens-assets.md); defects and decisions from [discrepancies.md](discrepancies.md).
Captures are named `<platform>-<nn>-<state>.png` in [captures/](captures/INDEX.md); `*-03` means the
web, iOS and Android captures of state 03.

Every component takes its words from the screen. None adds student-facing copy of its own. All code
is in `apps/student/src`.

## Theme

| Module | Holds | Notes |
|---|---|---|
| `theme/palette.ts` | Colour tokens, scrim, shadow tints, avatar colours, `contrastPairs` | The only place a hex colour may appear. Add a pair to `contrastPairs` for every new text or control colour |
| `theme/typography.ts` | Type roles (`body`, `lead`, `intro`, `label`, `button`, `meta`, `eyebrow`, `h1`, `h2`, `pageTitle`, `featureTitle`, `cardTitle`, `recoveryTitle`, `score`, `brand`) and `typeFor(role, mode)` for the stacked sizes | DM Sans for text, Manrope for headings and the score |
| `theme/fonts.ts` | The bundled font faces and `useBundledFonts()` | Loaded from the app bundle, never from Google at run time |
| `theme/spacing.ts`, `radii.ts`, `elevation.ts` | 4 px spacing scale, corner radii, card/dialog/sheet shadows per platform | Spacing values in the reference that are off the 4 px scale round to it, except page padding (26/18) |
| `theme/layout.ts` | Page width, header and tab bar heights, minimum control sizes, the 700 px breakpoint and `useLayoutMode()` | Web at 700 px or wider is `wide`; narrower web and every phone are `stacked` |

## Components

| Component | Reference captures | Used by | Props |
|---|---|---|---|
| `Button` (#24, restyled) | `*-01`, `*-04`, `*-24` | All screens | `label`, `onPress`, `tone`, `disabled`, `busy`, `icon`, `iconPosition`, `fullWidth`. The icon is decorative and drawn in the label colour. `fullWidth` fills the container with the label at the start and a trailing icon at the end |
| `TextField`, `Checkbox` (#24, restyled) | `*-06`, `*-17` | #29, #32 | Unchanged |
| `Banner` (#24, restyled) | `*-02`, `*-07`, `*-12`, `*-13`, `*-15`, `*-16`, `*-19` | #43, #44, #33, #38 | `tone`, `title`, `children`, `appearance`, `icon`. `appearance` changes only the colours and icon; `tone` still sets the role and announcement |
| `Dialog` (#24, restyled) | `*-24`, `*-28` | #38, #46 | Unchanged |
| `SessionTimer` (#24, restyled as the sage pill) | `*-10`, `*-11`, `*-17` | #32, #43 | Unchanged. It replaces the separate `TimerPill` in the plan |
| `icons/Icon` | All | All | `name` (14 icons), `color`, `size`, `label`. Hidden from assistive technology unless `label` is given |
| `icons/ClientAvatar` | `*-03`, `*-04`, `*-10` | #28, #29, #43 | `tone` (`sage`, `lavender`, `amber`), `size`, `badge`, `label`. Decorative by default (D-19) |
| `presentation/Brand` | `*-01`, `*-03` | #17 | `name` |
| `presentation/PageHeader` | `*-03`, `*-25`, `*-27` | #28, #41, #25 | `eyebrow`, `title`, `intro`, `size` (`page` or `feature`), `headingRef` (lets a screen move focus to the heading). The title is the screen's level-1 heading |
| `presentation/Notice` | `*-05`, `*-06`, `*-14` | #29, #44, #75 | `kind` (`standard` sage with the success tick, `neutral` sage with the information mark and no tick, `content` amber), `title`, `children`. Always polite. Use `neutral` for news that isn't a success, such as "Still waiting for approval." It reuses the Banner's `appearance` and `icon` props, with no new colours or glyph |
| `presentation/SessionHeader` | `*-10`, `*-12`, `*-13`, `*-16`, `*-17` | #32, #43, #44, #33 | `title`, `subtitle`, `avatarTone`, `timer`, `endAction`. Leave `endAction` out, or pass it disabled, once the attempt has ended or lost content (D-5) |
| `presentation/ScenarioCard` | `*-03` | #28 | `tone`, `eyebrow`, `clientName`, `objective`, `badge`, `actionLabel`, `onAction`. The client name is a level-2 heading. The action is a full-width quiet `Button` with the chevron at its end |
| `presentation/HeaderTabs` | Web `*-03`, `*-25`, `*-27` | #17 | `label` (landmark name), `items` (`key`, `label`, `href`, `current`, `onPress`). The current page is exposed (D-23) |
| `presentation/TabBarLabel` | iOS and Android `*-03`, `*-25`, `*-27` | `src/app/(student)/_layout.tsx` | React Navigation's `tabBarLabel` arguments |
| `report/ScoreRing` | `*-20`, `*-21` | #38 | `value`, `max`, `display`, `size`, `strokeWidth`, `label`. Arc = value / max, centred, starts at the top. Shows `display` as given, never a percent (D-1) |
| `report/ScoreHero` | `*-20`, `*-21`, `*-22` | #38 | Scored: `label` (a plain eyebrow), `overall`, `scale`, `summary`, `spokenScore`. Unavailable: `unavailableMessage`, optional `label` (D-35). The scored `overall` must have `role: 'primary'`; a secondary overall does not compile |
| `report/CategoryRow` | `*-20`, `*-21` | #38 | `letter`, `category`, `scale`, `unratedLabel`, `reasonText`, `showLevel` (default true) |
| `report/ReportStatePanel` | `*-18`, `*-19` | #38 | `state` `loading` with `message`; or `failure` / `unavailable` with `title`, `message`, `actions` |

The report components take report contract v1 fields (`report/report-contract.v1.md`) as props,
typed in `components/report/types.ts`. They never call the grader, never compute or round a score,
and hold no grade, weight or instrument name. Tests read `report/fixtures/v1/`; the app does not.

- Use ScoreHero's scored variant only when overall.role is primary; #38 owns the
  safety_not_demonstrated layout. There the safety result leads and the overall is secondary
  (SCO-5, contract section 5).
- Pass `showLevel={false}` to `CategoryRow` wherever the contract does not show rated levels
  (contract decision D-2): `insufficient_evidence`, and `safety_not_demonstrated` without an
  average, until D-2 is decided. The row then shows the category's name and weight only. #38
  applies the rule; the component never decides it.

## Native differences

- **Navigation.** Web uses `HeaderTabs`: links in a `nav` landmark, the current one marked
  `aria-current="page"`. iOS and Android use React Navigation's bottom tabs, which mark the current
  tab as selected; `TabBarLabel` adds an underline so the cue is not colour alone.
- **Shadows.** Web uses `boxShadow`, iOS the shadow properties (radius is half the reference blur),
  Android `elevation`.
- **Fonts.** iOS and Android load each weight as its own face. Android before API 29 shows only the
  regular face, so weights fall back to synthetic bold there. Text keeps system font scaling.
- **Sizes.** Stacked layouts use the reference's mobile sizes (`typeFor`), and Android's page title
  is smaller than iOS's. Icon-only buttons are 42 px on web, 44 px on iOS and 48 px on Android.
- **Backdrop.** Dialogs keep #24's translucent black scrim. The reference's tinted, blurred backdrop
  is not drawn.
- **Native builds.** `react-native-svg` and `expo-font` are native modules, so iOS and Android dev
  clients must be rebuilt before they show the icons and fonts.

## Asset provenance

| Asset | Source | Where |
|---|---|---|
| 14 icons | Original redraws from the captures, not the prototype markup (PA-8) | `components/icons/Icon.tsx` |
| Client avatar | Original redraw of the reference portrait, recoloured per scenario card tone | `components/icons/ClientAvatar.tsx` |
| DM Sans, Manrope | `@expo-google-fonts/dm-sans` and `@expo-google-fonts/manrope`, SIL Open Font License 1.1 | Font files load from the packages; licences in `apps/student/assets/fonts/` |
| Colours, type, spacing, radii, shadows | The pinned Make file (design values) | `apps/student/src/theme/` |

## Remaining screen work

| Piece | Owner |
|---|---|
| Mobile top bar with back arrow, route wiring for `HeaderTabs` | #17 |
| Library screen with `ScenarioCard`s | #28 |
| Setup list, prep screen notices | #29 |
| Chat bubbles and composer layout | #32 |
| Conduct warning strip and ended state | #33 |
| Status pill, voice check card, voice recovery cards | #43 |
| Conversation-lost recovery | #44 |
| Report: safety banner, radar chart, insight cards, crisis resources, keep-your-report card, score hero label and summary wording (D-30), unavailable wording (D-35) | #38 (with #37, #34, #42) |
| Download card and file row, share sheet | #42 |
| History rows and empty history | #41 |
| Account card and settings | #25, #46 |
