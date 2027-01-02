"""Production factory for the session service, using workload identity (FR-3, FR-5).

``app_factory`` checks every setting before it creates a cloud client: a
missing or malformed state-signing key, a persona or speech location outside
the closed host maps (``global`` included), a bad speech setting, or a client
debug-logging variable stops startup with a fixed message.

Client library loggers are silenced (T6, DAT-7): their debug output can carry
request bodies, headers and tokens. The speech bench routes exist only when
``CST_SPEECH_BENCH=enabled`` in the development project (T2).

Each student turn is assessed for conduct before any persona reply is used
(#33, POLICY SAF-1 to SAF-3): ``conduct_classifier`` builds the Agent Platform
classifier on the pinned persona model with its own versioned prompt (owner
decision 1A, 2026-12-10). A bad conduct prompt stops startup before any cloud
client is created. The classifier and the persona share the persona's former
20 s turn deadline, so the client and gateway timeouts sized for it still hold:
8 s for the classifier's token fetch and both of its hedged calls, and 12 s
for the persona (owner, 2026-12-10). On a spoken turn the two run together and
need less (#287). A failed assessment is a retryable 503
``conduct_unavailable``.

Live grading (#68, R10) is switched on by ``CST_GRADING_RECORDS_DATABASE``
alone (Lead decision, 2026-12-11), because the deployed service already sets
``CST_GRADING_URL``:

- Not set: today's behaviour exactly. ``UnavailableGrader``, no grading record,
  any ``CST_GRADING_URL`` ignored, and startup logs ``live_grading_disabled``.
- Set: it must name a Firestore database, and ``CST_GRADING_URL`` and
  ``CST_GRADING_AUDIENCE`` must both be set, equal and a Cloud Run service
  URL, or startup stops. Then end calls the grading service through
  ``HttpGrader`` with the service's ID token for that audience, and keeps the
  grading record in that database. Startup logs ``live_grading_enabled``.
"""

import logging
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Final, Literal

import firebase_admin
from fastapi import FastAPI
from google.cloud import firestore
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from .api import checked_origins, create_app
from .bench import BENCH_PROJECT
from .conduct import ConductClassifier
from .conduct.agent_platform import CONDUCT_DEADLINE_S, AgentPlatformConduct
from .content_free_log import log_event
from .gcp_auth import AdcTokenSource, IdTokenSource, TokenSource
from .grading import GraderPort, GradingRecords, UnavailableGrader
from .grading_client import (
    DEFAULT_MAX_IN_FLIGHT,
    DEFAULT_TIMEOUT_S,
    GradingConfigError,
    HttpGrader,
    checked_grading_url,
)
from .grading_record import FirestoreGradingRecords
from .identity.firebase import FirebaseIdentity
from .identity.store import FirestoreAccess
from .lifecycle import Sessions, SystemClock
from .persona.agent_platform import (
    PERSONA_DEADLINE_S,
    AgentPlatformPersona,
    PersonaConfigError,
)
from .scenarios import Catalogue, load_catalogue
from .scenarios.prompts import load_prompts
from .state import StateCodec, decode_signing_key

if TYPE_CHECKING:
    from .speech import SpeechProvider
    from .speech.adapters.factory import SpeechSettings

FIREBASE_APP_NAME = "cst-session"
# httpx logs each request URL at INFO. The URL names the project and model,
# and a client log line is not written through the content-free helper.
QUIET_LOGGERS = ("httpx", "httpcore")
# Google client, HTTP and gRPC loggers. Their debug output includes request
# bodies, headers and tokens, so they log nothing at all.
SILENCED_LOGGERS: Final = ("google", "google.auth", "urllib3", "grpc")
# Each of these turns on a client library's own debug logging, outside the
# logging config, so startup refuses them instead of trying to undo them.
REFUSED_DEBUG_ENV: Final = (
    "GOOGLE_SDK_PYTHON_LOGGING_SCOPE",
    "GRPC_TRACE",
    "GRPC_VERBOSITY",
)
_SILENT_LEVEL: Final = logging.CRITICAL + 1
# On a text turn the conduct assessment runs first, so the persona gets what is
# left of the 20 s the persona alone used to have. A spoken turn overlaps the two
# and keeps the same limits (#287). The client's 25 s turn timeout
# and the gateway's 30 s deadline were sized for that 20 s. 20 - 8 = 12 s.
PERSONA_TURN_DEADLINE_S: Final = PERSONA_DEADLINE_S - CONDUCT_DEADLINE_S
# A Firestore database id: lowercase letters, digits and hyphens. "(default)"
# never matches, so the grading record cannot land in the default database.
_DATABASE_ID = re.compile(r"[a-z][a-z0-9-]{2,61}[a-z0-9]", re.ASCII)


