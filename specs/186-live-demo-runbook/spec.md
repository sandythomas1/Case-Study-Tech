# Spec: Live-demo runbook with an owner-approved synthetic student (#186)

> **Phase:** Specify · **Status:** clarified · **Owner:** sandythomas1 · **Date:** 2026-12-09

## Problem

Each update video must open with a live, seamless demo of every new feature, in roadmap order, in one
working project. Update #2 played backup GIFs instead, because there was no repeatable way to bring the
dev web app to a state with a signed-in, approved student and live persona replies. The owner needs a
procedure that produces that state the same way every time, using synthetic data only.

## Goals

- The owner reaches a demo-ready dev web app by following one document, without improvising.
- Before recording, one command reports clearly whether the services and Gemini are reachable.

## Non-Goals

- A local emulator stack for the whole app.
- Production or real-student use (#77, #70).
- Any approval bypass, or a seed that writes `access/*` in a real project.
- A new service endpoint (owner decision 2026-12-09: a read-only model lookup instead).

## Functional requirements

1. FR-1: `docs/runbooks/live-demo.md` names the environment (the dev web app and the dev session
   service, through the gateway) and how to open it.
2. FR-2: The runbook names the demo student: a new throwaway Google account with a made-up name, which
   the owner approves once through the normal approval gate. The runbook marks this as the owner-only
   step and doesn't automate it (POLICY AGT-6, AD-5).
3. FR-3: The runbook has one untimed warm-up text turn before recording, so a scale-to-zero cold start
   doesn't land on camera.
4. FR-4: The runbook has a reset between takes, so each take starts from the library with no session in
   progress.
5. FR-5: The runbook has pre-flight checks: scenarios served (two after CD-6, checked by eye after sign-in),
   Gemini reachable, and the session service healthy.
6. FR-6: The runbook maps each Update #3 demo step to its Issue and to the hidden backup slide to use
   if that step fails live.
7. FR-7: A pre-flight script reads only health and catalogue endpoints (service health, the
   protected library route, the Gemini model's catalogue entry). It never prints a token, a response body
   or session content. It exits non-zero and says which check failed and what to do.

## Non-functional requirements

- **Security:** the operator's gcloud access token lives only in memory and is sent only to the
  Agent Platform `us` host. Only fixed hosts are called. No student data is read.
- **Cost:** no `generateContent` call; the model lookup is free.
- **Dependencies:** Python standard library only, like `scripts/ci/deploy/check_health.py`.

## Acceptance criteria (the Issue's)

- [ ] AC1: A dry run that follows only the runbook reaches every Update #3 roadmap step on the dev web
  app, recorded as a GIF or screenshots. **Owner decision 2026-12-09:** two passes. This PR proves the
  steps that are live after the next promotion. The Issue stays open, and the dry run is repeated after
  grading (#35, #36, #68) and conduct safeguards (#33) merge.
- [ ] AC2: The runbook names the owner-only step (approving the demo account) and doesn't automate it.
- [ ] AC3: The pre-flight check fails clearly when the session service or Gemini is unreachable.

## Owner decisions (2026-12-09, verbatim)

- Dry run: "Runbook now, partial dry run (Recommended)"
- Pre-flight: "Read-only model lookup (Recommended)"
- Account: "New throwaway synthetic account (Recommended)"

## References

- Issue #186; POLICY AGT-6; AD-5; CD-6 (`docs/lab3/implementation-plan.md` §6.2)
- `docs/runbooks/session-grading-deploy.md` §5, `scripts/ci/deploy/check_health.py`
- `output/CSCI_5520_CaseStudy_Tech_Update_3_Plan.md` §3 (run of show, untracked)
