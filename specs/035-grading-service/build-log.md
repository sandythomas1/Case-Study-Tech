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
