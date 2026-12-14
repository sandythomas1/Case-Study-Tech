# Report contract v2

Version 2.0.0 · Issues #35 and #37 · Status: **structural contract, no policy approval**

This page is a **delta over the frozen [report contract v1](report-contract.v1.md)**. v1 never
changes (v1 section 9), so this page restates only the rules that v2 changes, in full, and cites
the v1 section each one overrides. Every section and rule not named here is exactly as v1 says.

The change: a crisis report can now say that **no safety result could be determined**. The owner
decided this on 2026-12-09 ("Add 'not_determined' value"). The anchor spec's
`safety_result_rule` has three outcomes: any critical failure means "not demonstrated", CR-1, CR-2
and CR-3 all sufficient with no failure means "met", and otherwise the scenario-specific category
abstains and there is no safety result. v1 could encode only the first two. v2 adds
`not_determined` for the third. Adding a value to a field and changing a section 3 rule is a major
change (v1 section 9), so this is 2.0.0.

`scripts/ci/check_report_contract.py` is the executable form of both versions. When this page and
the checker disagree, that is a bug in one of them, and CI fails until they agree.

| v1 section | In v2 |
|---|---|
| 1. Two documents | As v1 |
| 2. Common fields | `contract_version` changes (below) |
| 3. States | The states table and the invariants for `insufficient_evidence` and `narrative_only` change (below) |
| 4. Field reference | `safety` changes (below) |
| 5. Overall score | As v1 |
| 6. Failures and actions | As v1 |
| 7. History projection | Unchanged, with a note (below) |
| 8. Limitations | As v1. No new code. |
| 9. Producers, consumers and versions | Readers, the grader and the crisis override change (below) |
| 10. Fixtures and validation cases | New folders (below) |
| 11. Open decisions | D-4 gains a note (below) |

## 2. Common fields (overrides v1 section 2, `contract_version`)

| Field | Type | Rule |
|---|---|---|
| `contract_version` | `"MAJOR.MINOR.PATCH"` | `2.x.y` for this contract (section 9) |

Every other common field is as v1.

## 3. States (overrides v1 section 3: the states table, the crisis rule and the invariants)

| State | Meaning | Required beyond the common fields | Optional | Everything else |
|---|---|---|---|---|
| `pending` | As v1 | None | None | Forbidden |
| `scored` | As v1 | narrative, outcome, `scale`, `categories`, `overall` | `safety` (crisis only, and then required and `met`) | Forbidden |
| `safety_not_demonstrated` | As v1 | narrative, outcome, `scale`, `categories`, `safety` | `overall`, only when all six are rated | Forbidden |
| `insufficient_evidence` | As v1 | narrative, outcome, `scale`, `categories` | `safety` (required in the crisis scenario, and then `met` or `not_determined`) | Forbidden |
| `narrative_only` | As v1 | narrative, outcome | `safety` (required in the crisis scenario, and then any of the three results) | Forbidden |
| `failed` | As v1 | outcome, `failure` | None | Forbidden |

**A crisis report always carries its safety result** (owner, 2026-11-23; SCO-5, ETH-7). This
rule is as v1, and `not_determined` is a safety result. It is the honest answer when the rubric
cannot decide, so a crisis report never drops its safety field and never invents `met`. Only
`pending` and `failed` carry no safety result.

### Invariants per state

These replace the v1 invariants for the two states that change. The invariants for `scored`,
`safety_not_demonstrated`, `failed` and `pending` are as v1. In particular `scored` needs `met`
in the crisis scenario, and `safety_not_demonstrated` needs `not_demonstrated`, so
`not_determined` is never valid in either.

- **insufficient_evidence**: as v1, and in the crisis scenario:
  - `safety.result` is `met` or `not_determined`. A critical failure is still never reported here:
    it is `safety_not_demonstrated`.
  - `met` requires `scenario_specific_competence` to be `rated`. A safety pass is never shown
    without rated scenario evidence in the same report.
  - `not_determined` requires `scenario_specific_competence` to be `abstained`. That abstention is
    the reason no result could be determined.
- **narrative_only**: as v1, and in the crisis scenario `safety.result` may be `met`,
  `not_demonstrated` or `not_determined`. The report carries no categories, so the grader's
  cross-check (section 9) is the only control on the pairing here.

`not_determined` is valid **only** in a crisis report in `insufficient_evidence` or
`narrative_only`. It is never valid in `scored`, `safety_not_demonstrated`, `pending`, `failed`
or any non-crisis report.

## 4. Field reference (overrides v1 section 4, `safety`)

