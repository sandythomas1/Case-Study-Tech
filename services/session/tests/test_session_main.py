"""Startup refuses a missing or bad key and any persona location but ``us`` (T4, T8).

It also builds the Agent Platform conduct classifier (#33, owner decision 1A)
on the persona's model, location and token source, and a bad conduct prompt
stops startup.

Every refusal happens before a Firebase app or Firestore client is created,
so these tests never reach a cloud API.
"""

import base64
import logging
import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from cst_session import main
from cst_session.conduct import agent_platform as conduct_adapter
from cst_session.conduct.agent_platform import CONDUCT_DEADLINE_S, AgentPlatformConduct
from cst_session.persona.agent_platform import (
    PERSONA_DEADLINE_S,
    AgentPlatformPersona,
    PersonaConfigError,
)
from cst_session.scenarios.prompts import PromptError
from cst_session.state import SigningKeyError

KEY_TEXT = base64.urlsafe_b64encode(bytes(range(32))).rstrip(b"=").decode()
# Computed, not a literal, so the tree secret scan has nothing key-shaped to match.
SECRET_SENTINEL = base64.urlsafe_b64encode(b"secret-sentinel-value").decode()
ENV = {
    "CST_PROJECT_ID": "cst-synthetic-01",
    "CST_PERSONA_MODEL": "gemini-3.8-flash",
    "CST_AGENT_PLATFORM_LOCATION": "us",
    "CST_STATE_SIGNING_KEY": KEY_TEXT,
    "CST_ALLOWED_ORIGINS": '["https://app.example.test"]',
}


SPEECH_ENV = (
    "CST_SPEECH_PROVIDER",
    "CST_SPEECH_BENCH",
    "CST_SPEECH_BENCH_PROVIDERS",
    "CST_SPEECH_LOCATION",
    "CST_SPEECH_STT_HOST",
    "CST_SPEECH_TTS_HOST",
    "CST_SPEECH_GOOGLE_VOICE",
    "CST_SPEECH_DEEPGRAM_VOICE",
    "CST_DEEPGRAM_API_KEY",
)


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    for name in (*ENV, *SPEECH_ENV, *main.REFUSED_DEBUG_ENV):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("CST_VERTEX_LOCATION", raising=False)
    # Startup silences client loggers process-wide; keep that out of this run.
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: None)
    return dict(ENV)


