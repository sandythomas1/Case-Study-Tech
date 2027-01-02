"""QA for #296: whole sessions, failures, startup and the speech routes, in both settings.

``test_persona_backend.py`` compares one good turn. Here the real settings and
adapters run whole sessions, and every request is caught where httpx would open
a connection, so a call to any other address is seen too. All synthetic.
"""

import asyncio
import base64
import json
import logging
import re
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from cst_session import lifecycle, main
from cst_session.bench.clips import committed_clips
from cst_session.gcp_auth import AdcTokenSource, IdTokenSource
from cst_session.lifecycle import (
    ConductEnded,
    Ended,
    Reported,
    Sessions,
    Turned,
)
from cst_session.persona.agent_platform import PersonaConfigError
from cst_session.persona.port import PersonaFailure, PersonaUnavailable
from harness.run import resolve_pins
from tests.api_fakes import TOKEN, FakeAuth, FakeStore
from tests.lifecycle_fakes import (
    OWNER,
    FakeClock,
    FakeGradingRecords,
    crisis_released_catalogue,
    synthetic_report,
)
from tests.test_agent_platform import ok
from tests.test_conduct_agent_platform import verdict
from tests.test_persona_backend import (
    ENV,
    GRADING_URL,
    PROMPTED_URL,
    REPO_ROOT,
    TUNED,
    TUNED_ID,
    TUNED_URL,
)
from tests.test_session_main import SPEECH_ENV
from tests.test_voice_turn_api import SPEECH, SpyProvider

CANARY = "CANARY-296-QA"
LEFTOVER = {"CST_PERSONA_TUNED_ENDPOINT": TUNED_ID}
# Stops a broken deadline from hanging the run. A passing run never reaches it.
HANG_LIMIT_S = 5.0

Answer = Callable[[], httpx.Response]


@dataclass
class Network:
    """Stands in for every host the service calls, and keeps what it was sent."""

    sent: list[tuple[str, str, Any]] = field(default_factory=list)
    persona: Answer = ok
    hang: bool = False
    spoken: bool = False
    conduct_failures: int = 0

    async def answer(
        self, _transport: httpx.AsyncHTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        body = json.loads(await request.aread())
        url = str(request.url)
        who = (
            "grading"
            if url.startswith(GRADING_URL)
            else "conduct"
            if "safetySettings" in body
            else "persona"
        )
        shape = {
            "headers": dict(request.headers),
            "timeout": request.extensions["timeout"],
            "body": body,
        }
        self.sent.append((who, url, shape))
        if who == "grading":
            return httpx.Response(200, json=synthetic_report())
        if who == "persona":
            if self.hang:
                await asyncio.Event().wait()
            return self.persona()
        # On a spoken turn the persona is called alongside. Its request goes first
        # here, so an ending can't stop it unsent in one run and not in another.
        while self.spoken and len(self.by("persona")) < len(self.by("conduct")):
            await asyncio.sleep(0.001)
        if self.conduct_failures:
            self.conduct_failures -= 1
            return httpx.Response(500)
        turn = json.loads(body["contents"][0]["parts"][0]["text"])["turn_to_assess"]
        rude = "INSULT" in turn
        return verdict(category="demeaning_language" if rude else "none")

    def by(self, who: str) -> list[tuple[str, Any]]:
        return [(url, shape) for sender, url, shape in self.sent if sender == who]


@pytest.fixture
def network(monkeypatch: pytest.MonkeyPatch) -> Network:
    for name in (*ENV, *TUNED, *SPEECH_ENV, *main.REFUSED_DEBUG_ENV):
        monkeypatch.delenv(name, raising=False)
    fake = Network()
    monkeypatch.setattr(
        httpx.AsyncHTTPTransport,
        "handle_async_request",
        lambda transport, request: fake.answer(transport, request),
    )
    for source in (AdcTokenSource, IdTokenSource):
        monkeypatch.setattr(source, "token", lambda _: "synthetic-token")
    monkeypatch.setattr(main, "SystemClock", FakeClock)
    monkeypatch.setattr(main, "grading_records", lambda *_: FakeGradingRecords())
    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: None)
    for name in main.QUIET_LOGGERS:  # app_factory sets these for the whole process
        logger = logging.getLogger(name)
        monkeypatch.setattr(logger, "level", logger.level)
    return fake


def configure(monkeypatch: pytest.MonkeyPatch, extra: dict[str, str]) -> None:
    for name in (*TUNED, *SPEECH_ENV):
        monkeypatch.delenv(name, raising=False)
    for name, value in {**ENV, **extra}.items():
        monkeypatch.setenv(name, value)
    fixed = iter(uuid.UUID(int=n, version=4) for n in range(1, 100))
    monkeypatch.setattr(lifecycle, "uuid", SimpleNamespace(uuid4=lambda: next(fixed)))


