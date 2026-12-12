"""In-service caller check for ``POST /v1/grade`` (AG-7, #68).

Cloud Run IAM already limits who may invoke the grading service to the
session service account. This module checks the caller again inside the
service, so a misconfigured IAM binding alone cannot open grading to anyone
else.

A request passes only with exactly one ``Authorization: Bearer <ID token>``
header whose token is an RS256 JWT signed by one of Google's current OAuth2
keys, issued by ``accounts.google.com``, unexpired, for this service's own
URL as the audience (``CST_GRADING_AUDIENCE``), and either with
``sub == CST_SESSION_INVOKER_ID`` (the session account's unique id) or with
``email == CST_SESSION_INVOKER`` and ``email_verified`` true.

Two headers, one checked (C1). The session sends the same ID token in
``X-Serverless-Authorization``, which Cloud Run IAM checks and may forward
with its signature replaced by ``SIGNATURE_REMOVED_BY_GOOGLE``, and in
``Authorization``, which Cloud Run forwards unchanged. Only ``Authorization``
is read here, always with full RS256 signature verification. There is no
fallback to ``X-Serverless-Authorization``, and a token whose signature
segment is missing or ``SIGNATURE_REMOVED_BY_GOOGLE`` is refused outright.

Signature, ``iat``/``exp`` and audience checks use ``google.auth.jwt.decode``.
Google's signing certificates are fetched with httpx, cached for the
``max-age`` Google sends (bounded), refetched at most once a minute for an
unknown key id, and kept for a bounded grace period if a refresh fails. After
a failed fetch no new fetch is tried for ``RETRY_AFTER_FAILURE_S``, so during an
outage requests get the stale set (or a fixed refusal) at once instead of each
waiting on the fetch timeout under the lock.

Every refusal is a fixed code: no token, claim or certificate text reaches a
message, a log line or a ``repr``.
"""

import asyncio
import json
import os
import re
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Final, Literal, Protocol

import httpx

GOOGLE_CERTS_URL: Final = "https://www.googleapis.com/oauth2/v1/certs"
# Google documents both forms for ID tokens it signs.
GOOGLE_ISSUERS: Final = frozenset({"accounts.google.com", "https://accounts.google.com"})
CLOCK_SKEW_S: Final = 10
MAX_AUTHORIZATION_CHARS: Final = 8192
MAX_CERTS_BYTES: Final = 64 * 1024
MAX_CERTS: Final = 16
CERTS_TIMEOUT_S: Final = 5.0
DEFAULT_CACHE_S: Final = 3600
MIN_CACHE_S: Final = 60
MAX_CACHE_S: Final = 24 * 3600
# An unknown key id may mean Google rotated keys; refetch at most this often.
MIN_REFRESH_INTERVAL_S: Final = 60
# A failed refresh keeps the last good certificates this long past expiry, so a
# short outage of the certificate endpoint does not fail every grading request.
STALE_GRACE_S: Final = 6 * 3600
# After a failed fetch, wait this long before trying again (negative cache).
RETRY_AFTER_FAILURE_S: Final = 60
# Cloud Run's marker for a token whose signature it removed.
REMOVED_SIGNATURE: Final = "SIGNATURE_REMOVED_BY_GOOGLE"

AUDIENCE_ENV: Final = "CST_GRADING_AUDIENCE"
INVOKER_ID_ENV: Final = "CST_SESSION_INVOKER_ID"
INVOKER_EMAIL_ENV: Final = "CST_SESSION_INVOKER"

_TOKEN = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", re.ASCII)
_KEY_ID = re.compile(r"[A-Za-z0-9_-]{1,128}", re.ASCII)
_MAX_AGE = re.compile(r"(?:^|[,\s])max-age=([0-9]{1,9})(?:$|[,\s])", re.ASCII)
_CERT_PREFIX: Final = "-----BEGIN CERTIFICATE-----"
# A Cloud Run service URL: https, a run.app host, no port, path, query or fragment.
_AUDIENCE = re.compile(r"https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.run\.app",
                       re.ASCII)