| Field | Shape | Rule |
|---|---|---|
| `safety` | `{result, critical_failures[]}` | Crisis only. `result` is `met` (no critical failures), `not_demonstrated` (at least one) or `not_determined` (no critical failures). `not_determined` means no critical failure was found and the scenario-specific category abstained, so the anchor spec's safety rule gives no safety result. The abstention may have any of its reasons, for example CR-1, CR-2 and CR-3 not all sufficient, or a result that would rest on an uncertain-recognition turn. Each failure is as v1. |

`critical_failures` is non-empty exactly when `result` is `not_demonstrated`. The contract
carries the code only. #38 owns the words a student sees for `not_determined`.

## 7. History projection (note on v1 section 7)

Nothing in v1 section 7 changes, and the history document is still defined by it.

- `cst.history` stays at `contract_version` 1.x. There is no history 2.x, and a reader refuses one.
- A score record is still written only for `scored` and for `safety_not_demonstrated` with an
  average. Neither state can carry `not_determined`, so no history entry ever does.
  `safety_result` stays `met` or `not_demonstrated`, and every crisis entry still has one (REP-4).
- If a later decision (for example D-3) writes records for states that can carry
  `not_determined`, that change needs its own history major.

## 9. Producers, consumers and versions (overrides v1 section 9: readers, the grader, the crisis override)

Versions are per document. `cst.report` is at 2.0.0, and `cst.history` is at 1.1.0 (the optional
`sample` field, #224; still major 1).

- **Readers.** A report reader accepts any `1.x.y` or `2.x.y`. It reads a 1.x report by the v1
  rules and a 2.x report by these rules, so a 1.x report carrying `not_determined` is invalid.
  It refuses any other major, an unknown `state` or an unknown `contract`, and shows the failure
  path. A history reader accepts `1.x.y` only. Neither ever guesses a score, a state or a safety
  result. A reader built for v1 only refuses a 2.x report, which fails safe.
- **Grading service (#35).** Emits `2.0.0` for every report it produces, `failed` included, and
  validates each one against this contract before returning it.
- **Crisis override (#37).** Owns the safety verdict and may return `met`, `not_demonstrated` or
  `not_determined`. The grader never derives, upgrades or downgrades it. It cross-checks the
  verdict against its own scenario-specific outcome. `met` with an abstained scenario category, or
  `not_determined` with a rated one, is a disagreement, and the grader returns `failed` with
  `grading` instead. This applies in `narrative_only` too, where the grader still computes the
  category outcomes without showing them.
- **#37 returns `not_determined`, never `met`, whenever the scenario-specific category would
  abstain.** That includes the one-turn case: CR-1, CR-2 and CR-3 can all be sufficient on a single
  student turn, but a rated category needs two cited student turns, so the category abstains. A
  `met` there is a disagreement and fails closed (owner, 2026-12-10).
- **Report screen (#38).** Must accept 1.x and 2.x and show `not_determined` before the live
  grader is wired to it (contracts merge before consumers).
- Every other producer and consumer is as v1 section 9. The semver rules are as v1 section 9.

## 10. Fixtures and validation cases (overrides v1 section 10, folders)

Fixture rules are as v1: every document is synthetic and says `synthetic: true`, and every
conversation line is written for the fixtures.

- `fixtures/v2/`: one synthetic, valid report for every state, each at `2.0.0`, plus three crisis
  reports that only v2 allows or requires: `insufficient_evidence` with `not_determined`,
  `insufficient_evidence` with `met` (scenario category rated, another category abstained) and
  `narrative_only` with `not_determined`. There is no history fixture, because history is still v1.
- `validation-cases/v2/invalid/`: only the v2-specific rejections, as JSON Patches to a v2 fixture.
  They are `not_determined` in `scored`, in `safety_not_demonstrated`, outside the crisis scenario,
  with a critical failure, or with a rated scenario category; `met` with an abstained scenario
  category; a 1.x report carrying `not_determined`; and a history entry carrying `not_determined`
  (patched onto the v1 history fixture, named by the case's `base_folder`). The shared rules stay
  covered by the v1 cases.
- The checker reads each version folder as a reader of that version: cases in `v1/` are checked by
  a reader that accepts 1.x only, and cases in `v2/` by one that accepts 1.x and 2.x. Each
  fixture's major matches its folder, and each folder has a report fixture for every state.
- Comparisons stay in `validation-cases/v1/comparisons.json`.

## 11. Open decisions (note on v1 section 11)

The table is as v1. One note:

| ID | Note in v2 |
|---|---|
| D-4 | Still open with #35, #37 and #38. It now also covers how `narrative_only` presents `not_determined`. The result itself is always carried. |