class Settings(BaseSettings):
    # No .env file: the signing key comes only from the runtime environment,
    # which Cloud Run fills from Secret Manager.
    model_config = SettingsConfigDict(
        env_prefix="CST_", extra="ignore", hide_input_in_errors=True
    )
    project_id: str
    persona_model: str
    agent_platform_location: str
    # The switch between the two personas (#296). The endpoint is read only for tuned.
    persona_backend: Literal["prompted", "tuned"] = "prompted"
    persona_tuned_endpoint: str | None = None
    state_signing_key: SecretStr
    allowed_origins: tuple[str, ...] = ()
    # Live grading (#68). CST_GRADING_RECORDS_DATABASE is the switch (R10).
    grading_records_database: str | None = None
    grading_url: str | None = None
    grading_audience: str | None = None
    # Below the session's 180 s Cloud Run timeout (infra/session-grading, AD-3).
    grading_timeout_seconds: float = Field(default=DEFAULT_TIMEOUT_S, gt=0, le=170)
    grading_max_in_flight: int = Field(default=DEFAULT_MAX_IN_FLIGHT, ge=1, le=100)


@dataclass(frozen=True, slots=True)
class LiveGrading:
    """Checked live-grading settings."""

    url: str
    records_database: str
    timeout_s: float
    max_in_flight: int


def live_grading(settings: Settings) -> LiveGrading | None:
    """The live-grading settings, ``None`` when off, or raise ``GradingConfigError``.

    Messages name the settings, never their values.
    """
    database = settings.grading_records_database
    if database is None:
        return None
    if _DATABASE_ID.fullmatch(database) is None:
        raise GradingConfigError(
            "CST_GRADING_RECORDS_DATABASE is not a Firestore database id."
        )
    url, audience = settings.grading_url, settings.grading_audience
    if url is None or audience is None:
        raise GradingConfigError(
            "Live grading needs CST_GRADING_URL and CST_GRADING_AUDIENCE."
        )
    checked_grading_url(url)
    if audience != url:
        raise GradingConfigError("CST_GRADING_AUDIENCE must equal CST_GRADING_URL.")
    return LiveGrading(
        url=url,
        records_database=database,
        timeout_s=settings.grading_timeout_seconds,
        max_in_flight=settings.grading_max_in_flight,
    )


def grading_records(settings: Settings, grading: LiveGrading) -> GradingRecords:
    """The grading record on its named database. Builds no client until first use."""
    project = settings.project_id
    database = grading.records_database

    def client_for_database() -> Any:
        return firestore.Client(project=project, database=database)

    return FirestoreGradingRecords(client_for_database)


def grading_ports(settings: Settings) -> tuple[GraderPort, GradingRecords | None]:
    """The grader and the grading record. Raises ``GradingConfigError``. No connection."""
    grading = live_grading(settings)
    if grading is None:
        return UnavailableGrader(), None
    grader = HttpGrader(
        url=grading.url,
        tokens=IdTokenSource(grading.url),
        timeout_s=grading.timeout_s,
        max_in_flight=grading.max_in_flight,
    )
    return grader, grading_records(settings, grading)


def tuned_endpoint(settings: Settings, catalogue: Catalogue) -> str | None:
    """The tuned persona's endpoint, or ``None`` for the prompted persona (#296).

    Only the development project may use a tuned model. Using it anywhere else
    needs Google's confirmation on retention and the owner's decision at the
    release gate (#70). One persona serves every scenario, and the crisis
    client stays untuned, so the two are never on together
    (``persona-fine-tuning.md``).
    """
    if settings.persona_backend == "prompted":
        return None
    if settings.project_id != BENCH_PROJECT:
        raise PersonaConfigError(
            "CST_PERSONA_BACKEND=tuned is allowed only in the development project."
        )
    if not settings.persona_tuned_endpoint:
        raise PersonaConfigError(
            "CST_PERSONA_BACKEND=tuned needs CST_PERSONA_TUNED_ENDPOINT."
        )
    if any(scenario.crisis for scenario in catalogue.library()):
        raise PersonaConfigError(
            "CST_PERSONA_BACKEND=tuned is refused while a crisis scenario is released."
        )
    return settings.persona_tuned_endpoint


def conduct_classifier(settings: Settings, tokens: TokenSource) -> ConductClassifier:
    """The production conduct classifier: the pinned persona model on Agent Platform.

    Loads and checks the conduct prompt, so a bad prompt stops startup. Opens
    no connection.
    """
    return AgentPlatformConduct(
        project=settings.project_id,
        location=settings.agent_platform_location,
        model=settings.persona_model,
        tokens=tokens,
    )


def quiet_client_loggers() -> None:
    for name in QUIET_LOGGERS:
        logging.getLogger(name).setLevel(logging.WARNING)


def refuse_debug_logging_env(environ: Mapping[str, str] = os.environ) -> None:
    """Stop startup if any client debug-logging variable is set. Names only, no values."""
    found = [name for name in REFUSED_DEBUG_ENV if name in environ]
    if found:
        raise ValueError(
            "Unset " + ", ".join(found) + ": client debug logging is not allowed."
        )