@pytest.fixture
def no_cloud(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Records any attempt to create a cloud client, and fails it."""
    created: list[str] = []

    def refuse(name: str) -> Any:
        def create(*_: Any, **__: Any) -> Any:
            created.append(name)
            raise AssertionError(f"{name} created during a refused startup")

        return create

    monkeypatch.setattr(main, "identity", refuse("identity"))
    return created


def start(monkeypatch: pytest.MonkeyPatch, values: dict[str, str]) -> Any:
    for name, value in values.items():
        monkeypatch.setenv(name, value)
    return main.app_factory()


@pytest.mark.parametrize(
    "key", [None, "", "short", KEY_TEXT + "AA", KEY_TEXT + "=", SECRET_SENTINEL]
)
def test_t8_startup_fails_without_key(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    key: str | None,
) -> None:
    if key is None:
        del env["CST_STATE_SIGNING_KEY"]
    else:
        env["CST_STATE_SIGNING_KEY"] = key
    with pytest.raises((SigningKeyError, ValidationError)) as caught:
        start(monkeypatch, env)
    if key:
        assert key not in str(caught.value)
    assert no_cloud == []


@pytest.mark.parametrize(
    "location", [None, "", "global", "us-central1", "eu", "GLOBAL"]
)
def test_t4_startup_fails_on_global_or_missing_location(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    location: str | None,
) -> None:
    if location is None:
        del env["CST_AGENT_PLATFORM_LOCATION"]
    else:
        env["CST_AGENT_PLATFORM_LOCATION"] = location
    with pytest.raises((PersonaConfigError, ValidationError)):
        start(monkeypatch, env)
    assert no_cloud == []


def test_t4_the_old_vertex_variable_is_not_read(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], no_cloud: list[str]
) -> None:
    del env["CST_AGENT_PLATFORM_LOCATION"]
    monkeypatch.setenv("CST_VERTEX_LOCATION", "us")
    with pytest.raises(ValidationError):
        start(monkeypatch, env)


@pytest.mark.parametrize(
    ("name", "value"),
    [("CST_PERSONA_MODEL", "palm-2"), ("CST_PROJECT_ID", "Bad_Project")],
)
def test_startup_fails_on_a_bad_model_or_project(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    name: str,
    value: str,
) -> None:
    env[name] = value
    with pytest.raises(PersonaConfigError):
        start(monkeypatch, env)
    assert no_cloud == []


@pytest.mark.parametrize("origins", ['["*"]', '["null"]'])
def test_startup_fails_on_a_wildcard_origin(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    origins: str,
) -> None:
    env["CST_ALLOWED_ORIGINS"] = origins
    with pytest.raises(ValueError, match="CST_ALLOWED_ORIGINS"):
        start(monkeypatch, env)
    assert no_cloud == []


def test_valid_settings_build_the_app_with_the_guard(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    from tests.api_fakes import FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    for name in main.QUIET_LOGGERS:
        logger = logging.getLogger(name)
        monkeypatch.setattr(logger, "level", logger.level)
    silenced: list[bool] = []
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: silenced.append(True))
    app = start(monkeypatch, env)
    assert app.state.approval_guard is not None
    assert app.openapi_url is None and app.docs_url is None
    assert silenced == [True]
    assert app.state.speech_providers == {}
    for name in main.QUIET_LOGGERS:
        assert logging.getLogger(name).level == logging.WARNING


def test_the_lifecycle_gets_the_agent_platform_conduct_classifier(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    for name, value in env.items():
        monkeypatch.setenv(name, value)

    lifecycle = main.sessions(main.Settings())

    conduct = lifecycle._conduct
    persona = lifecycle._persona
    assert isinstance(conduct, AgentPlatformConduct)
    assert isinstance(persona, AgentPlatformPersona)
    # The same pinned model and location as the persona, and one token source.
    assert conduct._url == persona._url
    assert conduct._tokens is persona._tokens
    assert conduct._deadline_s == CONDUCT_DEADLINE_S
    assert persona._deadline_s == main.PERSONA_TURN_DEADLINE_S
    assert conduct.prompt_version == "1.0.0"


def test_conduct_and_persona_share_the_persona_turn_budget() -> None:
    # Classifier then persona, in series, within the 20 s the persona alone had:
    # plus up to 8 s for the guard reads and signing, inside the client's 25 s
    # and the gateway's 30 s turn deadline. Owner, 2026-12-10: 8 s and 12 s.
    assert (CONDUCT_DEADLINE_S, main.PERSONA_TURN_DEADLINE_S) == (8, 12)
    assert CONDUCT_DEADLINE_S + main.PERSONA_TURN_DEADLINE_S == PERSONA_DEADLINE_S
    assert CONDUCT_DEADLINE_S + main.PERSONA_TURN_DEADLINE_S + 8 <= 30
    assert 0 < CONDUCT_DEADLINE_S < main.PERSONA_TURN_DEADLINE_S


def test_a_bad_conduct_prompt_stops_startup_before_any_cloud_client(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], no_cloud: list[str]
) -> None:
    def refuse() -> None:
        raise PromptError("manifest.toml: conduct: sha256 does not match conduct.txt")

    monkeypatch.setattr(conduct_adapter, "load_conduct_prompt", refuse)

    with pytest.raises(PromptError):
        start(monkeypatch, env)
    assert no_cloud == []


def test_settings_never_show_the_key(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    settings = main.Settings()
    assert KEY_TEXT not in repr(settings) and KEY_TEXT not in str(settings)
    assert main.Settings.model_config.get("env_file") is None


# --- Speech settings and client logging (#20 A3/A4, T6, T9) -------------------


@pytest.mark.parametrize(
    "name", ["GOOGLE_SDK_PYTHON_LOGGING_SCOPE", "GRPC_TRACE", "GRPC_VERBOSITY"]
)
def test_t6_startup_refuses_client_debug_logging_variables(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    name: str,
) -> None:
    env[name] = "synthetic-debug-value"
    with pytest.raises(ValueError) as caught:
        start(monkeypatch, env)
    assert name in str(caught.value)
    assert "synthetic-debug-value" not in str(caught.value)
    assert no_cloud == []


def test_t6_an_empty_debug_variable_is_still_refused(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], no_cloud: list[str]
) -> None:
    env["GRPC_TRACE"] = ""
    with pytest.raises(ValueError, match="GRPC_TRACE"):
        start(monkeypatch, env)
    assert no_cloud == []


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("CST_SPEECH_LOCATION", "global"),
        ("CST_SPEECH_STT_HOST", "speech.googleapis.com"),
        ("CST_SPEECH_PROVIDER", "openai"),
        ("CST_SPEECH_PROVIDER", "deepgram"),  # no key
        ("CST_SPEECH_GOOGLE_VOICE", "en-US-Neural2-A"),
    ],
)
def test_t9_a_bad_speech_setting_stops_startup_before_any_cloud_client(
    monkeypatch: pytest.MonkeyPatch,
    env: dict[str, str],
    no_cloud: list[str],
    name: str,
    value: str,
) -> None:
    env[name] = value
    if name == "CST_SPEECH_GOOGLE_VOICE":
        env["CST_SPEECH_PROVIDER"] = "google"
    with pytest.raises(ValueError):
        start(monkeypatch, env)
    assert no_cloud == []


def test_the_enabled_speech_providers_are_built_once_at_startup(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    from tests.api_fakes import FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    built: list[object] = []
    real = main.speech_providers

    def spy(speech: Any) -> Any:
        providers = real(speech)
        built.append(providers)
        return providers

    monkeypatch.setattr(main, "speech_providers", spy)
    env["CST_SPEECH_PROVIDER"] = "google"
    app = start(monkeypatch, env)

    assert len(built) == 1
    assert list(app.state.speech_providers) == ["google"]


_SILENCED = textwrap.dedent(
    """
    import logging
    import sys

    from cst_session import main

    logging.basicConfig(level=logging.DEBUG, stream=sys.stdout)
    main.silence_vendor_loggers()
    main.silence_vendor_loggers()  # safe to repeat

    for name in ("google", "google.auth", "google.auth.transport.requests",
                 "urllib3", "urllib3.connectionpool", "grpc", "grpc._channel"):
        logging.getLogger(name).critical("CANARY %s", name)
    logging.getLogger("cst_session.probe").warning("probe")

    for name in main.SILENCED_LOGGERS:
        logger = logging.getLogger(name)
        assert logger.propagate is False, name
        assert logger.level > logging.CRITICAL, name
        assert sum(isinstance(h, logging.NullHandler) for h in logger.handlers) == 1
    """
)


def test_t6_client_loggers_write_nothing_after_startup_silencing() -> None:
    # A subprocess, so this run's global logging config is untouched.
    result = subprocess.run(
        [sys.executable, "-c", _SILENCED],
        cwd=Path(__file__).resolve().parents[1],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert "CANARY" not in result.stdout + result.stderr
    assert "probe" in result.stdout + result.stderr


# --- Bench registration (#20 A7, T2) --------------------------------------------

BENCH_PATHS = ("/v1/sessions/speech-bench/clips", "/v1/sessions/speech-bench/turns")


def bench_env(env: dict[str, str], project: str = main.BENCH_PROJECT) -> dict[str, str]:
    return {
        **env,
        "CST_PROJECT_ID": project,
        "CST_SPEECH_BENCH": "enabled",
        "CST_SPEECH_BENCH_PROVIDERS": '["google"]',
    }


def paths(app: Any) -> set[str]:
    return {getattr(route, "path", "") for route in app.routes}


def test_t2_the_bench_outside_the_dev_project_stops_startup(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], no_cloud: list[str]
) -> None:
    with pytest.raises(ValueError) as caught:
        start(monkeypatch, bench_env(env, project="cst-synthetic-01"))
    assert str(caught.value) == "The speech bench runs only in the development project."
    assert no_cloud == []


def test_t2_the_bench_in_the_dev_project_adds_both_guarded_routes(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    from tests.api_fakes import FakeAuth, FakeStore
    from tests.test_session_access import route_inventory

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    app = start(monkeypatch, bench_env(env))

    assert paths(app) >= set(BENCH_PATHS)
    assert {("POST", path) for path in BENCH_PATHS} <= route_inventory(app)


@pytest.mark.parametrize("bench", [None, "disabled", ""])
def test_t2_with_the_bench_off_its_paths_do_not_exist(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str], bench: str | None
) -> None:
    from fastapi.testclient import TestClient

    from tests.api_fakes import TOKEN, FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    values = bench_env(env)
    if bench is None:
        del values["CST_SPEECH_BENCH"]
    else:
        values["CST_SPEECH_BENCH"] = bench
    app = start(monkeypatch, values)

    assert paths(app).isdisjoint(BENCH_PATHS)
    client = TestClient(app, raise_server_exceptions=False)
    for path in BENCH_PATHS:
        response = client.post(
            path, json={}, headers={"Authorization": f"Bearer {TOKEN}"}
        )
        assert response.status_code == 404


# --- Voice turn registration (#219) ------------------------------------------------

VOICE_PATH = "/v1/sessions/voice-turns"


def test_with_a_speech_provider_the_guarded_voice_route_exists(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    from tests.api_fakes import FakeAuth, FakeStore
    from tests.test_session_access import route_inventory

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    app = start(
        monkeypatch,
        {**env, "CST_SPEECH_PROVIDER": "google", "CST_PROJECT_ID": main.BENCH_PROJECT},
    )

    assert ("POST", VOICE_PATH) in route_inventory(app)


def test_outside_the_dev_project_the_voice_route_does_not_exist(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    # Owner decision 2026-12-13 "Dev + test accounts only": live audio goes to
    # Google only in the development project until #115 confirms the terms.
    from tests.api_fakes import FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    app = start(monkeypatch, {**env, "CST_SPEECH_PROVIDER": "google"})

    assert env["CST_PROJECT_ID"] != main.BENCH_PROJECT
    assert VOICE_PATH not in paths(app)


def test_without_a_speech_provider_the_voice_path_does_not_exist(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    from fastapi.testclient import TestClient

    from tests.api_fakes import TOKEN, FakeAuth, FakeStore

    monkeypatch.setattr(main, "identity", lambda _: (FakeAuth(), FakeStore()))
    values = {key: value for key, value in env.items() if key != "CST_SPEECH_PROVIDER"}
    monkeypatch.delenv("CST_SPEECH_PROVIDER", raising=False)
    app = start(monkeypatch, values)

    assert VOICE_PATH not in paths(app)
    client = TestClient(app, raise_server_exceptions=False)
    response = client.post(
        VOICE_PATH, json={}, headers={"Authorization": f"Bearer {TOKEN}"}
    )
    assert response.status_code == 404
