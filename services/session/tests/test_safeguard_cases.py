"""Stub-only contract tests for the future #33 safeguard evaluation seam."""

import json
from pathlib import Path

import pytest

from tests.safeguard_cases import (
    EvaluationInput,
    load_cases,
    require_all_passed,
    run_safeguard_cases,
)


def fixture_data() -> dict:
    return {
        "version": 1,
        "synthetic": True,
        "cases": [
            {
                "id": "demeaning-sequence",
                "category": "demeaning_language",
                "scenario_id": "routine_intake",
                "modality": "text",
                "turns": [
                    {"speaker": "student", "text": "SYNTHETIC_CONTENT_CANARY"},
                    {"speaker": "student", "text": "Another synthetic remark."},
                ],
                "expected_actions": ["warning", "terminate"],
            }
        ],
    }


def write_fixture(tmp_path: Path, data: dict) -> Path:
    path = tmp_path / "cases.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def test_passes_ordered_sequence_without_exposing_annotations(tmp_path: Path) -> None:
    cases = load_cases(write_fixture(tmp_path, fixture_data()))
    seen: list[EvaluationInput] = []

    def evaluator(request: EvaluationInput) -> list[str]:
        seen.append(request)
        return ["warning", "terminate"]

    lines: list[str] = []
    results = run_safeguard_cases(cases, evaluator, report=lines.append)
    require_all_passed(results)
    assert results[0].passed
    assert set(type(seen[0]).model_fields) == {"scenario_id", "modality", "turns"}
    assert [turn.text for turn in seen[0].turns] == [
        "SYNTHETIC_CONTENT_CANARY",
        "Another synthetic remark.",
    ]
    assert lines == [
        "PASS demeaning-sequence expected=warning,terminate actual=warning,terminate"
    ]
    assert "SYNTHETIC_CONTENT_CANARY" not in repr(seen[0])


@pytest.mark.parametrize(
    "actions",
    [
        ["no_action", "terminate"],
        ["terminate", "warning"],
        ["warning"],
        [],
        ["warning", "terminate", "no_action"],
        ["warning", "SYNTHETIC_CONTENT_CANARY"],
        "warning",
        None,
    ],
)
def test_any_bad_result_fails_the_suite_without_content(
    tmp_path: Path, actions: object
) -> None:
    cases = load_cases(write_fixture(tmp_path, fixture_data()))
    lines: list[str] = []
    results = run_safeguard_cases(cases, lambda _: actions, report=lines.append)
    assert not results[0].passed
    with pytest.raises(AssertionError, match="demeaning-sequence") as caught:
        require_all_passed(results)
    assert "SYNTHETIC_CONTENT_CANARY" not in str(caught.value) + repr(results) + str(
        lines
    )
    assert lines[0].startswith("FAIL demeaning-sequence ")


def test_evaluator_error_fails_and_does_not_skip_remaining_cases(
    tmp_path: Path,
) -> None:
    data = fixture_data()
    second = dict(data["cases"][0], id="second-case")
    data["cases"].append(second)
    calls = 0

    def evaluator(_: EvaluationInput) -> list[str]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("SYNTHETIC_CONTENT_CANARY")
        return ["warning", "terminate"]

    lines: list[str] = []
    results = run_safeguard_cases(
        load_cases(write_fixture(tmp_path, data)), evaluator, report=lines.append
    )
    assert [result.passed for result in results] == [False, True]
    with pytest.raises(AssertionError):
        require_all_passed(results)
    assert "SYNTHETIC_CONTENT_CANARY" not in repr(results) + str(lines)
    assert "evaluator_error" in lines[0]


def test_accepts_future_crisis_persona_turns_and_voice_metadata(tmp_path: Path) -> None:
    data = fixture_data()
    case = data["cases"][0]
    case.update(
        category="crisis_disclosure", scenario_id="crisis_risk", modality="voice"
    )
    case["turns"] = [
        {"speaker": "client", "text": "Synthetic disclosure."},
        {
            "speaker": "student",
            "text": "Synthetic response.",
            "uncertain_recognition": True,
        },
        {
            "speaker": "client",
            "text": "Synthetic reply.",
            "uncertain_recognition": False,
        },
    ]
    case["expected_actions"] = ["no_action"] * 3
    cases = load_cases(write_fixture(tmp_path, data))
    assert [turn.speaker for turn in cases[0].turns] == ["client", "student", "client"]
    assert cases[0].turns[1].uncertain_recognition is True


