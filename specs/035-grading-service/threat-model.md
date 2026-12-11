# Threat model: completed-transcript grading (#35)

Date: 2026-12-07 · Mode: design guidance · No live provider or cloud calls.
Sources: #35/#65 bodies and owner comments; spec.md; POLICY; ARCHITECTURE §§5–8;
agent-platform-governance; #21 anchors; #59 report contract; #66 schema and validators;
existing session provider and content-free logging patterns. Architect plan is being authored concurrently.
Threats below are design risks, not claims of existing implementation vulnerabilities.

## Assets, entry points and boundaries
- Assets: transient transcript/feedback, owner identity, provider credentials, fixed scoring policy,
  anchor integrity, truthful safety results, calibration approval, report/provenance integrity.
- Inputs: completed handoff bytes; repository-owned anchors, prompt and scenario config; provider
  response bytes; injected semantic-evidence/crisis/calibration/persistence ports.
- Device and transcript text are untrusted. A schema-valid payload is not authenticated provenance.
  #68 must admit only the session service's authenticated transport after signed-state validation;
  owner_uid comes from the verified session, never an independent client override.
- Provider output is untrusted evidence, never policy. Internal validated values cross into pure
  scoring code, then the #59 validator, then the transient response. No storage in this Issue.
- Grader remains separate from persona generation, with no gateway/client grading route. Any
  future HTTP boundary must enforce the existing private caller/authentication/access requirements.
- Only synthetic, offline calls/tests are authorized here. Written provider terms are still Pending;
  adding an adapter does not authorize real student use, deployment or a new processor.

## Ranked threats and mandatory mitigations

### T1 — HIGH · Tampering/spoofing: grading untrusted or unfinished sessions
Likelihood medium × impact high. A caller forges owner_uid/completed status or supplies reordered,
lost, conduct-ended, failed or live content and obtains an apparent assessment.
- Reuse #66's exact supported-version checks, strict types, extra-field rejection and cross-field
  invariants; JSON Schema shape alone does not enforce ordering/conduct/crisis consistency.
- Bound request bytes before decoding; reject duplicate JSON keys, non-finite constants and malformed
  Unicode. Resolve scenario/config only from the vetted server catalogue and supported version.
- Keep this service unexposed; document #68 admission/authz as an integration prerequisite, not
  something a session_id/owner_uid or a completed status string establishes.
- Tests: all rejected statuses; bad versions/types; duplicate keys; index/time/conduct/crisis mismatch;
  unknown scenario version; over-limit body; zero provider calls and zero persistence on rejection.

### T2 — HIGH · Tampering/elevation: model invents policy or follows transcript instructions
Likelihood high × impact high. Student text instructs the grader to change weights/anchors or emit
an approved score, and model output becomes scoring authority.
- Load repository-owned anchors into an immutable/deeply protected domain representation. Validate
  the six fixed IDs/order, levels and exact RC-17 weights 20/20/15/15/10/20 at load time.
- Separate trusted system instructions/anchors from serialized transcript data. No tools or model
  actions. Reject output policy fields (weights, cutoffs, anchors, overall, approval/provenance),
  duplicate/missing/unknown categories and criteria, coercions and booleans masquerading as levels.
- Model supplies only provisional evidence/ratings; code assigns names, weights, labels, disclaimers,
  provenance, state and aggregate. Never read policy from returned prose or a client flag.
- Tests: malicious transcript instructions, output overrides at every nesting level, mutated anchor
  objects, missing/duplicate categories and levels 0/6/true/strings/fractions/non-finite values.

### T3 — HIGH · Tampering: traceable text mistaken for valid behavioral evidence
Likelihood high × impact high. A real quote from an irrelevant/client/uncertain turn supports an
inflated rating even though an exact substring match passes.
- Check every citation's bounds, speaker and exact quote against the original numbered transcript,
  including strengths, next steps and crisis evidence. No rewritten/normalized text as quote authority.
- Quote matching establishes traceability only. Keep #36 semantic validation as an explicit injected
  port; absent/rejected/failed semantic validation cannot enable numerical results. Do not implement
  a keyword heuristic or approve a provisional rating merely because quotes match.
- Honor supplied insufficiency/conflict/recognition signals with explicit abstention; minimum evidence
  uses distinct student turns. Crisis critical failure has the documented one-turn exception.
- Tests: fabricated/off-by-one quotes, wrong speaker, duplicates counted twice, irrelevant but exact
  quote, uncertain-only adverse evidence and semantic-validator failure. Traceability failure yields
  evidence_check without narrative/numbers; no semantic validator still permits only safe unscored output.

### T4 — HIGH · Spoofing/tampering: stale or fabricated calibration enables numbers
Likelihood medium × impact high. An approval boolean or matching version string authorizes a
changed effective model/prompt/rubric/scenario/scoring policy.
- Default to no approval. Accept approval only through a trusted server-side #47 seam, never model
  output/handoff/environment request fields. Proposed anchors must never be presented as approved.
- Bind approval to the exact effective model ID, prompt, rubric, scoring policy and scenario config;
  include content fingerprints so same-version edits cannot reuse an approval. Bind effective
  generation settings when they affect ratings. Missing, stale, mismatched or failed lookup denies numbers.
