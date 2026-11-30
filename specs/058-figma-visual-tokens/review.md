# Review: #58 Figma visual tokens, assets and shared presentation

Review depth: Standard. Reviewers: policy-reviewer (D3) and qa-tester (D2). No ESCALATE.
ux-language-advocate was skipped because the diff adds no student-facing words (see build-log).

| ID | Severity | Source | Finding | Disposition |
|---|---|---|---|---|
| P-1 | Non-blocking (SCO-5, REP-4) | policy | `report/ScoreHero.tsx` ignores `overall.role` and draws a fixed success check. In #38 it could put the average ahead of a safety failure. | Fixed in round 1: the scored variant only accepts `role: 'primary'`, the check icon is removed, and components.md records the rule |
| Q-1 | Medium (contract D-2) | QA | `report/CategoryRow.tsx` always shows "level / max", so insufficient-evidence rows show a level | Fixed in round 1: new `showLevel` prop, tested and documented |
| Q-2 | Low | QA | ScenarioCard action is sized to its label; reference web-03 shows a full-width button with a chevron at the right edge | Fixed in round 1 |
| Q-3 | Low | QA | ScoreHero label drawn as a check pill; the reference shows a plain eyebrow. The ring wraps under the score at 390 px | Pill: fixed together with P-1. Wrap: accepted, narrow layouts stack by design (700 px breakpoint) |
| Q-4 | Low | QA | CategoryRow uses separate cards instead of one divided card; "20%" instead of "20% weight"; adds a level label | Deferred to #38 (screen layout, wording D-27..D-38) |
| Q-5 | Low | QA | `HeaderTabLink` tracks its own focus state instead of composing a #24 primitive | Accepted: it reuses `focusStyles.ring`; role and `aria-current` are new semantics no primitive offers (AC2 holds) |
| Q-6 | Low | QA re-check | ScenarioCard action keeps the `quiet` button's teal edge (reference: plain white) and the avatar has no sparkle badge | Deferred to the Library screen Issue that adopts ScenarioCard; both are props-level choices there |
| Q-7 | Low | QA re-check | One full `npm test` run timed out in `tests/navigation.test.tsx` on a busy machine (15 node processes); 14/14 alone and 462/462 on the next full run | Accepted: environment flake, not #58 logic. Watch CI |

Round 1 (D4) fixed P-1, Q-1, Q-2 and the Q-3 pill; QA re-check (D5) confirmed in the browser.
Blocking findings open: none.
