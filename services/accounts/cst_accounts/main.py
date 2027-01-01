"""Production factory and deletion-job entrypoint using workload identity."""

import re
from datetime import UTC, datetime

import firebase_admin
from fastapi import FastAPI
from google.cloud import firestore
from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from .api import create_app
from .content_free_log import log_error, log_event
from .deletion import process_deletions
from .domain import UID_PATTERN, AccountStore, UserRemover
from .firebase import FirebaseIdentity, FirebaseUsers
from .store import FirestoreAccounts


class JobSettings(BaseSettings):
    """All the deletion job needs. It is never given the identity API key (#104)."""

    model_config = SettingsConfigDict(
        env_prefix="CST_", env_file=".env", extra="ignore", hide_input_in_errors=True
    )
    project_id: str


class Settings(JobSettings):
    identity_api_key: SecretStr = Field(min_length=1)
    request_uri: str
    allowed_origins: tuple[str, ...] = ()
    # The one admin Firebase UID (#73), set by Terraform. Empty means no admin: every
    # admin call is refused. A malformed value stops the revision from starting (TM-2).
    admin_uid: str = ""

    @field_validator("admin_uid")
    @classmethod
    def _admin_uid_shape(cls, value: str) -> str:
        if not value.strip():
            return ""
        # Exact, never normalized: the comparison in api.py is exact too.
        if re.fullmatch(UID_PATTERN, value) is None:
            raise ValueError("admin_uid is not a valid UID")
        return value


def _firebase_app(settings: JobSettings) -> firebase_admin.App:
    try:
        app = firebase_admin.get_app("cst-accounts")
    except ValueError:
        app = firebase_admin.initialize_app(
            options={"projectId": settings.project_id}, name="cst-accounts"
        )
    if app.project_id != settings.project_id:
        raise ValueError(
            "The configured Firebase application belongs to another project."
        )
    return app


def dependencies(settings: Settings) -> tuple[FirebaseIdentity, FirestoreAccounts]:
    return FirebaseIdentity(
        _firebase_app(settings),
        settings.identity_api_key.get_secret_value(),
        settings.request_uri,
    ), FirestoreAccounts(firestore.Client(project=settings.project_id))


def job_dependencies(settings: JobSettings) -> tuple[FirebaseUsers, FirestoreAccounts]:
    return FirebaseUsers(_firebase_app(settings)), FirestoreAccounts(
        firestore.Client(project=settings.project_id)
    )


def app_factory() -> FastAPI:
    settings = Settings()
    auth, store = dependencies(settings)
    if not settings.admin_uid:
        # Once per start, without the value. Student routes are unaffected.
        log_event("admin_not_configured", severity="WARNING")
    return create_app(
        auth, store, settings.allowed_origins, admin_uid=settings.admin_uid or None
    )


def run_sweep(users: UserRemover, store: AccountStore, now: datetime) -> int:
    """Run one deletion sweep, log its counts and return the job's exit code."""
    try:
        result = process_deletions(users, store, now)
    except Exception as exc:  # noqa: BLE001 - a traceback could carry a UID or email
        log_error("account_deletion_sweep_crashed", exc, code="sweep_crashed")
        return 1
    unhealthy = bool(result["failed"] or result["overdue"])
    # Counts only. infra/accounts/main.tf metrics filter on these keys.
    log_event(
        "account_deletion_sweep",
        severity="ERROR" if unhealthy else "INFO",
        completed=result["completed"],
        failed=result["failed"],
        overdue=result["overdue"],
    )
    return 1 if unhealthy else 0


if __name__ == "__main__":
    users, store = job_dependencies(JobSettings())
    raise SystemExit(run_sweep(users, store, datetime.now(UTC)))
