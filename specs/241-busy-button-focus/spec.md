# 241 · Keep the keyboard user's place when a button waits

Issue: #241. Found while building #76. Constrained by POLICY ETH-4 (WCAG 2.2 AA on the web).

## Outcome

A student who uses a keyboard or screen reader keeps their place when a button does work that takes a
moment. Before, the browser moved them to the top of the page.

## Requirements

1. Reproduce each case the Issue lists in Chromium first, and drop any that doesn't occur.
2. On the web, a button that is working keeps the focus, says it is busy and unavailable, and ignores
   presses. iOS and Android don't change.
3. When the button goes away, focus goes to the new heading or message. It doesn't move if the reader has
   gone elsewhere.
4. When a session ends, the Sign in screen opens with focus on its heading.
5. No focus ring stays on a control that doesn't have the focus.

## Acceptance criteria

- **AC1.** For each confirmed case, after pressing Enter and waiting for the result, focus is on a visible,
  sensible element, shown in a real browser.
- **AC2.** No focus ring stays on a control that does not have focus.

## Not in scope

Wording or layout changes.
