"""#224 sample score tool: the guards and the records it builds. No Firestore: every client here
fails the test if it is touched, so a refusal provably changes nothing."""

import io
from decimal import Decimal
from typing import Any

import pytest

from cst_grading.contracts import CATEGORY_IDS
from cst_grading.policy import aggregate, display
from cst_grading.score_store import score_record
from tools.sample_scores import (
    DEV_PROJECT,
    EMULATOR_PROJECT,
    SAMPLES,
    main,
    sample_candidates,
)

UID = "demoStudent123"


def _untouchable(project: str) -> Any:
    raise AssertionError("Firestore must not be reached when a guard refuses")


def _run(*argv: str) -> tuple[int, str]:
    out = io.StringIO()
    code = main(list(argv), sync_client=_untouchable, async_client=_untouchable, out=out)
    return code, out.getvalue()


@pytest.mark.parametrize("project", ["casestudy-tech-staging", "casestudy-tech-prod", "", EMULATOR_PROJECT])
def test_any_project_but_dev_is_refused_and_nothing_is_reached(project: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("FIRESTORE_EMULATOR_HOST", raising=False)
    for action in ("seed", "remove"):
        code, out = _run(action, "--project", project, "--student", UID)
        assert code == 2
        assert "only for the dev project" in out


def test_the_emulator_project_is_accepted_only_with_the_emulator(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8085")
    reached: list[str] = []

    def client(project: str) -> Any:
        reached.append(project)
        raise RuntimeError("stop here")

    code = main(["remove", "--project", EMULATOR_PROJECT, "--student", UID], sync_client=client,
                async_client=_untouchable, out=io.StringIO())
    assert (code, reached) == (1, [EMULATOR_PROJECT])


@pytest.mark.parametrize("student", ["", "a/b", "../access/x", "uid with space", "x" * 129])
def test_a_student_id_that_could_change_the_path_is_refused(student: str) -> None:
    code, out = _run("seed", "--project", DEV_PROJECT, "--student", student)
    assert code == 2
    assert "not a student id" in out


def test_a_failure_never_echoes_the_uid_or_the_reason() -> None:
    def failing(project: str) -> Any:
        raise RuntimeError(f"permission denied on students/{UID}/scores")

    out = io.StringIO()
    code = main(["seed", "--project", DEV_PROJECT, "--student", UID], sync_client=failing,
                async_client=_untouchable, out=out)
    assert code == 1
    assert UID not in out.getvalue() and "students/" not in out.getvalue()


def test_samples_are_marked_real_mvp_scenarios_scored_by_grading_rules() -> None:
    candidates = sample_candidates(UID)
    assert len(candidates) == len(SAMPLES) >= 3
    assert len({c.session_id for c in candidates}) == len(candidates)
    for candidate, (scenario, levels) in zip(candidates, SAMPLES, strict=True):
        assert candidate.sample is True
        assert candidate.owner_uid == UID
        assert candidate.scenario_id == scenario in {"routine_intake", "resistant_client"}
        assert candidate.safety_result is None
        assert candidate.categories == tuple(zip(CATEGORY_IDS, levels, strict=True))
        assert candidate.value == aggregate(levels)
        assert candidate.display == display(aggregate(levels))
        record = score_record(candidate)
        assert record["sample"] is True
        assert record["provenance"] is None
    assert all(Decimal("1") <= c.value <= Decimal("5") for c in candidates)


def test_a_hidden_prompt_answer_gets_the_same_guards_and_is_never_echoed() -> None:
    out = io.StringIO()
    code = main(["seed", "--project", DEV_PROJECT], sync_client=_untouchable, async_client=_untouchable,
                out=out, ask=lambda prompt: "a/b")
    assert code == 2
    assert "not a student id" in out.getvalue() and "a/b" not in out.getvalue()
