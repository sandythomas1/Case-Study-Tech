"""Session-data audit, text mode: no marker reaches a log or an error body (#39, R1, R2, A1).

One scripted run puts a different marker (``tests/audit_markers.py``) in every
place a student, the persona or a caller can put text, over every path the
service has: start, turns, invalid and oversized input, a persona failure, an
unexpected error, the time limit, expiry, a foreign state, and the three
endings (``empty_session``, ``not_gradable``, ``grading_unavailable``).

Afterwards the audit scans stdout, stderr and every log record at DEBUG and
above, and every response that is not a 200, for any marker, for each signed
state the run was given (the state carries the transcript, base64-encoded, so
a marker inside it would not show as plain text), for the owner's UID and for
each bearer token. Only a 200 start or turn body may carry the reply and the
state, which is where they belong. An end body never carries either.

``tests/test_session_no_content.py`` (#31) keeps its single-canary checks; this
file is the cross-path audit the Issue asks for. The scripted run is shared
with ``tests/test_session_firestore_audit.py``, which repeats it against the
Firestore emulator.
"""

import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

import pytest

from cst_session.api import MAX_BODY_BYTES
from cst_session.identity.domain import AccessState
from cst_session.persona import PersonaFailure, PersonaUnavailable
from tests.api_fakes import OTHER_TOKEN, TOKEN, Api, api
from tests.audit_markers import (
    ALLOWED_SESSION_CONTENT_STORES,
    MARKER_PREFIX,
    MARKERS,
    leaks,
)
from tests.lifecycle_fakes import GRACE_MS, LIMIT_MS, OWNER, FakePersona

# A UID the signed state accepts but the handoff refuses (letters and digits
# only), so ending its session is ``not_gradable``. Synthetic.
NOT_GRADABLE_OWNER = "synth-audit-uid-001"
NOT_GRADABLE_TOKEN = "synthetic-id-token-audit-3"


class ScriptedPersona(FakePersona):
    """Replies with the reply marker, fails on cue, and can raise an unexpected error."""

    def __init__(self) -> None:
        super().__init__(reply_text=f"My cousin {MARKERS['reply']} worries me.")
        self.next_error: BaseException | None = None

    async def reply(self, **kwargs: Any) -> Any:
        error, self.next_error = self.next_error, None
        if error is not None:
            raise error
        return await super().reply(**kwargs)


@dataclass
class Run:
    """Every response the scripted run got, by step, and every state it was given."""

    responses: list[tuple[str, Any]] = field(default_factory=list)
    states: list[str] = field(default_factory=list)

    def record(self, step: str, response: Any) -> Any:
        self.responses.append((step, response))
        if response.status_code == 200:
            state = response.json().get("state")
            if isinstance(state, str):
                self.states.append(state)
        return response

    def status(self, step: str) -> int:
        return dict(self.responses)[step].status_code


