"""The setting that chooses the prompted or the tuned persona (#296).

Every model request is caught by a fake transport, so a test can compare all of
them with the setting off and on. Everything is synthetic, with no network.
"""

import asyncio
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import ValidationError

from cst_session import main
from cst_session.bench import BENCH_PROJECT
from cst_session.conduct import agent_platform as conduct_adapter
from cst_session.grading_client import HttpGrader
from cst_session.lifecycle import Sessions, Turned
from cst_session.persona import agent_platform as persona_adapter
from cst_session.persona.agent_platform import (
    PersonaConfigError,
    endpoint_url,
    tuned_endpoint_url,
)
from tests.lifecycle_fakes import OWNER, crisis_released_catalogue
from tests.test_agent_platform import FixedToken, ok
from tests.test_conduct_agent_platform import verdict
from tests.test_session_main import ENV as BASE_ENV

REPO_ROOT = Path(__file__).resolve().parents[3]
MODEL = "gemini-3.8-flash"
TUNED_ID = "1234567890123456789"
HOST = "https://aiplatform.us.rep.googleapis.com"
PROMPTED_URL = endpoint_url(project=BENCH_PROJECT, location="us", model=MODEL)
TUNED_URL = (
    f"{HOST}/v1/projects/{BENCH_PROJECT}/locations/us/endpoints/{TUNED_ID}"
    ":generateContent"
)
GRADING_URL = "https://grading-123456789012.us-central1.run.app"
ENV = {
    **BASE_ENV,
    "CST_PROJECT_ID": BENCH_PROJECT,
    "CST_GRADING_RECORDS_DATABASE": "grading-records",
    "CST_GRADING_URL": GRADING_URL,
    "CST_GRADING_AUDIENCE": GRADING_URL,
}
TUNED = {"CST_PERSONA_BACKEND": "tuned", "CST_PERSONA_TUNED_ENDPOINT": TUNED_ID}


@dataclass(frozen=True)
class Sent:
    url: str
    headers: dict[str, str]
    body: Any


@pytest.fixture
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (*ENV, *TUNED):
        monkeypatch.delenv(name, raising=False)


def built(monkeypatch: pytest.MonkeyPatch, extra: dict[str, str]) -> Sessions:
    for name, value in {**ENV, **extra}.items():
        monkeypatch.setenv(name, value)
    return main.sessions(main.Settings())


def requests_of_a_turn(
    monkeypatch: pytest.MonkeyPatch, extra: dict[str, str], *, spoken: bool
) -> dict[str, Sent]:
    """What one real turn sends to each model, by who sent it."""
    sent: dict[str, Sent] = {}

    def host(who: str, answer: httpx.Response) -> httpx.MockTransport:
        def handle(request: httpx.Request) -> httpx.Response:
            assert who not in sent
            sent[who] = Sent(
                str(request.url), dict(request.headers), json.loads(request.content)
            )
            return answer

        return httpx.MockTransport(handle)

    real = persona_adapter.pinned_client
    with monkeypatch.context() as patch:
        patch.setattr(main, "AdcTokenSource", FixedToken)
        for module, who, answer in (
            (persona_adapter, "persona", ok()),
            (conduct_adapter, "conduct", verdict(category="none")),
        ):
            transport = host(who, answer)
            patch.setattr(
                module, "pinned_client", lambda _, limit, t=transport: real(t, limit)
            )
        lifecycle = built(patch, extra)
        state = lifecycle.start(
            owner_uid=OWNER,
            scenario_id="routine_intake",
            crisis_opt_in=False,
            save_transcript=False,
        ).state
        turned = asyncio.run(
            lifecycle.turn(
                owner_uid=OWNER, state=state, text="Synthetic turn.", spoken=spoken
            )
        )
    assert isinstance(turned, Turned)
    assert set(sent) == {"persona", "conduct"}
    return sent


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize("spoken", [False, True])
@pytest.mark.parametrize(
    "extra",
    [
        {"CST_PERSONA_BACKEND": "prompted"},
        # What is left behind after a rollback.
        {"CST_PERSONA_BACKEND": "prompted", "CST_PERSONA_TUNED_ENDPOINT": TUNED_ID},
        {"CST_PERSONA_TUNED_ENDPOINT": TUNED_ID},
    ],
)
def test_r1_r5_without_tuned_every_request_is_the_same_as_before(
    monkeypatch: pytest.MonkeyPatch, extra: dict[str, str], spoken: bool
) -> None:
    default = requests_of_a_turn(monkeypatch, {}, spoken=spoken)

    assert default["persona"].url == default["conduct"].url == PROMPTED_URL
    assert requests_of_a_turn(monkeypatch, extra, spoken=spoken) == default


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize("spoken", [False, True])
def test_r2_tuned_changes_only_where_the_persona_request_goes(
    monkeypatch: pytest.MonkeyPatch, spoken: bool
) -> None:
    before = requests_of_a_turn(monkeypatch, {}, spoken=spoken)
    after = requests_of_a_turn(monkeypatch, TUNED, spoken=spoken)

    assert after["conduct"] == before["conduct"]
    assert after["persona"] == Sent(
        TUNED_URL, before["persona"].headers, before["persona"].body
    )
    # Default filters: the request names no safety setting (persona-fine-tuning.md).
    assert set(after["persona"].body) == {
        "systemInstruction",
        "contents",
        "generationConfig",
    }


