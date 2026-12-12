"""The once-per-session grading record adapter (#68 A3, R3, owner D1/D2).

A fake Firestore client records each call, so these tests prove the adapter
issues exactly one ``create()`` with the two fixed fields, maps ALREADY_EXISTS
to "already ended", and turns every other failure into one fixed error.
"""

import asyncio
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import google.auth.exceptions
import pytest
from google.api_core import exceptions as api_exceptions
from google.cloud import firestore

from cst_session.grading import GradingRecordUnavailable
from cst_session.grading_record import (
    GRADING_RECORDS_COLLECTION,
    GRADING_RECORDS_DATABASE,
    RECORD_RPC_TIMEOUT_S,
    FirestoreGradingRecords,
)

SESSION_ID = "00000000-0000-4000-8000-0000000000aa"
EXPIRES = datetime(2026, 12, 11, 13, 0, tzinfo=UTC)


@dataclass
class FakeFirestore:
    error: BaseException | None = None
    calls: list[tuple[str, ...]] = field(default_factory=list)
    created: list[tuple[str, dict[str, Any], dict[str, Any]]] = field(
        default_factory=list
    )

    def collection(self, name: str) -> "FakeFirestore":
        self.calls.append(("collection", name))
        return self

    def document(self, name: str) -> "FakeFirestore":
        self.calls.append(("document", name))
        self._document = name
        return self

    def create(self, data: dict[str, Any], **kwargs: Any) -> None:
        self.calls.append(("create",))
        if self.error is not None:
            raise self.error
        self.created.append((self._document, data, kwargs))


def test_the_record_lives_in_its_own_named_database() -> None:
    assert GRADING_RECORDS_DATABASE == "grading-records"
    assert GRADING_RECORDS_COLLECTION == "claims"


@pytest.mark.parametrize("method", ["claim", "close"])
def test_r3_one_create_with_only_the_two_fixed_fields(method: str) -> None:
    client = FakeFirestore()
    records = FirestoreGradingRecords(lambda: client)

    created = asyncio.run(getattr(records, method)(SESSION_ID, EXPIRES))

    assert created is True
    assert client.calls == [
        ("collection", GRADING_RECORDS_COLLECTION),
        ("document", SESSION_ID),
        ("create",),
    ]
    ((document, data, kwargs),) = client.created
    assert document == SESSION_ID
    assert data == {"created_at": firestore.SERVER_TIMESTAMP, "expires_at": EXPIRES}
    # No library retry: a retried create whose first try landed reads as "exists".
    assert kwargs == {"retry": None, "timeout": RECORD_RPC_TIMEOUT_S}


@pytest.mark.parametrize("method", ["claim", "close"])
def test_r3_an_existing_record_means_already_ended(method: str) -> None:
    client = FakeFirestore(error=api_exceptions.AlreadyExists(SESSION_ID))
    records = FirestoreGradingRecords(lambda: client)

    assert asyncio.run(getattr(records, method)(SESSION_ID, EXPIRES)) is False


@pytest.mark.parametrize(
    "error",
    [
        api_exceptions.PermissionDenied("synthetic"),
        api_exceptions.ServiceUnavailable("synthetic"),
        api_exceptions.DeadlineExceeded("synthetic"),
        api_exceptions.RetryError("synthetic", cause=None),
        google.auth.exceptions.RefreshError("synthetic"),
        OSError("synthetic"),
        ValueError("synthetic"),
    ],
)
def test_r3_any_other_failure_is_one_fixed_unchained_error(error: BaseException) -> None:
    records = FirestoreGradingRecords(lambda: FakeFirestore(error=error))

    with pytest.raises(GradingRecordUnavailable) as caught:
        asyncio.run(records.claim(SESSION_ID, EXPIRES))

    assert str(caught.value) == "grading_record_unavailable"
    assert caught.value.__cause__ is None and caught.value.__context__ is None


def test_the_adapter_never_shows_its_client() -> None:
    assert repr(FirestoreGradingRecords(FakeFirestore)) == "FirestoreGradingRecords()"


def test_the_client_is_built_once_on_first_use() -> None:
    built: list[FakeFirestore] = []

    def build() -> FakeFirestore:
        built.append(FakeFirestore())
        return built[-1]

    records = FirestoreGradingRecords(build)
    assert built == []

    asyncio.run(records.claim(SESSION_ID, EXPIRES))
    asyncio.run(records.close("00000000-0000-4000-8000-0000000000bb", EXPIRES))

    assert len(built) == 1
    assert len(built[0].created) == 2


def test_a_client_that_cannot_be_built_is_the_fixed_error() -> None:
    def build() -> FakeFirestore:
        raise google.auth.exceptions.DefaultCredentialsError("synthetic")

    with pytest.raises(GradingRecordUnavailable):
        asyncio.run(FirestoreGradingRecords(build).claim(SESSION_ID, EXPIRES))
