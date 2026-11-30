# Tokens and assets

Everything here comes from the pinned `src/index.css` (SHA-256 `63e318bf…d9dba0`) and `src/App.tsx`
(SHA-256 `5bb44b4b…0f20c9`). See [README.md](README.md) for the full hashes. Contrast ratios were
computed with the WCAG 2.x relative-luminance formula.

#24 owns accessible behavior. #58 owns visual styling. Both use these values. Neither copies the
prototype CSS (PA-8).

## Owner decision, 2026-11-30

- #24 adopts the Figma teal palette below now. It does not wait for #58.
- #24 adds an `inputBorder` token, `#6F817A`, for the edges of text fields, text areas, checkboxes
  and radio options. It is 3.83:1 on ivory, so it meets WCAG 1.4.11 (3:1).
- `--border` `#CBD6CE` stays, for decorative edges only: card outlines, dividers, the bottom-sheet
  handle and the navigation rules. It never marks the edge of a control.

`inputBorder` on every surface a control sits on:

| Surface | Hex | Ratio | 3:1 |
|---|---|---|---|
| Ivory page | `#F7F7F2` | 3.83:1 | Pass |
| White card or dialog | `#FFFFFF` | 4.12:1 | Pass |
| Sage | `#E4EDE6` | 3.44:1 | Pass |
| Session background | `#F3F6F1` | 3.78:1 | Pass |
| Chat thread | `#FBFCF9` | 4.00:1 | Pass |
| Amber (crisis opt-in) | `#FAEDCF` | 3.55:1 | Pass |
| Lavender | `#EDE9F5` | 3.45:1 | Pass |

## Colors

### Tokens

