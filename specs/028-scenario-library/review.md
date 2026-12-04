# Review: #28 Scenario library screen

Review Depth: Standard review. Reviewers: security-reviewer (audit), policy-reviewer,
ux-language-advocate (review), qa-tester (verify). No finding is still blocking.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | policy | ESCALATE | Open #140 says "`crisis_risk` isn't released while this Issue is open", but the flag is `released = true` and AC1 needs three cards (AGT-1, sources conflict) | **Owner decision D3 (2026-11-30):** "Keep it on (Recommended)". #140's criterion means no real students until the #70 release gate. Recorded on #140 (issuecomment-7301167576) |
| 2 | ux | BLOCKING | The crisis badge didn't wrap and ran past the card edge at 390 px, and further at 320 px (WCAG 1.4.10, 1.4.4) | **Fixed** (round 1): the badge shrinks and wraps, and the avatar keeps its size. e2e "every badge stays inside its card" passes at 320, 390, 412 and 1280 |
| 3 | qa | MEDIUM | An unknown scenario id rejected the whole list, so a future fourth scenario would break older app builds | **Fixed** (round 1): unknown string ids are skipped. Every other malformation still rejects the list |
| 4 | policy | LOW | The ARCHITECTURE §3 table didn't mention `GET /v1/scenarios`, and its gateway row was stale | **Fixed**: the session-service and gateway rows are updated |
| 5 | security | LOW | R3 said "takes no body", but a GET body is ignored, not refused | **Accepted**: the body is capped at 1 MiB, never read, and changes nothing. Spec R3 now says "ignores any body" |
| 6 | qa | Cosmetic | At 1280 px the crisis badge breaks at the hyphen ("explicit opt-" / "in"). It stays inside the card | **Deferred** to a polish follow-up: a non-breaking hyphen or a wider desktop badge. It doesn't affect reading or meaning, and the round-2 cost (re-capture plus a new GIF) outweighs the gain |
| 7 | ux | Info | Four differences from Figma: outlined button, no sparkle, per-tone eyebrow, bottom tab bar | **Accepted** by the UX review. Contrast is better, the sparkle is decorative, the text carries the meaning, and #17 owns the top bar |

Security: CLEAR. The approval guard, double identity check, no-store, query refusal, released-only output,
gateway parity and fail-closed app handling all hold. The narrowed #31 guard test is still a real guard.

Policy: AG-6 (read-only scenarios), CD-3 (release flag), ACC-7, SES-1 and SES-2 (crisis notice not shown),
DAT, and ARCH §5 and §8 all hold. No new dependency.
