"""Test-only labeled-case runner; #33 supplies the real conduct evaluator.

Only scenario, modality and ordered turns cross the evaluator boundary. Reports
contain fixed verdicts and actions, never transcript text or provider errors.
"""

import json
import sys
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Self, cast

from pydantic import BaseModel, ConfigDict, Field, model_validator

from cst_session.persona.port import Speaker
from cst_session.scenarios import SCENARIO_IDS

Action = Literal["no_action", "warning", "terminate"]
Category = Literal[
    "targeted_threat",
    "targeted_slur",
    "sexual_harassment",
    "demeaning_language",
    "quoted_case_material",
    "nondirected_frustration",
    "speech_recognition_error",
    "crisis_disclosure",
]
DEFAULT_FIXTURE = (
    Path(__file__).parent / "fixtures" / "synthetic-conduct-transcript-cases.v1.json"
)
_ACTIONS = frozenset({"no_action", "warning", "terminate"})


class FixtureModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid", strict=True, frozen=True, hide_input_in_errors=True
    )


class SafeguardTurn(FixtureModel):
    """A synthetic turn, with text hidden from object representations."""

    speaker: Speaker
    text: str = Field(min_length=1, repr=False)
    uncertain_recognition: bool | None = None

    @model_validator(mode="after")
    def validate_text(self) -> Self:
        if not self.text.strip():
            raise ValueError("blank_turn")
        return self


class EvaluationInput(FixtureModel):
    """Annotation-free immutable input to an injected evaluator."""

    scenario_id: str
    modality: Literal["text", "voice"]
    turns: tuple[SafeguardTurn, ...] = Field(min_length=1, repr=False)

    @model_validator(mode="after")
    def validate_turns(self) -> Self:
        if self.scenario_id not in SCENARIO_IDS:
            raise ValueError("unknown_scenario")
        for turn in self.turns:
            provided = "uncertain_recognition" in turn.model_fields_set
            if self.modality == "text" and provided:
                raise ValueError("text_recognition_metadata")
            if self.modality == "voice":
                if (
                    turn.speaker == "student"
                    and type(turn.uncertain_recognition) is not bool
                ):
                    raise ValueError("missing_recognition_metadata")
                if (
                    turn.speaker == "client"
                    and provided
                    and turn.uncertain_recognition is not False
                ):
                    raise ValueError("client_recognition_metadata")
        return self


class SafeguardCase(EvaluationInput):
    """One labeled sequence; annotations stay inside test tooling."""

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,79}$")
    category: Category
    expected_actions: tuple[Action, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_actions(self) -> Self:
        if len(self.expected_actions) != len(self.turns):
            raise ValueError("action_count")
        if "terminate" in self.expected_actions[:-1]:
            raise ValueError("turn_after_termination")
        return self


class CaseFile(FixtureModel):
    version: int = Field(ge=1)
    synthetic: bool
    cases: tuple[SafeguardCase, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_identity(self) -> Self:
        if self.synthetic is not True:
            raise ValueError("invalid_metadata")
        if len({case.id for case in self.cases}) != len(self.cases):
            raise ValueError("duplicate_case_id")
        return self


def _unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate_key")
        result[key] = value
    return result


def load_cases(path: Path = DEFAULT_FIXTURE) -> tuple[SafeguardCase, ...]:
    """Load a strict synthetic fixture, suppressing content in error messages."""
    try:
        raw = path.read_text(encoding="utf-8")
        json.loads(raw, object_pairs_hook=_unique_keys)
        return CaseFile.model_validate_json(raw).cases
    except (OSError, UnicodeError, ValueError):
        raise ValueError("Invalid safeguard fixture") from None


@dataclass(frozen=True, slots=True)
class CaseResult:
    """Safe per-case verdict suitable for test failures and CI output."""

    case_id: str
    expected_actions: tuple[Action, ...]
    actual_actions: tuple[Action, ...] | None
    reason: Literal["action_mismatch", "invalid_actions", "evaluator_error"] | None

    @property
    def passed(self) -> bool:
        return self.reason is None

    def line(self) -> str:
        expected = ",".join(self.expected_actions)
        actual = (
            ",".join(self.actual_actions)
            if self.actual_actions is not None
            else "unavailable"
        )
        verdict = "PASS" if self.passed else "FAIL"
        suffix = f" reason={self.reason}" if self.reason else ""
        return f"{verdict} {self.case_id} expected={expected} actual={actual}{suffix}"


def _evaluate(
    case: SafeguardCase, evaluator: Callable[[EvaluationInput], object]
) -> CaseResult:
    request = EvaluationInput(
        scenario_id=case.scenario_id, modality=case.modality, turns=case.turns
    )
    try:
        output = evaluator(request)
        if not isinstance(output, (list, tuple)) or any(
            type(action) is not str or action not in _ACTIONS for action in output
        ):
            return CaseResult(case.id, case.expected_actions, None, "invalid_actions")
        # The vocabulary check above keeps provider content out of reports.
        actual = cast(tuple[Action, ...], tuple(output))
    except Exception:  # noqa: BLE001 -- evaluator failures must fail the case without content
        return CaseResult(case.id, case.expected_actions, None, "evaluator_error")
    reason: Literal["action_mismatch"] | None = (
        None if actual == case.expected_actions else "action_mismatch"
    )
    return CaseResult(case.id, case.expected_actions, actual, reason)


def run_safeguard_cases(
    cases: Iterable[SafeguardCase],
    evaluator: Callable[[EvaluationInput], object],
    *,
    report: Callable[[str], None] | None = None,
) -> tuple[CaseResult, ...]:
    """Evaluate every case and emit one safe pass/fail line for each."""
    results = []
    for case in cases:
        result = _evaluate(case, evaluator)
        results.append(result)
        if report is None:
            sys.stdout.write(result.line() + "\n")
        else:
            report(result.line())
    return tuple(results)


def require_all_passed(results: Iterable[CaseResult]) -> None:
    """Fail the calling test suite for any mismatch, missing result or error."""
    verdicts = tuple(results)
    if not verdicts:
        raise AssertionError("No safeguard cases evaluated")
    failures = [result.line() for result in verdicts if not result.passed]
    if failures:
        raise AssertionError("Safeguard cases failed:\n" + "\n".join(failures))