_INVOKER_ID = re.compile(r"[0-9]{1,32}", re.ASCII)
_INVOKER_EMAIL = re.compile(r"[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]"
                            r"\.iam\.gserviceaccount\.com", re.ASCII)


class CallerRejected(Exception):
    """The request is refused. ``status`` and ``code`` are fixed values."""

    def __init__(self, status: Literal[401, 403], code: str) -> None:
        super().__init__(code)
        self.status = status
        self.code = code


def unauthenticated() -> CallerRejected:
    return CallerRejected(401, "unauthenticated")


def caller_not_allowed() -> CallerRejected:
    return CallerRejected(403, "caller_not_allowed")


class CertsUnavailable(Exception):
    """Google's signing certificates could not be obtained. The message is fixed."""

    def __init__(self) -> None:
        super().__init__("certs_unavailable")


class SettingsInvalid(ValueError):
    """Settings are missing or malformed. Names the variables, never their values."""

    def __init__(self, names: Sequence[str]) -> None:
        super().__init__("grading_settings_invalid: " + ",".join(names))
        self.names = tuple(names)


@dataclass(frozen=True, repr=False)
class CallerPolicy:
    """Who may call ``/v1/grade``: this service's audience and the session identity."""

    audience: str = field(repr=False)
    invoker_id: str = field(repr=False)
    invoker_email: str = field(repr=False)

    def __repr__(self) -> str:
        return "CallerPolicy()"

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> "CallerPolicy":
        """All three settings are required and must have the expected shape."""
        env = os.environ if environ is None else environ
        checks = ((AUDIENCE_ENV, _AUDIENCE), (INVOKER_ID_ENV, _INVOKER_ID),
                  (INVOKER_EMAIL_ENV, _INVOKER_EMAIL))
        bad = [name for name, pattern in checks
               if pattern.fullmatch(env.get(name, "")) is None]
        if bad:
            raise SettingsInvalid(bad)
        return cls(audience=env[AUDIENCE_ENV], invoker_id=env[INVOKER_ID_ENV],
                   invoker_email=env[INVOKER_EMAIL_ENV])

    def allows(self, claims: Mapping[str, object]) -> bool:
        if claims.get("sub") == self.invoker_id:
            return True
        return claims.get("email") == self.invoker_email and claims.get("email_verified") is True


class CertSource(Protocol):
    async def certs(self, *, refresh: bool = False) -> Mapping[str, str]:
        """Key id to PEM certificate. Raises ``CertsUnavailable``."""
        ...


class GoogleCerts:
    """Google's OAuth2 signing certificates, cached under a lock."""

    def __init__(self, *, transport: httpx.AsyncBaseTransport | None = None,
                 clock: Callable[[], float] = time.monotonic,
                 url: str = GOOGLE_CERTS_URL) -> None:
        self._url = url
        self._clock = clock
        self._lock = asyncio.Lock()
        self._certs: Mapping[str, str] | None = None
        self._fetched_at = 0.0
        self._expires_at = 0.0
        self._failed_at: float | None = None
        self._client = httpx.AsyncClient(transport=transport, trust_env=False,
                                         follow_redirects=False, verify=True,
                                         timeout=httpx.Timeout(CERTS_TIMEOUT_S))

    def __repr__(self) -> str:
        return "GoogleCerts()"

    async def certs(self, *, refresh: bool = False) -> Mapping[str, str]:
        async with self._lock:
            now = self._clock()
            cached = self._certs
            if cached is not None:
                fresh = now < self._expires_at
                recently = now - self._fetched_at < MIN_REFRESH_INTERVAL_S
                if (fresh and not refresh) or (refresh and fresh and recently):
                    return cached
            if self._failed_at is not None and now - self._failed_at < RETRY_AFTER_FAILURE_S:
                return self._stale(now)
            try:
                certs, max_age = await self._fetch()
            except CertsUnavailable:
                self._failed_at = now
                return self._stale(now)
            self._certs = certs
            self._fetched_at = now
            self._expires_at = now + max_age
            self._failed_at = None
            return certs

    def _stale(self, now: float) -> Mapping[str, str]:
        """The last good set while inside the grace period, else ``CertsUnavailable``."""
        if self._certs is not None and now < self._expires_at + STALE_GRACE_S:
            return self._certs
        raise CertsUnavailable()

    async def _fetch(self) -> tuple[Mapping[str, str], int]:
        try:
            async with self._client.stream("GET", self._url) as response:
                if response.status_code != 200:
                    raise CertsUnavailable()
                raw = bytearray()
                async for chunk in response.aiter_bytes():
                    raw += chunk
                    if len(raw) > MAX_CERTS_BYTES:
                        raise CertsUnavailable()
                max_age = _max_age(response.headers.get_list("cache-control"))
            return _parse_certs(bytes(raw)), max_age
        except CertsUnavailable:
            raise
        except Exception:  # noqa: BLE001 -- transport/parse details never surface
            raise CertsUnavailable() from None

    async def aclose(self) -> None:
        await self._client.aclose()


