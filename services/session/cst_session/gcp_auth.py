"""Tokens from Application Default Credentials (T6, #68 AG-7).

``AdcTokenSource`` gives access tokens for Google APIs, shared by the persona
adapter and the Google speech adapter, so both use one token seam.
``IdTokenSource`` gives the service's ID token for one audience, which the
grading client sends to the private grading service. Each token is refreshed in
the caller's worker thread under a lock, only when it is no longer valid. It
never reaches a message, a log or a ``repr``: every failure raises
``TokenUnavailable`` with a fixed message.
"""

import threading
from collections.abc import Callable
from typing import Any, Final, Protocol

CLOUD_PLATFORM_SCOPE: Final = "https://www.googleapis.com/auth/cloud-platform"


class TokenUnavailable(Exception):
    """No access token could be obtained. The message is fixed."""

    def __init__(self) -> None:
        super().__init__("token_unavailable")


class TokenSource(Protocol):
    def token(self) -> str:
        """A valid access token. Blocking; raises ``TokenUnavailable``."""
        ...


class AdcTokenSource:
    """Application Default Credentials, loaded on first use and refreshed when invalid."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._credentials: Any = None

    def __repr__(self) -> str:
        return "AdcTokenSource()"

    def token(self) -> str:
        # Imported here so the module imports without the auth stack loaded.
        import google.auth
        import google.auth.exceptions
        import google.auth.transport.requests

        with self._lock:
            try:
                if self._credentials is None:
                    self._credentials, _ = google.auth.default(
                        scopes=[CLOUD_PLATFORM_SCOPE]
                    )
                if not self._credentials.valid:
                    self._credentials.refresh(google.auth.transport.requests.Request())
                token = self._credentials.token
            except (google.auth.exceptions.GoogleAuthError, OSError, ValueError):
                raise TokenUnavailable() from None
        if not isinstance(token, str) or not token:
            raise TokenUnavailable()
        return token


def _adc_id_token_credentials(audience: str) -> Any:
    """ID-token credentials for ``audience`` from ADC (the metadata server on Cloud Run)."""
    import google.auth.transport.requests
    import google.oauth2.id_token

    return google.oauth2.id_token.fetch_id_token_credentials(
        audience, request=google.auth.transport.requests.Request()
    )


class IdTokenSource:
    """The service's ID token for one audience, the grading service URL (#68, AG-7).

    The credentials are fetched on first use and refreshed only when no longer
    valid, under a lock, in the caller's worker thread. Every failure raises a
    ``TokenUnavailable`` with no cause or context, so neither the audience nor
    a token can reach a message, a traceback or a log.
    """

    def __init__(
        self,
        audience: str,
        credentials_for: Callable[[str], Any] = _adc_id_token_credentials,
    ) -> None:
        self._audience = audience
        self._credentials_for = credentials_for
        self._lock = threading.Lock()
        self._credentials: Any = None

    def __repr__(self) -> str:
        return "IdTokenSource()"

    def token(self) -> str:
        import google.auth.exceptions
        import google.auth.transport.requests

        token: object = None
        with self._lock:
            try:
                if self._credentials is None:
                    self._credentials = self._credentials_for(self._audience)
                if not self._credentials.valid:
                    self._credentials.refresh(google.auth.transport.requests.Request())
                token = self._credentials.token
            except (google.auth.exceptions.GoogleAuthError, OSError, ValueError):
                token = None
        # Raised outside the except block, so it chains nothing.
        if not isinstance(token, str) or not token:
            raise TokenUnavailable()
        return token
