"""Production factory for the session service, using workload identity (FR-3, FR-5).

``app_factory`` checks every setting before it creates a cloud client: a
missing or malformed state-signing key, a persona or speech location outside
the closed host maps (``global`` included), a bad speech setting, or a client
debug-logging variable stops startup with a fixed message.

Client library loggers are silenced (T6, DAT-7): their debug output can carry
request bodies, headers and tokens. The speech bench routes exist only when
``CST_SPEECH_BENCH=enabled`` in the development project (T2).

Each student turn is assessed for conduct before the persona replies (#33,
POLICY SAF-1 to SAF-3): ``conduct_classifier`` builds the Agent Platform
classifier on the pinned persona model with its own versioned prompt (owner
decision 1A, 2026-12-10). A bad conduct prompt stops startup before any cloud
client is created. The classifier and the persona share the persona's former
20 s turn deadline, so the client and gateway timeouts sized for it still hold:
8 s for the classifier's token fetch and both of its hedged calls, and 12 s
for the persona (owner, 2026-12-10). A failed assessment is a retryable 503
``conduct_unavailable``.
"""

import logging
import os
from collections.abc import Mapping
from typing import TYPE_CHECKING, Final

import firebase_admin
from fastapi import FastAPI
from google.cloud import firestore
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from .api import checked_origins, create_app
from .bench import BENCH_PROJECT
from .conduct import ConductClassifier
from .conduct.agent_platform import CONDUCT_DEADLINE_S, AgentPlatformConduct
from .gcp_auth import AdcTokenSource, TokenSource
from .grading import UnavailableGrader
from .identity.firebase import FirebaseIdentity
from .identity.store import FirestoreAccess
from .lifecycle import Sessions, SystemClock
from .persona.agent_platform import PERSONA_DEADLINE_S, AgentPlatformPersona
from .scenarios import load_catalogue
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
# The conduct assessment runs first in the same turn, so the persona gets what is
# left of the 20 s the persona alone used to have. The client's 25 s turn timeout
# and the gateway's 30 s deadline were sized for that 20 s. 20 - 8 = 12 s.
PERSONA_TURN_DEADLINE_S: Final = PERSONA_DEADLINE_S - CONDUCT_DEADLINE_S


class Settings(BaseSettings):
    # No .env file: the signing key comes only from the runtime environment,
    # which Cloud Run fills from Secret Manager.
    model_config = SettingsConfigDict(
        env_prefix="CST_", extra="ignore", hide_input_in_errors=True
    )
    project_id: str
    persona_model: str
    agent_platform_location: str
    state_signing_key: SecretStr
    allowed_origins: tuple[str, ...] = ()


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


def sessions(settings: Settings) -> Sessions:
    """The lifecycle with its production adapters. Opens no connection."""
    codec = StateCodec(
        decode_signing_key(settings.state_signing_key.get_secret_value())
    )
    tokens = AdcTokenSource()
    persona = AgentPlatformPersona(
        project=settings.project_id,
        location=settings.agent_platform_location,
        model=settings.persona_model,
        tokens=tokens,
        deadline_s=PERSONA_TURN_DEADLINE_S,
    )
    return Sessions(
        catalogue=load_catalogue(),
        prompts=load_prompts(),
        codec=codec,
        persona=persona,
        grader=UnavailableGrader(),
        conduct=conduct_classifier(settings, tokens),
        clock=SystemClock(),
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
    return app
