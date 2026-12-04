# Review: #29 Preparation screen

Review Depth: Standard review. Reviewers routed by the diff:

- `policy-reviewer`: the diff touches a dependency, session start, access and user-visible text.
- `ux-language-advocate`: the screen is new and user-visible.
- `security-reviewer` was skipped. The only auth change is one line that clears an in-memory start request on
  sign-out. No authn/authz decision, access rule, secret or stored student data changes.

Verdicts:

- Policy: PASS WITH NOTES (first pass), then PASS WITH NOTES (re-check).
- UX: APPROVE WITH CHANGES.

No blocking finding is open.

## Owner decisions (Sandy, 2026-11-30)

| Decision | Choice |
|---|---|
| D-8: how the student picks Voice or Text | A: two start buttons, "Start voice practice" and "Start in text", no radios |
| C-1: offline detection on iOS and Android | A: `expo-network` ~58.0.6 (new dependency) |
| Hint for a disabled start | "Tick the box above to start this scenario." shows only while the opt-in blocks a start |
| Button layout | Stacked full-width on wide screens (voice on top), side by side on phones |
| SES-1: notice seen before a start | The starts sit inline at the end of Session setup on every layout, and the sticky phone start bar from matrix row 04 is dropped |

## Findings and dispositions

| ID | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| P1 | policy | Note | `clearStartRequest` was never called, so an opted-in start request outlived the visit, sign-out and an account switch | **Fixed.** Cleared when Preparation mounts (`PreparationScreen.tsx`) and in `Session.signOut()` (`auth/session.ts`), which also covers account deletion and an expired sign-in. Tests: `session.test.ts`, `preparation-screen.test.tsx`, e2e sign-out test |
| P2 | policy | Note | `expo-network`'s `getIpAddressAsync` calls a third party (ipify) on web | **Fixed.** An ESLint guard in `apps/student/eslint.config.mjs` (`no-restricted-imports` + `no-restricted-syntax`) blocks named imports, re-exports and member access. A probe file got 7 errors, and `getNetworkStateAsync` stays allowed |
| P3 | policy | Note | `expo-network` merges the Android permissions `ACCESS_NETWORK_STATE` and `ACCESS_WIFI_STATE` | **Accepted.** Both are normal permissions with no runtime prompt. Named in the PR body |
| P4 | policy re-check | Note (suspected) | A back gesture returns to the mounted Preparation screen, so the mount-time clear didn't rerun and the opt-in kept its tick | **Fixed.** The clear and the opt-in reset run on focus (`useFocusEffect`), and a test covers it. The Lead read a back-gesture return as a new visit (matrix row 03: "The crisis opt-in resets each time") |
| SES-1 | policy follow-up | Ambiguous → owner | The sticky phone start bar let routine and resistant sessions start before the content notice was on screen | **Fixed by owner decision.** The starts come after the notice on every layout. Tests and e2e check the DOM order |
| U1 | UX | SHOULD | Two half-width buttons on wide screens | **Fixed by owner decision.** Stacked full-width, voice on top |
| U2 | UX | SHOULD | A disabled start had no explanation while the opt-in blocked it | **Fixed by owner decision.** The hint line, tied to both buttons through `aria-describedby` / `accessibilityHint` |
| U3 | UX | SHOULD | The content notice sat below the fold on phones while the start bar was always visible | **Fixed.** This is the SES-1 row above |
| U4 | UX | NIT | "Back to Library" / "Back to Preparation" casing | **Fixed.** Now "Back to library" / "Back to preparation" |
| U5 | UX | NIT | No "Stay present…" line from Fig. 4 | **Accepted.** Left out on purpose. If it's ever restored, it should say "simulated client" |
| U6 | UX | NIT | The notice's `role=status` | **Deferred.** It belongs to the shared Notice component (#24/#58), not to this screen |
| U7 | UX | NIT | The offline banner is clipped at 1280×800 | **Accepted.** Cosmetic, and the banner and the disabled starts are both visible in the re-captured screenshots |
| O5 | QA | Cosmetic | Ticking the box hides the hint, so the starts move up by about one line | **Accepted.** The shift is expected and doesn't hide anything |

## Deviations from Fig. 4 / the screen-state matrix

- No Voice/Text radios (D-8 = A).
- No intro line and no fixed "Stay present…" line.
- On mobile, a "Back to library" link replaces the top-bar arrow.
- "Retry connection" sits under the offline banner.
- Matrix row 04's sticky phone start bar is dropped (SES-1, owner decision).
