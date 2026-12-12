# Review: #68 send completed live sessions to the grader

Review depth: **Deep**. The owner reviews before merge. Reviewers: policy-reviewer, security-reviewer (threat model and audit), critic (review). All are read-only. qa-tester verified.

## Blocking findings

| # | Source | Finding | Disposition |
|---|---|---|---|
| B1 | policy | ARCHITECTURE §6 Data row did not list the grading record that owner decision D1 requires | **Fixed.** Lead docs |
| C1 | security MEDIUM, critic | Cloud Run may remove the signature of the `Authorization` header it authenticates, so AG-7's in-service check would refuse every live call | **Fixed.** The session sends the ID token in both `X-Serverless-Authorization` (Cloud Run checks this one) and `Authorization`. Grading fully verifies `Authorization` only, never reads the serverless header and refuses a signature-removed token (`caller.py` `_bearer`). Proved by a Cloud Run stand-in in `test_live_integration.py`. **Live proof is runbook G8 after apply.** |
| C3 | critic | Wrong contract relayed by the Lead: failed reports **do** carry the scenario, so the session's loosened check was wrong | **Fixed.** Every report, `failed` included, must name the session's scenario and version |

## Other findings

| # | Source | Finding | Disposition |
|---|---|---|---|
| C2 | critic | No positive live probe | **Fixed.** Runbook G8 (expect 422 for an empty body with a valid token) and G7 |
| C4 | critic | A Terraform comment contradicted the startup switch | **Fixed** (devops) |
| C5 | critic | A docstring overstated IAM | **Fixed.** `grading_record.py` docstring; ARCHITECTURE §3 wording (N3) |
| C6 | critic | Add `custom_audiences` | **Fixed** (devops) |
| C7 | security LOW, critic | A timed-out record write could land late | **Fixed.** RPC deadline 3.5 s, below the lifecycle's bound |
| — | security LOW | Claim burned before the capacity check | **Fixed.** `has_capacity()` is checked before the claim |
| — | security LOW | The URL pin allowed any Cloud Run service | **Fixed.** Must be `https://grading-<project number>.<region>.run.app` |
| — | security LOW | No negative cert caching | **Fixed.** 60 s wait after a failed fetch; the last good set is served for up to 6 h |
| N1–N5 | policy | DAT-2 TTL wording; rollout window; IAM wording; §10 rule cite; stale §3 row and flow 4 | **Fixed.** N2 became the runbook's 12-minute rule |
| — | security LOW | The URL pin does not check the project number | **Accepted.** The URL comes from Terraform in the same project; startup already requires URL equals audience |
| — | security LOW | Body buffered before the caller check | **Accepted.** 5 MiB cap; Cloud Run IAM rejects unauthenticated callers before the service |
| — | security | `cst-grading`'s project-wide create also reaches `grading-records` | **Accepted.** The only possible harm is denial (`already_ended`); documented in the grading README |
| — | critic | Turns replayed after a conduct ending | **Accepted.** The conduct record makes `/end` answer `already_ended`; nothing is graded |
| — | security | Image digest pinning | **Deferred** to #204 (CI build and roll) |
| C8 | critic | Approval-epoch drop | **Accepted.** Out of scope for #68 |
| — | policy | `already_ended` reuses the not-gradable copy | **Accepted.** Owner decision: "Keep today's message" |
| — | policy | POLICY §10 revisit triggers | Noted for the owner in the PR |

crisis_risk stays switched off (CD-6, #183).

## Fix rounds

One round (cap 2). Session (implementer A): C1 headers, C3, capacity before claim, C7, URL pin, C5. Grading (implementer B): C1 verification, negative caching, README. Devops: C4, C6, G7/G8, N2. Lead: B1, N1, N3–N5.

## Residual go-live conditions

Live grading stays off until the owner applies Terraform with `live_grading_enabled = true` and runs runbook checks G1–G8. G8 proves C1 on real Cloud Run.