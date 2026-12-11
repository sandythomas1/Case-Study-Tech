# Build log: 035-grading-service

## Intake — 2026-12-07
- User authorization: `$build 35`.
- Base: origin/dev e027b7d. Branch: feature/35-grading-service.
- Clean existing worktree: /Users/sandythomas/development/Case-Study-Tech-035. Original design checkout preserved.
- Start checks 0–5 passed: instructions match origin/dev, no configuration checkout changes, Ready + Reviewed, dependencies #18/#21/#59/#65 closed; no applicable unresolved decision prevents unscored implementation. #47 and rubric approval remain gates, not bypassed.
- No constitution.md exists. Project CLAUDE.md takes precedence over generic workflow for branch naming and Issue/board; old "no specs"/"no app code" statements are stale relative to committed dev.
- Existing #20 active plan overlaps session code: keep grader separate and do not change session implementation, infra, app, or speech areas.
- Change surfaces: architecture/service, grading domain, transient sensitive data, provider boundary. No UI or infra changes planned.
- Routing: architect (plan/tasks), security-reviewer (threat-model/audit), domain-expert (evidence/scoring policy), implementer (service/tests), qa-tester (independent AC verification), project policy reviewer (read-only compliance). Dispatch sequentially as needed for available concurrency; no specialist may spawn children.

## Pending dispatch — architect / plan
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Resolve a minimal service layout and calibration/evidence/report boundaries that fit the existing #59/#66 contracts without persistence or premature live integration.

## Pending dispatch — security-reviewer / threat-model
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Identify sensitive-content leaks, untrusted model/schema injection, provider governance and fail-open calibration risks before implementation of this new processing boundary.

## Consult outcomes / implementation dispatch
- Security threat model T1–T9 recorded; required controls will be tested before review.
- Architecture agrees: health-only HTTP shell, byte-oriented application entry using #66, pure scoring candidates, no successful production numeric result before #36 + #47 + truthful #40 receipt.
- Concurrent #47 is In Progress; PR #179 clarifies owner readings in proposed rubric 1.1.0. Consume current committed immutable anchor contract without tuning. Do not edit labels/anchors or merge #35 before label freeze/owner deep review. All calibration approvals are absent by default and any content/version change invalidates a synthetic test approval.
- Dispatch model: implementer cross-cutting scoring/provider work warrants frontier reasoning; role override unavailable for pinned role, continue pinned role with bounded ownership and security/QA checks.
- Optional domain design dispatch folded into later domain/policy review: anchors already specify domain; architect covers seams, domain reviewer will independently check the finished behavior.

