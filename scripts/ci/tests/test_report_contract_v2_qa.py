"""Independent QA for report contract v2 (#35 task 21): where `not_determined` may appear.

The expected acceptance tables below are restated from report/report-contract.v2.md sections 3,
4, 7 and 9 (and v1 for coexistence), not derived from the checker. Each case changes only the
`safety` field (or the version) of a fixture whose unchanged form is valid, so a rejection is
attributable to that change. Standard library only.
Run from the repository root: python -m unittest discover -s scripts/ci/tests -v
"""

from __future__ import annotations

import copy
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from typing import Any

_SCRIPT = Path(__file__).resolve().parents[1] / "check_report_contract.py"
if "check_report_contract" in sys.modules:
    checker = sys.modules["check_report_contract"]
else:
    _SPEC = importlib.util.spec_from_file_location("check_report_contract", _SCRIPT)
    assert _SPEC is not None and _SPEC.loader is not None
    checker = importlib.util.module_from_spec(_SPEC)
    sys.modules[_SPEC.name] = checker
    _SPEC.loader.exec_module(checker)

RUBRIC = checker.load_rubric()
REPORT_DIR = checker.DEFAULT_REPORT_DIR
V1_ONLY = frozenset({1})
V1_AND_V2 = frozenset({1, 2})


def _load(folder: str, name: str) -> dict[str, Any]:
    return json.loads((REPORT_DIR / "fixtures" / folder / f"{name}.json").read_text(encoding="utf-8"))


_FAILURES = _load("v2", "safety-not-demonstrated")["safety"]["critical_failures"]
SAFETY_VALUES: dict[str, dict[str, Any] | None] = {
    "absent": None,
    "met": {"result": "met", "critical_failures": []},
    "not_demonstrated": {"result": "not_demonstrated", "critical_failures": _FAILURES},
    "not_determined": {"result": "not_determined", "critical_failures": []},
    "not_determined_with_failure": {"result": "not_determined", "critical_failures": _FAILURES},
}

# (label, v2 fixture, scenario forced to): one base document per state / scenario-category shape.
CRISIS_BASES = (
    ("scored", "scored-crisis-met"),
    ("safety_not_demonstrated", "safety-not-demonstrated"),
    ("safety_not_demonstrated_no_average", "safety-not-demonstrated-no-average"),
    ("insufficient_evidence_scenario_rated", "insufficient-evidence-crisis-met"),
    ("insufficient_evidence_scenario_abstained", "insufficient-evidence-crisis-not-determined"),
    ("narrative_only", "narrative-only-crisis-not-determined"),
    ("pending", "pending"),
    ("failed", "failed-lost-content"),
)
NON_CRISIS_BASES = (
    ("scored", "scored-standard"),
    ("insufficient_evidence", "insufficient-evidence"),
    ("narrative_only", "narrative-only"),
    ("pending", "pending"),
    ("failed_conduct", "failed-conduct"),
    ("failed_grading", "failed-grading"),
    ("failed_evidence_check", "failed-evidence-check"),
)

# Contract v2 section 3 (states table and invariants) and section 4 (safety field).
V2_CRISIS_ACCEPTS = {
    "scored": {"met"},
    "safety_not_demonstrated": {"not_demonstrated"},
    "safety_not_demonstrated_no_average": {"not_demonstrated"},
    "insufficient_evidence_scenario_rated": {"met"},
    "insufficient_evidence_scenario_abstained": {"not_determined"},
    "narrative_only": {"met", "not_demonstrated", "not_determined"},
    "pending": {"absent"},
    "failed": {"absent"},
}
# Contract v1 section 3, kept exactly by a v1 document (v2 section 9).
V1_CRISIS_ACCEPTS = {
    "scored": {"met"},
    "safety_not_demonstrated": {"not_demonstrated"},
    "safety_not_demonstrated_no_average": {"not_demonstrated"},
    "insufficient_evidence_scenario_rated": {"met"},
    "insufficient_evidence_scenario_abstained": {"met"},
    "narrative_only": {"met", "not_demonstrated"},
    "pending": {"absent"},
    "failed": {"absent"},
}


