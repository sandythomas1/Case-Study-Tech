"""The deletion marker alone refuses an owner whose user is still enabled (#104).

The API can't disable a user, so until the hourly job succeeds the owner's token still
verifies. Every route has to refuse it, and has to refuse it too when the marker can't be read.
"""

from typing import Any

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from test_accounts import FakeAuth, FakeStore

from cst_accounts.api import create_app
from cst_accounts.domain import Unavailable

OWNER = "student-a"
TOKEN = {"Authorization": f"Bearer {OWNER}"}
DECISION = {"uid": "student-b", "action": "revoke", "version": 2}
REFUSING: dict[tuple[str, str], dict[str, Any]] = {
    ("POST", "/v1/auth/google"): {"json": {"credential": OWNER}},
    ("POST", "/v1/auth/refresh"): {"json": {"refresh_token": "refresh-a"}},
    ("GET", "/v1/me"): {"headers": TOKEN},
    ("GET", "/v1/access"): {"headers": TOKEN},
    ("POST", "/v1/access/request"): {"headers": TOKEN},
    ("GET", "/v1/scores"): {"headers": TOKEN},
    ("GET", "/v1/admin/access-requests"): {"headers": TOKEN},
    ("POST", "/v1/admin/access-decisions"): {"headers": TOKEN, "json": DECISION},
}
# Health takes no account, and asking again for a deletion returns the first request.
OPEN = {("GET", "/health"), ("POST", "/v1/account/deletion")}


def application(store):
    # The owner is also the admin here, so the admin routes reach the marker check.
    return create_app(FakeAuth(), store, admin_uid=OWNER)


def test_every_route_is_listed_here():
    routes = {
        (method, route.path)
        for route in application(FakeStore()).routes
        if isinstance(route, APIRoute)
        for method in route.methods or ()
    }
    assert routes == set(REFUSING) | OPEN


@pytest.mark.parametrize("route", sorted(REFUSING))
def test_a_marker_refuses_an_owner_whose_user_is_still_enabled(route):
    store = FakeStore()
    store.requests[OWNER] = object()
    with TestClient(application(store)) as client:
        response = client.request(*route, **REFUSING[route])
    assert response.status_code == 403
    assert response.json() == {"detail": "account_deletion_pending"}


@pytest.mark.parametrize("route", sorted(REFUSING))
def test_an_unreadable_marker_refuses_too(route):
    class Unreadable(FakeStore):
        def pending(self, uid):
            raise Unavailable()

    with TestClient(application(Unreadable())) as client:
        response = client.request(*route, **REFUSING[route])
    assert response.status_code == 503
