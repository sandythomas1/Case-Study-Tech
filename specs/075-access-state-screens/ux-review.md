# 075 Access-state screens: UX review

Reviewer: UX & Language Advocate, 2026-11-30, review mode, read-only. Reviewed against `ui.md`, the
domain-language checklist and WCAG 2.1 AA. The four known defects are excluded: focus after a failed busy
action, the per-state web title, the "Your access is approved." announcement on web, and the missing
"changed" notice after a re-read revoke.

**Verdict: PASS. There are no blocking findings and 7 non-blocking ones.**

## Checks

| Check | Result |
|---|---|
| Copy matches ui.md word for word | PASS. Every string in `src/access/copy.ts` and the delete dialog in `src/account/AccountActions.tsx` matches `ui.md`, including the owner decisions and the profile_unusable alert. The rendered text in the screenshots matches the source. |
| No internal terms leak | PASS. None of the following appear on any screen: missing, pending, denied or approved as labels, HTTP codes, `access_*` codes, "token" or "profile". `AccessDeniedError` text ("Access is not available.") is not rendered anywhere today. |
| Hierarchy and spacing | PASS within #75. Every state has the same order: Brand, h1, intro, notice slot, action, "Your account" h2, Sign out, Delete account. The spacing is the same across states. See N3 and N4. |
| Colour alone | PASS. The state is carried by the h1 and the notice titles, and the banners have bold titles. The disabled button is explained by the banner text above it. |
| 390 px | PASS. The long h1 ("We couldn't check your access") wraps cleanly, and the banners, intros and dialog wrap with nothing clipped. Controls keep their minimum size. |
| Demo reads clearly | Mostly. See N6 and N7. |

## Findings (by user impact)

1. **N1 [NON-BLOCKING]** `src/components/presentation/Notice.tsx:17` (used at `src/access/AccessScreen.tsx:93`).
   The standard Notice draws the success check icon, so "Your access has changed." and "Still waiting for
   approval." show a green tick. On `notice-access-changed-denied-390.png` that tick sits under "Access not
   granted", which tells a revoked student something good happened. Keep the tick only on "Your request is
   saved." and give the other two notices a neutral icon. No neutral glyph exists today, so adding one (for
   example `info`) to `Icon` is a small design-system addition that needs sign-off first.
2. **N2 [NON-BLOCKING]** `src/access/copy.ts:46` and `alert-profile-unusable-390.png`.
   - Current: "This account can't be used to request access." There is also a disabled "Request access" button.
   - Recommended: "This account can't be used to request access. Sign out and try a different Google account,
     or ask your instructor." Consider hiding the dead button instead of disabling it.
   - Why: the message gives no next step and the screen ends at a greyed control. The wording depends on
     domain meaning; see DOMAIN_QUESTION.
3. **N3 [NON-BLOCKING]** Header style changes across the flow (demo frames: Sign in, then access, then
   Library). Sign in, Account and the tabs still use `PageFrame`: plain brand, smaller and lighter h1. The
   access screens use the #58 `Brand` with its sparkle and the `PageHeader` h1, as `ui.md` specifies. The
   brand mark appears and disappears as a student moves through the flow. This is not a #75 defect. Open a
   follow-up to move `PageFrame` screens to `Brand` + `PageHeader`.
4. **N4 [NON-BLOCKING]** `ac1-pending-390.png`. The state action "Check again" (secondary) and the account
   action "Sign out" (quiet) have almost the same visual weight: both have a 2 px green outline, and only the
   fill tint differs. The h2 and the gap still separate the two groups. This comes from the #58 tone
   definitions, so record it there rather than change it in #75.
5. **N5 [NON-BLOCKING]** `ac1-checking-390.png`. The h1 "Checking your access" and the status "Checking your
   access…" show the same words twice. This came from `ui.md`, my own design. The duplication is acceptable,
   because the status is the polite live region. Change it only if the owner wants it tighter, for example by
   keeping the spinner and making the status text screen-reader-only.
6. **N6 [NON-BLOCKING]** Demo flow 2, frames around 148–156. Focus moves to "Delete my account", then the
   dialog fades and Sign in appears with no deletion notice. The Sign out press is never visible. A viewer
   will read this as "the account was deleted, and the notice is missing." Either show Cancel, then focus
   back on "Delete account", then a visible pause, then Sign out pressed, or don't tab to "Delete my
   account" at all.
7. **N7 [NON-BLOCKING]** Demo captions.
   - "The instructor approves" should be "The admin approves". Under POLICY §2 and ACC-6 only the admin
     decides requests, and the instructor is only the contact on the denied screen.
   - "R7 · … refused (403)" should be "Access is revoked; the next requests are refused". The HTTP code and
     requirement ID mean nothing to a non-engineer reviewer.
   - The caption bar covers the tab bar on the Library frames, which hides the proof that the tabs opened.

## Not checked (turn limit)

- These desktop screenshots weren't opened: checking, missing, denied, approved-library, ac3,
  notice-* and alert-request-failed / alert-check-failed. All of their 390 px versions were reviewed.
- The app wasn't run on native iOS or Android, and VoiceOver and TalkBack weren't tested. I relied on QA's
  axe results and Jest tests for roles and live regions.
- Text at 200% font scaling wasn't checked.
- The demo `.webm` wasn't reviewed; I sampled frames from the GIF only.
- I didn't do a pixel-level comparison against the #58 Figma rows 01, 02, 27 and 28.