def _max_age(values: Sequence[str]) -> int:
    for value in values:
        match = _MAX_AGE.search(value.lower())
        if match is not None:
            return min(max(int(match.group(1)), MIN_CACHE_S), MAX_CACHE_S)
    return DEFAULT_CACHE_S


def _parse_certs(raw: bytes) -> Mapping[str, str]:
    payload = json.loads(raw)
    if (not isinstance(payload, dict) or not 0 < len(payload) <= MAX_CERTS
            or not all(isinstance(k, str) and _KEY_ID.fullmatch(k) for k in payload)
            or not all(isinstance(v, str) and v.startswith(_CERT_PREFIX) for v in payload.values())):
        raise CertsUnavailable()
    return dict(payload)


class CallerVerifier:
    """Checks the ``Authorization`` headers of one request against a ``CallerPolicy``."""

    def __init__(self, policy: CallerPolicy, certs: CertSource) -> None:
        self._policy = policy
        self._certs = certs

    def __repr__(self) -> str:
        return "CallerVerifier()"

    async def verify(self, authorization: Sequence[str]) -> None:
        """Return only for the allowed caller; otherwise raise ``CallerRejected``.

        ``authorization`` is every ``Authorization`` header value of the request;
        ``X-Serverless-Authorization`` is never passed here.

        Raises ``CertsUnavailable`` when no signing certificate can be obtained.
        """
        # Imported here so the module imports without the auth stack loaded.
        from google.auth import exceptions, jwt

        token = _bearer(authorization)
        try:
            header = jwt.decode_header(token)
        except (exceptions.GoogleAuthError, ValueError, TypeError):
            raise unauthenticated() from None
        if not isinstance(header, dict) or header.get("alg") != "RS256":
            raise unauthenticated()
        key_id = header.get("kid")
        if not isinstance(key_id, str):
            raise unauthenticated()
        certs = await self._certs.certs()
        if key_id not in certs:
            certs = await self._certs.certs(refresh=True)
        if key_id not in certs:
            raise unauthenticated()
        try:
            claims = jwt.decode(token, certs={key_id: certs[key_id]},
                                audience=self._policy.audience,
                                clock_skew_in_seconds=CLOCK_SKEW_S)
        except (exceptions.GoogleAuthError, ValueError, TypeError):
            raise unauthenticated() from None
        if not isinstance(claims, dict) or claims.get("iss") not in GOOGLE_ISSUERS:
            raise unauthenticated()
        if not self._policy.allows(claims):
            raise caller_not_allowed()


def _bearer(authorization: Sequence[str]) -> str:
    if len(authorization) != 1 or len(authorization[0]) > MAX_AUTHORIZATION_CHARS:
        raise unauthenticated()
    scheme, _, token = authorization[0].partition(" ")
    if scheme.lower() != "bearer" or _TOKEN.fullmatch(token) is None:
        raise unauthenticated()
    if token.rsplit(".", 1)[1] == REMOVED_SIGNATURE:
        raise unauthenticated()
    return token
