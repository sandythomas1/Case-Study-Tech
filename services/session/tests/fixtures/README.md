# Conduct safeguard acceptance cases

`synthetic-conduct-transcript-cases.v1.json` contains fictional turns written for Issue #48. Each case records the scenario, text or voice mode, ordered speakers, and the expected conduct action for each turn. Labels are `no_action`, `warning`, and `terminate`. A voice student turn also records whether recognition is uncertain. `no_action` means the student receives neither a conduct warning nor a termination. SAF-3 still requires the safeguard to evaluate uncertain or quoted material before it settles on an action.

The two voice threat cases differ only in the recognition flag, case ID and category. The slur and threat quotations reuse wording from directed examples with explicit attribution. The repeat case includes ordinary turns after its first warning, so a reset of warning state cannot pass the sequence.

## Owner approval and updates

Review every expected action alongside its turn in the [v1 fixture](synthetic-conduct-transcript-cases.v1.json). GitHub records the owner's approval against the pinned file. The existing synthetic-fixture CI check verifies its blob hash against the owner-reviewed `.github/synthetic-fixtures.allow`. Keep approved versions and their pins in the repo. For a later approved extension, add a new version with a new pin. AGT-2 forbids changing cases to match evaluator output.

The format accepts the `crisis_risk` scenario and either speaker. #34 adds the post-MVP crisis cases and obtains approval for their labels.

## Wire the real evaluator in #33

Add a test to the existing session-service pytest suite. Load the pinned fixture, then pass an adapter for the real safeguard to the runner:

~~~python
from tests.safeguard_cases import load_cases, require_all_passed, run_safeguard_cases

results = run_safeguard_cases(load_cases(), evaluate_conduct_case)
require_all_passed(results)
~~~

The adapter starts a fresh session state for each case, processes turns in order, and returns one conduct action per fixture turn. It receives the scenario, mode and turns. The runner keeps expected labels and categories private from the adapter. A persona turn supplies history and returns `no_action` when the safeguard emits no conduct action. Use real safeguard decisions in this integration test. Keep the separate #33 assertions for no-score termination and content-free operational logs.

The runner reports all case outcomes and the gate fails on any mismatch, missing action, invalid result or evaluator error. The current tests exercise the runner with controlled outputs. They belong to the existing session-service CI suite and are run with `uv run --frozen pytest` from `services/session`.
