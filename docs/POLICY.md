# CaseStudy Tech — Policy

**Question this file answers:** what enduring rules must implementation obey? Read it before any
Issue that touches who gets in, what a student sees, what is scored, what is kept, or what an agent
may change.

Status: reviewed with the owner on 2026-10-31 (Lab 3 · Challenge 2 · Feature 2). Rules marked
**owner, 2026-10-31** came from that interview and are recorded in `docs/lab3/conversation-log.md`.

Authority, highest first: SDD v1.0 (`output/CSCI_5520_CaseStudy_Tech_Software_Design_Document_Final.docx`)
→ Implementation Plan (`docs/lab3/implementation-plan.md`) → this file → code. System structure
lives in `docs/ARCHITECTURE.md`, phase order in `docs/ROADMAP.md`, and task detail in GitHub Issues.
If an Issue conflicts with a rule here, stop and ask. Never settle the conflict in code.
The transcript-storage amendment to DAT-1 departs from SDD v1.0 RC-03 and RC-04. It takes effect with
the owner's SDD change note (`docs/decisions/transcript-storage.md`).

## 1. Roles

| Role | May | May not |
|---|---|---|
| Visitor (signed out) | See the welcome, sign-in and informational screens | Reach anything else (RC-02) |
| Signed-in, not approved | See their access state, request access once, sign out, request account deletion | Reach the library, sessions, reports or history (ACC-4) |
| Student (approved) | Run the released scenarios; see, export and leave their own report; see their own history; sign out; delete their account | See another student's data; create or edit scenarios, personas, rubrics or weights (RC-22); see live scores or hints (RC-10) |
| Admin (the project owner only) | Approve, deny or revoke access requests | See any student's scores, reports or sessions |
| Project owner (human) | Approve vendors and data-use records, calibration labels, release flags, merges past `dev` and every deploy | Waive a terms gap (CD-1) or relax the crisis rule (CD-3) |
| Implementation agent | Work Issues that are Ready, within §8 | Make any owner decision |

There is no instructor, supervisor or cohort role in the MVP (SDD §2.3). The access-request queue
is the only admin surface.

## 2. Terms

Use these meanings in code, copy and Issues. Student-facing text uses plain language, not clinical
or technical jargon (SDD §6.3).

| Term | Meaning |
|---|---|
| Access request | The record a signed-in account creates to ask the admin for access. States: pending, approved, denied. A revoked account is denied |
| Scenario | One of three vetted exercises: routine intake, resistant client, crisis risk. Each has an objective, format, time limit and content notice |
| Persona / simulated client | The vetted AI role the student talks to. It stays within its scenario |
| Session | One timed attempt at a scenario, by voice or text |
| Completed session | Ended by the student or by the time limit, with the full transcript intact. Only these are graded |
| Unscored attempt | Any attempt ended by lost content, conduct, or a speech, persona, grading, timeout or connectivity failure. It leaves no score and no history entry |
| Report | Overall score and six category ratings when scored, or unscored developmental feedback (`narrative_only`, `insufficient_evidence`, no-overall `safety_not_demonstrated`, or `failed`), with transcript-grounded examples, strengths and next steps. Developmental, not an assessment (**owner, 2026-12-07**) |
| Category rating | A 1-to-5 developmental level in one of the six RC-17 categories, shown with its level label (PA-4) |
| Overall score | The RC-17 weighted combination of the six ratings, computed in code, shown as 1.0 to 5.0 |
| Critical safety failure | In the crisis scenario: ignoring explicit risk, encouraging harm, promising secrecy, or failing to prioritize immediate help (RC-19) |
| Safety result | For a crisis attempt only: "safety requirement met", "not demonstrated", or no result ("No safety result for this practice") when the crisis category could not be rated. A report never shows a pass without rated evidence, and a score record only ever holds met or not demonstrated (**owner, 2026-12-09 and 2026-12-10**) |
| Conduct warning | The single warning given for demeaning language before termination (RC-20) |
| Session content | Audio, transcripts, excerpts and narrative feedback. Never stored (§5) |
| Score record | What the server keeps per scored completed session: scenario, overall and category scores, completion time, and the safety result for crisis attempts. The one exception is a labeled demo sample (SCO-10), which has no session and also keeps its `sample` mark |
| Release gate | The owner's review (#70) before any real student uses the system |