def service(monkeypatch: pytest.MonkeyPatch, extra: dict[str, str]) -> Sessions:
    configure(monkeypatch, extra)
    return main.sessions(main.Settings())


def begin(sessions: Sessions) -> str:
    return sessions.start(
        owner_uid=OWNER,
        scenario_id="routine_intake",
        crisis_opt_in=False,
        save_transcript=False,
    ).state


async def say(
    sessions: Sessions, state: str, text: str, *, spoken: bool = False
) -> Turned | ConductEnded:
    async with asyncio.timeout(HANG_LIMIT_S):
        return await sessions.turn(
            owner_uid=OWNER, state=state, text=text, spoken=spoken
        )


async def two_sessions(
    sessions: Sessions, *, spoken: bool
) -> list[Turned | ConductEnded | Ended | Reported]:
    """One session graded after a warning, and one that conduct ended."""
    results: list[Turned | ConductEnded | Ended | Reported] = []
    for lines in (
        ["Hello.", "INSULT one.", "Sorry.", "Tell me more."],
        ["Hello.", "INSULT one.", "INSULT two."],
    ):
        state = begin(sessions)
        for line in lines:
            turned = await say(sessions, state, line, spoken=spoken)
            results.append(turned)
            if isinstance(turned, Turned):
                state = turned.state
        results.append(await sessions.end(owner_uid=OWNER, state=state))
    return results


@pytest.mark.parametrize("spoken", [False, True])
def test_whole_sessions_change_only_in_where_the_persona_is_called(
    monkeypatch: pytest.MonkeyPatch, network: Network, spoken: bool
) -> None:
    network.spoken = spoken

    def whole(extra: dict[str, str]) -> tuple[list[Any], list[tuple[str, str, Any]]]:
        network.sent.clear()
        sessions = service(monkeypatch, extra)
        results = asyncio.run(two_sessions(sessions, spoken=spoken))
        return results, sorted(network.sent, key=repr)

    default, requests = whole({})
    assert whole(LEFTOVER) == (default, requests)
    tuned, tuned_requests = whole(TUNED)

    # The same replies, warnings, signed states, endings and report.
    assert tuned == default
    assert [type(r) for r in default].count(Reported) == 1
    assert ConductEnded() in default
    # Every body, header and timeout is the same, and only the persona moved.
    moved = [
        (who, TUNED_URL if who == "persona" else url, shape)
        for who, url, shape in requests
    ]
    assert sorted(moved, key=repr) == tuned_requests
    # A text turn that conduct ends never reaches the persona. A spoken one has.
    senders = [who for who, _, _ in tuned_requests]
    assert {who: senders.count(who) for who in senders} == {
        "conduct": 7,
        "persona": 7 if spoken else 6,
        "grading": 1,
    }


def answered(parts: object, finish: str = "STOP") -> Answer:
    candidate = {"content": {"parts": parts}, "finishReason": finish}
    return lambda: httpx.Response(200, json={"candidates": [candidate]})


@pytest.mark.parametrize("extra", [{}, TUNED], ids=["prompted", "tuned"])
@pytest.mark.parametrize(
    ("answer", "code"),
    [
        (lambda: httpx.Response(403), PersonaFailure.AUTH),
        # A well-formed number that names no endpoint. Startup can't see that.
        (lambda: httpx.Response(404, text=CANARY), PersonaFailure.HTTP_ERROR),
        (lambda: httpx.Response(429), PersonaFailure.HTTP_ERROR),
        (
            lambda: httpx.Response(302, headers={"location": "https://x.example"}),
            PersonaFailure.HTTP_ERROR,
        ),
        (
            lambda: httpx.Response(
                200, json={"promptFeedback": {"blockReason": "SAFETY"}}
            ),
            PersonaFailure.BLOCKED,
        ),
        (answered([{"text": CANARY}], "SAFETY"), PersonaFailure.BLOCKED),
        (answered([{"text": " "}]), PersonaFailure.BAD_REPLY),
        (answered([{"text": CANARY}], "MAX_TOKENS"), PersonaFailure.BAD_REPLY),
        (lambda: httpx.Response(200, text=CANARY), PersonaFailure.BAD_RESPONSE),
    ],
)
def test_a_bad_answer_gives_the_same_code_after_one_call_and_shows_nothing(
    monkeypatch: pytest.MonkeyPatch,
    network: Network,
    capsys: pytest.CaptureFixture[str],
    extra: dict[str, str],
    answer: Answer,
    code: PersonaFailure,
) -> None:
    network.persona = answer
    sessions = service(monkeypatch, extra)

    with pytest.raises(PersonaUnavailable) as caught:
        asyncio.run(say(sessions, begin(sessions), f"{CANARY} from the student."))

    assert caught.value.code is code
    assert len(network.by("persona")) == 1
    shown = f"{caught.value!r} {caught.value} {capsys.readouterr()}"
    assert CANARY not in shown and TUNED_ID not in shown