def silence_vendor_loggers() -> None:
    """Keep the Google, HTTP and gRPC client loggers quiet (T6, DAT-7).

    The same treatment as the ``websockets`` logger in the speech adapters:
    a level above CRITICAL, no propagation to the root handlers, and a
    ``NullHandler`` so nothing falls back to ``lastResort``. Speech calls
    Google over REST with httpx, so the client SDK log sinks are not loaded.
    Safe to call more than once.
    """
    for name in SILENCED_LOGGERS:
        logger = logging.getLogger(name)
        logger.setLevel(_SILENT_LEVEL)
        logger.propagate = False
        if not any(isinstance(h, logging.NullHandler) for h in logger.handlers):
            logger.addHandler(logging.NullHandler())


def speech_settings() -> "SpeechSettings":
    """The speech settings, read from the environment only.

    Imported here, so importing the app loads no speech code.
    """
    from .speech.adapters.factory import SpeechSettings

    return SpeechSettings()


def speech_providers(speech: "SpeechSettings") -> Mapping[str, "SpeechProvider"]:
    """The enabled speech providers, built once. Opens no connection."""
    from .speech.adapters.factory import build_speech_providers

    return build_speech_providers(speech)


def refuse_bench_outside_dev(speech: "SpeechSettings", project_id: str) -> None:
    """The bench is a development tool: any other project stops startup (T2)."""
    if speech.bench_enabled and project_id != BENCH_PROJECT:
        raise ValueError("The speech bench runs only in the development project.")


def add_bench_routes(
    app: FastAPI,
    lifecycle: Sessions,
    speech: "SpeechSettings",
    providers: Mapping[str, "SpeechProvider"],
) -> None:
    """Add the bench routes, behind the approval guard, when the bench is on.

    With the bench off the routes do not exist, so their paths return 404.
    """
    if not speech.bench_enabled:
        return
    from .bench.routes import register_bench_routes

    listed: dict[str, SpeechProvider] = {
        name: providers[name] for name in speech.bench_providers
    }
    register_bench_routes(app, lifecycle, listed, guard=app.state.approval_guard)


def add_voice_routes(
    app: FastAPI,
    lifecycle: Sessions,
    speech: "SpeechSettings",
    providers: Mapping[str, "SpeechProvider"],
) -> None:
    """Add the live voice turn route (#219), behind the approval guard.

    Only when a speech provider is selected (``CST_SPEECH_PROVIDER``), and only
    in the development project: live microphone audio is approved there for
    test accounts speaking scripted, synthetic lines, until the Google terms
    are confirmed (#115; owner decision 2026-12-13, "Dev + test accounts
    only"). Anywhere else the route does not exist, so its path returns 404.
    """
    if speech.provider is None:
        return
    if speech.project_id != BENCH_PROJECT:
        log_event("voice_turns_disabled", severity="WARNING")
        return
    from .voice import register_voice_routes

    register_voice_routes(
        app, lifecycle, providers[speech.provider], guard=app.state.approval_guard
    )


def sessions(settings: Settings) -> Sessions:
    """The lifecycle with its production adapters. Opens no connection."""
    codec = StateCodec(
        decode_signing_key(settings.state_signing_key.get_secret_value())
    )
    grader, records = grading_ports(settings)
    catalogue = load_catalogue()
    tokens = AdcTokenSource()
    persona = AgentPlatformPersona(
        project=settings.project_id,
        location=settings.agent_platform_location,
        model=settings.persona_model,
        tokens=tokens,
        deadline_s=PERSONA_TURN_DEADLINE_S,
        tuned_endpoint=tuned_endpoint(settings, catalogue),
    )
    return Sessions(
        catalogue=catalogue,
        prompts=load_prompts(),
        codec=codec,
        persona=persona,
        grader=grader,
        conduct=conduct_classifier(settings, tokens),
        clock=SystemClock(),
        records=records,
    )


def identity(settings: Settings) -> tuple[FirebaseIdentity, FirestoreAccess]:
    try:
        app = firebase_admin.get_app(FIREBASE_APP_NAME)
    except ValueError:
        app = firebase_admin.initialize_app(
            options={"projectId": settings.project_id}, name=FIREBASE_APP_NAME
        )
    if app.project_id != settings.project_id:
        raise ValueError(
            "The configured Firebase application belongs to another project."
        )
    return FirebaseIdentity(app), FirestoreAccess(
        firestore.Client(project=settings.project_id)
    )


def app_factory() -> FastAPI:
    refuse_debug_logging_env()
    silence_vendor_loggers()
    settings = Settings()
    # Everything that can refuse a setting runs before any cloud client exists.
    lifecycle = sessions(settings)
    speech = speech_settings()
    refuse_bench_outside_dev(speech, settings.project_id)
    providers = speech_providers(speech)
    origins = checked_origins(settings.allowed_origins)
    quiet_client_loggers()
    auth, store = identity(settings)
    app = create_app(auth, store, lifecycle, origins)
    app.state.speech_providers = providers
    add_bench_routes(app, lifecycle, speech, providers)
    add_voice_routes(app, lifecycle, speech, providers)
    log_event(
        "live_grading_enabled" if lifecycle.live_grading else "live_grading_disabled"
    )
    log_event(f"persona_backend_{settings.persona_backend}")
    return app
