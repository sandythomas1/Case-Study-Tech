# Spec: Session-data minimization audit, text mode (#39)

> **Phase:** Specify · **Status:** clarified · **Owner:** Sandy (owner), Lead agent · **Date:** 2026-12-03
> Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/39 · Review Depth: Deep review

## Problem
RC-03 / DD-03 say session content (audio, transcripts, excerpts, narrative feedback) may exist only in
transient processing or app memory. Each component has its own guards today (#31's canary test, #63
content-free logging, #32's source scans), but no single automated audit proves it across the
system, and nothing guards against a future change adding a sink, such as a telemetry SDK or a storage
call.

## Owner decision (2026-12-03, verbatim)
> "#43 UI slice + #39 text audit (Recommended)"

The chosen option: "#39 does the no-persistence audit for text mode now, and voice is added later.
Both Issues stay open for live speech and grading (#35)."

## Goals
- One automated audit runs scripted text sessions with marker content and proves no marker reaches
  any persistent store that exists today.
- Transient state is proven cleared after an ended attempt and after abandoned attempts (time-out,
  leaving, app close/page hide, sign-out).
- Crash reporting and analytics are proven absent, and logging is proven allow-listed, with a guard
  that fails if a new SDK or sink is added.

## Non-Goals
- Voice audio (no live speech yet: #43 / the #20 ADR). Deletion after report generation (no grader
  yet: #35). The Issue stays open for both.
- No crash-reporting or telemetry SDK (AG-3). No change to the owner's transcript-storage decision.
  SDD v1.0 holds, and the audit keeps an explicit allowed-store list that is empty today.
- No product behavior change unless the audit finds a leak (a leak is a finding, escalated by severity).

## Functional Requirements
1. R1: a scripted text session (start, turns, end, plus the failure paths) carries unique marker strings
   in every place the student or persona can put text.
2. R2: after the run, the audit scans every persistent store reachable in test: Firestore (emulator, all
   collections), service logs (session, accounts), HTTP error bodies, client storage (web storage,
   IndexedDB, SecureStore, the URL and history) and finds no marker.
3. R3: transient state (client conversation state, the signed state token, the start request) is gone
   after end, time-out, leaving, page hide/app close and sign-out.
4. R4: guards fail the build if a crash-reporting, analytics or telemetry dependency, or a new log field
   outside the allow-list, is added without an entry in the allowed list.
5. R5: the allowed-store list is explicit, documented and empty, and a future retention change must
   name its store there.

## Acceptance Criteria (this slice)
- [ ] A1 (Issue AC1, text mode): the automated audit finds no session content in any persistent store.
- [ ] A2 (Issue AC2, partial): transient state is deleted after abandoned attempts and after an ended
      attempt (test). "After report generation" waits for #35.
- [ ] A3 (Issue AC3): crash reports and analytics contain no session content, proven by their absence
      plus a guard (test).

## References
- `docs/POLICY.md` DAT-*, RC-03 · `docs/ARCHITECTURE.md` §7–§8 · `docs/lab3/implementation-plan.md` AG-3
- `services/session/tests/test_session_no_content.py` (#31), `content_free_log.py` (#63), #32 source scans
- `docs/decisions/transcript-storage.md` (not yet in effect)
