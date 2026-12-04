"""Session-data audit for the accounts service: no marker reaches a log or an error body (#39, R2).

The accounts service never takes session content: its routes carry a Google
credential, a refresh token, an empty access request or the word ``DELETE``.
This audit puts a marker (``tests/audit_markers.py``) in every field, extra
field, query string and auth header those routes accept, plus an unexpected
error, and scans stdout, stderr, every log record at DEBUG and above and every
response that is not a 200. ``tests/test_no_session_content_writes.py`` proves
statically that the package imports nothing from the session service.
"""

import logging
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from audit_markers import MARKERS, leaks
from fastapi.testclient import TestClient
from test_accounts import FakeAuth, FakeStore

from cst_accounts.api import create_app

APPROVED = {"Authorization": "Bearer student-a"}


@pytest.fixture
def captured(
    caplog: pytest.LogCaptureFixture, capfd: pytest.CaptureFixture[str]
) -> Iterator[Callable[[], str]]:
    # capfd reads file descriptors 1 and 2, so it sees sys.stdout and anything below it.
    caplog.set_level(logging.DEBUG)
    # The test client's own request log, not the service's.
    for name in ("httpx", "httpcore"):
        caplog.set_level(logging.WARNING, logger=name)

    def text() -> str:
        out, err = capfd.readouterr()
        return out + err + caplog.text

    yield text


def every_route(client: TestClient, store: FakeStore) -> list[tuple[str, Any]]:
    bearer = {"Authorization": f"Bearer {MARKERS['bearer']}"}
    forwarded = {"X-Forwarded-Authorization": f"Bearer {MARKERS['header']}"}
    calls: list[tuple[str, Any]] = [
        (
            "sign_in",
            client.post("/v1/auth/google", json={"credential": MARKERS["credential"]}),
        ),
        (
            "sign_in_extra",
            client.post(
                "/v1/auth/google",
                json={"credential": "student-a", "note": MARKERS["extra_field"]},
            ),
        ),
        (
            "refresh",
            client.post(
                "/v1/auth/refresh", json={"refresh_token": MARKERS["refresh_token"]}
            ),
        ),
        ("me_bearer", client.get("/v1/me", headers=bearer)),
        ("me_forwarded", client.get("/v1/me", headers=forwarded)),
        (
            "access_query",
            client.get(f"/v1/access?note={MARKERS['query']}", headers=APPROVED),
        ),
        (
            "access_request_body",
            client.post(
                "/v1/access/request",
                json={"note": MARKERS["extra_field"]},
                headers=APPROVED,
            ),
        ),
        (
            "scores_query",
            client.get(f"/v1/scores?note={MARKERS['query']}", headers=APPROVED),
        ),
        (
            "deletion_confirmation",
            client.post(
                "/v1/account/deletion",
                json={"confirmation": MARKERS["confirmation"]},
                headers=APPROVED,
            ),
        ),
        (
            "deletion_wrong_type",
            client.post(
                "/v1/account/deletion",
                json={"confirmation": 5, "note": MARKERS["wrong_type"]},
                headers=APPROVED,
            ),
        ),
    ]

    def fail(uid: str) -> list[dict[str, object]]:
        raise RuntimeError(MARKERS["exception"])

    store.scores = fail  # type: ignore[method-assign]
    calls.append(("unexpected_error", client.get("/v1/scores", headers=APPROVED)))
    return calls


EXPECTED_STATUS = {
    "sign_in": 401,
    "sign_in_extra": 400,
    "refresh": 401,
    "me_bearer": 401,
    "me_forwarded": 401,
    "access_query": 400,
    "access_request_body": 400,
    "scores_query": 400,
    "deletion_confirmation": 400,
    "deletion_wrong_type": 400,
    "unexpected_error": 500,
}


def test_no_marker_reaches_an_accounts_log_or_error_body(
    captured: Callable[[], str],
) -> None:
    store = FakeStore()
    client = TestClient(create_app(FakeAuth(), store), raise_server_exceptions=False)

    calls = every_route(client, store)
    logs = captured()

    assert {step: response.status_code for step, response in calls} == EXPECTED_STATUS
    # The capture works: the unexpected error was logged, by class and code only.
    assert '"severity": "ERROR"' in logs or '"severity":"ERROR"' in logs
    stores = {"service logs": logs}
    stores.update({f"{step} error body": response.text for step, response in calls})
    assert leaks(stores) == []
