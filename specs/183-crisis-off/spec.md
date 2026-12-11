# Spec: Switch the crisis-risk scenario off for the MVP (#183)

Status: building · Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/183 · Review depth: Standard
Satisfies: CD-6, SES-4 · Guardrail: AG-2

## Outcome

The running app matches owner decision CD-6: students see and can start only `routine_intake` and
`resistant_client`. The crisis-risk scenario stays built, vetted and tested, and comes back by
flipping one flag.

## Requirements

- FR-1 `crisis_risk.toml` has `released = false`; no other field changes (a comment cites CD-6).
- FR-2 `Catalogue.library()` returns the two released scenarios; starting `crisis_risk` returns the
  same `ScenarioUnavailable` 404 as an unknown id. No new error.
- FR-3 Crisis code paths (preparation opt-in, persona, safeguards, speech-bench refusal) and their tests
  stay. Tests that exercise them run against a test catalogue with `crisis_risk` released
  (`tests/lifecycle_fakes.with_release`), not the shipped config. Tests that assert the shipped
  release set read two scenarios.
- FR-4 The persona harness (`python -m harness`, on demand) runs by default only the scripts whose
  scenario is released, and says which scripts it left out and why. An explicit `--scenario` for an
  unreleased scenario fails as `start_refused(scenario_unavailable)`, as today.
- FR-5 The student app needs no code change (it renders the served list).
- FR-6 `services/session/README.md` and the scenario configs README note the switch, citing CD-6.

## Acceptance criteria

- AC1 A session-service test shows the library lists exactly `routine_intake` and `resistant_client`.
- AC2 A test shows a start request for `crisis_risk` gets the unreleased-scenario 404.
- AC3 Existing crisis persona and safeguard tests still pass (built, not deleted).
- AC4 A screenshot of the library on the dev web app shows two scenario cards.

## Non-goals

Deleting the crisis scenario or persona; any Post-MVP crisis work (#34, #37, #140, #159, #160).