@pytest.mark.usefixtures("clean_env")
def test_r2_tuned_leaves_the_grader_and_the_limits_alone(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    before, after = built(monkeypatch, {}), built(monkeypatch, TUNED)

    def plain(port: object) -> dict[str, object]:
        kept = {"_url"} if port in (before._persona, after._persona) else set()
        return {
            name: value
            for name, value in vars(port).items()
            if name not in kept and isinstance(value, str | int | float)
        }

    assert isinstance(after._grader, HttpGrader)
    assert GRADING_URL in str(plain(after._grader))
    assert plain(after._grader) == plain(before._grader)
    assert plain(after._persona) == plain(before._persona) != {}


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize("endpoint", [None, "", " "])
def test_r4_tuned_without_an_endpoint_stops_startup(
    monkeypatch: pytest.MonkeyPatch, endpoint: str | None
) -> None:
    extra = {"CST_PERSONA_BACKEND": "tuned"}
    if endpoint is not None:
        extra["CST_PERSONA_TUNED_ENDPOINT"] = endpoint
    with pytest.raises(PersonaConfigError, match="CST_PERSONA_TUNED_ENDPOINT"):
        built(monkeypatch, extra)


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize(
    "endpoint",
    [
        "gemini-3.8-flash",
        "-5",
        "12 34",
        "1234\n",
        "12/../34",
        "1" * 21,
        "\u0661\u0662\u0663",
        f"projects/other-project/locations/global/endpoints/{TUNED_ID}",
        "1:generateContent?x=",
    ],
)
def test_r3_r4_only_an_endpoint_number_is_allowed(
    monkeypatch: pytest.MonkeyPatch, endpoint: str
) -> None:
    with pytest.raises(PersonaConfigError) as caught:
        built(monkeypatch, {**TUNED, "CST_PERSONA_TUNED_ENDPOINT": endpoint})
    assert "CST_PERSONA_TUNED_ENDPOINT" in str(caught.value)
    assert endpoint not in str(caught.value)


@pytest.mark.usefixtures("clean_env")
def test_r4_tuned_is_refused_outside_the_development_project(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(PersonaConfigError, match="development project"):
        built(monkeypatch, {**TUNED, "CST_PROJECT_ID": "cst-synthetic-01"})


@pytest.mark.usefixtures("clean_env")
def test_r8_tuned_is_refused_while_a_crisis_scenario_is_released(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(main, "load_catalogue", crisis_released_catalogue)

    built(monkeypatch, {})
    with pytest.raises(PersonaConfigError, match="crisis scenario"):
        built(monkeypatch, TUNED)


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize("backend", ["", "Tuned", "gemma", "prompted "])
def test_r4_an_unknown_backend_stops_startup(
    monkeypatch: pytest.MonkeyPatch, backend: str
) -> None:
    with pytest.raises(ValidationError, match="persona_backend"):
        built(monkeypatch, {**TUNED, "CST_PERSONA_BACKEND": backend})


@pytest.mark.parametrize("location", ["global", "us-central1", ""])
def test_r3_the_tuned_endpoint_stays_on_the_us_host(location: str) -> None:
    with pytest.raises(PersonaConfigError, match="CST_AGENT_PLATFORM_LOCATION"):
        tuned_endpoint_url(
            project=BENCH_PROJECT, location=location, endpoint_id=TUNED_ID
        )


@pytest.mark.usefixtures("clean_env")
@pytest.mark.parametrize(
    ("extra", "event"),
    [({}, "persona_backend_prompted"), (TUNED, "persona_backend_tuned")],
)
def test_r7_startup_logs_which_persona_is_running(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    extra: dict[str, str],
    event: str,
) -> None:
    from tests.api_fakes import FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: None)
    monkeypatch.setattr(main, "quiet_client_loggers", lambda: None)
    for name, value in {**ENV, **extra}.items():
        monkeypatch.setenv(name, value)

    main.app_factory()

    out = capsys.readouterr().out
    events = [json.loads(line)["event"] for line in out.splitlines()]
    assert [name for name in events if name.startswith("persona_")] == [event]
    assert TUNED_ID not in out


def test_r6_the_committed_deployment_runs_the_prompted_persona() -> None:
    """CI runs no Terraform, so the pin is checked here as well."""
    source = (REPO_ROOT / "infra/session-grading/main.tf").read_text(encoding="utf-8")
    switch = source[source.index('variable "persona_backend"') :]
    pin = re.search(r'tuned_persona_endpoint = "([^"]*)"', source)

    assert 'default     = "prompted"' in switch[: switch.index("description")]
    # Empty until the owner decides in #297. That change updates this test.
    assert pin is not None and pin.group(1) == ""
    assert all(name in source for name in TUNED)
    # With no endpoint pinned, a Terraform test can't tell this check from the
    # one on the endpoint, so its text is checked. #297 adds a real run.
    dev_only = f'var.persona_backend != "tuned" || var.project_id == "{BENCH_PROJECT}"'
    assert dev_only in switch
