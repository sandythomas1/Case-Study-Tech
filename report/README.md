# Report contract

The versioned shape of the feedback report and the score history (Issue #59). The grader (#35)
produces it, and the report screen (#38), history (#41), export (#42) and verification (#60) build
against it with synthetic fixtures, without a live grader.

| Path | What it is |
|---|---|
| `report-contract.v1.md` | The contract: states, fields, invariants, the history projection, versioning and open decisions. Frozen. |
| `report-contract.v2.md` | Report v2 (2.0.0), a delta over v1: adds the crisis safety result `not_determined`. History stays v1. |
| `fixtures/v1/` | One synthetic, valid report per state, and a synthetic history |
| `fixtures/v2/` | One synthetic, valid 2.0.0 report per state, plus the three crisis reports v2 adds. No history. |
| `validation-cases/v1/invalid/` | Changes to a valid fixture that the checker must reject, each with its reason |
| `validation-cases/v2/invalid/` | The v2-specific rejections only. A case may name `base_folder` to patch a fixture from another version folder. |
| `validation-cases/v1/comparisons.json` | History pairs with their expected comparison |

Versions are per document: `cst.report` is at 2.x and `cst.history` stays at 1.x. A report reader
accepts 1.x and 2.x. The producing grader emits 2.0.0.

The contract is structural. It approves no rubric, weight, rounding, calibration or clinical
meaning. Every fixture is marked synthetic and is never shown as a real student's assessment.

## Checking it

```
python scripts/ci/check_report_contract.py
python -m unittest discover -s scripts/ci/tests -v
```

CI's fixtures job runs the tests, and they run the checker over this folder. The checker reads each
version folder as a reader of that version: `v1/` with a reader that accepts 1.x only, and `v2/`
with one that accepts 1.x and 2.x. Each fixture's major must match its folder. The checker reads
labels, weights, abstention reasons, critical failures and the disclaimer from
`rubric/anchor-spec.v1.json`, so a fixture can't drift from the rubric.

## Changing it

1. Change the contract page and the checker together.
2. Update or add fixtures and invalid cases, then run both commands above.
3. Bump the version as section 9 of the contract says. A new major version gets new files
   (`report-contract.vN.md`, `fixtures/vN/`, `validation-cases/vN/invalid/`), and the earlier
   version's files never change. A new major page may be a delta that cites every earlier section
   it overrides, as v2 does.
4. If `scripts/ci/check_synthetic_fixtures.py` flags a new synthetic file, list it in
   `.github/synthetic-fixtures.allow` with its justification. That list is owner-reviewed. Never
   rename a file only to get past the check.