| Token | Hex | Used for |
|---|---|---|
| `--ivory` | `#F7F7F2` | Page background. Inner ring of the focus indicator |
| `--white` | `#FFFFFF` | Cards, dialogs, session header, chat |
| `--ink` | `#243D39` | Main text. Keep-your-report card background |
| `--muted` | `#52645F` | Secondary text, inactive tabs, disabled button text |
| `--teal` | `#216653` | Primary button, links, eyebrows, active tab text, focus ring, checked controls, radar data |
| `--teal-dark` | `#194F41` | Primary button hover |
| `--sage` | `#E4EDE6` | Secondary button, client chat bubble, timer pill, score hero, active tab pill, standard notices |
| `--lavender` | `#EDE9F5` | Student chat bubble, "What to try next" card, avatar initials background |
| `--purple` | `#655384` | Initials, empty-history artwork |
| `--border` | `#CBD6CE` | Decorative edges only (see the owner decision above) |
| `--amber` | `#FAEDCF` | Warnings, recovery states, crisis notice, crisis scenario card |
| `--amber-ink` | `#75551B` | Text on amber |
| `--rose` | `#F9E7E3` | Safety banner, conduct-ended state, danger dialog icon |
| `--red` | `#8C3B34` | Danger button, "End session", text on rose, crisis resource link |
| `--disabled` | `#E2E7E2` | Disabled button background |
| `inputBorder` (new, #24) | `#6F817A` | Edges of fields, checkboxes and radio options |

### Other literal colors in the CSS

| Hex | Used for |
|---|---|
| `#F3F6F1` | Session screen background |
| `#FBFCF9` | Chat thread background |
| `#F4F8F5` | Checked format option background |
| `#D6E5DA` | Secondary button hover |
| `#D9E3DF` | Body text on the ink keep-your-report card |
| `#FFF9F8`, border `#EFC8C1` | Crisis resources card |
| `#FAFBF8` | Expanded history row |
| `#E7ECE8`, `#E5EBE6` | List dividers |
| `#DCE4DE` | Radar spokes |
| `#DFC98E` | Session warning border |
| `#F2F5F1` | Android bottom bar |
| `rgba(255,255,255,.7)` | Buttons on tinted cards and inline states |
| `#4285F4` | Google "G" mark |
| `#E8ECE9`, `#22302D`, `#C8A95C`, `#CF8F88`, `#AEBBB3`, `#DBC68E`, `#FFFDF7` | Prototype-only: page behind the device, device bezel, flow page and reviewer panel. Not built |

## Contrast

Text needs 4.5:1 (1.4.3). Control edges, focus indicators and meaningful graphics need 3:1 (1.4.11).

| Kind | Foreground | Background | Ratio | Needs | Result | Where |
|---|---|---|---|---|---|---|
| Text | `--ink` | `--ivory` | 10.85:1 | 4.5 | Pass | Body text |
| Text | `--ink` | `--white` | 11.66:1 | 4.5 | Pass | Cards, dialogs |
| Text | `--ink` | `--sage` | 9.74:1 | 4.5 | Pass | Secondary button, client bubble, timer |
| Text | `--ink` | `--lavender` | 9.76:1 | 4.5 | Pass | Student bubble |
| Text | `--ink` | `#F3F6F1` | 10.69:1 | 4.5 | Pass | Session screen |
| Text | `--ink` | `#D6E5DA` | 8.93:1 | 4.5 | Pass | Secondary button hover |
| Text | `--ink` | white 70% over sage, lavender or amber | 11.04–11.19:1 | 4.5 | Pass | Buttons on tinted cards |
| Text | `--muted` | `--ivory` | 5.84:1 | 4.5 | Pass | Paragraphs |
| Text | `--muted` | `--white` | 6.27:1 | 4.5 | Pass | Labels on cards |
| Text | `--muted` | `--sage` | 5.25:1 | 4.5 | Pass | Score unit, flow labels |
| Text | `--muted` | `--lavender` | 5.25:1 | 4.5 | Pass | Muted text on lavender |
| Text | `--muted` | `--disabled` | 5.01:1 | 4.5 | Pass | Disabled button |
| Text | `--muted` | `#FBFCF9` | 6.09:1 | 4.5 | Pass | Turn labels |
| Text | `--muted` | `#F2F5F1` | 5.71:1 | 4.5 | Pass | Android tab labels |
| Text | `--teal` | `--ivory` | 6.32:1 | 4.5 | Pass | Eyebrows, quiet buttons, back link |
| Text | `--teal` | `--white` | 6.80:1 | 4.5 | Pass | Quiet buttons on cards |
| Text | `--teal` | `--sage` | 5.68:1 | 4.5 | Pass | Report label, category letters, active tab |
| Text | `--white` | `--teal` | 6.80:1 | 4.5 | Pass | Primary button |
| Text | `--white` | `--teal-dark` | 9.39:1 | 4.5 | Pass | Primary button hover |
| Text | `--white` | `--red` | 7.53:1 | 4.5 | Pass | Danger button |
| Text | `--white` | `--ink` | 11.66:1 | 4.5 | Pass | Keep-your-report heading |
| Text | `#D9E3DF` | `--ink` | 8.88:1 | 4.5 | Pass | Keep-your-report body |
| Text | `--purple` | `--lavender` | 5.63:1 | 4.5 | Pass | Initials |
| Text | `--amber-ink` | `--amber` | 5.89:1 | 4.5 | Pass | Warnings, crisis opt-in |
| Text | `--amber-ink` | white 70% over amber | 6.56:1 | 4.5 | Pass | Buttons in amber states |
| Text | `--red` | `--rose` | 6.30:1 | 4.5 | Pass | Safety banner, conduct ended |
| Text | `--red` | `--white` | 7.53:1 | 4.5 | Pass | "End session", danger heading |
| Text | `--red` | `#FFF9F8` | 7.22:1 | 4.5 | Pass | Crisis resource link |
| Logo | `#4285F4` | `--white` | 3.56:1 | Exempt | Logo | Google "G". Logos are exempt. Use Google's official button artwork |
| Edge | `inputBorder` | `--ivory` | 3.83:1 | 3 | Pass | Field and checkbox edges (owner decision) |
| Edge | `--border` | `--ivory` | 1.39:1 | 3 | **Fail** | Decorative only from now on. Was the field edge (D-13) |
| Edge | `--border` | `--white` | 1.49:1 | 3 | **Fail** | Decorative only from now on |
| Focus | `--teal` | `--ivory` | 6.32:1 | 3 | Pass | Focus ring |
| Focus | `--teal` | `--white` | 6.80:1 | 3 | Pass | Focus ring on cards; checked option border; checkbox fill |
| Focus | `--teal` | `--sage` | 5.68:1 | 3 | Pass | Focus ring near sage surfaces |
| Graphic | `--teal` | `--white` | 6.80:1 | 3 | Pass | Radar data shape and points |
| Graphic | `#DCE4DE`, `--border` | `--white` | 1.30:1, 1.49:1 | 3 | Fail, allowed | Radar grid. The category list carries the same values in text, so the grid is supporting only |
| Edge | `#DFC98E` | `--amber` | 1.40:1 | 3 | Fail, allowed | Warning border. The amber fill and the text carry the message |
| Surface | `--disabled` | `--ivory` | 1.17:1 | Exempt | Exempt | Disabled controls are exempt. The disabled state must also be exposed to assistive technology |

Status is never shown by color alone. Every amber or rose state has an icon and a plain sentence.

## Typography

| Family | Weights loaded | Used for | Licence |
|---|---|---|---|
| DM Sans | 400, 500, 600, 700 | Body, buttons, labels | SIL Open Font License 1.1 |
| Manrope | 600, 700, 800 | Headings, brand, scores | SIL Open Font License 1.1 |
| Roboto | 400, 500, 700 | Android top bar and tabs | SIL Open Font License 1.1 (Google Fonts lists it under the OFL; older releases were Apache 2.0) |
| System font (`-apple-system`, SF Pro Text) | System | iOS top bar and tabs | Apple's font, never bundled. Use the platform's default font |

Font use:

- The prototype loads fonts from Google Fonts at run time. The app must not. Bundle the OFL font
  files with the app on all three platforms, so no request goes to Google when a screen opens. The
  OFL allows bundling and redistribution. Keep the licence text next to the font files.
- The app has no font-loading package yet (`apps/student/package.json`). Adding one is a new
  dependency, so the owner approves it first. #58 proposes the method.
- Native text must scale with the system text size (Dynamic Type, Android font scale).

Type scale (web, then iOS and Android where they differ):

| Role | Font | Size and weight | Notes |
|---|---|---|---|
| Body | DM Sans | 16 px, 400, line height 1.45 | |
| Lead paragraph | DM Sans | 18 px, line height 1.55 | |
| Page intro | DM Sans | 17 px; mobile 15 px | |
| Small and meta labels | DM Sans | 13 px, 700 | Mobile tab labels 11 px |
| Eyebrow | DM Sans | 13 px, 800, uppercase, 0.08em tracking, teal | |
| h1 default | Manrope | 30 px, line height 1.15, −0.025em | All headings use this tracking |
| h2 default | Manrope | 19 px, line height 1.25 | |
| Welcome h1 | Manrope | 48 px; mobile 36 px | |
| Page h1 (history, account) | Manrope | 36 px; iOS 30 px; Android 27 px | |
| Preparation and report h1 | Manrope | 38 px; mobile 29 px | |
| Card titles (scenario, objective, setup, dialog) | Manrope | 26 px; mobile 21–23 px | |
| Recovery state h1 | Manrope | 27 px; mobile 23 px | |
| Overall score | Manrope | 800, 56 px, −0.05em; mobile 42 px | Shown as one decimal, never a percent (D-1) |
| Brand | Manrope | 600, 18 px; "Tech" in teal | |

## Spacing, size and layout

- There is no spacing scale. Common values: 8, 10, 12, 14, 16, 18, 20, 24, 28, 32 and 40 px. #58 may
  round these to a 4 px scale.
- Page: max width 1120 px, padding 48 px top and 40 px sides on web; 26 px and 18 px on mobile.
- Web header 72 px. Session header 66 px; mobile 62 px. Mobile top bar 58 px. Mobile tab bar 78 px
  on iOS and 76 px on Android.
- Minimum control height: buttons 48 px, format options 52 px, icon buttons and tabs 42–44 px. All
  pass the 24 px target size (WCAG 2.5.8) and the 44 pt and 48 dp native guidelines, except icon
  buttons at 42 px, which #24 raises to 44 pt or 48 dp on native.
- Dialog width `min(460px, 100%)`, padding 32 px.

### Radii

| Radius | Used for |
|---|---|
| 99 px | Pills: timer, badge, status pill, report label |
| 28 px | Hero blocks: welcome art, objective card, score hero, bottom sheet top |
| 24 px | Large cards: scenario, setup, chat, dialog, safety banner, profile |
| 20 px | Medium cards: insights, keep card, account and settings |
| 16–18 px | Notices, inline states, history rows |
| 12–14 px | Buttons, fields, format options, file rows |
| 9–11 px | Small badges: category letters, brand mark |
| 50% | Avatars, score ring, icon circles |

### Shadows

| Name | Value | Used for |
|---|---|---|
| Card | `0 8px 24px rgba(36,61,57,.08)` | Floating notes |
| Dialog | `0 24px 80px rgba(0,0,0,.18)` | Dialogs |
| Sheet | `0 -10px 35px rgba(36,61,57,.12)` | Bottom sheet |
| Backdrop | `rgba(25,39,35,.48)` with a 3 px blur | Behind dialogs |

Native shadows differ by platform (iOS shadow, Android elevation). #58 maps them.

## Focus

- Web: `:focus-visible` draws two rings with `box-shadow`: 3 px ivory, then 2 px teal outside it
  (`0 0 0 3px var(--ivory), 0 0 0 5px var(--teal)`). The outline is removed, so the ring is the only
  indicator. Teal passes 3:1 on every surface in the contrast table.
- In Windows high-contrast (forced colors) mode, box shadows disappear. #24 adds a transparent
  outline so a focus indicator remains.
- Native: React Native has no `:focus-visible`. #24 gives each primitive a visible focused state
  for keyboards and switch control, and relies on VoiceOver and TalkBack for their own focus.

## Breakpoints and platforms

- The only media query, `max-width: 700px`, moves the prototype's review tools. It does not change
  the product layout.
- The prototype chooses each layout by platform class (web, iOS, Android), not by width. It has no
  narrow-web layout.
- Proposal for #58: use the mobile stacked layout on web below 700 px, and the web layout above it.
  This is a proposal, not a baseline.
- Device frames (iOS 390×844 with 48 px corners, Android 412×915 with 30 px corners, 6 px
  `#22302D` bezel) exist only in the prototype. The captures use the same viewports without the
  bezel.

## Motion

| Animation | Where | Timing |
|---|---|---|
| Pulse rings | Voice avatar | 2.2 s, repeating |
| Bars | Grading "reflection" mark | 1.1 s, alternating |
| Button lift | Hover on any enabled button | Moves up 1 px, 0.18 s |
| Status pill switch | Voice session | Every 3.5 s (prototype simulation only) |
| Auto-advance | Grading → report | 2.1 s (prototype simulation only) |

`prefers-reduced-motion: reduce` cuts every animation and transition to 0.01 ms. Native builds read
the system setting (Reduce Motion, Remove animations) and do the same.

## Components and states

"Owner" is the Issue that builds the behavior. #58 styles all of them.

| Component | Variants and states | Owner |
|---|---|---|
| Button | Primary (teal), secondary (sage), quiet (text only), danger (red). Default, hover, focus, pressed, disabled. Disabled uses `--disabled` with `--muted` text | #24 |
| Text area (composer) | Default, focus, filled. Visible label "Your response". Placeholder "Write a response to {client}…" | #24 |
| Checkbox (crisis opt-in) | Unchecked, checked, focus. Teal fill, `inputBorder` edge | #24 |
| Radio group (Voice or Text) | Unchecked, checked (2 px teal edge, `#F4F8F5` fill), focus | #24 |
| Banner: inline state | Amber, with a role of alert. Sign-in failed, offline | #24 |
| Banner: recovery card | Amber (voice interrupted, conversation lost, grading failed, microphone off) or rose (conduct ended). Icon, eyebrow, heading, sentence, actions | #24, used by #43, #44, #33, #38 |
| Banner: session warning | Amber strip under the session header. Conduct warning | #24, used by #33 |
| Banner: notice | Sage (standard content notice) or amber (crisis content notice, new-conversation note) | #24, used by #29, #44 |
| Dialog | Leave report, delete account. Backdrop, optional close button, icon (sage or rose), heading, sentence, two or three actions | #24 |
| Session timer | Pill, sage, tabular figures. "mm:ss remaining" | #24 (behavior and announcements), #32 and #43 (use) |
| Status pill | White with a teal dot. "Client is speaking" / "Listening to you" | #43 |
| Navigation | Web header tabs, iOS and Android bottom tabs, mobile top bar with back arrow. Active tab: sage pill with teal or ink text | #17 (routes), #58 |
| Scenario card | Sage, lavender or amber tone. Eyebrow, client name, objective, badge, "View scenario" | #28 |
| Setup list | Label and value rows: format, length, feedback timing | #29 |
| Voice check card | Connection and microphone rows with check marks | #43 |
| Chat | Client bubble (sage, square bottom-left), student bubble (lavender, square bottom-right), turn label "You · turn n" | #32 |
| Score hero | Label, overall score with "/5", one-line summary, score ring | #38 |
| Safety banner | Rose, icon, "Safety requirement not demonstrated", sentence, secondary average | #38, #37 |
| Skill profile | Radar chart and category list: letter, name, weight, level | #38 |
| Insight cards | "What you handled well" (sage), "What to try next" (lavender) | #38 |
| Crisis resources | Light rose card with the 988 link | #38, #34 |
| Keep-your-report card | Ink background, export and leave actions | #38, #42 |
| Download card and file row | Web export confirmation | #42 |
| History row | Collapsed or expanded, with an expanded state exposed. Number, "Session n", overall | #41 |
| Empty history | Lavender artwork, heading, sentence, "Browse scenarios" | #41 |
| Account card and settings | Initials avatar, name, email, sign-out, danger zone | #25, #46 |

### Primitives owned by #24

#24 owns the semantics, keyboard and focus behavior, announcements and component accessibility
tests for:

- Button (all four variants)
- Text field and text area
- Checkbox
- Radio group (an input; the Voice or Text choice)
- Banners: inline state, recovery card, session warning, notice
- Dialog
- Session timer

#24 adopts the teal palette and the `inputBorder` token now (owner, 2026-11-30).

### What #58 styles

#58 reuses or extends the #24 primitives. It does not build a second button, field or dialog
library. It owns the visual fidelity and shared presentation of: scenario cards, content and status
notices, page and session headers, timer presentation, report category rows, score presentation,
dialog styling, and web and native navigation presentation. Screen-only pieces stay with their
screen Issue.

## Icons

Fourteen inline SVG icons, drawn in the Make file. No icon library is imported (the prototype's
`package.json` lists only React). Each is a 24×24 view box, stroke only, 1.8 stroke width, round
caps and joins, `currentColor`, and hidden from assistive technology.

| Name | Shape | Used for |
|---|---|---|
| `library` | Open book | Library tab |
| `history` | Clock with a back arrow | History tab, empty history |
| `account` | Person | Account tab |
| `back` | Left chevron | Back link, back arrow |
| `check` | Check mark | Report label, voice check, download done |
| `mic` | Microphone | Voice option, mute |
| `wifi` | Signal arcs | Connection rows, voice dropped, conversation lost |
| `send` | Paper plane | Send, text option |
| `download` | Down arrow to a tray | Export |
| `share` | Three linked dots | Defined but unused |
| `chevron` | Right chevron | History rows, card buttons |
| `shield` | Shield with a check | Warnings, safety, conduct, dialogs |
| `sparkle` | Four-point star | Brand mark, avatar badge, insights |
| `close` | X | Dialog close, close flow |

Icons that sit next to a visible label stay hidden. Icon-only buttons need a name: the back arrow
("Go back"), the dialog close ("Close dialog") and the mobile send button ("Send message").

Native: these are SVG paths. The app has no SVG renderer yet. Rendering them needs either a new
dependency (owner approval) or converted image assets. #58 proposes which.

## Avatars

One inline SVG portrait (220×220 view box), recolored per simulated client. It is original artwork
drawn in the Make file. It shows a fictional person, not a real one.

| Client | Scenario | Background circle | Clothing | Hair |
|---|---|---|---|---|
| Alex | Routine intake | `#CFE3D5` | `#655384` | `#8C5D45` |
| Jordan | Resistant client | `#D6CDE6` | `#7A658D` | `#A97856` |
| Sam | Crisis risk | `#F5DDB6` | `#526B61` | `#704A35` |

Shared: outer ring `#E4EDE6`, skin `#D99B77`, neck `#C98D6B`, eyes `#243D39`, mouth `#794B3A`. A teal
sparkle badge and a lavender dot sit on the large avatar. The avatar is decorative next to the
client's name. It should be hidden from assistive technology, or carry one image name, not both
(D-19).

## Provenance and permitted local use

| Asset | Source | Permitted use |
|---|---|---|
| Colors, spacing, radii, shadows, type scale | The pinned Make file, made for this project | Use in the app. These are design values, not code |
| Icons and avatars | Drawn in the pinned Make file, made for this project | Redraw or convert them for the app. Do not copy the prototype markup (PA-8) |
| DM Sans, Manrope, Roboto | Google Fonts, SIL Open Font License 1.1 | Bundle with the app and ship the licence. Do not load from Google at run time |
| SF Pro | Apple system font | Use through the system font on iOS. Never bundle |
| Google "G" mark | Google brand asset | Use only Google's official sign-in button artwork and rules |
| Two PNG tiles in `images/` | The Make file | Blank `#E8ECE9` tiles that nothing uses. Not an asset |
| Captures in `captures/` | Rendered locally from the pinned source on 2026-11-30 | Reference and verification only. Never ship them in the app |
| Synthetic names, turns, scores, demo account | The Make file | Illustration only. Never use as fixtures for real data. Contract fixtures live in `report/fixtures/v1/` |
