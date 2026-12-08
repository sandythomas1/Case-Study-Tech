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

## Open blocking items
None for opening the draft PR. Merge into `dev` remains held on `#47` (frozen owner-approved labels + calibration contract) and PR `#179` (rubric `1.1.0`), plus owner deep review.
