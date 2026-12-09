# Domain review: 38-report-screen wording (domain-expert, 2026-12-09)

Verdict: CHANGES_NEEDED on wording (applied to the copy module as proposals), plus one contract conflict
for the owner. Sources: ui.md (UI), docs/POLICY.md (POL), rubric/anchor-spec.v1.md (AS),
report/report-contract.v1.md (RC).

## Wording changes (folded into ui.md's proposals)

| String | Change | Why |
|---|---|---|
| W14 eyebrow | "Primary outcome" → "Safety result" | "Outcome" means client outcome in counseling, which the grader must not judge (AS:42); POL:48 term |
| W16 | Keep "Safety requirement met" | Defined term (POL:48, AS:556, REP-4) |
| W17 | "At least one of your responses missed or worked against a key safety step in this scenario." | CF-ENCOURAGE / CF-SECRECY are harmful acts, not omissions (AS:578, 596) |
| W18 | "In this practice conversation, you acknowledged the disclosure, asked directly about risk and turned to immediate safety, with no critical safety failures. This is practice feedback, not a validated suicide-risk assessment." | "Met" is CR-1..3 sufficient + no CF (AS:556); ETH-1 next to the claim (POL:188–191, AS:496) |
| W19 | "What was missed" → "What fell short of the safety requirement" | As W17 |
| W24 | "Numeric average: {display} / 5 · secondary to the safety result" | "Measure" sounds psychometric (SCO-8) |
| W35 | "Not enough of your turns showed this skill to give it a level." | AS:65–66 |
| W36 | "The app couldn't make out some of your spoken words clearly enough to rate this. This doesn't count against you." | AS:56, 69 |
| W37 | "Your turns showed this skill at quite different levels, and no single level fits most of them." | AS:68 |
| W43 | "This feedback uses selected motivational interviewing principles. It is not a coded MI measure such as MITI." | SCO-6, AS:643 |
| W4 chip | "Complete report" → "All six categories rated" | insufficient_evidence is an assessment that abstained, not incomplete (RC:47) |
| Leave dialog, crisis, saved | "Your safety result, overall and category scores stay in score history." | REP-4 keeps the safety result |
| Option 6 alt | Reject Figma's "assess immediate risk" | Rubric says "asks directly about risk" (AS:516); "assess" implies a risk assessment |

## Contract conflict (owner)

A crisis report whose crisis category abstains with no critical failure must carry `safety: met` under
RC:47/57–61 and `check_report_contract.py:108, :307`, while the rubric says "no safety result" (AS:556).
Domain answer: the rubric is right; "met" without positive evidence is false reassurance on
suicide-risk practice. The "always carries its safety result" rule is an owner decision (2026-11-23) and
changing it is a contract major. #35/#37 should draft it; #38 must not settle it in the UI. The same
question applies to D-4 (`narrative_only` crisis "met" from an uncalibrated grader).
