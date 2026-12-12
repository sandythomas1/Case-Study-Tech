"""App tests: local shell routes, production startup settings, telemetry off (#35, #68)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from opentelemetry import _logs, metrics, trace

from cst_grading.caller import SettingsInvalid
from cst_grading.contracts import ConfigurationError
from cst_grading.main import GRADE_PATH, app_factory, create_app

LIVE_ENV = {
    "CST_PROJECT_ID": "synthetic-project",
    "CST_AGENT_PLATFORM_LOCATION": "us",
    "CST_GRADER_MODEL": "gemini-4-argon",
    "CST_GRADING_AUDIENCE": "https://grading-abc123def4-uc.a.run.app",
    "CST_SESSION_INVOKER_ID": "112233445566778899001",
    "CST_SESSION_INVOKER": "cst-session@synthetic-project.iam.gserviceaccount.com",
}


def _live_env(monkeypatch: pytest.MonkeyPatch, **overrides: str | None) -> None:
    for name, value in (LIVE_ENV | overrides).items():
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)


def test_health_and_local_ready_with_no_grading_or_openapi_routes() -> None:
    app = create_app()
    paths = {getattr(route, "path", None) for route in app.routes}
    assert "/health" in paths
    assert "/ready" in paths
    assert not any("grade" in (p or "") or "handoff" in (p or "") for p in paths)
    assert app.openapi_url is None

    client = TestClient(app)
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert health.headers["cache-control"] == "no-store"

    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json() == {
        "status": "ready",
        "live_grading_enabled": False,
        "numerical_scoring_enabled": False,
    }
    assert ready.headers["cache-control"] == "no-store"


def test_ready_returns_503_when_local_contracts_fail(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("cst_grading.main._check_local_contracts", lambda: False)
    client = TestClient(create_app())
    ready = client.get("/ready")
    assert ready.status_code == 503
    assert ready.json()["status"] == "not_ready"
    assert ready.json()["live_grading_enabled"] is False

    with pytest.raises(ConfigurationError):
        app_factory()


def test_app_factory_with_every_setting_exposes_the_grade_route(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _live_env(monkeypatch)
    app = app_factory()
    paths = {getattr(route, "path", None) for route in app.routes}
    assert GRADE_PATH in paths
    assert app.openapi_url is None
    ready = TestClient(app).get("/ready")
    assert ready.status_code == 200
    assert ready.json()["live_grading_enabled"] is True
    assert ready.json()["numerical_scoring_enabled"] is False


@pytest.mark.parametrize("missing", sorted(LIVE_ENV))
def test_app_factory_refuses_to_start_without_a_setting(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    _live_env(monkeypatch, **{missing: None})
    with pytest.raises(SettingsInvalid) as refused:
        app_factory()
    assert refused.value.names == (missing,)
    for value in LIVE_ENV.values():
        assert value not in str(refused.value)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("CST_GRADING_AUDIENCE", "http://grading-abc123def4-uc.a.run.app"),
        ("CST_GRADING_AUDIENCE", "https://grading-abc123def4-uc.a.run.app/"),
        ("CST_GRADING_AUDIENCE", "https://evil.example.com"),
        ("CST_SESSION_INVOKER_ID", "cst-session"),
        ("CST_SESSION_INVOKER", "someone@gmail.com"),
    ],
)
def test_app_factory_refuses_malformed_caller_settings(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    _live_env(monkeypatch, **{name: value})
    with pytest.raises(SettingsInvalid) as refused:
        app_factory()
    assert refused.value.names == (name,)
    assert value not in str(refused.value)


@pytest.mark.parametrize(
    ("name", "value"),
    [("CST_AGENT_PLATFORM_LOCATION", "global"), ("CST_GRADER_MODEL", "gemini-other")],
)
def test_app_factory_refuses_an_unpinned_provider(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    _live_env(monkeypatch, **{name: value})
    with pytest.raises(ValueError, match="^grading_endpoint_invalid$"):
        app_factory()


def test_native_telemetry_stays_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(trace, "get_tracer_provider", trace.NoOpTracerProvider)
    monkeypatch.setattr(metrics, "get_meter_provider", metrics.NoOpMeterProvider)
    monkeypatch.setattr(_logs, "get_logger_provider", _logs.NoOpLoggerProvider)
    monkeypatch.setenv("FASTAPI_OTEL_AUTO_CONFIGURE", "true")

    app = create_app()
    telemetry: Any = app._native_telemetry  # type: ignore[attr-defined]
    assert telemetry.enabled() is False
    assert {
        key: telemetry.config[key]
        for key in ("tracing", "metrics", "logs", "operation_spans", "auto_configure")
    } == {
        "tracing": False,
        "metrics": False,
        "logs": False,
        "operation_spans": False,
        "auto_configure": False,
    }


def test_unhandled_exception_uses_content_free_500_without_echoing_message(
    capsys: pytest.CaptureFixture[str],
) -> None:
    app = create_app()

    @app.get("/boom")
    def boom() -> dict[str, str]:
        raise RuntimeError("CANARY-SENSITIVE-TRANSCRIPT-TURN")

    client = TestClient(app, raise_server_exceptions=False)
    response = client.get("/boom")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error."}
    captured = capsys.readouterr()
    assert "CANARY-SENSITIVE-TRANSCRIPT-TURN" not in response.text
    assert "CANARY-SENSITIVE-TRANSCRIPT-TURN" not in captured.out
    assert "CANARY-SENSITIVE-TRANSCRIPT-TURN" not in captured.err
