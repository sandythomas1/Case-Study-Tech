"""GET /v1/scenarios: the released scenarios for the library screen (#28 R2, R3).

The 401, 403 and 503 matrix for this route runs with the other protected routes
in ``tests/test_session_access.py``. These tests cover the body, release
filtering, order, the request limits and the response headers.
"""

from typing import Any

import pytest

from cst_session.identity.domain import AccessState
from cst_session.scenarios import SCENARIO_IDS
from tests.api_fakes import ORIGIN, TOKEN, api
from tests.lifecycle_fakes import OWNER, crisis_released_catalogue, with_release

AUTH = {"Authorization": f"Bearer {TOKEN}"}
ITEM_FIELDS = {
    "id",
    "title",
    "client_name",
    "summary",
    "learning_objective",
    "session_format",
    "time_limit_minutes",
    "feedback_timing",
    "content_notice",
    "crisis",
    "requires_opt_in",
    "opt_in_statement",
}


def items(response: Any) -> list[dict[str, Any]]:
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"scenarios"}
    scenarios: list[dict[str, Any]] = body["scenarios"]
    return scenarios


def test_an_approved_student_gets_every_released_scenario_in_library_order() -> None:
    # The shipped config: crisis_risk is built but not released (CD-6, #183).
    listed = items(api().library())

    assert [item["id"] for item in listed] == ["routine_intake", "resistant_client"]
    assert [item["client_name"] for item in listed] == ["Jordan", "Alex"]


def test_with_every_scenario_released_the_library_lists_all_three_in_order() -> None:
    listed = items(api(catalogue=crisis_released_catalogue()).library())

    assert [item["id"] for item in listed] == list(SCENARIO_IDS)
    assert [item["client_name"] for item in listed] == ["Jordan", "Alex", "Riley"]


def test_each_item_carries_exactly_the_library_and_preparation_fields() -> None:
    target = api()
    by_id = {s.id: s for s in target.h.catalogue.library()}

    for item in items(target.library()):
        assert set(item) == ITEM_FIELDS
        scenario = by_id[item["id"]]
        assert item == {field: getattr(scenario, field) for field in ITEM_FIELDS}


def test_the_released_flag_and_the_version_are_never_returned() -> None:
    response = api().library()

    for item in items(response):
        assert "released" not in item and "version" not in item
    assert "released" not in response.text


def test_only_the_crisis_item_requires_opt_in_and_carries_a_statement() -> None:
    target = api(catalogue=crisis_released_catalogue())
    by_id = {item["id"]: item for item in items(target.library())}

    crisis = by_id["crisis_risk"]
    assert crisis["crisis"] is True and crisis["requires_opt_in"] is True
    assert isinstance(crisis["opt_in_statement"], str) and crisis["opt_in_statement"]
    for scenario_id in ("routine_intake", "resistant_client"):
        assert by_id[scenario_id]["crisis"] is False
        assert by_id[scenario_id]["requires_opt_in"] is False
        assert by_id[scenario_id]["opt_in_statement"] is None


@pytest.mark.parametrize("held_back", SCENARIO_IDS)
def test_an_unreleased_scenario_is_left_out(held_back: str) -> None:
    # Start from all three released, so each is proved left out by its own flag.
    catalogue = with_release(crisis_released_catalogue(), held_back, released=False)

    listed = [item["id"] for item in items(api(catalogue=catalogue).library())]

    assert listed == [s for s in SCENARIO_IDS if s != held_back]


def test_with_nothing_released_the_list_is_empty() -> None:
    catalogue = api().h.catalogue
    for scenario_id in SCENARIO_IDS:
        catalogue = with_release(catalogue, scenario_id, released=False)

    assert items(api(catalogue=catalogue).library()) == []


def test_the_library_matches_what_session_start_accepts() -> None:
    # The route reads the same catalogue session start checks, so a listed
    # scenario can start and a held-back one cannot. Shipped config: CD-6, #183.
    target = api()

    listed = [item["id"] for item in items(target.library())]

    assert listed == ["routine_intake", "resistant_client"]
    assert target.start("routine_intake").status_code == 200
    assert target.start("resistant_client").status_code == 200
    assert target.start("crisis_risk", crisis_opt_in=True).status_code == 404


def test_a_held_back_scenario_is_neither_listed_nor_startable() -> None:
    catalogue = with_release(
        crisis_released_catalogue(), "resistant_client", released=False
    )
    target = api(catalogue=catalogue)

    listed = [item["id"] for item in items(target.library())]

    assert listed == ["routine_intake", "crisis_risk"]
    assert target.start("crisis_risk", crisis_opt_in=True).status_code == 200
    assert target.start("resistant_client").status_code == 404


@pytest.mark.parametrize("query", ["include=unreleased", "released=false", "x"])
def test_a_query_string_is_refused_before_the_guard(query: str) -> None:
    target = api()

    response = target.client.get(f"/v1/scenarios?{query}", headers=AUTH)

    assert response.status_code == 400
    assert response.json() == {"detail": "invalid_request"}
    assert target.store.reads == [] and target.auth.verified == []


def test_responses_are_not_stored() -> None:
    target = api()
    ok = target.library()
    target.store.access[OWNER] = AccessState.PENDING
    refused = target.library()

    for response in (ok, refused):
        assert response.headers["Cache-Control"] == "no-store"
        assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert refused.status_code == 403


def test_the_guard_is_read_on_every_request() -> None:
    target = api()
    target.library()
    target.library()

    reads = [read for read, _ in target.store.reads]
    assert reads.count("access_state") == 2 and reads.count("pending") == 2


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_the_library_is_read_only(method: str) -> None:
    target = api()

    response = target.client.request(method, "/v1/scenarios", headers=AUTH, json={})

    assert response.status_code == 405


def test_cors_allows_a_get_from_the_configured_origin() -> None:
    preflight = {"Origin": ORIGIN, "Access-Control-Request-Method": "GET"}

    response = api().client.options("/v1/scenarios", headers=preflight)

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert "access-control-allow-credentials" not in response.headers


def test_the_persona_is_never_called() -> None:
    target = api()
    target.library()

    assert target.persona.calls == [] and target.h.grader.received == []
