"""Access tokens for Google APIs from Application Default Credentials (T6).

Shared by the persona adapter and the Google speech adapter, so both use one
token seam. The token is refreshed in the caller's worker thread under a lock,
only when it is no longer valid. It never reaches a message, a log or a
``repr``: every failure raises ``TokenUnavailable`` with a fixed message.
"""

import threading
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
