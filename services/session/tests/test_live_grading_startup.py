"""Startup modes for live grading (#68 R10, Lead decision 2026-12-11).

``CST_GRADING_RECORDS_DATABASE`` is the switch. Without it the service runs
exactly as before #68, whatever ``CST_GRADING_URL`` says (the deployed service
already sets it). With it, ``CST_GRADING_URL`` and ``CST_GRADING_AUDIENCE``
must be set, equal and a Cloud Run service URL, or startup stops before any
cloud client exists. Nothing here reaches a cloud API.
"""

import json
from typing import Any

import pytest

from cst_session import main
from cst_session.gcp_auth import IdTokenSource
from cst_session.grading import UnavailableGrader
from cst_session.grading_client import GradingConfigError, HttpGrader
from cst_session.grading_record import GRADING_RECORDS_DATABASE, FirestoreGradingRecords
from tests.api_fakes import FakeAuth, FakeStore
from tests.test_session_main import ENV, SPEECH_ENV

URL = "https://grading-123456789012.us-central1.run.app"
GRADING_ENV = (
    "CST_GRADING_URL",
    "CST_GRADING_AUDIENCE",
    "CST_GRADING_RECORDS_DATABASE",
    "CST_GRADING_TIMEOUT_SECONDS",
    "CST_GRADING_MAX_IN_FLIGHT",
)
LIVE = {
    "CST_GRADING_URL": URL,
    "CST_GRADING_AUDIENCE": URL,
    "CST_GRADING_RECORDS_DATABASE": GRADING_RECORDS_DATABASE,
}


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    for name in (*ENV, *SPEECH_ENV, *GRADING_ENV, *main.REFUSED_DEBUG_ENV):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: None)
    return dict(ENV)


@pytest.fixture
def no_cloud(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Fails any attempt to build identity or a grading-record Firestore client."""
    created: list[str] = []

    def refuse(*_: Any, **__: Any) -> Any:
        created.append("cloud")
        raise AssertionError("cloud client created during startup")

    monkeypatch.setattr(main, "identity", refuse)
    monkeypatch.setattr(main.firestore, "Client", refuse)
    return created


def start(monkeypatch: pytest.MonkeyPatch, values: dict[str, str]) -> Any:
    for name, value in values.items():
        monkeypatch.setenv(name, value)
    return main.app_factory()


def startup_events(capsys: pytest.CaptureFixture[str]) -> list[str]:
    return [
        json.loads(line)["event"]
        for line in capsys.readouterr().out.splitlines()
        if line.startswith("{")
    ]


def built(monkeypatch: pytest.MonkeyPatch, values: dict[str, str]) -> Any:
    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    captured: list[Any] = []
    real = main.sessions

    def spy(settings: main.Settings) -> Any:
        captured.append(real(settings))
        return captured[-1]

    monkeypatch.setattr(main, "sessions", spy)
    start(monkeypatch, values)
    return captured[0]


@pytest.mark.parametrize(
    "extra",
    [
        {},
        {"CST_GRADING_URL": URL},  # today's deployed env
        {"CST_GRADING_URL": URL, "CST_GRADING_AUDIENCE": URL},
        {"CST_GRADING_URL": "https://evil.example"},  # ignored while off
    ],
)
def test_r10_without_the_records_database_live_grading_is_off(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    capsys: pytest.CaptureFixture[str],
    extra: dict[str, str],
) -> None:
    lifecycle = built(monkeypatch, {**env, **extra})

    assert lifecycle.live_grading is False
    assert isinstance(lifecycle._grader, UnavailableGrader)
    assert lifecycle._records is None
    assert "live_grading_disabled" in startup_events(capsys)


def test_r10_all_three_settings_start_live_grading(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    lifecycle = built(monkeypatch, {**env, **LIVE})

    assert lifecycle.live_grading is True
    grader = lifecycle._grader
    assert isinstance(grader, HttpGrader)
    assert grader._endpoint == f"{URL}/v1/grade"
    assert grader._timeout_s == 130
    assert isinstance(grader._tokens, IdTokenSource)
    assert grader._tokens._audience == URL
    assert isinstance(lifecycle._records, FirestoreGradingRecords)
    events = startup_events(capsys)
    assert "live_grading_enabled" in events and "live_grading_disabled" not in events


def test_r10_live_grading_builds_no_firestore_client_at_startup(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    made: list[dict[str, Any]] = []
    monkeypatch.setattr(main.firestore, "Client", lambda **kw: made.append(kw))

    lifecycle = built(monkeypatch, {**env, **LIVE})

    assert made == []
    # The record's client is built on first use, on the named database only.
    lifecycle._records._client_for_database()
    assert made == [{"project": ENV["CST_PROJECT_ID"], "database": "grading-records"}]


def test_r10_the_timeout_and_capacity_settings_are_read(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    lifecycle = built(
        monkeypatch,
        {
            **env,
            **LIVE,
            "CST_GRADING_TIMEOUT_SECONDS": "90",
            "CST_GRADING_MAX_IN_FLIGHT": "4",
        },
    )

    assert lifecycle._grader._timeout_s == 90
    assert lifecycle._grader._slots._value == 4


@pytest.mark.parametrize(
    ("values", "message"),
    [
        ({"CST_GRADING_RECORDS_DATABASE": "grading-records"}, "CST_GRADING_URL"),
        (
            {"CST_GRADING_RECORDS_DATABASE": "grading-records", "CST_GRADING_URL": URL},
            "CST_GRADING_AUDIENCE",
        ),
        (
            {"CST_GRADING_RECORDS_DATABASE": "grading-records", "CST_GRADING_AUDIENCE": URL},
            "CST_GRADING_URL",
        ),
        ({**LIVE, "CST_GRADING_AUDIENCE": URL + "/"}, "CST_GRADING_AUDIENCE"),
        (
            {**LIVE, "CST_GRADING_AUDIENCE": "https://grading-1.us-central1.run.app"},
            "CST_GRADING_AUDIENCE",
        ),
        (
            {
                **LIVE,
                "CST_GRADING_URL": "https://session-123456789012.us-central1.run.app",
                "CST_GRADING_AUDIENCE": "https://session-123456789012.us-central1.run.app",
            },
            "CST_GRADING_URL",
        ),
        (
            {
                **LIVE,
                "CST_GRADING_URL": "https://evil.example",
                "CST_GRADING_AUDIENCE": "https://evil.example",
            },
            "CST_GRADING_URL",
        ),
        ({**LIVE, "CST_GRADING_RECORDS_DATABASE": ""}, "CST_GRADING_RECORDS_DATABASE"),
        (
            {**LIVE, "CST_GRADING_RECORDS_DATABASE": "(default)"},
            "CST_GRADING_RECORDS_DATABASE",
        ),
    ],
)
def test_r10_a_records_database_without_a_valid_grading_url_stops_startup(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    values: dict[str, str],
    message: str,
) -> None:
    with pytest.raises(GradingConfigError) as caught:
        start(monkeypatch, {**env, **values})

    assert message in str(caught.value)
    assert "evil.example" not in str(caught.value)
    assert no_cloud == []


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("CST_GRADING_TIMEOUT_SECONDS", "0"),
        ("CST_GRADING_TIMEOUT_SECONDS", "171"),
        ("CST_GRADING_MAX_IN_FLIGHT", "0"),
    ],
)
def test_r10_a_bad_timeout_or_capacity_stops_startup(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    name: str,
    value: str,
) -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        start(monkeypatch, {**env, **LIVE, name: value})
    assert no_cloud == []
