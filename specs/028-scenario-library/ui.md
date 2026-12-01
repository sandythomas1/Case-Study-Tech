# UI: #28 Scenario library screen

Mode: design · Sources: Fig. 3 captures (`docs/design/figma-reference/captures/{web,ios,android}-03-library.png`),
screen-state matrix row 03, POLICY §2 terms and SES-1/SES-2/SES-4, ETH-4 (WCAG 2.2 AA), the access-screen
copy and components from #75 (`apps/student/src/access/`).

## Flow

Library tab or arrival after approval → `/library`. The header shows at once. The list loads, then one of
three things replaces the loading line: the cards, the error, or the empty notice. "View scenario" →
Preparation for that scenario id (#29). A 401 goes to sign-in and a 403 access code goes to the #75 access
hold. Neither reaches these states.

## Components (all existing, nothing new)

`PageHeader` (eyebrow, h1, intro), `ScenarioCard`, `Banner` (error), `Notice` (neutral), `Button`,
`StatusText`, `ActivityIndicator` (hidden from screen readers, as on the access screen). Keep the words in
one `copy.ts` for the library, the same way as `access/copy.ts`. Don't ship the prototype footer
("Interactive prototype · all content is synthetic"). Card headings use the D2 persona names: Jordan
(routine intake), Alex (resistant client), Riley (crisis risk), not the Fig. 3 names.

Two small prop additions, no new component: `Button` takes an optional accessibility label (it becomes
`aria-label` / `accessibilityLabel`), and `ScenarioCard` passes one through for its action.

## Header (every state)

| Part | Exact copy |
|---|---|
| Eyebrow | `Scenario library` (capitals by style only) |
| h1, iOS | `Choose a practice` |
| h1, web and Android | `What would you like to practice?` |
| Web document title | `documentTitle(h1)`, for example `What would you like to practice? · Case-Study-Tech` |
| Intro, 3 scenarios loaded | `Three guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.` (Fig. 3, literal) |
| Intro, 2 loaded | `Two guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.` |
| Intro, 1 loaded | `One guided scenario, designed for rehearsal. Scenarios cannot be created or edited.` |
| Intro, loading, error, empty (or any count other than 1 to 3) | `Guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.` |

Decision on the intro: follow the count, using number words. With three released, it is exactly the
Fig. 3 sentence. If a release flag lowers the count, a literal "Three" would be false, and a student would
look for a missing card. The count-free version covers the states where no count is known, so the intro
never states a number the screen doesn't show. The intro is not a live region, so the swap from the
count-free version to the counted one when the list arrives is silent.

## States

| State | What shows below the header | Exact copy | Component and role |
|---|---|---|---|
| Loading | Spinner and a status line | `Loading scenarios…` | `ActivityIndicator` (hidden from screen readers) + `StatusText`, announced politely once |
| Loaded | One card per released scenario, in server order. Nothing else | Card words from the server (R5). Once loaded, the screen announces `Three scenarios are ready.` (`Two scenarios are ready.` / `One scenario is ready.`) without showing it | `ScenarioCard` × n. Announce-only (`announceForAccessibility`), so a screen-reader user who heard "Loading" knows it finished |
| Error (network failure or server error) | Error banner, then a retry button | Banner title `We couldn't load the scenarios.` Body `Please try again. If it keeps happening, check your internet connection.` Button `Try again`; while retrying `Loading scenarios…` | `Banner tone="error"` (alert, read out at once) + `Button` primary with `busy` and `announceLabel` |
| Empty (server releases zero) | Neutral notice, then a check-again button | Notice title `No scenarios are available right now.` Body `Check back later.` Button `Check again`; while checking `Checking…` | `Notice kind="neutral"` (status, polite) + `Button` secondary with `busy` and `announceLabel` |

Notes:
- One error state covers both causes. It doesn't claim the student is offline, because a server error
  isn't their connection. This matches the access screen's error wording.
- Retry follows the access-screen pattern. The banner stays while the button is busy. If the retry fails,
  re-key the banner so it is read out again, and on web return focus to the button. If the retry works,
  the button goes away, so move focus to the h1.
- Empty has a way out ("Check again") so it isn't a dead end. Don't point students to anyone ("ask your
  instructor"): the MVP has no instructor role (POLICY §1), and this state only follows an owner's
  release-flag change.
- No create, edit, delete or reorder control in any state (R9). The intro's second sentence says so.

## Card action labels (accessible name)

The visible text stays `View scenario` on every card (Fig. 3). Each accessible name starts with those
exact words (WCAG 2.5.3 Label in Name), so voice-control users can say what they see:

| Card | Accessible name |
|---|---|
| Routine | `View scenario: Jordan, Routine intake` |
| Resistant | `View scenario: Alex, Resistant client` |
| Crisis | `View scenario: Riley, Crisis-risk scenario. Sensitive content, explicit opt-in.` |

Template: `View scenario: {client_name}, {title}`. For the crisis card (`crisis: true`), add
`. {summary}` with ` · ` replaced by `, `.

Why the crisis card gets more: its badge sits above the h2 in reading order. A student who jumps by
heading lands on "Riley" after the badge, and one who moves by buttons never hears the badge. Repeating
the badge in the action's name gives them the same warning a sighted student sees before opening the
scenario. It uses only the badge text, with no opt-in statement, content-notice body or crisis material,
so R7 and SES-2 still hold. The non-crisis badges are descriptions, not warnings, so they stay out of the
names to keep them short.

Badge text: on the crisis badge, expose ` · ` as `, ` to screen readers (some read the middle dot out as
"dot"). The visible text stays the same.

## Accessibility checklist

- [ ] Focus order: h1 → status or banner → cards in visual order (web: left to right; mobile: top to
      bottom) → within a card, only the action is focusable. The tab bar follows its existing order.
- [ ] Arrival focus: the h1 takes focus only when `ArrivalFocus` says so (as now). Loading never moves focus.
- [ ] One h1 per screen. Each card's client name is an h2 (as `ScenarioCard` already does).
- [ ] Spinner hidden from screen readers. The status text carries the meaning.
- [ ] Error is `role="alert"`. Loading, empty and "ready" are polite and announced once each.
- [ ] Meaning never by colour alone: the amber crisis card always shows its badge text and eyebrow.
- [ ] Contrast: use only existing tokens (#58). Check the quiet button label and the badge text on the
      amber card at 4.5:1, and the focus ring on all three card tones at 3:1.
- [ ] Targets at least 48 px tall (Button already does this). The card text scales with system font size
      without clipping (the badge wraps, as in Fig. 3).
- [ ] Motion: the system spinner only. No skeleton shimmer or card entrance animation.
