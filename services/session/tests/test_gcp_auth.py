"""The token seams: ADC access tokens (#20 A1) and ID tokens for the grader (#68 A1).

The persona adapter's own token tests stay in ``test_agent_platform.py`` and
pass unchanged, so the first tests only pin where the seam lives.

``IdTokenSource`` gets the session service's ID token for one audience, the
grading service URL (AG-7). It is fetched once, refreshed only when no longer
valid, under a lock, and never reaches a message, a log or a ``repr``.
"""

import threading
from dataclasses import dataclass, field
from typing import Any

import google.auth.exceptions
import pytest

from cst_session import gcp_auth
from cst_session.gcp_auth import IdTokenSource, TokenUnavailable
from cst_session.persona import agent_platform

AUDIENCE = "https://grading-123456789012.us-central1.run.app"
SECRET_TOKEN = "synthetic-id-token-6d2e"


def test_the_persona_adapter_uses_the_shared_token_seam() -> None:
    assert agent_platform.AdcTokenSource is gcp_auth.AdcTokenSource
    assert agent_platform.TokenUnavailable is gcp_auth.TokenUnavailable
    assert agent_platform.TokenSource is gcp_auth.TokenSource


def test_the_token_error_message_is_fixed() -> None:
    assert str(gcp_auth.TokenUnavailable()) == "token_unavailable"


def test_the_scope_is_cloud_platform_only() -> None:
    assert gcp_auth.CLOUD_PLATFORM_SCOPE == (
        "https://www.googleapis.com/auth/cloud-platform"
    )


# IdTokenSource (#68 A1, R1)


@dataclass
class FakeIdCredentials:
    token: str | None = SECRET_TOKEN
    valid: bool = True
    refreshes: int = 0
    refresh_error: BaseException | None = None
    token_after_refresh: str | None = SECRET_TOKEN

    def refresh(self, request: object) -> None:
        self.refreshes += 1
        if self.refresh_error is not None:
            raise self.refresh_error
        self.token = self.token_after_refresh
        self.valid = True


@dataclass
class Factory:
    credentials: FakeIdCredentials = field(default_factory=FakeIdCredentials)
    error: BaseException | None = None
    audiences: list[str] = field(default_factory=list)

    def __call__(self, audience: str) -> Any:
        self.audiences.append(audience)
        if self.error is not None:
            raise self.error
        return self.credentials


def test_the_id_token_is_fetched_once_for_the_audience_and_cached() -> None:
    factory = Factory()
    source = IdTokenSource(AUDIENCE, credentials_for=factory)

    assert source.token() == SECRET_TOKEN
    assert source.token() == SECRET_TOKEN

    assert factory.audiences == [AUDIENCE]
    assert factory.credentials.refreshes == 0


def test_an_expired_id_token_is_refreshed_once() -> None:
    factory = Factory(FakeIdCredentials(valid=False, token_after_refresh="fresh-1"))
    source = IdTokenSource(AUDIENCE, credentials_for=factory)

    assert source.token() == "fresh-1"
    assert source.token() == "fresh-1"
    assert factory.credentials.refreshes == 1


@pytest.mark.parametrize(
    "error",
    [
        google.auth.exceptions.DefaultCredentialsError(SECRET_TOKEN),
        google.auth.exceptions.TransportError(AUDIENCE),
        google.auth.exceptions.RefreshError(SECRET_TOKEN),
        OSError(AUDIENCE),
        ValueError(SECRET_TOKEN),
    ],
)
def test_a_credentials_failure_is_a_fixed_unchained_error(
    error: BaseException,
) -> None:
    for factory in (Factory(error=error), Factory(FakeIdCredentials(valid=False, refresh_error=error))):
        source = IdTokenSource(AUDIENCE, credentials_for=factory)

        with pytest.raises(TokenUnavailable) as caught:
            source.token()

        assert str(caught.value) == "token_unavailable"
        assert caught.value.__cause__ is None
        assert caught.value.__context__ is None


@pytest.mark.parametrize("token", [None, "", 42])
def test_a_missing_id_token_is_refused(token: Any) -> None:
    source = IdTokenSource(AUDIENCE, credentials_for=Factory(FakeIdCredentials(token=token)))

    with pytest.raises(TokenUnavailable):
        source.token()


def test_the_id_token_source_never_shows_its_audience_or_token() -> None:
    source = IdTokenSource(AUDIENCE, credentials_for=Factory())
    source.token()

    assert repr(source) == "IdTokenSource()"
    assert SECRET_TOKEN not in repr(source) and AUDIENCE not in str(source)


def test_concurrent_callers_fetch_the_credentials_once() -> None:
    factory = Factory()
    source = IdTokenSource(AUDIENCE, credentials_for=factory)
    barrier = threading.Barrier(8)
    tokens: list[str] = []

    def call() -> None:
        barrier.wait()
        tokens.append(source.token())

    threads = [threading.Thread(target=call) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert tokens == [SECRET_TOKEN] * 8
    assert factory.audiences == [AUDIENCE]


def test_the_default_factory_asks_google_auth_for_id_token_credentials(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import google.oauth2.id_token

    asked: list[str] = []

    def fetch(audience: str, request: object = None) -> FakeIdCredentials:
        asked.append(audience)
        return FakeIdCredentials()

    monkeypatch.setattr(google.oauth2.id_token, "fetch_id_token_credentials", fetch)

    assert IdTokenSource(AUDIENCE).token() == SECRET_TOKEN
    assert asked == [AUDIENCE]
