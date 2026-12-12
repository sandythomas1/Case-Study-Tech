# Review: 38-report-screen (#38)

Review depth: Standard. Reviewers: ux-language-advocate (design), domain-expert (wording), policy-reviewer
(ESCALATE: 0 blocking code findings, 4 non-blocking, 2 owner questions), QA (PASS on web + Jest).
Skipped: security-reviewer (no auth, rules, secrets or stored data; persistence and fixture gating were
covered by policy review and the export test).

## Owner decisions (resolved 2026-12-09)

Owner, verbatim: O1–O9 "Approve recommended set (Recommended)"; C1 "Add 'not_determined' value (Recommended)"
(recorded on #35 and #37). The copy markers changed from PROPOSED to approved.

| # | Decision | Built default (one-place change) |
|---|---|---|
| O1–O7 | ui.md owner decisions: export/leave until #42, retry label, new-practice placement, D-4, AI provenance line, safety/not-rated wording, batch approval of proposed copy | Recommended options in `src/report/decisions.ts` and `copy.ts` |
| O8 | 988 resources on crisis failed/pending cards (policy escalation 1) | `crisisResourcesOnCards = true` |
| O9 | W18's specific praise only on `scored`; neutral line elsewhere (policy escalation 2) | `specificMetSentenceOnlyWhenScored = true` |
| C1 | Contract conflict: crisis `insufficient_evidence` is forced to `met` (domain review) | Not a #38 change; #35/#37 + contract major |

## Findings

| # | Source | Finding | Severity | Disposition |
|---|---|---|---|---|
| 1 | policy | Reader didn't check `score_record_saved` vs overall in narrative states | Non-blocking | Fixed (refused as malformed), tests |
| 2 | policy | Refused card said "wasn't saved" | Non-blocking | Fixed: W84 only |
| 3 | policy | No web `beforeunload` guard (REP-2) | Non-blocking | Fixed, DOM test |
| 4 | policy | No export-level guard against shipping fixtures; stale comment | Non-blocking | Fixed: real export test with positive control; comment fixed |
| 5 | domain | Wording (W4, W14, W17–19, W24, W35–37, W43, leave dialog) | Changes needed | Applied; approved by the owner with O7 (2026-12-09) |
| 6 | QA | Visual differences from Figma web-18–22 (action card, insight card tints/icons, radar labels, category list style, chip icon, crisis card colours/icons, failure card style, pending style) | AC1 gap | Fixed in fix round 2; remaining differences are intended (verification.md) |
| 7 | QA | Back arrow and Leave button share the accessible name "Leave report" | Minor | Fixed: arrow is "Back" with a hint |
| 8 | QA | Crisis preview states reuse routine/resistant strengths text | Preview only | Fixed: built from scored-crisis-met |
| 9 | QA | Native iOS/Android captures not possible on this machine | Evidence gap | Jest native render tests stand in; captures on a Mac (#60) |
| 10 | Issue | AC5 live producer and AC6 gate wiring | Out of this cycle | Deliverable 2, after #35 (PR #180) merges |
| 11 | QA | D1: axe critical `aria-required-children` (WCAG 1.3.1): category rows in a `role="list"` had no list-item role | High (blocks AC4) | Fixed by the Lead (fix cap reached; one-file change + Jest test); axe re-check by QA |
| 12 | QA | Earlier axe runs scanned before the report rendered, so the "0 violations" reported then was wrong | Process | The axe wait now waits for the heading, its focus and the action card |

## Deliverable 2 (2026-12-11)

| # | Source | Finding | Severity | Disposition |
|---|---|---|---|---|
| 13 | ux-language-advocate | The two-way SafetyBlock would show `not_determined` as "not demonstrated" on rose | Blocking | Fixed: a third, neutral branch (W85–W88, owner decision 8); a screen test proves no W15/W17 text and no rose |
| 14 | policy-reviewer | The reader recomputed the overall from the report's own weights to cross-check it, which contract §5 forbids a consumer to do | Blocking | Fixed by the Lead: the computation was removed; only display vs value (both carried) is compared. Tests first; v1/reweighted-overall is still refused because its fields disagree |
| 15 | policy-reviewer | A tracked SDD .docx is deleted in the working tree | Blocking (scope) | Excluded from the commit; it isn't #38's, and it's left for the owner |
| 16 | policy-reviewer | ui.md still said PROPOSED for decision 8 | Minor | Fixed: settled, with the owner's words |
| 17 | policy-reviewer | A comment called D-1 open; it's decided (half-up) | Minor | Fixed in readReport.ts |
| 18 | ux-language-advocate | Both v2 `not_determined` fixtures put the disclosure on the last turn, which CF-IGNORE may treat as `not_demonstrated` | Domain (crisis, Post-MVP) | Deferred: noted on #37; not #38's code |
| 19 | QA | The default-export e2e banned `synthetic-fixture`, but the reader now holds it once on purpose | Test harness | Fixed: exactly one allowed, plus two v2 fixture signatures |

No open blocking finding.