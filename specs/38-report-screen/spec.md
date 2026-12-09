# Spec: Feedback report screen for standard and crisis outcomes (#38)

Status: framing · Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/38 · Review depth: Standard
Traces: US-07, SDD Figures 6–7, RC-09, RC-17–RC-19, RISK-05, POLICY SCO-3/5/7/8/9, REP-1/2, REC-3/4,
ETH-1/2, PA-4. Contract: `report/report-contract.v1.md` (#59). Design: `docs/design/figma-reference/`
(#57) rows 18–22 and the "no prototype screen" table; shared presentation from #58
(`apps/student/src/components/report/`).

## Outcome

A student who finishes a practice sees a report screen that renders whatever the versioned report
contract says, in every state, matching the approved Figma reference: the safety result first on a
crisis report, the overall as one decimal out of 5, each category's 1–5 level and label, turn-cited
strengths and next steps, limitations and provenance, and never a number the report doesn't carry.
This cycle delivers the fixture-based presentation (Issue deliverable 1). Live #35 integration and the
production numerical gate are recorded separately (deliverable 2), as the Issue says.

## Requirements

- FR-1 A pure reader validates a `cst.report` document: accepts `1.x.y`, refuses another major, an
  unknown state or contract, and (in a production build) any `synthetic: true` report, falling back to
  the failure path. It never guesses a score, state or safety result (contract §9).
- FR-2 One report view renders all six states from #59 fixtures: `pending`, `scored`,
  `safety_not_demonstrated` (with and without an average), `insufficient_evidence`, `narrative_only`,
  `failed` (every failure reason), on web and native layouts from the Figma reference.
- FR-3 Scores: overall shown as `display` + "/ 5" with one decimal, never a percent (SCO-9), from the
  report, never recomputed. The score ring reads as "of 5" and fixes the RISK-05 alignment defect.
  Categories show level + developmental label (PA-4). No overall, zero, midpoint or partial when the
  report has none (SCO-3). Rated levels are not shown in `insufficient_evidence` or in
  `safety_not_demonstrated` without an average (D-2, v1 assumption).
- FR-4 Crisis: the safety result leads visually and semantically (heading order, reading order) over
  any secondary average (SCO-5); the ETH-2 crisis resources including the 988 Lifeline appear on every
  crisis report.
- FR-5 Every narrative state shows the disclaimer (SCO-8), the ETH-1 statement, the limitations, and
  provenance; evidence quotes are attributed to their turn.
- FR-6 Actions come from the report's `actions` codes: export and leave-with-confirmation (affordances
  only; #42 owns their behaviour), new practice, retry grading (only when offered), new text session.
  Failed reports say whether a score record was saved and whether the conversation is still available
  (REC-4).
- FR-7 The display layer persists nothing: no storage, cache, log or analytics of report content (REP-1,
  DAT-1).
- FR-8 Accessible: headings, reading order, labels on the ring and levels, WCAG AA contrast via #58
  tokens.
- FR-9 All words a student sees live in one copy module; wording not settled by the Figma reference or
  POLICY is marked proposed for the owner.

## Acceptance criteria (Issue)

- AC1 Fixture-based web/iOS/Android captures and tests cover all #59 states and match the design,
  including corrected ring alignment.
- AC2 Eligible numerical examples render supplied criteria/scales/weights; unavailable, pending, failed
  or ineligible states show no fabricated score.
- AC3 The crisis safety outcome takes visual and semantic precedence over an optional secondary aggregate.
- AC4 Evidence, developmental limitations, provenance and export/exit affordances render accessibly
  without persisting narrative content.
- AC5 The live assessment producer passes the versioned contract integration checks; fixtures are not
  used as production assessments. → **deliverable 2, not this cycle** (#35 is PR #180).
- AC6 Production numerical display is disabled until the #21/#35/#47 gates pass → this cycle proves the
  reader refuses synthetic reports in production and that `narrative_only` shows no numbers; the gate
  wiring itself comes with live integration.
- AC7 (policy) Overall shown as one decimal out of 5, no percent, including 1.0 and 5.0.

## Non-goals

Export/PDF and the leave dialog (#42); history (#41); live grading calls (#35/#68); crisis-resource
content approval (#34); the boundary copy elsewhere in the product (#30).
