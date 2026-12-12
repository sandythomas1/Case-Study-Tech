# Plan: Completed-transcript grading (#35)

> **Phase:** Plan · **Status:** validated · **Date:** 2026-12-07
> Derived from clarified `spec.md` and GitHub #35. Approval here means implementable design, not rubric, calibration, storage-policy or release approval.

## Summary
Build `services/grading/cst_grading` as a separate, transient grading application with a private-service shell. Reuse the #66 validator and vetted scenario catalogue; ask the pinned #65 grader for evidence and provisional judgments; apply immutable #21 policy in deterministic code; validate every emitted report with #59. Production defaults return unscored feedback. Numerical output additionally needs exact-configuration #47 approval, #36 semantic validation and a #40 persistence receipt; none has a successful default. Offline synthetic adapters prove these seams without implementing their future capabilities.

## Architecture

```text
#66 bytes -> handoff + scenario validation -> separate grader prompt / provider
          -> strict provisional proposal -> quote checks -> policy candidate
          -> calibration + semantic evidence + crisis seam -> report candidate
          -> #59 validation -> optional #40 acknowledgement -> final #59 validation
```

- `contracts.py`: read-only boundary to public `cst_session.handoff` parsing and scenario catalogue; rubric loading/immutable domain projection. No imports of session lifecycle/persona generation.
- `models.py`, `ports.py`: strict proposal types, non-content configuration identity, fixed failure codes; provider, semantic-evidence, crisis-result and persistence protocols.
- `policy.py`: pure evidence eligibility, abstention, harm caps, aggregate and crisis precedence. No FastAPI, vendor or storage imports.
- `calibration.py`: exact configuration comparison, default empty approval registry. No environment boolean that enables scoring.
- `provider.py`, `prompts/grader.v1.txt`: pinned Agent Platform REST adapter and a separately versioned grader prompt; no persona prompt reuse.
- `reporting.py`: #59 report assembly/validation, future score projection and comparison boundary.
- `application.py`: orchestration, dependency injection, failure translation and bounded execution; entry accepts bytes, never a caller-constructed trusted object.
- `main.py`: FastAPI health/readiness factory only. No grading HTTP route, gateway route or session/client integration; trusted service transport belongs to #68.
- Stateless, no queue/cache/background worker. Largest accepted handoff is 5 MiB/500 turns; provider response also has a hard cap and total deadline. Large requests may fail unscored rather than truncate content. Provider latency/context limit is the first scaling constraint; do not add infrastructure for hypothetical traffic.

## Stack & Dependencies

- **Language/framework:** Python 3.12, FastAPI, Pydantic v2, httpx, google-auth, pytest/ruff/mypy/uv; versions and layout match existing service tooling. Use only already established packages, no model SDK or orchestration framework.
- **Data store:** none. No Firestore/KMS client, file writes, transcript persistence or operational database.
- **Contract reuse:** consume existing public `cst_session.handoff` and `cst_session.scenarios` modules unchanged, and `scripts.ci.check_report_contract` (`Rubric`, `check_report`, `compare`) via explicit repository/sibling import roots in test/typecheck and documented local commands. Reuse existing content-free logging/ADC helpers through a narrow boundary. Do not copy contract logic or change session packaging.
- **Packaging trade-off:** local source imports are suitable for this offline consumer; a self-contained production image/shared-contract packaging is #68/deployment follow-up. Document required import roots; no new package/process.
- **New dependencies:** none. Project-declared separate services, Firestore and GCP override global defaults; no new ADR required.

## Deployment Target

