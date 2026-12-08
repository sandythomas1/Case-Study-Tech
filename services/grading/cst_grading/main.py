"""Health and local readiness shell only; no grading route, auth or live transport (#35)."""

from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Final

from cst_session.scenarios.catalogue import CatalogueError, load_catalogue
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.telemetry import TelemetryConfig

from cst_grading.contracts import ConfigurationError, load_anchors, scenario_bytes
from cst_grading.privacy import configure_logging

from .content_free_log import ContentFreeErrors

# FastAPI's native OpenTelemetry stays off in every signal (#39, DAT-7).
NO_TELEMETRY: Final[TelemetryConfig] = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}

_PROMPT_PATH: Final = Path(__file__).with_name("prompts").joinpath("grader.v1.txt")
_SCENARIO_IDS: Final = ("routine_intake", "resistant_client", "crisis_risk")


def _check_local_contracts() -> bool:
    """Verify local immutable contracts and prompt without any network or cloud call."""
    try:
        configure_logging()
        load_anchors()
        catalogue = load_catalogue()
        if {s.id for s in catalogue.scenarios} != set(_SCENARIO_IDS):
            return False
        for scenario_id in _SCENARIO_IDS:
            scenario_bytes(scenario_id)
        prompt = _PROMPT_PATH.read_bytes()
        return bool(prompt.decode("utf-8").strip())
    except (ConfigurationError, CatalogueError, OSError, UnicodeDecodeError):
        return False


def create_app() -> FastAPI:
    """Build the liveness/local-readiness shell without exposing a grading route."""
    app = FastAPI(
        title="CaseStudy Tech Grading Service",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        telemetry=NO_TELEMETRY,
    )
    app.add_middleware(ContentFreeErrors)

    @app.middleware("http")
    async def no_store_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", response_model=None)
    def ready() -> JSONResponse:
        if not _check_local_contracts():
            return JSONResponse(
                {
                    "status": "not_ready",
                    "live_grading_enabled": False,
                    "numerical_scoring_enabled": False,
                },
                status_code=503,
            )
        return JSONResponse(
            {
                "status": "ready",
                "live_grading_enabled": False,
                "numerical_scoring_enabled": False,
            },
            status_code=200,
        )

    return app


def app_factory() -> FastAPI:
    configure_logging()
    if not _check_local_contracts():
        raise ConfigurationError()
    return create_app()
