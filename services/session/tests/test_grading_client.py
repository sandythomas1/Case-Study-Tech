"""The HTTP grader client (#68 A2, R1, R6, R7, threat model T4, T5, T7).

Every path runs against ``httpx.MockTransport``, so nothing leaves the machine.
A failure of any kind is one ``GradingUnavailable`` with a fixed message and
no chained error, because an httpx error carries the URL and its request
carries the transcript.
"""

import asyncio
import copy
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
import pytest

from cst_session.gcp_auth import TokenUnavailable
from cst_session.grading import GradingFailure, GradingUnavailable
from cst_session.grading_client import (
    MAX_REPORT_BYTES,
    GradingConfigError,
    HttpGrader,
    checked_grading_url,
)
from cst_session.handoff import CompletedSession, encode_handoff, validate_handoff
from tests.handoff_fixtures import routine

URL = "https://grading-123456789012.us-central1.run.app"
REPORTS = Path(__file__).resolve().parents[3] / "report" / "fixtures" / "v2"
ID_TOKEN = "synthetic-id-token-grader-7c11"
SENTINEL = "SENTINEL-68-grading-client-9f3a"


def live_report(name: str = "scored-standard.json") -> dict[str, Any]:
    """A committed v2 fixture as the live grader would send it: not synthetic."""
    report: dict[str, Any] = json.loads((REPORTS / name).read_text(encoding="utf-8"))
    report["synthetic"] = False
    return report


def session() -> CompletedSession:
    payload = routine()
    payload["turns"][0]["text"] = f"I said {SENTINEL} today."
    return validate_handoff(payload)


@dataclass
class FakeTokens:
    token_value: str = ID_TOKEN
    failure: bool = False
    calls: int = 0

    def token(self) -> str:
        self.calls += 1
        if self.failure:
            raise TokenUnavailable()
        return self.token_value


@dataclass
class Server:
    """A scripted grading service: one handler per call, in order."""

    handlers: list[Callable[[httpx.Request], httpx.Response]]
    requests: list[httpx.Request] = field(default_factory=list)
    bodies: list[bytes] = field(default_factory=list)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        self.bodies.append(request.content)
        handler = self.handlers[min(len(self.requests), len(self.handlers)) - 1]
        return handler(request)


def ok(report: object) -> Callable[[httpx.Request], httpx.Response]:
    body = json.dumps(report).encode()
    return lambda request: httpx.Response(200, content=body)


def grader(
    server: Server | Callable[[httpx.Request], httpx.Response],
    tokens: FakeTokens | None = None,
    **kwargs: Any,
) -> HttpGrader:
    return HttpGrader(
        url=URL,
        tokens=tokens or FakeTokens(),
        transport=httpx.MockTransport(server),
        **kwargs,
    )


def grade(client: HttpGrader, completed: CompletedSession | None = None) -> Any:
    return asyncio.run(client.grade(completed or session()))


def failed(client: HttpGrader) -> GradingUnavailable:
    with pytest.raises(GradingUnavailable) as caught:
        grade(client)
    error = caught.value
    assert str(error) == "grading_unavailable"
    assert error.args == ("grading_unavailable",)
    assert error.__cause__ is None and error.__context__ is None
    assert SENTINEL not in repr(error) and URL not in repr(error)
    return error


# The request (R1, AG-7)


def test_r1_posts_the_encoded_handoff_with_the_id_token_to_the_grade_route() -> None:
    server = Server([ok(live_report())])
    completed = session()

    report = grade(grader(server), completed)

    assert report == live_report()
    (request,) = server.requests
    assert request.method == "POST"
    assert str(request.url) == f"{URL}/v1/grade"
    assert request.url.query == b""
    # Cloud Run IAM checks X-Serverless-Authorization; Authorization then
    # reaches the grading service unchanged for its own check (AG-7).
    assert request.headers.get_list("x-serverless-authorization") == [
        f"Bearer {ID_TOKEN}"
    ]
    assert request.headers.get_list("authorization") == [f"Bearer {ID_TOKEN}"]
    assert request.headers["content-type"] == "application/json"
    assert server.bodies == [encode_handoff(completed)]


def test_r7_a_failed_report_from_the_grader_is_still_a_report() -> None:
    failure = live_report("failed-grading.json")

    assert grade(grader(Server([ok(failure)]))) == failure


def test_r7_a_failed_report_without_a_scenario_is_refused() -> None:
    # Grading's failure_report carries the scenario, so every report must.
    failure = live_report("failed-grading.json")
    del failure["scenario"]

    error = failed(grader(Server([ok(failure)])))

    assert error.failure is GradingFailure.BAD_RESPONSE


def test_the_client_never_follows_redirects_or_reads_the_environment() -> None:
    client = grader(Server([ok(live_report())]))

    assert client._client.follow_redirects is False
    assert client._client._trust_env is False