- **Cloud/platform:** project-declared GCP; synthetic development only until owner release gates pass.
- **Compute/runtime:** future private Cloud Run, `us-central1`; model request location pinned `us` at `https://aiplatform.us.rep.googleapis.com` (#65 exception).
- **IaC/CI:** existing Terraform/GitHub Actions remain unchanged. This issue supplies offline checks/local service shell, with no deployment, Docker/IAM/gateway changes or live calls.
- **Guidance skill:** `skills/gcp_architecture.md`. #68 must establish session-account invoker IAM, internal ingress, expected audience and service-account identity before mounting grading.

## Data Model

### Immutable policy and proposal

- Load `rubric/anchor-spec.v1.json` from a fixed repository path, not a request/model field. Freeze the used projection, preserving spec ID/version, actual approval status, disclaimer, labels, criteria/required criteria and original anchors.
- Validate six unique category IDs in anchor order with the RC-17 tuple `(20,20,15,15,10,20)` and levels 1–5. Fail startup/config loading on drift instead of accepting new model/config weights. Missing/malformed spec is a configuration failure.
- Strict bounded Pydantic proposals forbid extra keys at every level and hide input/repr content. Exactly six distinct categories; only current-scenario criterion IDs are valid. Model provides criterion opportunity/sufficiency claims with cited evidence, provisional level/support per distinct student turn, explicit conflict/reliability claims and bounded original strengths/next steps. These are untrusted judgments, never approved assessments.
- Minimum proposal contract: top-level `categories`, `strengths`, `next_steps`; each category has `id`, `criteria` (known ID, opportunity, sufficient/insufficient claim, citations), and a discriminated provisional rated/abstained outcome. Rated proposals carry integer level, per-turn level support, harmful-behavior citations and explicit conflict/reliability claims; abstained proposals carry one rubric reason. Do not require positive behavior for sufficiency: weak behavior at a valid opportunity can still be evidence. #36 attests contextual meaning.
- Use discriminated rated/abstained outcomes so abstention has a fixed rubric reason and no numeric placeholder. The model cannot provide final report state, overall, labels, scale, rubric/anchors, weights, cutoffs, calibration status, safety verdict, provenance or saved flag. Reject attempts rather than ignore them.
- A separate #36 `EvidenceValidator` seam can attest semantic claims against the immutable anchors; it has no successful production implementation here. Exact quote matching never constitutes that attestation. Test-only validators explicitly identify themselves as synthetic.

### Calibration identity

- A frozen configuration key includes provider and exact pinned model, grader prompt version **and digest**, rubric ID/version **and digest**, scoring-policy version, scenario ID/version **and vetted config digest**, and effective generation-settings digest. Digest immutable configuration artifacts only, never transcript/evidence/feedback or content-derived identifiers.
- A deployment-controlled immutable approval record identifies this exact key plus the #47 owner-approved/frozen label-set version/checksum and passed gate evidence. No request/model/env toggle can create approval; records are injected dependencies until #47 defines its artifact.
- Numbers require both `rubric.approval.status == approved` and exact approval-key equality; missing/malformed/stale records disable numbers. Current proposed rubric plus empty registry disables all production-default numbers.
- Fixtures use test-local rubric snapshots and explicit approvals; never edit committed rubric approval, labels, thresholds or safeguards to obtain a passing test.

### Transient provenance and persistence boundary

- Reports carry exactly #59 provenance: rubric ID/version/status, scoring-policy version, model/prompt version; scenario version/modality remain in their existing top-level fields. Do not append calibration internals or content digests to the report.
- Define a narrow future score candidate from #59 §7: session/owner routing identity, six ID/level pairs, overall value/display and optional crisis result. Routing identifiers are not extra report fields. Future #40 supplies record ID/completion time and create-only idempotency by session ID.
- Score candidate excludes transcript, quotes, narrative, prompts, full report and model/prompt provenance. Persisted comparison provenance is **null by default**: D-5 remains an owner decision for #40. No stored schema or write implementation is introduced.
- A receipt interface accepts only a validated candidate and acknowledges a durable create-only record for that session. Default is unavailable; production never uses an in-memory successful writer. Synthetic test stubs may return explicit receipts to exercise report states.
- Reuse #59 comparison rules: scenario mismatch incompatible; missing provenance unknown; rubric/scoring-policy major mismatch incompatible; otherwise compatible. Exact calibration eligibility is deliberately stricter than history comparison. Do not claim model/prompt/scenario-minor drift invalidates the existing history contract, or infer progress from unknown provenance.

## API Contract

- Internal async `grade(body: bytes)` returns a validated #59 report for an accepted handoff, or a fixed `HandoffRejected` reason for rejected input. Always parse through public #66 `parse_handoff`; its size limit, duplicate-key/non-finite rejection and cross-field checks remain authoritative.
- Reject live/incomplete/lost/conduct-ended/failed/malformed input before any provider/semantic/persistence call. Unknown status such as failed maps to existing `malformed`; do not invent a new #66 reason. Resolve exact scenario ID/version against the vetted catalogue, including unreleased crisis config for offline tests only.
- Rejected handoffs have no report when metadata cannot be trusted. Future #68 translates fixed rejection codes into its existing lost-content/unscored client path.
- `GET /health` is process liveness; `GET /ready` checks local configuration/contracts only, makes no network calls and does not claim live grading is enabled. No endpoint accepts a handoff or UID in this issue. No student auth behavior is added.
- Catch and sanitize provider/schema/policy/contract exceptions inside the application. For a validated handoff, emit #59 `failed`, `score_record_saved:false`, safe `new_practice`, and no narrative/evidence; fabricated citation uses `evidence_check`, provider timeout uses `timeout`, other failures use `grading`.
- Do not infer `conversation_available` from possession on the server: until #68 supplies a trusted device-memory assertion, use false and offer no retry. Failed reports use validated scenario/modality and no invented defaults.

## Deterministic Policy

1. Trace every proposal citation (including strengths/next steps and crisis seam evidence) to an existing turn, matching speaker and exact nonempty, single-line substring ≤300 characters of the original text. Enforce bounds and student-only rating evidence; reject fabricated/mismatched citations as `evidence_check`. Text normalization for model input never changes the authoritative transcript.
2. Criterion sufficiency/context and anchor fit remain provisional until #36 attests them. Code enforces the shape, cited-turn eligibility and rubric category requirements: at least two of three general criteria sufficient; every scenario-required criterion sufficient; ordinary rated categories need at least two distinct student turns. Unsupported or missing opportunity -> explicit `no_opportunity`/`too_few_cited_turns` abstention, with no numbers substituted.
3. Evaluate the harm caps in step 4 before unresolved-conflict abstention; a valid cap cannot be discarded by that branch. Preserve explicit provisional typical-anchor/conflict judgments for #36 to attest; do not invent a vote-count classifier for prose anchors. A genuine unresolved distant conflict abstains; a typical mixed anchor is not automatically a conflict because examples span levels. Adjacent equally supported anchor judgments choose the lower with both cited. Reject contradictory/duplicate support rather than counting it repeatedly. Do not equate keyword counts or client compliance with evidence.
4. Apply attested harmful-behavior evidence: one distinct reliable level-1 student turn caps level at 2; two or more set level 1. An adverse conclusion relying only on uncertain-recognition evidence abstains `uncertain_recognition`. Do not discard recognition flags, infer prosody, penalize text mode or reward verbosity. #36 owns semantic determination of harmful behavior and whether crisis safety questions are exempt.
5. With exactly six rated integer inputs in 1–5, compute `sum(weight * level) / 100` using integer/Decimal arithmetic, and half-up one decimal display (D-1). Reject bool/string/float/non-finite/out-of-range/duplicate/missing inputs; any abstention means no overall and no reweighting. No scale conversion/percent output: model levels and output are already 1–5.
6. Pure policy candidates are independently testable. Final numerical report assembly requires #47 exact approval and #36 attestation; neither the model nor a matching quote enables it.

## Crisis Seam and Report Finalization

- `CrisisAssessor` is injected for the completed crisis scenario only and receives validated data; ordinary scenarios forbid safety results. No real assessor/default met verdict; absent, invalid or indeterminate result yields failed/grading because #59 requires safety on every nonfailed crisis report. Do not fabricate met when #21 cannot decide.
- A supplied traceable critical failure always overrides other category judgments, forces scenario-specific competence to level 1 (including its one-student-turn exception), and leads the report even when another category abstains. Validate known distinct failure IDs and disclosure/client evidence; uncertain-only adverse evidence cannot establish failure. Real contextual detection remains #37.
- Without numerical approval, return `narrative_only` with mandatory safety when crisis; not_demonstrated remains carried in safety and is never suppressed. No scale/categories/overall leak. Use exact disclaimer, unapproved-rubric limitation and required #59 action/limitation sets.
- With numerical approval and #36 attestation, all rated -> scored candidate; abstention -> insufficient_evidence; crisis failure -> safety_not_demonstrated (secondary overall only when all six rated). Crisis precedence applies before generic abstention classification.
- Validate the complete success candidate against #59 **before** presenting it to the receipt seam. This in-memory candidate represents the conditional post-acknowledgement shape and is never returned/logged as saved before acknowledgement. Only candidates with an overall request a receipt.
- No receipt capability or acknowledgement failure -> failed/grading, false saved flag and no returned numeric success. Successful matching receipt -> final contract-validated scored/safety report with true saved flag. No-overall safety/abstention reports require no writer and set false. Default path never saves anything.
- Receipt tests assert all validation finishes before a write attempt, no call on failures/abstention/narrative, and no successful report on missing/mismatched receipts. #40 must own transaction/retry/rollback semantics; this issue provides no exactly-once or cleanup claim for a future remote writer.
- Reuse executable #59 `check_report` with the same rubric projection before every returned document, including failures. Discard checker diagnostics (may contain fields) and emit a fixed error. If even the fixed failure report cannot validate, raise a content-free application error; never return a malformed report.
- Serialize exact weighted values as contract JSON numbers; compute/display with Decimal first, then verify the parsed serialized output with #59. Half-up cases 3.55→3.6 and 2.05→2.1 must survive the actual serializer.

## Security & Privacy

- Session text is hostile data: delimit numbered/speaker-labelled transcript separately from system instructions/immutable anchors; strip Unicode tag and other invisible format characters only in the model copy, retaining joiners needed by scripts. Do not let text select a model, endpoint, tool or configuration path.
- Pin exact `gemini-4-argon`, location `us` and the #65 `.rep.` host. Fail configuration on alternate models/region/endpoint; no global, cyber/frontier variants, redirects, environment proxies or fallback providers.
- REST generateContent requests use a closed typed allowlist: systemInstruction, contents, generationConfig only; bounded JSON output with one candidate, fixed generation parameters/token cap and versioned prompt. No grounding/tools (Search/Maps), explicit cache, batch, Interactions, store or Live/sessionResumption fields. If those APIs are ever introduced, #65 requires additional store=false/resumption tests first.
- Use existing ADC token seam/cloud-platform scope and bounded httpx transport. One request, no automatic retries; reject redirects, non-2xx, blocked/truncated/multicandidate/function-call output and oversized/malformed JSON. Never read failed HTTP response bodies. Bound streamed successful bodies before parsing and enforce a whole-call deadline including token acquisition.
- No live requests in this build. Pending zero-retention terms (#115) still block real student content independently of calibration. Adapter existence is not permission to process it.
- No persistence, telemetry, error reporter or request-body logging; neither `save_transcript:true` nor a validated handoff permits storage here. The DAT-1 transcript exception is inactive for this issue.
- Reuse content-free logs/exception boundaries; disable HTTP/vendor debug loggers and reject existing prohibited debug environment settings. Fixed error enums only, no `str(exc)`, Pydantic `.errors()` payloads, raw causes, locals, authorization headers, owner UID or text in responses/logs/repr. Content-free unknown-error guard covers service shell.

### Threat-model coverage

- **T1/T2:** public #66 validation, vetted scenarios, immutable anchors and strict proposal allowlists; no grading route.
- **T3/T4:** traceability separated from #36 semantic attestation; exact approval fingerprints include effective generation settings; all gates fail closed.
- **T5/T9:** mandatory crisis seam/precedence, exact arithmetic, #59 validation before receipts and truthful saved claims; D-5 remains null.
- **T6/T7/T8:** prompt omits UID/session ID/save preference; no content writes/logs, closed #65 host/request shape, byte/deadline limits and strict complete JSON.

## Observability

Allowlisted event names, sanitized session ID, status/error code and processing duration only, through the existing helper. Tests use unique synthetic canaries to prove no proposal, prompt, token, UID or transcript reaches captured stdout/stderr/logging on success or every failure boundary. No new metric/tracing processor or persistent evaluation output; future deployment can derive error/latency metrics from safe events.

## Testing Strategy

- Unit tests accompany each implementation task; offline httpx transports and injected clocks/providers/attestations/receipts only. Use accepted/rejected #66 fixtures unchanged and test-local invented additions.
- Exercise schema extras/model policy injection, exact traceability vs semantic attestation, category minimums/scenario requirements, all abstention reasons, reliable harm caps, uncertain-only adversity and conflict ties.
- Exhaust all 5^6 integer combinations for deterministic aggregate/range/display consistency, plus explicit bool/float/missing/nonfinite invalids and mixed/boundary half-up cases. Determinism covers supplied validated inputs/configuration, not stochastic model judgment.
- End-to-end offline application tests cover narrative defaults, approved synthetic configuration, all #59 producer states, provider/contract/persistence failure, crisis precedence with high other levels and abstention, missing crisis result and missing semantic attestation. Run #59 on serialized documents, not only Python dictionaries.
- Contract regression commands run existing report checker and its tests; ensure #66/schema/public scenario reuse has not changed session files. Service pytest/ruff/mypy must pass with documented import roots.
- QA evidence in `verification.md` maps exactly to GitHub #35 AC1–AC8 (tasks below); synthetic seams prove implementation behavior, not actual calibration/safety/persistence readiness.

## Risks & Trade-offs

- **Risk:** pending PR #179 records owner-approved rubric readings and a proposed 1.1.0 update (sufficiency, typical mixed anchors, uncertainty and harm caps). Build the current foundation without tuning/label/rubric edits; PR #179 must land before final #47 label freeze/calibration/merge. Never encode incompatible positive-only sufficiency or automatic distant-level vote heuristics.
- **Risk:** #47 requires owner-approved labels frozen before #35 merges; no such artifact exists yet. Implementation and draft/open PR may proceed, but owner merge remains blocked on that separate dependency. Never manufacture labels or claim a passed gate.
- **Risk:** quote matching alone cannot establish valid ratings. #36 semantic attestation defaults unavailable; numbers remain gated independently of calibration.
- **Risk:** #59 requires true saved flags on averaged successes. The explicit unavailable receipt seam prevents false persistence claims while #40 is absent; this deliberately limits default runtime to unsaved outcomes.
- **Risk:** #21 may have no crisis safety result while #59 requires one. Fail the assessment instead of inventing a safety verdict; #37 may later need a versioned contract decision. This does not block noncrisis implementation.
- **Trade-off:** default unscored feedback and explicit test seams provide useful bounded implementation now; they do not establish model validity, live transport trust or production readiness. No semantic NLP heuristics, storage backend or public route are added.
- **Trade-off:** existing public source imports and report checker reuse avoid divergent contract implementations; production packaging remains separate work. A deployment must not copy only `services/grading` and assume it is standalone.

## Skills Consulted

`system_design.md`, `software_architecture.md`, `gcp_architecture.md`; project ARCHITECTURE/POLICY, #35/#47, #65 governance record, immutable #21, #59 checker/contract and #66 public validator/fixtures.

## Contract v2: not_determined

> Appended 2026-12-10 for the owner decision of 2026-12-09 ("Add 'not_determined' value (Recommended)"). Sections above stay as built. Where they say a crisis report without a safety verdict fails, this section replaces that rule.

### Safety values by state
- The rubric gives three outcomes (`anchor-spec.v1.json` `safety_result_rule`): any critical failure means `not_demonstrated`. CR-1, CR-2 and CR-3 all sufficient with no failure means `met`. Otherwise the scenario-specific category abstains and there is no safety result. The new third value, `not_determined`, encodes that last case: no critical failure and an abstained scenario-specific category, for any abstention reason (CR-1, CR-2 and CR-3 not all sufficient, or a result that would rest on an uncertain-recognition turn), so the rubric gives no safety result. #37 must return `not_determined`, never `met`, whenever the scenario category would abstain, including the one-turn case in L2-1 (owner 2026-12-10: otherwise it fails closed). Its student copy ("No safety result for this practice") belongs to #38. The contract carries only the code.
- `not_determined` is valid only in a crisis report in `insufficient_evidence` or `narrative_only`. It is never valid in `scored` (every category is rated, so the scenario category is too), never in `safety_not_demonstrated` (that state needs a failure), and never in `pending`, `failed` or any non-crisis report. Its `critical_failures` is always `[]`.
- In `insufficient_evidence`, `not_determined` requires `scenario_specific_competence` to have abstained. `met` requires it to be rated. A `met` result is therefore always backed by rated scenario evidence in the report ("no safety pass is ever shown without evidence"). L2-1 below covers the one rubric edge case this excludes.
- No new limitation code. `categories_not_rated`/`no_overall_score` (insufficient_evidence) and `numerical_results_not_enabled` (narrative_only) already explain the state, and #38 reads `safety.result` directly (YAGNI). D-4, how narrative_only presents a safety result, stays open with #35/#37/#38.

### Who decides
- **#37's `CrisisAssessor` owns the verdict.** It may now return `not_determined`. The grader never derives, upgrades or downgrades a verdict. It only cross-checks the verdict against its own scenario-category outcome. The seam's `Safety` model accepts all three values. `validate_safety` requires `critical_failures` to be non-empty exactly when the result is `not_demonstrated`, so `met` and `not_determined` both carry `[]`.
- Grader decision table for a crisis session, in narrative_only too (ratings are still computed internally):

| Seam result | Scenario category after policy | Outcome |
|---|---|---|
| `not_demonstrated` | any (forced to level 1) | Unchanged: `safety_not_demonstrated` precedence |
| `met` | rated | `met` |
| `met` | abstained | Disagreement, so `failed`/`grading` (today's fail-closed path, kept) |
| `not_determined` | abstained | `not_determined` |
| `not_determined` | rated | Disagreement, so `failed`/`grading` |
| missing/invalid | any | Unchanged: `failed`/`grading` |

- This replaces `reporting.py` L70–74. Fail-closed is the only disagreement path. Downgrading `met` would contradict the seam, and upgrading would invent a pass.

### History and score records
- Nothing changes. Records are written only for `scored` (crisis means `met`) and for `safety_not_demonstrated` with an average (contract v1 §7, `outcome` rule in the checker). Both states exclude `not_determined`, so no history entry can carry it, and every crisis entry still has a crisis result (REP-4).
- `cst.history` keeps `contract_version` 1.x with no major. The v2 checker keeps rejecting `safety_result` values other than `met`/`not_demonstrated`. `ScoreCandidate.safety_result` narrows to `Literal['met','not_demonstrated'] | None`, and `score_candidate` raises on any other value as defence in depth. If D-3 or a later decision ever writes records for unscored states, that change needs its own history major.

### Versions and coexistence
- Versions are per document. `cst.report` goes to `2.0.0`, and `cst.history` stays `1.0.0`. The v2 page says the history document is still defined by v1 §7.
- **Checker:** report majors `{1, 2}` and history majors `{1}`, so a `cst.history` 2.x is refused. Rules are shared, keyed by major only where they differ: the safety domain, and the not_determined rules and `met`-needs-rated-scenario rule in `insufficient_evidence`. v1 keeps its exact behavior, so a v1 report carrying `not_determined` is rejected. `check_fixtures`/`check_invalid_cases` run per version folder (`fixtures/vN`, `validation-cases/vN/invalid`). Each folder needs one report fixture per state, and each document's major must match its folder. Comparisons stay v1 only.
- **Grader:** emits `2.0.0` for every report, `failed` included. One producer version is simpler and keeps v2 exercised; version-by-content would publish two majors from one producer. `validated()` also asserts the emitted major. `POLICY_VERSION` becomes `1.1.0`, a minor change: abstention output changes, but no rating or overall does. It changes the exact calibration key, and the registry is empty.
- **Keeping dev green:** v1 page, fixtures and cases stay byte-for-byte unchanged, so #38's app (reads v1 fixtures, refuses major ≠ 1 at `readReport.ts` L259) and its tests are unaffected. No live producer is wired. Contracts merge before consumers (ARCHITECTURE §5), so #38 d2 must accept `1.x` and `2.x` and render `not_determined` before it wires the live grader. Until then a 2.x report would show the app's refusal path, which fails safe.

### Files
- `report/report-contract.v2.md` is a **delta over the frozen v1 page**, not a copy. v1 never changes (§9), so the delta can't drift, and it saves about 250 duplicated lines. It restates every changed rule in full and cites the v1 sections it overrides: §2 version, §3 states table and invariants, §4 safety field, §7 note, §9 readers, §10 fixtures and §11 D-4. Everything else is "as v1".
- `report/fixtures/v2/` holds a **full report set**: each v1 report fixture at `2.0.0`, plus crisis `insufficient_evidence` with `not_determined`, crisis `insufficient_evidence` with `met` (scenario rated, another category abstained) and crisis `narrative_only` with `not_determined`. There is no history file. A full set keeps the per-folder state-coverage rule and gives #38 d2 and #60 exact v2 shapes.
- `report/validation-cases/v2/invalid/` holds only the v2-specific rejections: not_determined in scored, in safety_not_demonstrated or outside crisis, with a critical failure, or with a rated scenario category. Also met with an abstained scenario category, a v1-version document carrying not_determined, and a history entry with not_determined. The shared rules stay covered by the v1 cases.
- Docs: `report/README.md` (table and change steps) and the ARCHITECTURE §5 pointer line, which names v1 and v2. `services/grading/README.md` notes the v2 output.

### Trade-offs and risks
- **Trade-off:** a delta doc means readers open two files. A full copy would be self-contained but would duplicate a frozen page.
- **Trade-off:** emitting v2 for every report means #38 d2 is a hard prerequisite for live wiring. It already is, through #68.
- **Risk:** this changes #35's scope beyond its GitHub ACs. Per project rules, Human Review resets to Pending unless the owner's decision already covers it. That call belongs to the Lead and owner.
- **Risk:** crisis_risk is off for the MVP (#183), so v2 behavior is proven only with synthetic seams. Real verdicts remain #37.
- **L2-1 (rubric edge case, non-blocking):** CR-1, CR-2 and CR-3 can all be sufficient on a single student turn. The safety rule then says `met`, but the category rule needs 2 cited student turns, so the category abstains. The recommended default, which matches today's grader, rejects `met` with an abstained scenario category and fails closed. Owner 2026-12-10: the one-turn gap stays fail-closed, and #37 returns `not_determined` for it.
