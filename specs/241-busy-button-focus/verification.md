# Verification · 241

| Criterion | Evidence | Result |
|---|---|---|
| AC1. Focus is on a visible, sensible element after the wait | `e2e/241-busy-button-focus.spec.ts` in Chromium, Enter only, every service mocked. The five cases in the Issue lost focus on `dev` a155c05 (`build-log.md`) and keep it now. Eight more checks cover the library, preparation, access, a session that could not start, signing out, a reader who moved on, Enter held down, and the busy state itself | Pass, 13 of 13 |
| AC2. No ring on a control without focus | The same tests look for a 3 px ring on any button or link that isn't focused. QA's own checks also covered tabs. Unit tests: `tests/web/keyboard.test.tsx`, `tests/web/admin-queue.test.tsx` | Pass |

The shared fix is unit-tested in `tests/web/keyboard.test.tsx`: focus and ring are kept, `aria-busy` and
`aria-disabled` are set, Enter, Space and clicks are ignored, Enter held down counts once, and a button that
is also disabled is out of reach. "Does not move the reader who has gone elsewhere" is tested for the library,
preparation, access, score history and the admin queue. iOS and Android behavior is unchanged: on iOS it is
covered by `tests/components/button.test.tsx`, and QA ran the same check on the Android preset.

QA also ran the first 11 checks in WebKit 27.2, Safari's engine: 10 passed, and the other passed 12 of 12 when
repeated.

Not checked: a real screen reader, Firefox, and a real print dialog.