def test_t4_a_redirect_is_a_failure_and_is_not_followed() -> None:
    server = Server(
        [lambda r: httpx.Response(307, headers={"Location": "https://x.example/v1/grade"})]
    )

    error = failed(grader(server))

    assert error.failure is GradingFailure.HTTP_ERROR
    assert error.status_code == 307
    assert len(server.requests) == 1


# The URL (T4)


@pytest.mark.parametrize(
    "url",
    [
        "https://grading-123456789012.us-central1.run.app",
        "https://grading-1.europe-west4.run.app",
    ],
)
def test_t4_a_cloud_run_service_url_is_accepted(url: str) -> None:
    assert checked_grading_url(url) == url


@pytest.mark.parametrize(
    "url",
    [
        "",
        "http://grading-123456789012.us-central1.run.app",
        "https://grading-123456789012.us-central1.run.app/",
        "https://grading-123456789012.us-central1.run.app/v1/grade",
        "https://grading-123456789012.us-central1.run.app:8443",
        "https://grading-123456789012.us-central1.run.app?x=1",
        "https://grading-123456789012.us-central1.run.app#x",
        "https://user@grading-123456789012.us-central1.run.app",
        "https://grading-123456789012.us-central1.run.app.evil.example",
        "https://evil.example/grading-123456789012.us-central1.run.app",
        "https://grading-abcdefghij-uc.a.run.app",
        "https://grading-12ab.us-central1.run.app",
        "https://grading-123456789012.run.app",
        "https://session-123456789012.us-central1.run.app",
        "https://cst-grading-123456789012.us-central1.run.app",
        "https://gradingx-123456789012.us-central1.run.app",
        "https://grading.example.com",
        "https://localhost",
        "https://169.254.169.254",
        "https://GRADING-123456789012.us-central1.run.app",
        "https://grading-123456789012.us-central1.run.app\n",
    ],
)
def test_t4_any_other_url_stops_startup_without_showing_it(url: str) -> None:
    with pytest.raises(GradingConfigError) as caught:
        checked_grading_url(url)
    assert str(caught.value) == (
        "CST_GRADING_URL is not the grading Cloud Run service URL."
    )
    with pytest.raises(GradingConfigError):
        HttpGrader(url=url, tokens=FakeTokens())


@pytest.mark.parametrize(("timeout_s", "slots"), [(0, 10), (-1, 10), (130, 0)])
def test_a_non_positive_timeout_or_capacity_is_refused(
    timeout_s: float, slots: int
) -> None:
    with pytest.raises(GradingConfigError):
        HttpGrader(url=URL, tokens=FakeTokens(), timeout_s=timeout_s, max_in_flight=slots)


# Failures (R7): each is grading_failed upstream, with a fixed code for the log


@pytest.mark.parametrize("status", [400, 401, 403, 404, 422, 500, 502, 503, 201, 204])
def test_r7_any_status_but_200_is_a_failure_and_its_body_is_not_read(
    status: int,
) -> None:
    server = Server(
        [lambda r: httpx.Response(status, content=f'{{"detail":"{SENTINEL}"}}'.encode())]
    )

    error = failed(grader(server))

    assert error.failure is GradingFailure.HTTP_ERROR
    assert error.status_code == status