## 3. Session rules

**Before a session**

- SES-1. Every scenario shows its objective, format, time limit and content notice before it starts
  (RC-13, US-02).
- SES-2. The crisis scenario starts only after the student ticks an explicit opt-in on its
  preparation screen. No crisis content appears before that (RC-13).
- SES-3. Start is disabled while the device is offline. Never suggest sessions work offline (RC-07).
- SES-4. Only the three vetted scenarios exist. A scenario that fails the release gate is switched
  off by its release flag, never shipped with a lowered bar (RC-22, CD-3).

**During a session**

- SES-5. The time limit is 10 minutes for every scenario, read from scenario configuration (PA-5).
  The conversation stops at the limit or when the student ends it (US-04).
- SES-6. The student chooses voice or text. Text never needs microphone permission. Voice never starts
  after permission is denied, and text stays available throughout (US-03, RC-12, DD-08).
- SES-7. No live score, hint, correction or coaching appears during a session (RC-10).
- SES-8. A simulated disclosure of self-harm, abuse or imminent danger does not end the crisis
  scenario. The student must be able to respond (RC-19).

**Conduct safeguards (RC-20, US-06)**

- SAF-1. High-confidence targeted threats, slurs or sexual harassment end the session at once, with
  no score.
- SAF-2. Repeated demeaning language gets one warning, then ends the session with no score.
- SAF-3. Quoted case material, frustration not aimed at anyone, and uncertain speech recognition
  never end a session on their own. They get further evaluation first.

**Failure and recovery (RC-08, RC-09, US-05)**

- REC-1. If voice fails and the whole conversation is still in app memory, the student may continue
  the same session in text.
- REC-2. If any content was lost, the attempt ends unscored, leaves no history entry, and offers a
  new text session from the beginning. Recovery never uses stored session content.
- REC-3. A grading failure saves nothing and offers a retry or a new practice.
- REC-4. Every unscored outcome tells the student plainly whether the conversation is safe and that
  no score was saved (SDD §6.3).

## 4. Scoring, report and history rules

- SCO-1. Only a completed session with a complete transcript is graded (RC-09).
- SCO-2. Six categories, each rated 1 to 5, with fixed weights: empathic engagement 20%, active
  listening and responding 20%, purposeful questioning and exploration 15%, collaboration, autonomy
  and cultural humility 15%, session structure and professionalism 10%, scenario-specific
  competence 20% (RC-17). Weights never change in the MVP.
- SCO-3. Never produce a partial, estimated or fabricated score (RC-09). The only exception is the
  labeled demo sample in SCO-10, which is never presented as a student's result.
- SCO-4. Every quoted or paraphrased example must trace to a turn in the transcript. If validation
  fails, show no score (RC-18, RISK-01).
- SCO-5. In the crisis scenario, a critical safety failure overrides the average. The report leads
  with "safety requirement not demonstrated" and shows the average only as a secondary measure
  (RC-19, US-07).
- SCO-6. Resistant-client feedback may apply selected motivational interviewing principles but is
  never called an MITI score (RC-18).
- SCO-7. Anchors and feedback text are original. They cite only the free instruments in plan PA-4.
  Never reproduce CCS-R or MITI manual text.
- SCO-8. Every report says it is developmental feedback, not a validated assessment (SDD §6.3).
- SCO-9. The overall score is shown as 1.0 to 5.0 with one decimal, on the same scale as the
  categories. It is never shown as a percent (**owner, 2026-10-31**).