def test_a_tuned_reply_that_is_cut_off_ends_at_its_last_full_sentence(
    monkeypatch: pytest.MonkeyPatch, network: Network
) -> None:
    network.persona = answered([{"text": "I saw Dr. Lee. She said"}], "MAX_TOKENS")
    sessions = service(monkeypatch, TUNED)

    turned = asyncio.run(say(sessions, begin(sessions), "Hello."))

    assert isinstance(turned, Turned) and turned.reply == "I saw Dr. Lee."


def test_a_tuned_model_that_hangs_is_stopped_at_the_turn_deadline(
    monkeypatch: pytest.MonkeyPatch, network: Network
) -> None:
    monkeypatch.setattr(main, "PERSONA_TURN_DEADLINE_S", 0.05)
    network.hang = True
    sessions = service(monkeypatch, TUNED)

    with pytest.raises(PersonaUnavailable) as caught:
        asyncio.run(say(sessions, begin(sessions), "Hello."))

    assert caught.value.code is PersonaFailure.TIMEOUT
    assert len(network.by("persona")) == 1


def test_the_conduct_checks_second_try_stays_on_the_pinned_model(
    monkeypatch: pytest.MonkeyPatch, network: Network
) -> None:
    network.conduct_failures = 1
    sessions = service(monkeypatch, TUNED)

    asyncio.run(say(sessions, begin(sessions), "Hello."))

    assert [url for url, _ in network.by("conduct")] == [PROMPTED_URL] * 2


def test_a_running_session_carries_on_when_the_setting_changes(
    monkeypatch: pytest.MonkeyPatch, network: Network
) -> None:
    """The runbook's promise: switching either way loses no session in progress."""
    state = begin(service(monkeypatch, {}))
    for extra in ({}, TUNED, LEFTOVER):
        turned = asyncio.run(say(service(monkeypatch, extra), state, "Hello."))
        assert isinstance(turned, Turned)
        state = turned.state

    calls = network.by("persona")
    assert [url for url, _ in calls] == [PROMPTED_URL, TUNED_URL, PROMPTED_URL]
    assert [len(shape["body"]["contents"]) for _, shape in calls] == [1, 3, 5]


# --- Startup through the real entry point ------------------------------------------


@pytest.mark.parametrize(
    ("extra", "message"),
    [
        ({"CST_PERSONA_BACKEND": "tuned"}, "CST_PERSONA_TUNED_ENDPOINT"),
        ({**TUNED, "CST_PERSONA_TUNED_ENDPOINT": "98765x"}, "TUNED_ENDPOINT"),
        ({**TUNED, "CST_PERSONA_TUNED_ENDPOINT": " 98765"}, "TUNED_ENDPOINT"),
        ({**TUNED, "CST_PERSONA_TUNED_ENDPOINT": "98765\n"}, "TUNED_ENDPOINT"),
        ({**TUNED, "CST_PROJECT_ID": "cst-synthetic-01"}, "development project"),
        ({**TUNED, "CST_PROJECT_ID": f"{ENV['CST_PROJECT_ID']} "}, "development"),
        ({**TUNED, "CST_AGENT_PLATFORM_LOCATION": "global"}, "PLATFORM_LOCATION"),
        # The persona no longer needs the model's name, but the check still does.
        ({**TUNED, "CST_PERSONA_MODEL": "palm-98765"}, "CST_PERSONA_MODEL"),
        ({**TUNED, "CST_PERSONA_BACKEND": "98765"}, "persona_backend"),
        ({**TUNED, "CST_PERSONA_BACKEND": "tuned\n"}, "persona_backend"),
        ({**TUNED, "CST_PERSONA_BACKEND": "TUNED"}, "persona_backend"),
        ({"CST_PERSONA_BACKEND": ""}, "persona_backend"),
    ],
)
def test_a_refused_setting_stops_the_service_before_any_client_and_hides_its_value(
    monkeypatch: pytest.MonkeyPatch,
    network: Network,
    capsys: pytest.CaptureFixture[str],
    extra: dict[str, str],
    message: str,
) -> None:
    def no_client(_: object) -> None:
        raise AssertionError("a cloud client was created")

    monkeypatch.setattr(main, "identity", no_client)
    configure(monkeypatch, extra)

    with pytest.raises((PersonaConfigError, ValidationError), match=message) as caught:
        main.app_factory()

    assert "98765" not in str(caught.value) and TUNED_ID not in str(caught.value)
    assert network.sent == []
    assert "persona_backend_" not in capsys.readouterr().out