def test_r7_a_timeout_is_a_failure() -> None:
    async def slow(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(5)
        return httpx.Response(200, json=live_report())

    client = HttpGrader(
        url=URL, tokens=FakeTokens(), timeout_s=0.05, transport=httpx.MockTransport(slow)
    )

    assert failed(client).failure is GradingFailure.TIMEOUT


def test_r7_an_httpx_timeout_is_a_failure() -> None:
    def timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout(f"{URL} {SENTINEL}", request=request)

    assert failed(grader(timeout)).failure is GradingFailure.TIMEOUT


def test_r7_a_read_error_is_a_failure_and_is_not_retried() -> None:
    def broken(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadError(f"{URL} {SENTINEL}", request=request)

    server = Server([broken, ok(live_report())])

    assert failed(grader(server)).failure is GradingFailure.UNREACHABLE
    assert len(server.requests) == 1


def test_r6_a_connect_error_is_retried_once_within_the_same_call() -> None:
    def refused(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"{URL} {SENTINEL}", request=request)

    server = Server([refused, ok(live_report())])

    assert grade(grader(server)) == live_report()
    assert len(server.requests) == 2
    assert server.bodies[0] == server.bodies[1]


def test_r6_a_second_connect_error_is_a_failure_with_no_third_try() -> None:
    def refused(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"{URL} {SENTINEL}", request=request)

    server = Server([refused, refused, ok(live_report())])

    assert failed(grader(server)).failure is GradingFailure.UNREACHABLE
    assert len(server.requests) == 2


def test_r7_no_token_is_a_failure_and_sends_nothing() -> None:
    server = Server([ok(live_report())])

    error = failed(grader(server, FakeTokens(failure=True)))

    assert error.failure is GradingFailure.AUTH
    assert server.requests == []


def test_t7_an_oversized_response_is_a_failure() -> None:
    report = live_report()
    report["padding"] = "x" * MAX_REPORT_BYTES

    assert failed(grader(Server([ok(report)]))).failure is GradingFailure.TOO_LARGE


def test_t7_a_streamed_response_stops_at_the_cap() -> None:
    sent: list[int] = []

    async def endless() -> Any:
        for _ in range(1_000):
            sent.append(1)
            yield b"x" * 16_384

    def streaming(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=endless())

    assert failed(grader(streaming)).failure is GradingFailure.TOO_LARGE
    assert len(sent) <= MAX_REPORT_BYTES // 16_384 + 2


def bad_reports() -> list[tuple[str, Any]]:
    base = live_report()

    def changed(**fields: Any) -> dict[str, Any]:
        report = copy.deepcopy(base)
        report.update(fields)
        return report

    without_contract = copy.deepcopy(base)
    del without_contract["contract"]
    return [
        ("not json", b"not json"),
        ("array", b"[]"),
        ("string", b'"cst.report"'),
        ("nan", json.dumps(base).replace('"synthetic": false', '"synthetic": NaN').encode()),
        ("duplicate key", b'{"contract":"cst.report","contract":"cst.report"}'),
        ("no contract", without_contract),
        ("other contract", changed(contract="cst.history")),
        ("major 1", changed(contract_version="1.0.0")),
        ("major 3", changed(contract_version="3.0.0")),
        ("version not a string", changed(contract_version=2)),
        ("synthetic", changed(synthetic=True)),
        ("synthetic missing", {k: v for k, v in base.items() if k != "synthetic"}),
        ("synthetic not a bool", changed(synthetic=0)),
        ("other scenario", changed(scenario={"id": "resistant_client", "version": "1.0.0"})),
        ("other version", changed(scenario={"id": "routine_intake", "version": "1.0.1"})),
        ("scenario not an object", changed(scenario="routine_intake")),
        ("scored with no scenario", {k: v for k, v in base.items() if k != "scenario"}),
        ("failed for another scenario", changed(
            state="failed", scenario={"id": "resistant_client", "version": "1.0.0"}
        )),
        ("not utf-8", b"\xff\xfe{}"),
    ]


@pytest.mark.parametrize(("case", "body"), bad_reports(), ids=[c for c, _ in bad_reports()])
def test_r7_a_response_that_is_not_this_sessions_live_report_is_a_failure(
    case: str, body: Any
) -> None:
    raw = body if isinstance(body, bytes) else json.dumps(body).encode()
    server = Server([lambda r: httpx.Response(200, content=raw)])

    error = failed(grader(server))

    assert error.failure is GradingFailure.BAD_RESPONSE, case
    assert error.status_code == 200


# Capacity (T5)


def test_t5_a_full_instance_fails_fast_without_calling_the_grader() -> None:
    release = asyncio.Event()
    calls: list[int] = []

    async def held(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        await release.wait()
        return httpx.Response(200, json=live_report())

    async def scenario() -> tuple[list[Any], GradingUnavailable]:
        client = HttpGrader(
            url=URL,
            tokens=FakeTokens(),
            max_in_flight=2,
            transport=httpx.MockTransport(held),
        )
        first = [asyncio.create_task(client.grade(session())) for _ in range(2)]
        while len(calls) < 2:
            await asyncio.sleep(0)
        with pytest.raises(GradingUnavailable) as caught:
            await client.grade(session())
        release.set()
        return list(await asyncio.gather(*first)), caught.value

    reports, busy = asyncio.run(scenario())

    assert busy.failure is GradingFailure.BUSY
    assert len(calls) == 2
    assert reports == [live_report(), live_report()]


def test_t5_has_capacity_follows_the_slots() -> None:
    release = asyncio.Event()

    async def held(request: httpx.Request) -> httpx.Response:
        await release.wait()
        return httpx.Response(200, json=live_report())

    async def scenario() -> list[bool]:
        client = HttpGrader(
            url=URL, tokens=FakeTokens(), max_in_flight=1, transport=httpx.MockTransport(held)
        )
        seen = [client.has_capacity()]
        task = asyncio.create_task(client.grade(session()))
        await asyncio.sleep(0)
        seen.append(client.has_capacity())
        release.set()
        await task
        seen.append(client.has_capacity())
        return seen

    assert asyncio.run(scenario()) == [True, False, True]


def test_t5_a_finished_call_frees_its_slot() -> None:
    client = grader(Server([lambda r: httpx.Response(503), ok(live_report())]), max_in_flight=1)

    failed(client)

    assert grade(client) == live_report()

