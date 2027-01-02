# Verification · 241

| Criterion | Evidence | Result |
|---|---|---|
| AC1. Focus is on a visible, sensible element after the wait | `e2e/241-busy-button-focus.spec.ts` in Chromium, Enter only, every service mocked. The five cases in the Issue lost focus on `dev` a155c05 (`build-log.md`) and keep it now. Six more screens or results are covered: library, preparation, access, a session that could not start, signing out, and the busy state itself | Pass, 11 of 11 |
| AC2. No ring on a control without focus | The same tests look for a 3 px ring on any control that isn't focused. Unit tests: `tests/web/keyboard.test.tsx`, `tests/web/admin-queue.test.tsx` | Pass |

The shared fix is unit-tested in `tests/web/keyboard.test.tsx`: focus and ring are kept, `aria-busy` and
`aria-disabled` are set, Enter, Space and clicks are ignored, and a button that is also disabled is out of
reach. "Does not move the reader who has gone elsewhere" is tested for score history and the admin queue.
iOS and Android behavior is unchanged and covered by `tests/components/button.test.tsx`.

Not checked: a real screen reader, Safari and Firefox.
