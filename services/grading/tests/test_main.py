"""FastAPI shell tests: health/local readiness only, no grading route, telemetry off."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from opentelemetry import _logs, metrics, trace

from cst_grading.contracts import ConfigurationError
from cst_grading.main import app_factory, create_app


def test_health_and_local_ready_with_no_grading_or_openapi_routes() -> None:
    app = app_factory()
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