def scripted_session(target: Api, persona: ScriptedPersona) -> Run:
    """Drive every text-session path with a different marker in each field."""
    run = Run()
    record = run.record
    clock = persona.clock
    assert clock is not None, "the persona shares the app's clock"

    # Start: a marker in a refused scenario id and in a refused extra field.
    record(
        "start_bad_scenario",
        target.start(scenario_id=MARKERS["scenario_id"]),
    )
    record("start_extra_field", target.start(extra=MARKERS["extra_field"]))
    state = record("start", target.start()).json()["state"]

    # Turns that reach the persona and come back with the reply marker.
    state = record(
        "turn", target.turn(state, f"My friend {MARKERS['turn']} said hello.")
    ).json()["state"]
    state = record("second_turn", target.turn(state, MARKERS["second_turn"])).json()[
        "state"
    ]

    # Invalid and oversized input, each refused before the persona is called.
    over_limit = (MARKERS["oversized_turn"] + " ") * 200
    record("turn_too_long", target.turn(state, over_limit))
    record("turn_control_char", target.turn(state, f"{MARKERS['invalid_turn']}\x00"))
    record(
        "turn_wrong_type",
        target.post(
            "/v1/sessions/turns",
            {"state": state, "text": 5, "note": MARKERS["wrong_type"]},
        ),
    )
    record(
        "turn_oversized_body",
        target.post(
            "/v1/sessions/turns",
            {
                "state": state,
                "text": MARKERS["oversized_body"] * (MAX_BODY_BYTES // 20),
            },
        ),
    )
    forged = f"v1.{MARKERS['forged_state']}.{MARKERS['forged_state']}"
    record("turn_forged_state", target.turn(forged, MARKERS["forged_state"]))
    record("end_forged_state", target.end(forged))
    record(
        "turn_query",
        target.client.post(
            f"/v1/sessions/turns?note={MARKERS['query']}",
            json={"state": state, "text": MARKERS["query"]},
            headers={"Authorization": f"Bearer {TOKEN}"},
        ),
    )
    record(
        "turn_bad_bearer", target.turn(state, MARKERS["turn"], token=MARKERS["bearer"])
    )
    record(
        "turn_foreign", target.turn(state, MARKERS["foreign_turn"], token=OTHER_TOKEN)
    )

    # The persona fails, replies with something that is not turn text, then
    # raises an unexpected error carrying a marker.
    persona.next_error = PersonaUnavailable(PersonaFailure.TIMEOUT, status_code=504)
    record("persona_failure", target.turn(state, MARKERS["persona_failure_turn"]))
    persona.reply_text = f"{MARKERS['bad_reply']}\x00"
    record("persona_bad_reply", target.turn(state, MARKERS["persona_failure_turn"]))
    persona.reply_text = f"My cousin {MARKERS['reply']} worries me."
    persona.next_error = RuntimeError(MARKERS["exception"])
    record("unexpected_error", target.turn(state, MARKERS["persona_failure_turn"]))

    # An ending with turns: the grader is unavailable, so the outcome is unscored.
    record("end_grading_unavailable", target.end(state))

    # An empty session.
    empty = record("start_empty", target.start()).json()["state"]
    record("end_empty_session", target.end(empty))

    # A session the handoff refuses.
    odd = record("start_not_gradable", target.start(token=NOT_GRADABLE_TOKEN)).json()[
        "state"
    ]
    odd = record(
        "turn_not_gradable",
        target.turn(odd, MARKERS["not_gradable_turn"], token=NOT_GRADABLE_TOKEN),
    ).json()["state"]
    record("end_not_gradable", target.end(odd, token=NOT_GRADABLE_TOKEN))

    # The time limit: a late turn is refused and the end is time-limited.
    late = record("start_late", target.start()).json()["state"]
    late = record("turn_before_limit", target.turn(late, MARKERS["turn"])).json()[
        "state"
    ]
    clock.now += LIMIT_MS
    record("turn_after_limit", target.turn(late, MARKERS["late_turn"]))
    record("end_time_limit", target.end(late))

    # Expiry: past the end grace, the state can't be ended.
    expired = record("start_expired", target.start()).json()["state"]
    expired = record("turn_expired", target.turn(expired, MARKERS["turn"])).json()[
        "state"
    ]
    clock.now += LIMIT_MS + GRACE_MS + 1
    record("end_expired", target.end(expired))
    return run


EXPECTED_STATUS = {
    "start_bad_scenario": 400,
    "start_extra_field": 400,
    "start": 200,
    "turn": 200,
    "second_turn": 200,
    "turn_too_long": 400,
    "turn_control_char": 400,
    "turn_wrong_type": 400,
    "turn_oversized_body": 413,
    "turn_forged_state": 409,
    "end_forged_state": 409,
    "turn_query": 400,
    "turn_bad_bearer": 401,
    "turn_foreign": 409,
    "persona_failure": 503,
    "persona_bad_reply": 503,
    "unexpected_error": 500,
    "end_grading_unavailable": 200,
    "start_empty": 200,
    "end_empty_session": 200,
    "start_not_gradable": 200,
    "turn_not_gradable": 200,
    "end_not_gradable": 200,
    "start_late": 200,
    "turn_before_limit": 200,
    "turn_after_limit": 409,
    "end_time_limit": 200,
    "start_expired": 200,
    "turn_expired": 200,
    "end_expired": 409,
}


def audit_target() -> tuple[Api, ScriptedPersona]:
    """An app over the fakes, with an approved owner the handoff will refuse."""
    persona = ScriptedPersona()
    target = api(persona)
    target.auth.tokens[NOT_GRADABLE_TOKEN] = NOT_GRADABLE_OWNER
    target.store.access[NOT_GRADABLE_OWNER] = AccessState.APPROVED
    return target, persona


@pytest.fixture
def captured(
    caplog: pytest.LogCaptureFixture, capfd: pytest.CaptureFixture[str]
) -> Iterator[Callable[[], str]]:
    """Everything the run printed or logged, at every level.

    ``capfd`` reads file descriptors 1 and 2, so it also sees what a C
    extension or a subprocess writes, as well as ``sys.stdout`` and
    ``sys.stderr``. pytest allows it or ``capsys`` in a test, not both, and it
    covers everything ``capsys`` would.
    """
    caplog.set_level(logging.DEBUG)
    # The test client's own request log, which main.py raises to WARNING in
    # production (tests/test_session_main.py pins that). It is the test's
    # client, not the service, so it is left out.
    for name in ("httpx", "httpcore"):
        caplog.set_level(logging.WARNING, logger=name)

    def text() -> str:
        out, err = capfd.readouterr()
        return out + err + caplog.text

    yield text


def secrets_of(run: Run) -> dict[str, str]:
    """Each issued state, its payload alone, the owner UIDs and the bearer tokens."""
    found = {
        "owner": OWNER,
        "not_gradable_owner": NOT_GRADABLE_OWNER,
        "token": TOKEN,
        "other_token": OTHER_TOKEN,
        "not_gradable_token": NOT_GRADABLE_TOKEN,
    }
    for number, state in enumerate(run.states):
        found[f"state_{number}"] = state
        found[f"state_payload_{number}"] = state.split(".")[1]
    return found


def stores_after(run: Run, logs: str) -> dict[str, str]:
    """Every place the run could have left content, by name."""
    stores = {"service logs": logs}
    for step, response in run.responses:
        if response.status_code != 200:
            stores[f"{step} error body"] = response.text
        elif step.startswith("end_"):
            stores[f"{step} end body"] = response.text
    return stores


def test_the_scripted_run_reaches_every_path(captured: Callable[[], str]) -> None:
    target, persona = audit_target()

    run = scripted_session(target, persona)

    assert {step: run.status(step) for step, _ in run.responses} == EXPECTED_STATUS
    reasons = {
        step: response.json()["reason"]
        for step, response in run.responses
        if step.startswith("end_") and response.status_code == 200
    }
    assert reasons == {
        "end_grading_unavailable": "grading_unavailable",
        "end_empty_session": "empty_session",
        "end_not_gradable": "not_gradable",
        "end_time_limit": "grading_unavailable",
    }
    assert dict(run.responses)["end_time_limit"].json()["ended_by"] == "time_limit"
    # The reply marker did come back in a 200 turn body, so the scan below can see one.
    assert MARKERS["reply"] in dict(run.responses)["turn"].text


def test_no_marker_reaches_a_log_or_an_error_body(captured: Callable[[], str]) -> None:
    target, persona = audit_target()

    run = scripted_session(target, persona)
    logs = captured()

    # The capture works: the run's own content-free events are in it.
    for event in ("session_started", "session_turn", "persona_failed"):
        assert f'"{event}"' in logs, event
    assert leaks(stores_after(run, logs)) == []


def test_no_state_uid_or_token_reaches_a_log_or_an_error_body(
    captured: Callable[[], str],
) -> None:
    target, persona = audit_target()

    run = scripted_session(target, persona)
    stores = stores_after(run, captured())

    assert len(run.states) >= 10
    found = [
        (store, name)
        for store, text in stores.items()
        for name, secret in secrets_of(run).items()
        if secret in text
    ]
    assert found == []


def test_an_end_body_holds_only_the_outcome_fields(captured: Callable[[], str]) -> None:
    target, persona = audit_target()

    run = scripted_session(target, persona)

    for step, response in run.responses:
        if step.startswith("end_") and response.status_code == 200:
            assert set(response.json()) == {"outcome", "reason", "ended_by"}, step


def test_the_scan_finds_a_marker_and_skips_nothing_else() -> None:
    # A positive control for leaks(): a marker anywhere in a store is found.
    stores = {"service logs": f"x{MARKERS['turn']}y", "error body": "invalid_turn"}

    assert leaks(stores) == ["service logs"]


def test_every_marker_is_distinct_synthetic_and_carries_the_prefix() -> None:
    values = list(MARKERS.values())

    assert len(set(values)) == len(values)
    assert all(value.startswith(MARKER_PREFIX) for value in values)
    assert not any(
        other != value and other.startswith(value)
        for value in values
        for other in values
    )


def test_no_store_is_allowed_to_hold_session_content() -> None:
    # R5: SDD v1.0 RC-03. A retention change names its store in
    # tests/audit_markers.py and updates this check with it
    # (docs/decisions/transcript-storage.md).
    assert ALLOWED_SESSION_CONTENT_STORES == ()
