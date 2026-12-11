# Plan: Labeled conduct safeguard test set

Keep the fixture and runner in session-service test support. Use ordered student and persona turns, a scenario ID from the scenario catalogue, and the existing uncertain-recognition signal for voice turns. Keep annotations separate from evaluator inputs. The evaluator returns one action per turn. The runner compares the full sequence and emits case IDs, outcomes and verdicts without quoting fixture text.

Use the existing synthetic-fixture CI check to pin the git blob of the versioned fixture in the owner-reviewed allowlist. Future additions go into a new owner-approved version and preserve v1. Keep model calls, provider credentials and application wiring outside this issue.

Existing session CI runs the unit tests. #33 will add the real evaluation call to the same CI suite and require every case to pass. #34 can extend the file format with crisis cases through a subsequent fixture version.