def _with_safety(doc: dict[str, Any], value: str, *, scenario: str | None = None,
                 version: str | None = None) -> dict[str, Any]:
    doc = copy.deepcopy(doc)
    doc.pop("safety", None)
    if SAFETY_VALUES[value] is not None:
        doc["safety"] = copy.deepcopy(SAFETY_VALUES[value])
    if scenario is not None:
        doc["scenario"]["id"] = scenario
    if version is not None:
        doc["contract_version"] = version
    return doc


def _baseline(doc: dict[str, Any], *, version: str | None = None, scenario: str | None = None) -> dict[str, Any]:
    doc = copy.deepcopy(doc)
    if version is not None:
        doc["contract_version"] = version
    if scenario is not None:
        doc["scenario"]["id"] = scenario
    return doc


class NotDeterminedPlacementTest(unittest.TestCase):
    """not_determined is valid only in crisis insufficient_evidence (scenario abstained) and narrative_only."""

    def test_v2_crisis_safety_domain_by_state_matches_the_contract(self) -> None:
        for label, name in CRISIS_BASES:
            base = _load("v2", name)
            self.assertEqual(checker.check_document(base, RUBRIC), [], f"{name} baseline must be valid")
            for value in SAFETY_VALUES:
                doc = _with_safety(base, value)
                found = checker.check_document(doc, RUBRIC)
                with self.subTest(state=label, safety=value):
                    if value in V2_CRISIS_ACCEPTS[label]:
                        self.assertEqual(found, [])
                    else:
                        self.assertNotEqual(found, [])

    def test_not_determined_is_accepted_in_exactly_two_places(self) -> None:
        accepted = set()
        for label, name in CRISIS_BASES:
            if not checker.check_document(_with_safety(_load("v2", name), "not_determined"), RUBRIC):
                accepted.add(label)
        self.assertEqual(accepted, {"insufficient_evidence_scenario_abstained", "narrative_only"})

    def test_not_determined_never_accepted_outside_the_crisis_scenario(self) -> None:
        for label, name in NON_CRISIS_BASES:
            base = _load("v2", name)
            scenario = "routine_intake" if base["scenario"]["id"] == "crisis_risk" else None
            self.assertEqual(checker.check_document(_baseline(base, scenario=scenario), RUBRIC), [])
            for value in ("not_determined", "not_determined_with_failure", "met"):
                with self.subTest(state=label, safety=value):
                    doc = _with_safety(base, value, scenario=scenario)
                    self.assertNotEqual(checker.check_document(doc, RUBRIC), [])

    def test_a_crisis_report_never_drops_its_safety_result(self) -> None:
        for label in ("scored", "safety_not_demonstrated", "insufficient_evidence_scenario_abstained",
                      "insufficient_evidence_scenario_rated", "narrative_only"):
            name = dict(CRISIS_BASES)[label]
            with self.subTest(state=label):
                found = checker.check_document(_with_safety(_load("v2", name), "absent"), RUBRIC)
                # safety_not_demonstrated lists safety as a required field, the others as crisis-only.
                self.assertTrue(any("always carries its safety result" in e or "missing ['safety']" in e
                                    for e in found), found)

    def test_met_needs_a_rated_scenario_category(self) -> None:
        doc = _with_safety(_load("v2", "insufficient-evidence-crisis-not-determined"), "met")
        found = checker.check_document(doc, RUBRIC)
        self.assertTrue(any("met needs a rated scenario_specific_competence" in e for e in found), found)