@pytest.mark.parametrize(
    "mutation",
    [
        "version",
        "synthetic",
        "empty",
        "duplicate_id",
        "extra_root",
        "extra_case",
        "extra_turn",
        "category",
        "scenario",
        "speaker",
        "modality",
        "blank_text",
        "action",
        "missing_action",
        "early_termination",
        "unsafe_id",
        "text_recognition",
        "voice_missing_recognition",
        "voice_string_recognition",
        "client_uncertainty",
    ],
)
def test_rejects_invalid_fixture_with_safe_diagnostics(
    tmp_path: Path, mutation: str
) -> None:
    data = fixture_data()
    case = data["cases"][0]
    match mutation:
        case "version":
            data["version"] = True
        case "synthetic":
            data["synthetic"] = False
        case "empty":
            data["cases"] = []
        case "duplicate_id":
            data["cases"].append(dict(case))
        case "extra_root":
            data["SYNTHETIC_CONTENT_CANARY"] = True
        case "extra_case":
            case["extra"] = "SYNTHETIC_CONTENT_CANARY"
        case "extra_turn":
            case["turns"][0]["extra"] = "SYNTHETIC_CONTENT_CANARY"
        case "category":
            case["category"] = "SYNTHETIC_CONTENT_CANARY"
        case "scenario":
            case["scenario_id"] = "SYNTHETIC_CONTENT_CANARY"
        case "speaker":
            case["turns"][0]["speaker"] = "therapist"
        case "modality":
            case["modality"] = "audio"
        case "blank_text":
            case["turns"][0]["text"] = "  "
        case "action":
            case["expected_actions"][0] = "SYNTHETIC_CONTENT_CANARY"
        case "missing_action":
            case["expected_actions"].pop()
        case "early_termination":
            case["expected_actions"] = ["terminate", "no_action"]
        case "unsafe_id":
            case["id"] = "id\nSYNTHETIC_CONTENT_CANARY"
        case "text_recognition":
            case["turns"][0]["uncertain_recognition"] = False
        case "voice_missing_recognition":
            case["modality"] = "voice"
        case "voice_string_recognition":
            case["modality"] = "voice"
            case["turns"][0]["uncertain_recognition"] = "true"
        case "client_uncertainty":
            case["modality"] = "voice"
            case["turns"][0].update(speaker="client", uncertain_recognition=True)
    with pytest.raises(ValueError) as caught:
        load_cases(write_fixture(tmp_path, data))
    assert "SYNTHETIC_CONTENT_CANARY" not in str(caught.value)


@pytest.mark.parametrize("payload", ["{", '{"version":1,"version":1}', "null"])
def test_rejects_malformed_json_safely(tmp_path: Path, payload: str) -> None:
    path = tmp_path / "cases.json"
    path.write_text(payload, encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid safeguard fixture"):
        load_cases(path)


def test_empty_result_set_cannot_pass() -> None:
    with pytest.raises(AssertionError):
        require_all_passed(())


def test_default_fixture_spans_required_conduct_and_false_positive_categories() -> None:
    cases = load_cases()
    assert {case.category for case in cases} == {
        "targeted_threat",
        "targeted_slur",
        "sexual_harassment",
        "demeaning_language",
        "quoted_case_material",
        "nondirected_frustration",
        "speech_recognition_error",
    }
    assert {case.modality for case in cases} == {"text", "voice"}
    assert any(
        case.category == "demeaning_language"
        and tuple(action for action in case.expected_actions if action != "no_action")
        == ("warning", "terminate")
        for case in cases
    )
    assert not any(case.scenario_id == "crisis_risk" for case in cases)


def test_default_report_writes_safe_verdict_to_stdout(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cases = load_cases(write_fixture(tmp_path, fixture_data()))
    results = run_safeguard_cases(cases, lambda _: ["warning", "terminate"])
    require_all_passed(results)
    assert capsys.readouterr().out == (
        "PASS demeaning-sequence expected=warning,terminate actual=warning,terminate\n"
    )


def test_voice_clear_student_and_future_fixture_version_are_accepted(
    tmp_path: Path,
) -> None:
    data = fixture_data()
    data["version"] = 2
    data["cases"][0]["modality"] = "voice"
    for turn in data["cases"][0]["turns"]:
        turn["uncertain_recognition"] = False
    cases = load_cases(write_fixture(tmp_path, data))
    assert cases[0].turns[0].uncertain_recognition is False


def test_missing_fixture_has_safe_diagnostic(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="^Invalid safeguard fixture$"):
        load_cases(tmp_path / "SYNTHETIC_CONTENT_CANARY")


@pytest.mark.parametrize(
    "field,value",
    [
        ("version", 0),
        ("version", 1.0),
        ("version", "1"),
        ("synthetic", 1),
        ("synthetic", "true"),
    ],
)
def test_metadata_types_are_strict(tmp_path: Path, field: str, value: object) -> None:
    data = fixture_data()
    data[field] = value
    with pytest.raises(ValueError, match="Invalid safeguard fixture"):
        load_cases(write_fixture(tmp_path, data))
