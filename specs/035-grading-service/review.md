# Review Summary: completed-transcript grading (#35)

Date: 2026-12-07 · Branch: `feature/35-grading-service` · Base: `origin/dev` (`e027b7d`)

## Reviewers consulted
- `qa-tester` (Tasks 9–16 / AC1–AC8): **PASS** (`155` grading tests + `242` repo CI unit tests + anchor/report/fixture/cross-service checks passing after final edits).
- `security-reviewer` (audit vs `threat-model.md` T1–T9 & `#65` governance): **FINDINGS** (3 Low, non-blocking — all resolved).
- `domain-expert` (domain policy vs `#21` anchors & `#59` report contract): **CHANGES_NEEDED** (2 High, 2 Medium, 1 Low — all technical items resolved; 1 domain/contract tension resolved per `plan.md:135`).
- `policy-reviewer` (via `critic`, `.claude/agents/policy-reviewer.md` vs `POLICY.md`, `ARCHITECTURE.md`, `implementation-plan.md`): **ESCALATE** (3 blocking owner-decision / merge-order items for Sandy; all other checked policy, boundary, safety, and `#65` governance rules met).

## Dispositions

| Source | Severity | Finding | Disposition |
|---|---|---|---|
| `domain-expert` | HIGH | `AbstainedProposal` allowed `reason="unresolved_conflict"` without `criteria`/`harm_evidence`, bypassing the `#21` harm-cap-before-unresolved-conflict rule (`models.py`, `policy.py`, `grader.v1.txt`). | **Fixed.** Removed `unresolved_conflict` from `AbstainedReason` so distant conflicts require `RatedProposal(conflict="unresolved")` with `criteria`, `support`, and `harm_evidence`; updated `grader.v1.txt` and tests. |
| `domain-expert` | HIGH | `reporting.py` could emit `safety.result == "met"` on `crisis_risk` even when `scenario_specific_competence` abstained (`anchor-spec.v1.json:730` requires CR-1/CR-2/CR-3 all sufficient). | **Fixed per `plan.md:135`.** `assemble()` raises `GradingFailure` (safe `failed/grading`) if `crisis_risk` has `safety.result == "met"` while `scenario_specific_competence` abstained. |
| `domain-expert` | MEDIUM | `_rate()` checked `not any(c.opportunity)` for `no_opportunity`, emitting `too_few_cited_turns` when a required criterion or ≥2 general criteria lacked opportunity. | **Fixed.** `_rate()` now checks required criteria (for scenario-specific) and `< 2` criteria with `opportunity=True` (for general categories). |
| `domain-expert` & `security-reviewer` | MEDIUM / LOW | `policy.rate()` validated `proposal` internally but did not call `validate_safety(safety, session)` for standalone callers. | **Fixed.** `rate()` now enforces `validate_safety(safety, session)` whenever `safety is not None`. |
| `domain-expert` | LOW | `_safe_feedback()` blocked bare words `"overall"`/`"level"` and missed `"percentage"`/`"percentages"`. | **Fixed.** Tightened regex to block `score/scores/rating/ratings/composite`, `category level(s)`, `overall score(s)`, `level [1-5]`, and `percent(age/ages)`. |
| `security-reviewer` | LOW | `strict_json()` did not pass `allow_nan=False` to `json.dumps()`, allowing `1e500` (`inf`) past `strict_json()` alone before schema rejection. | **Fixed.** Added `allow_nan=False` in `models.py:strict_json()`. |
| `security-reviewer` | LOW | Minor threat-model test-matrix gaps (`1e500`, deep nesting, `TokenSource` failure, standalone `rate()` safety check). | **Fixed.** Added targeted tests in `test_models.py`, `test_policy.py`, `test_provider.py`, and `test_reporting.py`. |
| `policy-reviewer` | BLOCKING (L2) | Open decision **D-1** (`overall.display` rounding `ROUND_HALF_UP` vs `ROUND_HALF_EVEN`, `policy.py:46-47`). | **Approved by owner (2026-12-07).** `ROUND_HALF_UP` confirmed; recorded in `report/report-contract.v1.md` and `policy.py`. |
| `policy-reviewer` | BLOCKING (L2) | Open decision **D-2** (carrying rated category levels when `overall` is absent in `insufficient_evidence` / `safety_not_demonstrated`, `reporting.py:80-96`) & deferred wording amendment to `POLICY.md §2` and `implementation-plan.md:406`. | **Approved by owner (2026-12-07).** Rated category levels stay in report payload and stay hidden in `#38`; `docs/POLICY.md`, `docs/lab3/implementation-plan.md`, and `report/report-contract.v1.md` amended in this PR. |
| `policy-reviewer` | BLOCKING (L2) | Merge order: `#47` frozen labels + calibration contract and PR `#179` (rubric `1.1.0`) ahead of `#35` merge (`#47` AC1, owner 2026-12-07 directive). | **Resolved by owner (2026-12-07).** Open a **draft PR** into `dev` now and hold merge until `#47` and PR `#179` merge, then reconcile `calibration.py` / `policy.py`. |

