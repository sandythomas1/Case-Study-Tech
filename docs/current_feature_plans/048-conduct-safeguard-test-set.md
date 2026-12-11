# Labeled conduct safeguard test set (#48)
Branch: feature/48-conduct-safeguard-test-set · Lead run: 2026-12-07 · Status: ready
Intent: Owner-reviewed synthetic conduct cases, per-case reporting, a CI-enforced freeze, and a fixture format #34 can extend.
Change surfaces: Session-service test support and the synthetic-fixture allowlist.
Likely touch points: services/session/tests/ and .github/synthetic-fixtures.allow.
Coordination: #47 is in a separate checkout and owns grading calibration; #33 consumes this set, and #34 adds its deferred crisis cases.
