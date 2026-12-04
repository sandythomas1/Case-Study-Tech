# Verification — #165 access-contact wording

Branch `feature/165-access-contact-wording`, from `origin/dev` a9f7e14. Run 2026-12-03 by the Lead.

## Acceptance criteria

| AC | Evidence | Result |
|---|---|---|
| AC1: no student-facing string names an instructor as a contact or approver; ETH-1 is the only exception | `tests/access-contact-wording.test.ts` "names an instructor only in the ETH-1 boundary": scans every `.ts`/`.tsx` in `apps/student/src` (comments stripped) and expects exactly one hit, the ETH-1 line in `auth/copy.ts`. Playwright: neither the denied screen nor the can't-request notice contains "instructor". | PASS |
| AC2: denied and can't-request screens show the approved wording (test + screenshots at 1280 and 390) | Unit: exact OD-1 strings for `accessCopy.denied.intro` and `noticeCopy.profileUnusable.body`. Render: `tests/access-screens.test.tsx` (native) and `tests/web/access-screen.test.tsx` (web) assert the new text on screen. Playwright on a web export: denied screen text and the `alert` text match exactly. Screenshots below. | PASS |

## Checks

| Command (`apps/student`) | Result |
|---|---|
| `npm test` | 72 suites, 1706 tests passed |
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| Playwright (scratchpad harness, 3 tests) | 3/3 passed, normal run and recorded run |

## Screenshots
- `screenshots/denied-1280.png`, `screenshots/denied-390.png`
- `screenshots/cant-request-1280.png`, `screenshots/cant-request-390.png`

## How the browser evidence was made
A web export of this tree was built with `EXPO_NO_DOTENV=1` and synthetic `EXPO_PUBLIC_*` values. Every accounts-API
call was answered by Playwright route mocks with synthetic tokens (denied = `GET /v1/access` → `denied`; can't
request = `POST /v1/access/request` → 403 `profile_unusable`). Google's script was a local stand-in. No request left
127.0.0.1, and each test asserts that. The harness is reused from #164 and lives in the session scratchpad
(`C:\Users\sandy\AppData\Local\Temp\claude\s\552442937433\scratchpad\165-e2e`), because the repo has no committed
Playwright setup (owner decision under #24).
