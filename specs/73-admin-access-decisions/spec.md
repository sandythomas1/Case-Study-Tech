# Spec: Admin access decisions (#73)

> **Phase:** Specify · **Status:** clarified · **Owner:** Sandy · **Date:** 2026-12-18
> Source of truth for scope: GitHub Issue #73. This file restates it for the build team.

## Problem
People who sign in wait in a pending state (#72), and today nobody can approve them except by editing Firestore by hand. The admin (the project owner) needs a server API to see access requests and decide them, with a record of each decision.

## Goals
- The admin can list access requests and approve, deny, revoke or re-approve them through the accounts service.
- Every decision leaves a bounded audit entry, and nothing a client sends can grant admin.

## Non-Goals
- The queue screen (#76). Email (#74).
- Any instructor, cohort or score-viewing ability. The admin sees access requests only (POLICY §1).
- Deploying, applying Terraform, or setting the real admin UID (owner steps, AGT-6).

## Functional Requirements
1. R1. The admin identity MUST be server configuration. No client field, client-set custom claim or client-writable Firestore document grants admin (ACC-6).
2. R2. `GET` access requests MUST be admin only, filter by pending (default), approved, denied or all, order newest request first within a state, and return bounded pages.
3. R3. Decisions: approve a pending or denied request; deny a pending request; revoke an approved request. Every other transition MUST be rejected. A revoked account is stored as `denied` (domain.py AccessState).
4. R4. Each decision MUST carry the record version; a stale version MUST return a conflict and change nothing.
5. R5. Each decision MUST write the new state, the decision time, a new version, and a bounded audit entry (action, time, admin UID). Audit entries MUST be deleted with the account (DAT-3).
6. R6. A non-admin caller MUST get the same stable "not authorized" error for list and decide, with no hint whether a request exists.
7. R7. Revoking MUST NOT delete scores (ACC-8). The next protected request from a revoked student MUST be rejected (ACC-7, with #72's guard).
8. R8. Names and emails MUST never be logged (DAT-7).

## Non-Functional Requirements
- **Security:** fail closed on store errors; the admin check happens before any lookup; input validated at the boundary; no existence oracle.
- **Scale:** tens to low hundreds of requests. Pages are bounded anyway.

## Acceptance Criteria (from the Issue, verbatim order)
- [ ] AC1. Unit tests: a non-admin, including a student with a forged admin field, cannot list or decide; the admin can.
- [ ] AC2. Unit tests: each valid transition succeeds and each invalid one (for example revoking a pending request) is rejected.
- [ ] AC3. Unit test: a decision with a stale version returns a conflict and changes nothing.
- [ ] AC4. Unit test: after a revoke, the student's next protected request is rejected (with #72), and their scores still exist.
- [ ] AC5. Unit test: list paging is bounded and ordered newest first within each state.
- [ ] AC6. A log-capture test shows no name or email in logs.

## Carry-over from #72 (Issue comment, 2026-11-24)
- `access/{uid}` holds `display_name`, `email`, `state`, `requested_at`, `decided_at`, `version`.
- Decisions update `version` with optimistic concurrency.
- The list returns name and email as data; #76 must HTML-escape them and show the verified email as the primary identifier.

## References
- `docs/POLICY.md` ACC-6, ACC-7, ACC-8, DAT-2, DAT-3, DAT-7 · plan PA-12 · AG-1, AG-6, AG-7, AG-9
- `docs/ARCHITECTURE.md` §5–§8 · `services/accounts/cst_accounts/{api,domain,store}.py` · `infra/firestore.rules` · `infra/gateway.yaml.template` · `infra/accounts/main.tf`