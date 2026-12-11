"""FastAPI's built-in OpenTelemetry stays off (#39, T4, threat model T1, AG-3).

FastAPI turns native tracing, metrics and logs on by default, and its logs
record validation failures and unhandled exception messages, which can carry
turn text. It is a no-op only while no OpenTelemetry provider is configured.
The owner decided on 2026-12-03 to turn it off in both services.

The test installs a configured (no-op) provider for traces, metrics and logs,
so FastAPI would record if it were on. A plain ``FastAPI()`` under the same
providers is the control that the providers count as configured. It also
holds with ``FASTAPI_OTEL_AUTO_CONFIGURE=true``.

The same file runs in every service and builds that service's app.
"""

from importlib import import_module
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from opentelemetry import _logs, metrics, trace

SERVICE = Path(__file__).resolve().parents[1].name


def service_app() -> FastAPI:
    if SERVICE == "session":
        app = import_module("tests.api_fakes").api().client.app
    else:
        fakes = import_module("test_accounts")
        api = import_module("cst_accounts.api")
        app = api.create_app(fakes.FakeAuth(), fakes.FakeStore())
    assert isinstance(app, FastAPI)
    return app


@pytest.fixture
def configured_providers(monkeypatch: pytest.MonkeyPatch) -> None:
    """Global providers that FastAPI treats as configured."""
    monkeypatch.setattr(trace, "get_tracer_provider", trace.NoOpTracerProvider)
    monkeypatch.setattr(metrics, "get_meter_provider", metrics.NoOpMeterProvider)
    monkeypatch.setattr(_logs, "get_logger_provider", _logs.NoOpLoggerProvider)


def native_telemetry(app: FastAPI) -> Any:
    # FastAPI has no public accessor for its native telemetry state.
    return app._native_telemetry  # type: ignore[attr-defined]


def test_a_default_app_would_record_under_configured_providers(
    configured_providers: None,
) -> None:
    assert native_telemetry(FastAPI()).enabled() is True


def test_the_service_app_records_nothing_under_configured_providers(
    configured_providers: None,
) -> None:
    assert native_telemetry(service_app()).enabled() is False


def test_every_telemetry_signal_and_auto_configure_are_off(
    configured_providers: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FASTAPI_OTEL_AUTO_CONFIGURE", "true")

    config = native_telemetry(service_app()).config

    assert {
        key: config[key]
        for key in ("tracing", "metrics", "logs", "operation_spans", "auto_configure")
    } == {
        "tracing": False,
        "metrics": False,
        "logs": False,
        "operation_spans": False,
        "auto_configure": False,
    }
    assert config["tracer_provider"] is None
    assert config["meter_provider"] is None
    assert config["logger_provider"] is None
