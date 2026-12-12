"""Google certificate cache and caller policy (AG-7, #68). No network: httpx.MockTransport."""

import asyncio
import json
from collections.abc import Callable

import httpx
import pytest

from cst_grading.caller import (
    DEFAULT_CACHE_S,
    GOOGLE_CERTS_URL,
    MAX_CACHE_S,
    MAX_CERTS_BYTES,
    MIN_CACHE_S,
    MIN_REFRESH_INTERVAL_S,
    RETRY_AFTER_FAILURE_S,
    STALE_GRACE_S,
    CallerPolicy,
    CertsUnavailable,
    GoogleCerts,
)

CERT = "-----BEGIN CERTIFICATE-----\nMIIsynthetic\n-----END CERTIFICATE-----\n"


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Server:
    def __init__(self, *, max_age: str | None = "max-age=3600") -> None:
        self.requests: list[httpx.Request] = []
        self.status = 200
        self.body: bytes = json.dumps({"kid-a": CERT}).encode()
        self.max_age = max_age
        self.error: Exception | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        headers = {"cache-control": f"public, {self.max_age}"} if self.max_age else {}
        return httpx.Response(self.status, content=self.body, headers=headers)


def certs_for(server: Server, clock: Clock) -> GoogleCerts:
    return GoogleCerts(transport=httpx.MockTransport(server.handler), clock=clock)


def run(source: GoogleCerts, *, refresh: bool = False) -> object:
    return asyncio.run(source.certs(refresh=refresh))


def test_fetches_google_certs_once_and_caches_for_max_age() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)
    assert run(source) == {"kid-a": CERT}
    clock.now += 3599
    run(source)
    assert len(server.requests) == 1
    assert str(server.requests[0].url) == GOOGLE_CERTS_URL
    assert "authorization" not in server.requests[0].headers
    clock.now += 2
    run(source)
    assert len(server.requests) == 2


@pytest.mark.parametrize(
    ("header", "expected"),
    [(None, DEFAULT_CACHE_S), ("max-age=1", MIN_CACHE_S), ("max-age=999999999", MAX_CACHE_S),
     ("no-cache", DEFAULT_CACHE_S)],
)
def test_cache_lifetime_is_bounded(header: str | None, expected: int) -> None:
    server, clock = Server(max_age=header), Clock()
    source = certs_for(server, clock)
    run(source)
    clock.now += expected - 1
    run(source)
    assert len(server.requests) == 1
    clock.now += 1
    run(source)
    assert len(server.requests) == 2


def test_refresh_for_an_unknown_key_is_rate_limited() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)
    run(source)
    run(source, refresh=True)
    assert len(server.requests) == 1
    clock.now += MIN_REFRESH_INTERVAL_S
    run(source, refresh=True)
    assert len(server.requests) == 2


def test_concurrent_callers_share_one_fetch() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)

    async def many() -> None:
        await asyncio.gather(*(source.certs() for _ in range(10)))

    asyncio.run(many())
    assert len(server.requests) == 1


def test_failed_refresh_keeps_last_good_certs_for_a_bounded_grace() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)
    run(source)
    server.status = 500
    clock.now += 3600 + STALE_GRACE_S - 1
    assert run(source) == {"kid-a": CERT}
    clock.now += 1
    with pytest.raises(CertsUnavailable):
        run(source)


def test_after_a_failed_fetch_stale_certs_are_served_without_refetching() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)
    run(source)
    server.status = 500
    clock.now += 3600
    assert run(source) == {"kid-a": CERT}
    assert len(server.requests) == 2
    for _ in range(5):
        clock.now += (RETRY_AFTER_FAILURE_S - 1) / 5
        assert run(source) == {"kid-a": CERT}
        assert run(source, refresh=True) == {"kid-a": CERT}
    assert len(server.requests) == 2
    clock.now += 1
    assert run(source) == {"kid-a": CERT}
    assert len(server.requests) == 3
    server.status = 200
    clock.now += RETRY_AFTER_FAILURE_S
    run(source)
    assert len(server.requests) == 4
    clock.now += 1
    run(source)
    assert len(server.requests) == 4


def test_with_no_certs_a_failed_fetch_refuses_at_once_for_the_retry_window() -> None:
    server, clock = Server(), Clock()
    server.status = 503
    source = certs_for(server, clock)
    with pytest.raises(CertsUnavailable):
        run(source)
    clock.now += RETRY_AFTER_FAILURE_S - 1
    with pytest.raises(CertsUnavailable):
        run(source)
    assert len(server.requests) == 1
    server.status = 200
    clock.now += 1
    assert run(source) == {"kid-a": CERT}
    assert len(server.requests) == 2


def test_requests_during_an_outage_do_not_queue_behind_the_fetch_timeout() -> None:
    server, clock = Server(), Clock()
    source = certs_for(server, clock)
    run(source)
    server.error = httpx.ConnectTimeout("synthetic")
    clock.now += 3600

    async def many() -> list[object]:
        return await asyncio.gather(*(source.certs() for _ in range(20)))

    assert all(c == {"kid-a": CERT} for c in asyncio.run(many()))
    assert len(server.requests) == 2


def _set(attribute: str, value: object) -> Callable[[Server], None]:
    return lambda server: setattr(server, attribute, value)


@pytest.mark.parametrize(
    "breaks",
    [
        _set("status", 500),
        _set("status", 302),
        _set("error", httpx.ConnectError("synthetic")),
        _set("body", b"not json"),
        _set("body", b"[]"),
        _set("body", b"{}"),
        _set("body", json.dumps({"kid-a": "not a cert"}).encode()),
        _set("body", json.dumps({"bad kid!": CERT}).encode()),
        _set("body", json.dumps({f"k{i}": CERT for i in range(17)}).encode()),
        _set("body", b" " * (MAX_CERTS_BYTES + 1)),
    ],
    ids=["5xx", "redirect", "connect", "not_json", "list", "empty", "not_pem", "bad_kid",
         "too_many", "too_large"],
)
def test_bad_certificate_responses_are_a_fixed_error(breaks: Callable[[Server], None]) -> None:
    server, clock = Server(), Clock()
    breaks(server)
    with pytest.raises(CertsUnavailable) as raised:
        run(certs_for(server, clock))
    assert str(raised.value) == "certs_unavailable"
    assert raised.value.__cause__ is None
    assert len(server.requests) == 1


def test_reprs_never_show_values() -> None:
    policy = CallerPolicy(audience="https://grading-abc123def4-uc.a.run.app",
                          invoker_id="112233445566778899001",
                          invoker_email="cst-session@synthetic-project.iam.gserviceaccount.com")
    assert repr(policy) == "CallerPolicy()"
    assert repr(GoogleCerts()) == "GoogleCerts()"


def test_policy_accepts_unique_id_or_verified_email_only() -> None:
    policy = CallerPolicy(audience="https://grading-abc123def4-uc.a.run.app",
                          invoker_id="1122", invoker_email="cst-session@p.iam.gserviceaccount.com")
    assert policy.allows({"sub": "1122"})
    assert policy.allows({"sub": "9", "email": "cst-session@p.iam.gserviceaccount.com",
                          "email_verified": True})
    assert not policy.allows({"sub": 1122})
    assert not policy.allows({"sub": "9", "email": "cst-session@p.iam.gserviceaccount.com"})
    assert not policy.allows({"sub": "9", "email": "cst-session@p.iam.gserviceaccount.com",
                              "email_verified": "true"})
    assert not policy.allows({"sub": "9", "email": "CST-SESSION@p.iam.gserviceaccount.com",
                              "email_verified": True})