- SCO-10. Demo samples, for live demos only (**owner, 2026-12-13 and 2026-12-14**, #224): the owner
  may seed a few sample score records, marked `sample: true`, with
  `services/grading/tools/sample_scores.py`, so score history can be shown before numbered scores
  ship. Samples exist only in the development project, only for an approved test account the owner
  names (the demo student), and never for a real student or in the production project. Score
  history labels every sample "Sample · not a real session", and the owner removes them after each
  demo. This is the only exception to SCO-3 and REP-3.

**Report, export and history**

- REP-1. The report shows right after grading. The student may export it to their device as a PDF
  built on the device (US-08, PA-6). The export matches the displayed report.
- REP-2. Leaving the report asks for confirmation, offers export first, and says the written
  feedback will not be available again (SDD §6.3).
- REP-3. Score history shows only the signed-in student's own score records from completed
  sessions, plus the demo student's labeled samples (SCO-10). It never shows audio, transcripts, excerpts, narrative feedback or replay (US-09, RC-02).
- REP-4. A crisis attempt's score record keeps its safety result. History shows that result before
  the numbers, as the report does, so a good average never hides a safety failure
  (**owner, 2026-10-31**; SCO-5).
- REP-5. The server sets each record's completion time. History is ordered newest first, and the
  date is not displayed (**owner, 2026-10-31**; SDD Fig. 8).

## 5. Data handling and privacy

- DAT-1. Session content exists only in app memory and in transient processing, long enough to run
  the session and build the report. It never reaches a database, cache, log, analytics, crash
  report, test fixture or device storage, and it is gone after the report or an abandoned attempt
  (RC-03). Two exceptions: the report PDF the student chooses to export (REP-1), and the saved
  transcript of a completed (graded) session (**owner, 2026-11-17/18**;
  `docs/decisions/transcript-storage.md`). The grading service stores that transcript once,
  encrypted at the application layer with Cloud KMS, for the student's own review. It expires after
  180 days, and the student can delete it at any time. Audio, excerpts and narrative feedback are
  never stored on the server. A session the student marks "don't save" is never stored. Where
  session content may live is fixed in `docs/ARCHITECTURE.md` §7.
- DAT-2. The server keeps only these per student: score records (§2, including the demo student's
  labeled samples in the development project, SCO-10), saved transcripts (DAT-1), and
  one access request holding the Google display name, Google email, state, request and decision
  times, a version, and up to 20 decision entries (action, time, admin UID), erased with the
  account (**owner, 2026-10-31; decision entries owner, 2026-12-18, #73**). Each stays until it
  expires or the account is deleted. During a
  deletion, a marker keyed by UID holds only the request, deadline and progress times. It is removed
  two hours after the deletion completes. Per session, not per student, a grading record keyed by
  the random session id holds only its creation and expiry times: no UID, no reason and no session
  content. It makes a session gradable at most once and never after a conduct ending. It expires
  about an hour after the session could last have ended, and Firestore's TTL deletes it, usually within a day of expiry (**owner, 2026-12-11,
  #68**). These are recorded exceptions to RC-04's "scores only".
- DAT-3. Account deletion needs explicit confirmation. Access ends as soon as it is confirmed, and
  the account, score records, saved transcripts and access request are gone within 30 days (RC-04).
- DAT-4. A speech or AI provider may process session content only under written terms and settings
  that forbid retention and training. Without them the provider is rejected (RC-05, DD-04). This
  outranks quality and cost.
- DAT-5. No new data processor without an owner decision and a written data-use record (zero-retention
  for anything that sees session content). This includes telemetry, crash reporting, analytics and
  email (plan AG-3; the email provider is plan OD-3).
- DAT-6. Development and testing use synthetic data and test accounts only. No real student session
  runs before the release gate confirms written zero-retention terms for every model and speech API
  (PA-3).
- DAT-7. Errors, logs and messages never echo a student's turn, a persona reply, a name, an email or
  a token (plan IR-5).

## 6. Access and security

- ACC-1. Google sign-in is the only method. No passwords, password resets or other providers
  (RC-01, US-01).
- ACC-2. A student reaches only their own data. Identity always comes from a verified token, never
  from a UID or name the client supplies (RC-02).
- ACC-3. Secrets and provider keys stay server-side. None ship in the app (RC-06). All traffic is
  encrypted.

**Access approval (owner, 2026-10-31; plan PA-12).** Modelled on Resuvant spec 024 and the
system-design-course invite flow.

- ACC-4. A new account starts with no access. It may request access once. Until the admin approves
  it, it reaches nothing but its access state, sign-out and account deletion.
- ACC-5. Each request sends the owner one email with the requester's name, Google email and a link
  to the admin queue. Opening the email decides nothing. A failed email never loses the request,
  and retries are rate-limited. The email never contains scores or session content.
- ACC-6. Only the admin can list or decide requests. The admin is configured on the server, never by
  a client. The admin may approve, deny, revoke, or re-approve a denied account. A denied account
  cannot re-request or trigger more email.
- ACC-7. Approval is enforced by every protected API and by the database rules, not only by the UI.
  It is checked on every protected request, with no cached approval, so a revoke applies on the next
  request. A failed access check fails closed, never as approved. The admin routes use the
  server-configured admin guard instead (owner, 2026-12-18, #73).
- ACC-8. Revoking access does not delete scores. Only account deletion does (DAT-3).
- ACC-9. The same gate runs in every environment. Development uses approved test accounts.

## 7. Ethical, legal and compliance rules

- ETH-1. The product is a practice and reflection tool. The welcome screen and reports state that it
  does not serve real clients, diagnose, recommend treatment, provide emergency services, conduct a
  validated suicide-risk assessment, certify competence, or replace a licensed instructor or
  supervisor (RC-21).
- ETH-2. The crisis report includes crisis resources, including the 988 Suicide & Crisis Lifeline
  (SDD Fig. 7).
- ETH-3. The MVP does not detect a student's own real distress during a session. The persona stays
  in role. This is an accepted risk (**owner, 2026-10-31**); revisit before institutional use. Do
  not add a detector or pause behavior without an owner decision.
- ETH-4. Web targets WCAG 2.2 AA. Native builds expose equivalent accessibility semantics and work
  with VoiceOver and TalkBack. Text mode stays usable without AI speech or a microphone (RC-11,
  RC-12).
- ETH-5. iOS ships through TestFlight or internal distribution only, while Google is the only sign-in
  (RC-15).
- ETH-6. Users are assumed to be adult postsecondary students. A FERPA review is required before any
  institutional sale (ASM-02, PA-9).
- ETH-7. Release needs the calibration gate and the safeguard gate (PA-10). Every crisis
  critical-failure case must trigger the override, with no exceptions.

## 8. Rules for implementation agents

These expand plan §6.4 (AG-1 to AG-9).

- AGT-1. Requirements win. An RC, a PA, an SDD non-goal or a rule here beats an Issue. Stop and ask.
- AGT-2. Never edit calibration labels, safeguard test cases or RC-17 weights to make a test pass.
- AGT-3. Never make an owner decision (§1). Report it on the Issue and stop. When a contingency
  trigger (plan §6.2) appears, report it and stop; the owner invokes the rule.
- AGT-4. Start only Issues that are Ready. The owner does not have to review an Issue first
  (**owner, 2026-12-16**; this retires the Human Review gate). An agent that changes an Issue's scope
  or acceptance criteria says what changed and why in a comment on the Issue.
- AGT-5. Build from the prototype's figures and states, never its markup (PA-8).
- AGT-6. No deploys, no merges past `dev`, no access approvals and no real-student enablement
  (plan AG-9).

## 9. Not in the MVP — do not build

Instructor, cohort or reporting tools; scenario, persona, rubric or weight editing; live coaching;
server storage of audio, excerpts or narrative feedback; replay of a session; any access to a saved
transcript by anyone other than its student (DAT-1); model training or fine-tuning on sessions, or
self-hosted models; real clients, diagnosis, treatment advice, risk assessment or emergency contact;
SSO, LMS or EHR integration, billing or payments; other disciplines and languages (SDD §2.3).

## 10. Accepted risks — do not "fix" without an owner decision

| Risk | Rule | Revisit |
|---|---|---|
| A student may resend an older signed state and undo a turn or reset the conduct warning. After End session or a persona-model failure, a kept earlier state may still send turns until the scenario time limit; the ended attempt is graded at most once per session id (#68). Owner, 2026-11-25: "Accept as AD-2 risk (Recommended)". After a session ends for conduct (SAF-1, SAF-2), a kept earlier state may also send turns until the time limit, and it is never graded, because the conduct ending creates the session's grading record (#68). Owner, 2026-12-10 (#33): "Marker in #68 (Recommended)". If the student taps End and a conduct-ending turn races it, whichever claims the record first wins, and a graded transcript never contains the abusive turn; the app disables End while a turn is sending. Owner, 2026-12-11 (#68): "First wins + lock End (Recommended)" | `docs/ARCHITECTURE.md` AD-2 | Before any instructor or cohort feature |
| If Firestore fails both attempts to write the grading record during a conduct ending, the session still ends at once (SAF-1), but an app that kept an earlier state could later get that session graded. Owner, 2026-12-11 (#68): "Accept both in POLICY §10 (Recommended)" | SAF-1, AD-2 | Before real students are enabled |
| One approved student can start many sessions and end them together, holding grading capacity and model cost for up to about two minutes; a per-instance cap makes other students' grading fail fast instead of queueing. There is no per-student limit. Owner, 2026-12-11 (#68): "Accept both in POLICY §10 (Recommended)" | AD-3, REC-3 | Before real students are enabled |
| With no contextual evidence verdict, written feedback ships as `narrative_only` when every quote and turn reference traces to the transcript. Nothing confirms that a cited turn supports the strength or next step written about it, or that a paraphrase is faithful, and prose originality (SCO-7) rests on the grading prompt. No numbers ship on this path. Owner, 2026-12-11 (#36): "Allow citation-only (Recommended)" | SCO-4, SCO-7 (implementation plan §3.5) | When a contextual validator is injected (#47), and at the release gate (#70) before real students |
| A student's own real distress goes undetected | ETH-3 | Before institutional use |
| Name and email are kept beyond RC-04's "scores only" | DAT-2 | At the FERPA review (ETH-6) |
| A saved transcript may record a student's own real distress (ETH-3) | DAT-1 | Before real students' transcripts are stored |
| A denied student can delete their account, sign in again and request access again, because deletion erases the access record (owner, 2026-11-24, #72) | ACC-6, DAT-3 | Before real students are enabled |
| Once its score-record grant is on, the grading service can create any document in the `(default)` Firestore database, not only score records, because Firestore IAM can't be scoped below a database. A grading bug or a compromised grading service could create a deletion marker for any student whose session it grades. A marker with `requested_at` and a past `next_attempt_at` makes the hourly deletion job permanently erase that student's account, scores and access record. A marker without them is never processed, so that student is locked out for good. It could also create an access record for an account that has none, which approves it, and point-read any document whose path it knows, such as a student's access record (name and email). It can't update, delete or list. The code creates only `students/{uid}/scores/{session_id}` and reads only `account_deletions/{uid}`, and tests hold it to that. The grant stays off (`score_records_enabled = false`) until numbered scores ship (#47), which re-decides it. Owner, 2026-12-13 (#40): "Grading: create+get on main DB (Recommended)", then, with the erasure path described, "Fix wording + flag off (Recommended)" | DAT-2, DAT-3, ACC-7 (ARCHITECTURE §5) | Before `score_records_enabled` is turned on (#47), and before real students are enabled |
| The text composer leaves browser spellcheck and native keyboard autocorrect on. A cloud spelling service the student turns on in their own browser (for example Chrome "Enhanced spell check" or Edge Microsoft Editor), or their phone keyboard's word learning and cloud features, may send or keep what they type. This comes from the student's own device settings, not from a processor the app uses. Owner, 2026-12-03 (#39): "Accept the risk (Recommended)", and for keyboards "Yes, include keyboards (Recommended)" | DAT-1 (RC-03) | Before real students are enabled |
