"""The network transport for the Google speech adapter: ``httpx`` over REST (#20, D-1).

One pooled ``httpx.AsyncClient`` keeps TLS setup out of each turn's latency
(PA-2). The client verifies TLS, follows no redirect and ignores proxy and CA
settings from the environment, and a request may only reach the two pinned
``us`` hosts (T9, T11). The access token comes from the ``TokenSource`` seam
and travels only in the ``Authorization`` header.

Every library failure becomes ``ProviderUnavailableError`` or
``ProviderTimeoutError``, raised ``from None`` with a fixed message, so no
library error, URL or vendor body crosses the speech interface (T6, L1).
"""

import asyncio
from collections.abc import Mapping
from typing import Final

import httpx

from cst_session.gcp_auth import TokenSource, TokenUnavailable
from cst_session.speech.adapters.google import STT_HOSTS, TTS_HOSTS
from cst_session.speech.errors import ProviderTimeoutError, ProviderUnavailableError

# A 2,000-character reply is a few minutes of 24 kHz audio, base64 in JSON.
MAX_RESPONSE_BYTES: Final = 16 * 1024 * 1024
CONNECT_TIMEOUT_S: Final = 5.0
READ_TIMEOUT_S: Final = 10.0

_ALLOWED_PREFIXES: Final = tuple(
    f"{host}/" for host in (*STT_HOSTS.values(), *TTS_HOSTS.values())
)
_UNAVAILABLE: Final = "speech provider is unavailable"


class HttpxGoogleTransport:
    """A ``GoogleTransport`` over ``httpx``. Call ``aclose`` on shutdown."""

    def __init__(
        self,
        tokens: TokenSource,
        transport: httpx.AsyncBaseTransport | None = None,
        quota_project: str | None = None,
    ) -> None:
        self._tokens = tokens
        # Only the owner-run clip script sets this: user credentials need a
        # quota project, and the service account does not.
        self._quota_project = quota_project
        self._client = httpx.AsyncClient(
            transport=transport,
            follow_redirects=False,
            trust_env=False,
            verify=True,
            timeout=httpx.Timeout(READ_TIMEOUT_S, connect=CONNECT_TIMEOUT_S),
        )

    def __repr__(self) -> str:
        return "HttpxGoogleTransport()"

    async def aclose(self) -> None:
        await self._client.aclose()

    async def post_json(
        self, url: str, body: Mapping[str, object]
    ) -> tuple[int, bytes | None]:
        """The status and, for a 2xx only, the body up to the cap.

        Any other status gives ``None``: a failed call's body is never read.
        """
        if not url.startswith(_ALLOWED_PREFIXES):
            raise ValueError("only the pinned speech hosts may be called")
        try:
            token = await asyncio.to_thread(self._tokens.token)
        except TokenUnavailable:
            raise ProviderUnavailableError(_UNAVAILABLE) from None
        try:
            return await self._post(url, body, token)
        except httpx.TimeoutException:
            raise ProviderTimeoutError("speech provider timed out") from None
        except httpx.HTTPError:
            raise ProviderUnavailableError(_UNAVAILABLE) from None

    async def _post(
        self, url: str, body: Mapping[str, object], token: str
    ) -> tuple[int, bytes | None]:
        headers = {"Authorization": f"Bearer {token}"}
        if self._quota_project is not None:
            headers["x-goog-user-project"] = self._quota_project
        async with self._client.stream(
            "POST", url, json=dict(body), headers=headers
        ) as response:
            if not 200 <= response.status_code < 300:
                return response.status_code, None
            chunks: list[bytes] = []
            size = 0
            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > MAX_RESPONSE_BYTES:
                    raise ProviderUnavailableError(
                        "speech provider returned too much data"
                    )
                chunks.append(chunk)
            return response.status_code, b"".join(chunks)