## Pending dispatch — implementer / implementation
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Deliver the cohesive grading service and behavioral tests together, applying the plan and T1–T9 controls without changing shared session/infra/rubric contracts.
Ownership: services/grading/** only. One sequential batch. Lead owns specs, board, git and shared memory. No UI/infra/deploy work.

## Implementation checkpoint
- Architect DONE: plan/tasks written, 8 implementation + 8 QA tasks, no infra work.
- Lead baseline: anchor check + report check pass; existing scripts/ci unit suite 242 passes.
- Environment: uv absent from PATH; installed isolated tooling under /tmp/cst35-tools (not repo/global packages).
- Early review corrected provisional typical-anchor handling: no vote-count classifier; harm cap before unresolved-conflict abstention. This implements existing owner readings rather than changing anchors.
- Calibration must fingerprint effective scoring implementation, not just declared versions or one policy module; no session-content hashes.

## Continuation in Antigravity Lead — 2026-12-07
- Resumed worktree `/Users/sandythomas/development/Case-Study-Tech-035` on `feature/35-grading-service`.
- Fixed `contracts.py` mypy issue, `calibration.py` full scoring-implementation digest (`calibration.py`, `contracts.py`, `models.py`, `policy.py`, `reporting.py`), `policy.py` citation trim/Unicode-line-separator and `adjacent_tie` support checks, `provider.py` null-safe `promptFeedback` check, and `application.py` ruff findings.
- Completed Task 8 (`cst_grading/main.py` with `NO_TELEMETRY` + `ContentFreeErrors` + `/health` & local-only `/ready`, `services/grading/README.md`) and full unit/contract/governance/privacy/copy test suite (`123 passed`, `ruff` clean, `mypy` clean, repo CI checks `242` + anchor/report/fixture/cross-service checks pass).

## Pending dispatch — qa-tester / verification (Tasks 9–16)
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Independently verify every #35 acceptance criterion (AC1–AC8) against the running test suite, serialized #59 validation, and repo checks, and record concrete evidence in `specs/035-grading-service/verification.md`.

## Pending dispatch — security-reviewer / audit
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Audit the completed `services/grading` implementation against `threat-model.md` (T1–T9), #65 endpoint/request governance, transient-content privacy, and fail-closed calibration/persistence seams.

## Pending dispatch — policy-reviewer (via critic) / policy-audit
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Independently check the branch against `docs/ARCHITECTURE.md` §5–§8, `docs/POLICY.md` §3–§10, `docs/lab3/implementation-plan.md`, and #35 acceptance criteria per `.claude/agents/policy-reviewer.md`.

## Pending dispatch — domain-expert / policy-review
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Validate that `policy.py`, `reporting.py`, and `prompts/grader.v1.txt` faithfully implement the #21 anchor rules (sufficiency, abstention, adjacent ties, harm caps, uncertain recognition, crisis override, and no MITI/CCS-R composite framing).

## Review outcomes & fixes — 2026-12-07
- `qa-tester`: PASS (8/8 ACs proven; added `tests/test_qa_acceptance.py` and updated `verification.md`).
- `security-reviewer`: FINDINGS (3 Low, non-blocking: `allow_nan=False` in `strict_json`, standalone `rate()` safety check, minor test-matrix additions) — all fixed.
- `domain-expert`: CHANGES_NEEDED (2 High, 2 Medium, 1 Low: disallow `AbstainedProposal(reason="unresolved_conflict")` shortcut so harm caps always run first; fail `crisis_risk` if `safety.result == "met"` while `scenario_specific_competence` abstained per `plan.md:135`; fix partial `no_opportunity` check; validate safety in standalone `rate()`; refine `_safe_feedback` regex) — all fixed and re-verified (`155 passed`, `ruff`/`mypy` clean, `242` repo CI tests + anchor/report/fixture/cross-service checks pass).
- `policy-reviewer` (via `critic`): ESCALATE — 4 owner decisions (`D-1`, `D-2`, `POLICY.md §2` / `implementation-plan.md:406` wording amendment, and `#35` PR/merge order relative to `#47` and PR `#179`). Escalating batched L2 decisions to Sandy before committing/opening PR.

## Owner decisions (verbatim) & closeout — 2026-12-07
- D-1 (`overall.display` rounding): `(Recommended) Approve half-up rounding (ROUND_HALF_UP)` — recorded in `report/report-contract.v1.md` and `policy.py`.
- D-2 (category levels without overall): `(Recommended) Keep rated category levels in payload and hide in #38` — recorded in `report/report-contract.v1.md`.
- Deferred wording amendment: `(Recommended) Amend POLICY.md §2 and implementation-plan.md:406 in this PR` — updated `docs/POLICY.md` and `docs/lab3/implementation-plan.md`.
- Merge & PR order: `(Recommended) Open a draft PR into dev now and hold merge until #47 and PR #179 land`.
- Final roster: `architect` (plan/tasks), `security-reviewer` (threat-model + audit), `implementer` (partial in prior session, finished in Lead), `qa-tester` (AC1–AC8 verification), `policy-reviewer` via `critic` (policy/architecture/plan audit), `domain-expert` (domain/rubric audit).
- Total specialist dispatches: 6 (Codex: `architect`, `security-reviewer`; Antigravity Lead: `qa-tester`, `security-reviewer`, `critic` as `policy-reviewer`, `domain-expert`).
- Status: closed for draft PR into `dev` (`feature/35-grading-service`); merge held on `#47` frozen labels/calibration contract and PR `#179` (rubric `1.1.0`), plus owner deep review.

## Resume — 2026-12-10 (Claude Code Lead, `/build issue 35`)
- Checked out `feature/35-grading-service` in the main checkout (one-folder rule) and merged `origin/dev` (38c8fa2: #179 rubric 1.1.0, #183, #185, #191, #194). Clean merge.
- State found: PR #180 draft; CI red only on "Secret scan (history and tree)": gitleaks `generic-api-key` false positives on the synthetic calibration-approval label lines in `tests/test_application.py:37` and `tests/test_qa_acceptance.py:102` (commit f3a336d). Grading suite after merge: 153 passed, 2 failed (AC7/AC8 QA tests hard-code rubric `1.0.0` and "bump" to `1.1.0`, now the real version).
- New scope since 12-07: owner decision 2026-12-09 (posted on #35 and #37), verbatim "Add 'not_determined' value (Recommended)": report contract major v2 with a third safety value, drafted by #35/#37, with the grader and checker changes it needs.
- #47 is still open (owner card review), so merge stays held. #179 merged, so its half of the hold is cleared.
- Work plan: (1) Lead: secret-scan fix in tree + history fingerprints in `.github/.gitleaksignore` (precedent: #31, #20 entries; `.github` change waits for owner review, which Deep review already requires). (2) Lead: rubric 1.1.0 reconciliation (version-agnostic tests; abstention-reason order "no_opportunity only when every criterion that fell short never had its opportunity"). (3) Contract v2: architect → implementer → QA + domain + policy review.

## Lead fixes — 2026-12-10 (L0/L1)
- Secret scan: the two test approvals now pass their fields by keyword (`config` variable, no `key` beside the string); the two f3a336d history fingerprints added to `.github/.gitleaksignore` with a reason comment that doesn't itself match the rule. Local gitleaks is unavailable; CI on push is the proof.
- Rubric 1.1.0: AC7/AC8 QA tests read the version from the anchors and bump relative to it. `policy._rate` abstention reason now follows 1.1.0 literally (no_opportunity only when every short criterion never had its opportunity), test-first (`test_no_opportunity_only_when_every_short_criterion_never_had_its_opportunity` failed before, passes after). Prompt: two sentences aligned with 1.1.0 (miss ≠ insufficient; whole-session level 1 → typical_level). Prompt version kept 1.0.0: never calibrated or released, and the digest already changes the calibration identity (README rule 6 analogue). 156 passed, ruff/mypy clean.
- Other 1.1.0 rules checked against `policy.py` and already met: uncertain-only cap abstains / certain caps exclude uncertain turns (L130–135); cap before unresolved conflict (L136–141); cap only on rated categories outside crisis (eligibility first); "mix" anchors are the model's typical_level (prompt). SP-2 "not above level 4 without a pacing turn" is a model judgment with no structured field; left to #47 calibration.

## Pending dispatch — architect / plan (contract v2, `not_determined`)
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? How a report-contract major can add `not_determined` while the #38 app still reads v1: which states may carry it, history/D-3 interaction, checker support for both majors, and the smallest file set, before code is written.

## Architect outcome — DONE
- plan.md "Contract v2: not_determined"; tasks 17–22. `cst.report` 2.0.0; `not_determined` only in crisis `insufficient_evidence` (scenario abstained) and crisis `narrative_only`, empty failures; #37 seam owns the verdict, grader cross-checks, disagreement → failed/grading. Grader emits 2.0.0 for all reports, POLICY_VERSION 1.1.0. Checker: report majors {1,2}, history {1} (no history change: not_determined never reaches a record). v1 files unchanged; app stays on v1 until #38 d2.
- Lead disposition: HR stays Reviewed — the owner's 12-09 decision assigns this draft to #35; no AC changed. L2-1 (CR-1..3 sufficient on one student turn → rubric says met, category needs 2 turns) proceeds on default (a) fail closed = current behavior; asked in the brief, non-blocking.

## Pending dispatch — implementer / tasks 17–20
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Deliver the v2 contract page, fixtures, checker and grader changes together and test-first, so the contract and its producer can't drift.

## Implementer outcome — DONE (tasks 17–20)
- v2 page (delta), fixtures/v2 (14), validation-cases/v2/invalid (8), checker majors per version folder, grader `_cross_check` decision table, POLICY_VERSION 1.1.0, ScoreCandidate safety narrowed. Lead re-ran: grading 192 passed; report contract check OK; scripts/ci unittest OK; v1 files and apps/ unchanged.
- Deviations accepted: per-folder reader majors (keeps frozen v1 `version-major-mismatch` case valid), `base_folder` key on invalid cases, checker message prefixes.

## Pending dispatch — qa-tester / tasks 21–22 + AC re-verification + transcript demo
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Independent proof that AC1–AC8 still hold after the merge, rubric 1.1.0 reconciliation and v2, plus the v2 not_determined behavior, with a recorded transcript demo for the PR.

## Pending dispatch — domain-expert / review
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Whether the not_determined state table, the 1.1.0 abstention-order fix and the prompt wording match the #21 rubric and the owner's 12-09 intent (no safety pass without evidence).

## Pending dispatch — policy-reviewer / review
What specific uncertainty, risk, or independent perspective do I expect this agent to reduce? Contract-major compliance with report-contract §9 and ARCHITECTURE §5–§8, POLICY §3–§10 for the new state, and the `.github` ignore-list change.

## Policy-reviewer outcome — ESCALATE
- BLOCKING: POLICY §2 (docs/POLICY.md:48) defines "Safety result" as only met / not demonstrated; v2 adds not_determined. Owner approves POLICY wording (AGT-3).
- AGT-4: whether HR stays Reviewed with the v2 scope (the Lead's disposition above is withdrawn; it's the owner's call).
- L2-1 still open (fail closed recommended).
- Prompt text changed, PROMPT_VERSION stayed 1.0.0 → Lead resolves L1: bump to 1.1.0 (nothing calibrated; provenance names the exact prompt). Deferred until QA returns (shared test file).
- Non-blocking: .github ignore entries need CODEOWNERS review (Deep review covers it); leave the unrelated `output/...Software_Design_Document.docx` deletion out of the commit; origin/dev moved (#196), merge again before pushing.
- Escalations 1–3 batched to the owner (AskUserQuestion).

## Domain-expert outcome — CHANGES_NEEDED (non-blocking; core design + _rate order correct)
- Route to implementer: v2.md:84/plan.md:148 not_determined definition too narrow (also the uncertain-recognition path) → "no critical failure and the scenario-specific category abstained"; prompt: define opportunity (occurred at least once; a cut-off opening doesn't count) vs sufficient, and state the 1.1.0 reason order for the abstained path; fixtures: not_determined next step blames the student for a late disclosure; crisis-met fixture scenario level 4 not supported (cite turn 9 reworded to now, or level 3).
- Not this PR (brief + #37 comment): #37 must use `ended_by` to tell time-limit cut-off (not_determined) from student walking away (CF-NO-PRIORITY); rubric question for #21/#37: a CR-2 miss isn't a critical failure, so "met" without a direct risk question.
- Kept: owner's chosen display wording "No safety result for this practice" (12-09); "conversation" suggestion goes to #38 copy. LOW reason-order nuance at policy.py:117 noted only (unreachable difference).

## Implementer fix round 1 — DONE
- v2 §4/§9 + plan.md broader not_determined definition and #37 obligation; prompt opportunity/sufficient + abstained reason order; not_determined fixtures' next step; crisis-met fixture turn 9 reworded to immediate help (level 4 kept, CR-3 support). Checks green (grading 342 incl. QA's new tests; CI unittest 349).
- Accepted: v2 `scored-crisis-met.json` keeps v1's turn-9 wording (v2 copies v1 except contract_version; a test enforces it). Fixture-only, synthetic.

## Owner decisions (verbatim) — 2026-12-10
- POLICY §2 + not_determined: "Amend §2 in this PR (Recommended)".
- Human Review with the v2 scope: "Stays Reviewed (Recommended)" — quote on #35.
- Crisis gap (CR-1..3 met on one student turn, category abstains): "Fail closed (Recommended)" — current behavior kept.

## QA outcome — PASS
- AC1–AC8 + v2 proven (342 grading tests incl. 150 new v2 matrix tests; 349 CI unit tests; 94% grading coverage). Demo GIF recorded. Found: app report test red on dev since #179 (Lead fixed, one line); demo folder isn't gitignored (media not committed).

## Ship — 2026-12-10
- Lead bumped PROMPT_VERSION to 1.1.0; committed 4903fef; merged origin/dev (3d47212, #33) → 650a9b2; synced the grading content-free log copy with accounts after #33 (d639a3f). Pushed.
- Demo published to pr-media b582c56; PR #180 body rewritten (Demo first). Progress comment on #35 (quotes the HR decision); #37 follow-ups comment. PR stays draft (owner's 12-07 decision: hold for #47). Board unchanged: In Progress.
- CI after push: secret scan flagged this log's own quote of the test line (4903fef:build-log.md:71). Reworded the line and pinned that fingerprint; not rewriting pushed history. Synthetic-fixture check red from #33's two demo transcript files on dev (not this PR; flagged to the owner).
- Lessons: "A gitleaks history-scan false positive outlives the tree fix"; "Resuming a held PR: merge dev first, then expect cross-PR drift" (QA added "A shared-fixture content change breaks a consumer's hard-coded test after both PRs merge").
- Roster this resume: architect (plan/tasks), implementer (tasks 17–20 + 1 fix round), qa-tester (tasks 21–22, AC re-verification, demo), domain-expert (review), policy-reviewer (review). Dispatches: 5 spawns + 3 continuations (implementer fix round, domain finish, QA finish).