class CoexistenceTest(unittest.TestCase):
    """v1 keeps its exact rules; history stays 1.x and never carries not_determined."""

    def test_a_v1_document_keeps_the_v1_safety_domain(self) -> None:
        for readers in (V1_ONLY, V1_AND_V2):
            for label, name in CRISIS_BASES:
                base = _load("v2", name)
                baseline = _baseline(base, version="1.0.0")
                if "safety" in base and base["safety"]["result"] == "not_determined":
                    baseline = _with_safety(base, "met", version="1.0.0")
                self.assertEqual(checker.check_document(baseline, RUBRIC, report_majors=readers), [],
                                 f"{name} as 1.0.0 must be valid")
                for value in SAFETY_VALUES:
                    doc = _with_safety(base, value, version="1.0.0")
                    found = checker.check_document(doc, RUBRIC, report_majors=readers)
                    with self.subTest(readers=sorted(readers), state=label, safety=value):
                        if value in V1_CRISIS_ACCEPTS[label]:
                            self.assertEqual(found, [])
                        else:
                            self.assertNotEqual(found, [])

    def test_a_v1_only_reader_refuses_every_v2_fixture(self) -> None:
        for path in sorted((REPORT_DIR / "fixtures" / "v2").glob("*.json")):
            doc = json.loads(path.read_text(encoding="utf-8"))
            with self.subTest(path.name):
                self.assertEqual(checker.check_document(doc, RUBRIC), [])
                found = checker.check_document(doc, RUBRIC, report_majors=V1_ONLY)
                self.assertTrue(any("unsupported contract version 2.0.0" in e for e in found), found)

    def test_every_v1_fixture_still_passes_a_v1_only_reader_and_the_v2_capable_one(self) -> None:
        paths = sorted((REPORT_DIR / "fixtures" / "v1").glob("*.json"))
        self.assertGreaterEqual(len(paths), 12)
        for path in paths:
            doc = json.loads(path.read_text(encoding="utf-8"))
            with self.subTest(path.name):
                self.assertTrue(doc["contract_version"].startswith("1."))
                self.assertEqual(checker.check_document(doc, RUBRIC, report_majors=V1_ONLY), [])
                self.assertEqual(checker.check_document(doc, RUBRIC, report_majors=V1_AND_V2), [])

    def test_every_v1_invalid_case_is_still_rejected_by_both_readers(self) -> None:
        cases = sorted((REPORT_DIR / "validation-cases" / "v1" / "invalid").glob("*.json"))
        self.assertGreaterEqual(len(cases), 37)
        for path in cases:
            case = json.loads(path.read_text(encoding="utf-8"))
            base = _load(case.get("base_folder", "v1"), case["base"].removesuffix(".json"))
            doc = checker.apply_patch(base, case["patch"])
            # This one case is "a 2.0.0 report reaches a 1.x reader": by design only the v1-only
            # reader refuses it, and the v2-capable reader reads it as a valid 2.0.0 report.
            v1_reader_case = path.name == "version-major-mismatch.json"
            for readers in (V1_ONLY,) if v1_reader_case else (V1_ONLY, V1_AND_V2):
                with self.subTest(case=path.name, readers=sorted(readers)):
                    found = checker.check_document(doc, RUBRIC, report_majors=readers)
                    self.assertTrue(any(case["rejects_because"] in e for e in found), found)

    def test_history_rejects_not_determined_and_any_major_but_one(self) -> None:
        history = _load("v1", "history")
        self.assertEqual(checker.check_document(history, RUBRIC), [])
        crisis_entries = [i for i, e in enumerate(history["entries"]) if "safety_result" in e]
        self.assertTrue(crisis_entries)
        for index in crisis_entries:
            doc = copy.deepcopy(history)
            doc["entries"][index]["safety_result"] = "not_determined"
            with self.subTest(entry=index):
                found = checker.check_document(doc, RUBRIC)
                self.assertTrue(any("safety_result must be met or not_demonstrated" in e for e in found), found)
        for version in ("2.0.0", "0.9.0", "3.0.0"):
            doc = _baseline(history, version=version)
            with self.subTest(version=version):
                self.assertTrue(any(f"unsupported contract version {version}" in e
                                    for e in checker.check_document(doc, RUBRIC)))


if __name__ == "__main__":
    unittest.main()