def test_a_released_crisis_client_is_only_ever_played_by_the_prompted_persona(
    monkeypatch: pytest.MonkeyPatch, network: Network
) -> None:
    monkeypatch.setattr(main, "load_catalogue", crisis_released_catalogue)
    sessions = service(monkeypatch, LEFTOVER)
    state = sessions.start(
        owner_uid=OWNER,
        scenario_id="crisis_risk",
        crisis_opt_in=True,
        save_transcript=False,
    ).state
    asyncio.run(say(sessions, state, "Hello."))
    assert [url for url, _ in network.by("persona")] == [PROMPTED_URL]

    def no_client(_: object) -> None:
        raise AssertionError("a cloud client was created")

    monkeypatch.setattr(main, "identity", no_client)
    configure(monkeypatch, TUNED)
    with pytest.raises(PersonaConfigError, match="crisis scenario") as caught:
        main.app_factory()
    assert TUNED_ID not in str(caught.value)


@pytest.mark.parametrize("endpoint", ["0", "9" * 20])
def test_the_shortest_and_longest_numbers_are_used_as_given(
    monkeypatch: pytest.MonkeyPatch, network: Network, endpoint: str
) -> None:
    sessions = service(monkeypatch, {**TUNED, "CST_PERSONA_TUNED_ENDPOINT": endpoint})
    asyncio.run(say(sessions, begin(sessions), "Hello."))

    assert network.by("persona")[0][0] == TUNED_URL.replace(TUNED_ID, endpoint)


@pytest.fixture
def quiet_logs(caplog: pytest.LogCaptureFixture) -> Iterator[pytest.LogCaptureFixture]:
    with caplog.at_level(logging.DEBUG):
        yield caplog


@pytest.mark.parametrize("route", ["voice-turns", "speech-bench/turns"])
def test_the_speech_routes_change_only_the_personas_address_and_log_no_endpoint(
    monkeypatch: pytest.MonkeyPatch,
    network: Network,
    capsys: pytest.CaptureFixture[str],
    quiet_logs: pytest.LogCaptureFixture,
    route: str,
) -> None:
    speech = {
        "CST_SPEECH_PROVIDER": "google",
        "CST_SPEECH_BENCH": "enabled",
        "CST_SPEECH_BENCH_PROVIDERS": '["google"]',
    }
    monkeypatch.setattr(
        main, "speech_providers", lambda _: {"google": SpyProvider(transcript=CANARY)}
    )
    clip = committed_clips().clip(0)
    assert clip is not None
    bench = route.startswith("speech-bench")
    audio = base64.b64encode(clip if bench else SPEECH).decode()

    def turn(extra: dict[str, str]) -> tuple[dict[str, Any], str]:
        network.sent.clear()
        configure(monkeypatch, {**speech, **extra})
        with TestClient(main.app_factory()) as client:
            client.headers["Authorization"] = f"Bearer {TOKEN}"
            start = {
                "scenario_id": "routine_intake",
                "crisis_opt_in": False,
                "save_transcript": False,
                "modality": "text",
            }
            state = client.post("/v1/sessions", json=start).json()["state"]
            body = {"state": state, "audio": audio}
            response = client.post(
                f"/v1/sessions/{route}",
                json={**body, "provider": "google"} if bench else body,
            )
        assert response.status_code == 200
        answer: dict[str, Any] = response.json()
        answer.pop("timings", None)
        return answer, network.by("persona")[0][0]

    answer, url = turn({})
    assert answer["audio"] and url == PROMPTED_URL
    assert turn(TUNED) == (answer, TUNED_URL)
    logged = capsys.readouterr().out + quiet_logs.text
    assert "persona_backend_tuned" in logged
    assert TUNED_ID not in logged and CANARY not in logged


def test_pinning_a_tuned_endpoint_leaves_the_harness_on_the_prompted_model(
    tmp_path: Any,
) -> None:
    """The harness reads its model from the same Terraform block as the new pin."""
    for name in (
        "infra/environments/development.json",
        "infra/session-grading/main.tf",
    ):
        source = (REPO_ROOT / name).read_text(encoding="utf-8")
        pinned, pins_found = re.subn(
            r'(tuned_persona_endpoint) = "[^"]*"', rf'\1 = "{TUNED_ID}"', source
        )
        assert pins_found == name.endswith("main.tf")
        target = tmp_path / name
        target.parent.mkdir(parents=True)
        target.write_text(pinned, encoding="utf-8")

    pins = resolve_pins(dict(TUNED), tmp_path)

    assert pins == resolve_pins({}, REPO_ROOT)
    assert pins.model == "gemini-3.8-flash"
