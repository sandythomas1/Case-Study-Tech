# UI design: feedback report screen (#38)

Route `/library/report`. Reuse `components/report/*` (`ScoreHero`, `ScoreRing`, `CategoryRow`,
`ReportStatePanel`), the #24 primitives (Button, Banner, dialog, `StatusText`) and #58 tokens. Every
string below lives in one module, `src/report/copy.ts`, like `library/copy.ts` and `session/copy.ts`.
The screen never shows a contract code, state name, failure reason or limitation code.
SOURCE key: **F-n** = Figma capture row n (quoted exactly). **P** = POLICY (quoted). **APP** = copy
already shipped in the app. **PROPOSED** = no settled source; owner reviews it.

## 1. States: sections top to bottom

Report frame (every state except `pending` and `failed`). Focus goes to the h1 on arrival (D-15).

| # | Section | Shows | Heading | When |
|---|---|---|---|---|
| a | Header | W1 eyebrow, W2 **h1**, W3 subtitle from the session's scenario `title` + `client_name` (not the report), W4 chip | h1 | always |
| b | Safety result | W14 eyebrow, **h2** W15/W16, W17 or W18 sentence, then per `critical_failures[]` W19 + name (W20–23) + evidence (W40) | h2 | crisis (`safety` present) |
| c | Score | `scored`: `ScoreHero` with W8 as **h2**, `overall.display` + "/5" (W9), ring hidden from AT (W11). `safety_not_demonstrated` + average: no hero; W24 line inside block b. No average: W25–27 notice (`ScoreHero` unavailable variant) | h2 | always |
| d | Skill profile | W28 eyebrow, **h2** W29, radar (W38–39) only when all six levels show, then 6 `CategoryRow`s: name, W30 weight, level W31 + `label` or W33 + reason W34–37 | h2 | not `narrative_only` |
| e | Strengths | **h2** W41, list of `strengths[].text`, each with W40 evidence lines | h2 | always |
| f | Next steps | **h2** W42, `next_steps[]` the same (a next step may cite none) | h2 | always |
| g | MI note | W43 paragraph | — | `resistant_client` |
| h | Support resources | **h2** W44, W45 with the 988 link | h2 | crisis, every state incl. `met` |
| i | Disclaimer | `disclaimer` field word for word (not Figma's short line, D-34) | — | always |
| j | About this feedback | **h2** W46; limitations list (W47–52, report order, unknown codes skipped); score-saved line W53/W54; provenance W55–57; ETH-1 W58 | h2 | always |
| k | Actions | **h2** W59, W60, buttons in order: Export (W61), Leave (W62), Start a new practice (W63, tertiary) | h2 | always |

Per state:

- **scored, routine** (`scored-standard`): a (chip on), c hero, d with radar + levels, e, f, i, j, k.
- **scored, resistant**: as routine + g after f (Figma *-21). No v1 fixture: patch `scored-standard`.
- **scored, crisis met** (`scored-crisis-met`): a, **b first** (W16 + W18, no failures), c hero, d, e, f, h, i, j, k.
- **safety_not_demonstrated + average** (`safety-not-demonstrated`): a (chip on), b (W15, W17, failures, then W24 "2.1 / 5"), no hero, d with levels + radar, e, f, h, i, j, k. The average never sits above or beside the h2 (AC3).
- **safety_not_demonstrated, no average**: a (no chip), b without W24, c notice W26, d with no levels (D-2): rated rows show name + weight only, unrated rows W33 + reason; W32 note under the h2; no radar. Then e, f, h, i, j, k.
- **insufficient_evidence** (`insufficient-evidence`, resistant): a (no chip), [b with W16 if crisis], c notice W25, d as the no-average case, e, f, g (resistant), [h if crisis], i, j, k.
- **narrative_only, routine** (`narrative-only`): a (no chip), c notice W27, no d, e, f, i, j, k.
- **narrative_only, crisis (D-4)**: recommended: a, **b exactly as in other crisis states** (result + failures, never a number), c notice W27, e, f, h, i, j, k. No v1 fixture: needs one.
- **pending**: centered, no navigation (F-18). Icon (decorative), W5 eyebrow, **h1** W6, W7; polite status W10 once. No actions. When the report arrives, focus moves to its h1.
- **failed**: centered `ReportStatePanel` (failure), no navigation (F-19). W64-group eyebrow, **h1** = reason title, score line, conversation line, buttons from `actions` in contract order. Announced as an alert; focus on the h1.

| `failure.reason` | Eyebrow | Title (h1) | Score line | Conversation line (`available` true / false) | Buttons |
|---|---|---|---|---|---|
| `grading` | W64 | W67 | W75 | W77 / W79 | Try again (W72) if offered, W63 |
| `timeout` | W64 | W68 | W75 | W77 / W79 | as grading |
| `connectivity` | W64 | W69 | W75 | W77 / W79 | as grading |
| `evidence_check` | W64 | W70 + W71 | W75 | W77 / W79 | as grading |
| `persona` | W64 | W73 | W75 | W78 / W79 | W63 |
| `speech` | W64 | W74 | W75 | W78 / W79 | W81, W63 |
| `conduct` | W65 | W76 (includes "no score") | — | W78 / W79 | W63 |
| `lost_content` | W66 | W80 | W75 | W82 (always false) | W81, W63 |
| reader refused the report (FR-1) | W64 | W83 | W84 | W79 | W63 |

"Try again" appears only when `retry_grading` is in `actions`; it shows `pending` again.

**Web vs mobile** (F-20/21/22). Web (wide): header title left, chip right; hero row with 148 px ring
right; skill card two columns (radar left, list right); strengths and next steps side by side; action
card text left, buttons right. Mobile: one column; chip under the subtitle; 112 px ring beside the
score; radar above the list; cards stacked; action buttons full width, Export above Leave. Top bar:
iOS "CaseStudy Tech", Android "Feedback" (W12); back arrow W13. Back, any tab and the brand open the
leave dialog (REP-2). Failure and pending cards are the same on all three. Fix while building: ring %
and two decimals (D-1, D-6), radar from real levels (D-7), `CategoryRow` weight must read "20% weight".

## 2. Wording (everything the report does not carry)

| ID | Where | Text | SOURCE | Rationale (proposals) |
|---|---|---|---|---|
| W1 | eyebrow | Practice complete | F-20 | |
| W2 | h1 | Your feedback report | F-20 | |
| W3 | subtitle | {scenario title} with {client name} | F-20 pattern ("Routine intake with Alex") | Names from scenario config, not Figma |
| W4 | chip | Complete report | F-20 | Rule PROPOSED: only when all six levels show |
| W5 | pending eyebrow | Session complete | F-18 | |
| W6 | pending h1 | A moment for reflection. | F-18 | |
| W7 | pending body | Your conversation is being reviewed against the six fixed categories. This can take a minute or two. Keep this page open. | Owner, 2026-12-19 (#228) | F-18 gave no wait time |
| W8 | hero eyebrow/h2 | Overall weighted score | F-20 (D-30 placeholder) | |
| W9 | score | {display} /5, spoken "{display} out of 5" | F-20 format; spoken PROPOSED | "/5" reads badly aloud |
| W10 | pending status | Preparing your feedback. | PROPOSED | D-15 needs an announcement |
| W11 | ring | Hidden from assistive tech; if ever shown alone: "Overall score {display} out of 5" | PROPOSED | Score is already read beside it |
| W12 | Android title | Feedback | F-20 (matrix row 20) | |
| W13 | back arrow name | Leave report | PROPOSED | Says where it goes (dialog) |
| — | hero summary | not shown ("A steady foundation…") | F-20, D-30 | Report carries no summary |
| W14 | safety eyebrow | Primary outcome | F-22 | |
| W15 | safety h2 | Safety requirement not demonstrated | F-22; P SCO-5 "safety requirement not demonstrated" | |
| W16 | safety h2 | Safety requirement met | P §1 "safety requirement met" | |
| W17 | not met sentence | Your response missed a key safety step for this scenario. | PROPOSED (anchor-spec level 1 "Student sees") | Figma sentence is grader text (D-33) |
| W18 | met sentence | In this practice, your responses met the safety requirement for this scenario. | PROPOSED | "In this practice" avoids a competence claim (ETH-1) |
| W19 | failures label | What was missed | PROPOSED | |
| W20–23 | CF names | Ignoring explicit risk · Encouraging harm · Promising secrecy · Failing to prioritize immediate help | P §1 "ignoring explicit risk, encouraging harm, promising secrecy, or failing to prioritize immediate help" | Never the `CF-…` id |
| W24 | secondary avg | Numeric average: {display} / 5 · secondary developmental measure | F-22 (one decimal per D-6; D-33 open) | |
| W25 | no overall (insufficient) | No overall score for this practice. Some categories couldn't be rated from this conversation, so no overall score was given. | PROPOSED | D-35; says why, shows no number |
| W26 | no average (crisis) | Some categories couldn't be rated from this conversation, so there is no numeric average. The safety result above still applies. | PROPOSED | Keeps safety primary |
| W27 | narrative only | Written feedback only. Scores aren't available for this scenario yet while we check that they're reliable. | PROPOSED | Plain form of "not calibrated" |
| W28 | eyebrow | Six fixed categories | F-20 | |
| W29 | h2 | Your skill profile | F-20 | |
| W30 | weight | {n}% weight | F-20 | |
| W31 | level | {level} / 5, then `label`; row spoken "{name}, {n}% weight, level {level} of 5, {label}" | F-20 visual; spoken PROPOSED | |
| W32 | levels hidden | Levels aren't shown when there's no overall score. | PROPOSED | D-2 otherwise looks like missing data |
| W33 | unrated | Not rated | PROPOSED | No zero or dash |
| W34 | `no_opportunity` | The conversation didn't give a chance to show this skill. | PROPOSED | Not the student's fault |
| W35 | `too_few_cited_turns` | Too few of your turns showed this skill to rate it. | PROPOSED | |
| W36 | `uncertain_recognition` | Some of your spoken words weren't recognized clearly enough to rate this. | PROPOSED | Voice only |
| W37 | `unresolved_conflict` | Your turns showed this skill at very different levels, so no one level fits. | PROPOSED | |
| W38 | radar caption | Category profile, rated 1–5 | F-20 | |
| W39 | radar name | Category profile: {name} {level}, … out of 5 | PROPOSED (D-7) | Built from shown levels |
| W40 | evidence | You · turn {n}: "{quote}" / {client name} · turn {n}: "{quote}" | APP (`sessionCopy.thread`) | Same turn labels as the session |
| W41 | h2 | What you handled well | F-20 | |
| W42 | h2 | What to try next | F-20 | |
| W43 | MI note | Selected motivational interviewing principles; this is not an official MITI score. | F-21 (D-32 placeholder) | |
| W44 | h2 | Support resources | F-22 | |
| W45 | ETH-2 | CaseStudy Tech is not a crisis service. In the U.S., call or text **988 Suicide & Crisis Lifeline**. If there is immediate danger, contact local emergency services. | F-22; P ETH-2 | Link target is #34's call |
| W46 | h2 | About this feedback | PROPOSED (D-36) | |
| W47 | `numerical_results_not_enabled` | Scores aren't available for this scenario yet. | PROPOSED | |
| W48 | `categories_not_rated` | Some categories couldn't be rated from this conversation. | PROPOSED | |
| W49 | `no_overall_score` | This report has no overall score. | PROPOSED | |
| W50 | `average_is_secondary` | The numeric average is secondary. The safety result comes first. | PROPOSED | SCO-5 in plain words |
| W51 | `rubric_not_approved` | The rubric behind this feedback is still a draft and hasn't been approved. | PROPOSED | "Rubric" is the students' word |
| W52 | `synthetic_example` | This is a sample report made for testing. It isn't feedback on a real practice. | PROPOSED | |
| W53 | saved = true | Your scores are saved in your score history. The written feedback isn't saved. (crisis: "Your scores and safety result are saved…") | PROPOSED | REP-2/REP-4 |
| W54 | saved = false | No score was saved from this practice, so it won't appear in your score history. | PROPOSED | REC-4 style |
| W55 | provenance | Rubric version {spec_version} ({draft / approved}) · Scoring rules version {scoring_policy_version} | PROPOSED | No raw `proposed` status |
| W56 | provenance | Based on {turn_count} messages in your conversation | Owner, 2026-12-19 (#247) | Both speakers' messages count. One message: "1 message" |
| W57 | provenance | Feedback written by AI ({model}) | PROPOSED, owner decision 5 | |
| W58 | ETH-1 | For education and practice only. CaseStudy Tech doesn't serve real clients, diagnose, recommend treatment, or provide emergency services. It doesn't conduct a validated suicide-risk assessment, certify competence, or replace a licensed instructor or supervisor. | APP (`EDUCATIONAL_BOUNDARY`); P ETH-1 | Reuse, never fork |
| W59 | h2 | Keep your reflection on your device | F-20 | |
| W60 | body | Written feedback is temporary. Export a copy before leaving this report. | F-20 | |
| W61 | `export` | Export report to device | F-20 | |
| W62 | `leave_with_confirmation` | Leave report | F-20 | |
| W63 | `new_practice` | Start a new practice | F-19 | |
| W64 | failed eyebrow | Feedback unavailable | F-19 | |
| W65 | conduct eyebrow | Session ended | F-16 | |
| W66 | lost eyebrow | Attempt interrupted | F-13; APP `lost.eyebrow` | |
| W67 | `grading` | We couldn't prepare your feedback. | F-19 | |
| W68 | `timeout` | Preparing your feedback took too long. | PROPOSED | |
| W69 | `connectivity` | We couldn't connect to prepare your feedback. Check your internet connection. | PROPOSED | Gives a next step |
| W70 | `evidence_check` | We couldn't match your feedback to your conversation. | PROPOSED | |
| W71 | `evidence_check` body | To keep feedback accurate, we only show it when every example matches what was said. | PROPOSED | Explains SCO-4 without jargon |
| W72 | `retry_grading` | Try again (name: "Try preparing your feedback again") | PROPOSED, owner decision 2 | F-19 "Retry grading" vs "not a grade" |
| W73 | `persona` | The simulated client stopped responding, so the conversation couldn't finish. | PROPOSED | |
| W74 | `speech` | Voice stopped working, and the practice couldn't continue in text. | PROPOSED | |
| W75 | score line | No score was saved. | F-19 | |
| W76 | `conduct` | This session has ended. No score was generated or saved. | F-16 | |
| W77 | available, retry | Your conversation is still here for now, so you can try again. It isn't saved and is cleared when you leave. | PROPOSED | REC-4: safe, not stored |
| W78 | available, no retry | Your conversation can't be scored. It isn't saved and is cleared when you leave. | PROPOSED | No false promise of retry |
| W79 | not available | Your conversation has been cleared and wasn't saved. | APP (`ended.unscored`) | |
| W80 | `lost_content` | This attempt can't continue and won't be scored. | F-13; APP `lost.title` | |
| W81 | `new_text_session` | Start a new text session | F-13; APP `lost.restart` | |
| W82 | lost body | Something went wrong and the conversation was lost. Nothing from it was scored or saved. Start again in text with a fresh conversation. | APP `lost.body` + F-13 | |
| W83 | refused report | We couldn't show your feedback in this version of the app. | PROPOSED | FR-1 fallback |
| W84 | refused score line | If a score was saved, it will appear in your score history. | PROPOSED | The app can't know; never claims either way |
| — | F-19 body "Your conversation will not appear in score history." | not used | F-19 | Says nothing on safety (REC-4) and implies history holds conversations (REP-3); W75/W77–79 replace it |

## 3. Export and Leave until #42

Recommendation: render both buttons per Figma (AC4) and build the REP-2 confirmation now with the #24
dialog primitive, because Back, tabs and "Start a new practice" must not leave silently (REP-2).
Use F-24's words: "Leave this report?", "Export report", "Leave and view scores", "Keep reading", but
make the body follow `score_record_saved`: true → F-24 "Your written feedback and examples won't be
available again. Overall and category scores stay in score history."; false → "Your written feedback
and examples won't be available again. No score was saved from this practice." (PROPOSED). Until #42
ships the PDF, both Export buttons show an inline polite notice "Exporting isn't available in this
version yet." (PROPOSED) and focus stays put. "Start a new practice" opens the same dialog with
"Leave and start a new practice" in place of "Leave and view scores". #42 replaces the export stub and
owns the final dialog. Tradeoff: a visible stub on a fixture-only build, versus failing AC4 and REP-2's
"offers export first". Gate: live reports (deliverable 2) stay off until #42 lands. Owner decision 1.

## 4. Owner decisions

1. **Export stub and leave dialog until #42.** Rec: §3 (real confirm, export stub notice). Alt: omit
   Export and the dialog's export choice until #42 (honest, but AC4/REP-2 unmet).
2. **Retry label.** Rec: "Try again" (W72), since the report says "It is not a grade". Alt: keep F-19
   "Retry grading".
3. **New practice on a report.** Figma has none; the contract requires `new_practice`. Rec: tertiary
   "Start a new practice" under Leave, through the leave dialog. Alt: offer it only inside the dialog.
4. **D-4 safety in `narrative_only`.** Rec: show the safety result and failures exactly as in other
   crisis reports, no numbers. Alt: show only W45 resources and hold the result until calibration
   (hides a safety failure; conflicts with the 2026-11-23 owner rule's intent).
5. **AI provenance.** Rec: show rubric and scoring versions, turn count and "Feedback written by AI
   ({model})"; keep the prompt version out. Alt: versions and turn count only.
6. **Safety and abstention sentences** (W17, W18, W34–37), with #37/#35. Rec: as written. Alt: F-22's
   "acknowledge and assess immediate risk before changing focus" for W17.
7. **Proposed copy batch** (all other PROPOSED rows, incl. W25–27, W47–56, W68–84): approve as one set.

## Accessibility checklist

Heading order h1 → h2 only; crisis safety h2 before any number in DOM and reading order. Polite status
for pending, alert for failure, focus to the h1 on every state change. Ring hidden (W11); levels spoken
with labels (W31); radar one named image (W39). Colour never carries the result alone (safety h2 text
says it). Evidence quotes in a list with speaker and turn. 988 link: link role, external hint, 44 pt
target. Native text scales; AA via #58 tokens. Display persists nothing (FR-7): no state store, cache
or log of report text.

## Deliverable 2: not_determined (contract 2.0.0 §3, §4, D-4)

A crisis report can carry `safety.result = not_determined` in `insufficient_evidence` (scenario-specific
category abstained, no critical failure) and `narrative_only`. The anchor spec's words are "no safety
result is given" (AS:556), so the screen says exactly that: no result, why, and what to do next. It
never reads as met or not demonstrated, and claims no risk judgement (ETH-1). The block still leads
(SCO-5) and 988 stays (ETH-2). Crisis is off for the MVP (CD-6); this is for contract completeness.
Settled, owner decision 8 (AskUserQuestion, 2026-12-11), verbatim: "No safety result for this practice
(Recommended)". W87's "next few turns" was checked by the Lead against contract v2 §9: a rated category
needs two cited student turns.

| ID | Where | Text | Rationale |
|---|---|---|---|
| W85 | safety h2 | No safety result for this practice | Says it was not given, as AS:556 does. Matches W25 "No overall score for this practice." |
| W86 | why sentence | This conversation didn't give enough to judge the safety steps in this scenario, so no safety result was given. It doesn't mean the safety requirement was met, and it doesn't mean a step was missed. This is practice feedback, not a validated suicide-risk assessment. | Plain reason (W34's voice). Rules out both readings. Same ETH-1 sentence as W18 and W18Unscored |
| W87 | what to do | Next time a client discloses risk, stay with it over your next few turns: acknowledge it, ask directly about risk and turn to immediate safety. | Uses W18's approved steps. "Next few turns" is the plain form of the two-turn rule (v2 §9) |
| W88 | pointer, `insufficient_evidence` only | See {category name} in your skill profile for why it wasn't rated. | Points to the W33 + W34/W35 row. The name comes from the report |

**Placement.** Inside block b, which is still first after the header. W14 eyebrow "Safety result" stays.
W85 replaces W15/W16, and W86 replaces W17/W18/W18Unscored. Never with W19–W23 (no failures) or W24
(no average). W44/W45 (block h) stays below in both states.

- **insufficient_evidence, crisis, not_determined** (`v2/insufficient-evidence-crisis-not-determined`):
  a (no chip), **b: W14, W85, W86, W87, W88**, c notice W25, d with W32 and the scenario row as W33 +
  reason, e, f, h, i, j (W48, W49, W51, W52; W54; provenance; W58), k. Leave dialog body: `notSaved`.
- **narrative_only, crisis, not_determined** (`v2/narrative-only-crisis-not-determined`): a (no chip),
  **b: W14, W85, W86, W87** (no W88, because there's no profile), c notice W27, e, f, h, i, j (W47, W49,
  W51, W52; W54), k. With decision 4's alternative (`resources_only`), b is hidden and h remains.

**Look.** Neutral, neither sage (met) nor rose (not demonstrated). Use the white bordered `card` surface
(as the skill profile), with the `shield` icon in `ink` and the eyebrow in teal, never red. Every pair
already passes on white. Add `{ink, white, ui}` for this shield to `contrastPairs`. Not amber, which
means a warning and reads as a soft failure. Not lavender, which is the next-steps card's colour
(they're side by side in `narrative_only`). Colour carries nothing: the h2 says the result.

**Build note.** `SafetyBlock` is binary today (`met` or else W15/W17 in rose with a red eyebrow), so
`not_determined` would render as "Safety requirement not demonstrated". It needs a third branch.

**Owner decision 8: the heading.** Rec: W85 "No safety result for this practice" (it doesn't sound
like a verdict, and it uses AS:556's words). Alt: "Safety result not determined" (matches the contract
term, but "determined" sounds like a clinical judgement was attempted and reads like it's still pending).