## Open blocking items (2026-12-07)
None for opening the draft PR. Merge into `dev` remains held on `#47` (frozen owner-approved labels + calibration contract) and PR `#179` (rubric `1.1.0`), plus owner deep review.

## Round 2 — 2026-12-10 (dev merge, rubric 1.1.0, contract v2 `not_determined`)

Reviewers: `qa-tester` **PASS** (AC1–AC8 + v2; 342 grading tests, 349 CI unit tests, 94% grading coverage); `domain-expert` **CHANGES_NEEDED** (3 Medium, 1 Low; core design and reason order correct); `policy-reviewer` **ESCALATE** (1 blocking owner wording item + 2 owner calls). Security re-review not routed: no auth, access-rule, secret, logging or data-flow change; the `.github` ignore entries are fingerprint-pinned synthetic strings, reviewed by policy and the owner's CODEOWNERS review.

| Source | Severity | Finding | Disposition |
|---|---|---|---|
| CI | — | Secret scan red on PR #180: gitleaks `generic-api-key` false positives on synthetic approval labels in two tests | **Fixed.** Tree passes the fields by keyword; two history fingerprints in `.github/.gitleaksignore` (#31/#20 precedent). Owner reviews via CODEOWNERS. |
| QA (Lead) | — | AC7/AC8 tests hard-coded rubric 1.0.0 and bumped to 1.1.0 (now real) | **Fixed.** Version-agnostic. |
| Lead | MEDIUM | `_rate` abstention reason differed from rubric 1.1.0 order | **Fixed** test-first. |
| policy | BLOCKING | POLICY §2 defined only two safety results | **Fixed per owner** ("Amend §2 in this PR (Recommended)", 2026-12-10). |
| policy | L2 | Human Review with the v2 scope (AGT-4) | **Owner:** "Stays Reviewed (Recommended)", quoted on #35. |
| policy / architect | L2 | One-turn CR-1..3 gap: rubric says met, category abstains | **Owner:** "Fail closed (Recommended)"; v2 §9 says #37 returns `not_determined` there. |
| policy | LOW | Prompt text changed, `PROMPT_VERSION` stayed 1.0.0 | **Fixed.** 1.1.0. |
| domain | MEDIUM | `not_determined` defined too narrowly (missed the uncertain-recognition path) | **Fixed** in v2 §4/§9 and plan. |
| domain | MEDIUM | Prompt didn't define `opportunity` vs `sufficient`, nor the reason order for model-chosen abstentions | **Fixed** in the prompt. |
| domain | MEDIUM | `not_determined` fixtures' next step blamed the student for a late disclosure; crisis-met fixture level 4 lacked an immediate-help turn | **Fixed** (fixture text; turn 9 now immediate help). |
| domain | LOW | `<2` support returns too_few before uncertain_recognition | **Accepted:** the category can't be rated either way. |
| domain | Risk | #37 must use `ended_by` to tell a time-limit cut-off (`not_determined`) from a student who walked away (CF-NO-PRIORITY); a CR-2 miss isn't a critical failure, so "met" is possible without a direct risk question | **Deferred** to #37 / #21 (comment on #37). |
| QA | — | `apps/student` report test hard-coded rubric 1.0.0; red on `dev` since #179 moved the fixture | **Fixed** (one-line test repair, needed for this PR's CI). |
| QA | LOW | v1 page §11 D-1/D-2 rows differ from `dev` | **Accepted:** decision-log rows recording the 2026-12-07 owner approvals, not a contract change. |
| QA | Note | v2 `scored-crisis-met` keeps v1's "any time" crisis-line wording | **Accepted:** v2 copies v1 fixtures verbatim except the version; synthetic only. |

## Open blocking items (2026-12-10)
None. Merge stays held on #47 (owner card review → frozen labels) and the owner's Deep review. #38 d2 must accept report 2.x before live wiring (#68).
