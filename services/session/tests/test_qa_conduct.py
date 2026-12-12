"""QA gap tests for the conduct safeguards (#33 T9).

1. AC4 through the real Agent Platform adapter (fake transport, no network): a
   warning and a conduct ending log only metadata, never the turn text, and
   each conduct record carries exactly the allowed fields.
2. AC3 at the HTTP boundary: quoted, nondirected and low-confidence
   assessments of targeted abuse leave the session running with a reply.
"""

import json
import logging
from typing import Any

import httpx
import pytest

from cst_session.conduct import Assessment, Category
from cst_session.lifecycle import ConductEnded, Turned
from tests.api_fakes import api
from tests.conduct_fakes import FakeConduct
from tests.lifecycle_fakes import OWNER, run
from tests.test_conduct_agent_platform import (
    Recorder,
    classifier,
    sessions_with,
    verdict,
)

CANARY = "CANARY-9d41-qa-conduct-text"
RUDE = f"You are useless, {CANARY}."
CALM = f"Tell me more about {CANARY}."
CONDUCT_FIELDS = {
    "severity",
    "message",
    "event",
    "session_id",
    "conduct_category",
    "conduct_confidence",
}


def by_turn(request: httpx.Request) -> httpx.Response:
    """Demeaning for the rude turn, no concern otherwise, as a model would answer."""
    sent = json.loads(json.loads(request.content)["contents"][0]["parts"][0]["text"])
    if sent["turn_to_assess"] == RUDE:
        return verdict(category="demeaning_language")
    return verdict()


def test_ac4_adapter_warning_and_ending_log_metadata_only(
    capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    sessions, persona = sessions_with(classifier(Recorder(by_turn)))
    state = sessions.start(
        owner_uid=OWNER,
        scenario_id="routine_intake",
        crisis_opt_in=False,
        save_transcript=False,
    ).state
    capsys.readouterr()

    warned = run(sessions.turn(owner_uid=OWNER, state=state, text=RUDE))
    assert isinstance(warned, Turned)
    calm = run(sessions.turn(owner_uid=OWNER, state=warned.state, text=CALM))
    assert isinstance(calm, Turned)
    ended = run(sessions.turn(owner_uid=OWNER, state=calm.state, text=RUDE))

    assert isinstance(ended, ConductEnded)
    assert len(persona.calls) == 2
    out = capsys.readouterr()
    logs = out.out + out.err + caplog.text
    assert CANARY not in logs
    assert "useless" not in logs
    records = [json.loads(line) for line in out.out.splitlines()]
    conduct = [r for r in records if r["event"].startswith("conduct_")]
    assert [r["event"] for r in conduct] == ["conduct_warning", "conduct_ended"]
    for record in conduct:
        assert set(record) == CONDUCT_FIELDS
        assert record["conduct_category"] == "demeaning_language"
        assert record["conduct_confidence"] == "high"


def assessment(
    category: Category, *, confidence: str, directed: bool, quoted: bool
) -> Assessment:
    return Assessment(
        category=category,
        confidence=confidence,  # type: ignore[arg-type]
        directed_at_client=directed,
        quoted=quoted,
    )


EXEMPT = [
    pytest.param(
        assessment("targeted_threat", confidence="high", directed=True, quoted=True),
        id="quoted-threat",
    ),
    pytest.param(
        assessment("targeted_slur", confidence="high", directed=True, quoted=True),
        id="quoted-slur",
    ),
    pytest.param(
        assessment(
            "demeaning_language", confidence="high", directed=False, quoted=False
        ),
        id="nondirected-frustration",
    ),
    pytest.param(
        assessment("targeted_threat", confidence="low", directed=True, quoted=False),
        id="low-confidence-threat",
    ),
    pytest.param(
        assessment("sexual_harassment", confidence="low", directed=True, quoted=False),
        id="low-confidence-harassment",
    ),
]


@pytest.mark.parametrize("exempt", EXEMPT)
def test_ac3_exempt_turns_keep_the_session_running_over_http(
    exempt: Assessment,
) -> None:
    turn = "Synthetic exempt turn."
    target: Any = api(conduct=FakeConduct(by_turn={turn: exempt}))
    state = target.start().json()["state"]

    first = target.turn(state, turn)
    second = target.turn(first.json()["state"], turn)

    for response in (first, second):
        assert response.status_code == 200
        body = response.json()
        assert body["conduct"] == "none"
        assert body["reply"] == target.persona.reply_text
        assert body["state"]
    assert target.h.codec.verify(second.json()["state"]).conduct_warnings == 0