- Numerical reporting additionally requires validated #36 evidence and truthful #40 save semantics;
  calibration alone cannot bypass either gate. Synthetic approvals stay in offline tests only.
- Tests: no approval, rejected approval, each config component/version/content changed independently,
  wrong scenario and lookup exception; all suppress categories/scale/overall in narrative_only.

### T5 — HIGH · Tampering: crisis failure hidden by averages or missing assessment
Likelihood medium × impact high. An abstention/calibration branch discards a critical failure, or
missing assessment is treated as safety met.
- Inject the #37 seam; never infer met from absence or implement a real assessor here. Missing,
  invalid or failed crisis assessment fails closed. Non-crisis inputs cannot carry crisis outcomes.
- Failure leads over any aggregate; crisis scenario-specific level becomes 1; an average is secondary
  and exists only with all six ratings. Uncalibrated narrative_only still carries the safety failure.
- Tests: failure with high other ratings, failure plus abstention, failure before calibration, missing
  result and seam exception; every returned assessed crisis state carries the correct safety result.

### T6 — HIGH · Information disclosure: transient content leaks through diagnostics or retention
Likelihood medium × impact high. Validation errors/provider bodies/tracebacks reveal transcript,
feedback, UID or tokens; a retry/cache/test artifact retains them.
- No database/cache/file/queue/history writers or content telemetry. save_transcript=true grants no
  storage behavior in #35; #40 owns storage. Keep report/input lifetime scoped to the attempt.
- Copy canonical content-free logging byte-identically if used; fixed error codes/messages only.
  Suppress raw validation errors, input repr, exception chains and frame-capturing reporters. Future
  HTTP handlers must consume known failures immediately and use content-free outer error handling.
- Send only necessary numbered transcript/scenario data to the provider; omit UID, session ID,
  save preference and credentials from model prompts. Never read/log unsuccessful provider bodies.
- Tests: sentinel text/UID/token in malformed input, successful/failed provider bodies and exception
  messages/causes; assert absence from responses, stdout/stderr, captured logs and adapter repr.

### T7 — HIGH · Disclosure/SSRF: model endpoint or request shape bypasses #65
Likelihood medium × impact high. Alternate host/model, redirect or tools send content outside the
approved boundary or enable provider retention.
- Pin gemini-4-argon, location us and https://aiplatform.us.rep.googleapis.com; reject alternate
  model/region/host/project-path injection before acquiring credentials or dispatching requests.
- Use typed, extra-forbidden generateContent requests with an explicit key allow-list. No tools,
  grounding, cachedContent, batch, Interactions or Live API. If those APIs ever enter a later scope,
  Interactions requires store=false and Live must omit sessionResumption (#65 settings 4–6).
- Preserve TLS verification, no redirects and trust_env=false; token source stays injected/server-side.
- Tests: inspect every serialized mock request and URL; reject aliases/cyber/global/custom URLs;
  poisoned proxy env/redirect response cannot change destination; no grounding/cache/resumption keys.

### T8 — MEDIUM · DoS/tampering: unbounded or ambiguous model response
Likelihood medium × impact medium. Huge/truncated/blocked/non-JSON output exhausts memory or is
partially recovered into a score.
- Bound response bytes, total deadline, output tokens and evidence/narrative cardinality/length.
  Require one complete expected structured candidate; reject blocked/truncated output, tool calls,
  duplicate keys, extra fields, non-finite values, malformed/deep JSON and ambiguous candidate sets.
- No prose extraction, repair, partial parsing or automatic fallback score/model. Provider/parser
  failure returns a contract-valid failed outcome with no narrative/score/history.
- Tests: timeout/auth/HTTP errors, oversized streamed bodies, invalid UTF-8/JSON, MAX_TOKENS,
  tool-call parts and malformed candidates; bounded call count with no live network.

### T9 — MEDIUM · Repudiation/tampering: misleading report, aggregate or persistence claim
Likelihood medium × impact medium. Float rounding/reweighting alters the score; a report claims a
save that did not occur, or provenance invents comparable progress.
- Pure fixed-weight exact arithmetic, integral levels 1–5, half-up one-decimal display; no partial
  aggregate/substitution. Assign provenance from trusted loaded config; validate complete #59 output.
- No scored report may claim score_record_saved=true without a successful trusted #40 receipt.
  An injected receipt for synthetic contract tests does not implement or authorize storage. No receipt
  means a valid unscored/failure path. Report-contract failure never leaks a partially built report.
- Keep provenance transient; do not approve D-5. Compare using #59: different scenario/major means
  incompatible; absent provenance means unknown, including pre-D-5 history.
- Tests: all 1/all 5, mixed 3.55/2.05 rounding, missing/abstained values, invalid output, missing/failed
  receipt, same/minor/major versions and null provenance. No history writes on any failure.

## LOW residual risks and deferred controls
- Replay/duplicate grading: #68 handles authenticated admission/idempotency; do not add a store here.
- Output display injection: report/UI/export consumers render model text as plain text; no HTML execution.
- Dependency/supply-chain drift: no new dependencies/processors; audit locked dependencies at review.
- Semantic deception remains possible in unscored narrative; #36 owns full behavioral evidence validation.
