"""Session-data audit against the Firestore emulator: no marker in any collection (#39, T5, R2).

The scripted run from ``tests/test_session_data_audit.py`` drives the app that
``main.app_factory`` builds, with the production wiring (settings, identity,
Firestore client, lifecycle, routes), so a store wired in ``main.py`` runs
too. Only what would leave the machine or depend on the wall clock is swapped:
the token verifier, the persona and the clock. The Firestore client is the real
one ``main.py`` creates, which the emulator variable points at the emulator. Afterwards every
document in every collection, at every depth, is read with admin access and
its path and data are scanned for any marker. Only the access records the test
seeds (as the accounts service would) may change, and they must not.

Runs only with ``FIRESTORE_EMULATOR_HOST`` set, like the accounts emulator
tests, and never connects to a live project:

    firebase emulators:exec --only firestore "cd services/session && uv run pytest tests/test_session_firestore_audit.py"
"""

import contextlib
import json
import os
from collections.abc import Iterator
from typing import Any, cast

import firebase_admin
import pytest
from fastapi.testclient import TestClient
from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore

from cst_session import main
from tests.api_fakes import Api, FakeAuth, FakeStore
from tests.audit_markers import MARKERS, leaks
from tests.conduct_fakes import FakeConduct
from tests.lifecycle_fakes import OTHER_OWNER, OWNER, FakeClock, Harness
from tests.test_session_data_audit import (
    EXPECTED_STATUS,
    NOT_GRADABLE_OWNER,
    NOT_GRADABLE_TOKEN,
    ScriptedPersona,
    scripted_session,
)
from tests.test_session_main import ENV, SPEECH_ENV

pytestmark = pytest.mark.skipif(
    not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="Firestore emulator required"
)

PROJECT = "demo-casestudy-tech"
APPROVED_OWNERS = (OWNER, OTHER_OWNER, NOT_GRADABLE_OWNER)


@pytest.fixture
def client() -> Iterator[firestore.Client]:
    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    db = firestore.Client(project=PROJECT, credentials=AnonymousCredentials())
    for uid in APPROVED_OWNERS:
        db.collection("access").document(uid).set({"state": "approved"})
        db.collection("account_deletions").document(uid).delete()
    yield db
    for uid in APPROVED_OWNERS:
        db.collection("access").document(uid).delete()
    db.close()


def every_document(db: firestore.Client) -> dict[str, str]:
    """Each document's path mapped to its data as JSON, at every depth."""
    found: dict[str, str] = {}
    pending = list(db.collections())
    while pending:
        collection = pending.pop()
        for reference in collection.list_documents():
            snapshot = reference.get()
            data = snapshot.to_dict() if snapshot.exists else None
            found[reference.path] = json.dumps(data, default=str, sort_keys=True)
            pending.extend(reference.collections())
    return found


@pytest.fixture
def emulator_target(
    client: firestore.Client, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[Api, ScriptedPersona]]:
    """The production app from ``main.app_factory``, reading the emulator."""
    yield from production_app(monkeypatch)


def production_app(
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[Api, ScriptedPersona]]:
    """Build the app as ``main.app_factory`` does, with the emulator's clients."""
    for name in (*SPEECH_ENV, *main.REFUSED_DEBUG_ENV):
        monkeypatch.delenv(name, raising=False)
    for name, value in {**ENV, "CST_PROJECT_ID": PROJECT}.items():
        monkeypatch.setenv(name, value)
    persona = ScriptedPersona()
    persona.clock = FakeClock()
    auth = FakeAuth()
    auth.tokens[NOT_GRADABLE_TOKEN] = NOT_GRADABLE_OWNER
    monkeypatch.setattr(main, "AgentPlatformPersona", lambda **_: persona)
    monkeypatch.setattr(main, "AdcTokenSource", lambda: None)
    monkeypatch.setattr(main, "SystemClock", lambda: persona.clock)
    monkeypatch.setattr(main, "FirebaseIdentity", lambda _: auth)
    # The real classifier calls Agent Platform, so the double stands in (#33).
    monkeypatch.setattr(main, "conduct_classifier", lambda *_: FakeConduct())
    # Startup silences client loggers process-wide; keep that out of this run.
    monkeypatch.setattr(main, "silence_vendor_loggers", lambda: None)
    created: list[firestore.Client] = []
    real_client = main.firestore.Client

    def emulator_client(**kwargs: object) -> firestore.Client:
        made = real_client(**kwargs)  # type: ignore[arg-type]
        created.append(made)
        return made

    monkeypatch.setattr(main.firestore, "Client", emulator_client)
    _delete_firebase_app()
    app = main.app_factory()
    assert {made.project for made in created} == {PROJECT}
    # The app reads Firestore and keeps its own lifecycle, so the fake store and
    # harness slots are unused: the scripted run uses only the HTTP client.
    yield (
        Api(
            TestClient(app, raise_server_exceptions=False),
            auth,
            cast(FakeStore, None),
            cast(Harness, None),
        ),
        persona,
    )
    _delete_firebase_app()


def _delete_firebase_app() -> None:
    with contextlib.suppress(ValueError):
        firebase_admin.delete_app(firebase_admin.get_app(main.FIREBASE_APP_NAME))


def test_no_marker_reaches_any_firestore_collection(
    client: firestore.Client, emulator_target: tuple[Api, ScriptedPersona]
) -> None:
    target, persona = emulator_target

    run = scripted_session(target, persona)
    documents = every_document(client)

    assert {step: run.status(step) for step, _ in run.responses} == EXPECTED_STATUS
    # The scan saw the documents the test seeded, so it reads the emulator.
    assert f"access/{OWNER}" in documents
    stores = {f"firestore {path}": f"{path} {data}" for path, data in documents.items()}
    assert leaks(stores) == []


def test_the_session_changes_no_document_it_reads(
    client: firestore.Client, emulator_target: tuple[Api, ScriptedPersona]
) -> None:
    before = every_document(client)
    target, persona = emulator_target

    scripted_session(target, persona)
    after = every_document(client)

    def own(documents: dict[str, Any]) -> dict[str, Any]:
        return {
            path: data
            for path, data in documents.items()
            if any(
                path.endswith(f"/{uid}") or f"/{uid}/" in path
                for uid in APPROVED_OWNERS
            )
        }

    assert own(after) == own(before)
    assert {f"access/{uid}" for uid in APPROVED_OWNERS} <= set(own(after))


def test_the_scan_finds_a_marker_under_a_parent_that_does_not_exist(
    client: firestore.Client,
) -> None:
    # A positive control: a nested write under a missing parent is still found.
    probe = (
        client.collection("students")
        .document("audit-probe")
        .collection("sessions")
        .document("probe")
    )
    probe.set({"text": MARKERS["turn"]})
    try:
        documents = every_document(client)
    finally:
        probe.delete()

    stores = {f"firestore {path}": f"{path} {data}" for path, data in documents.items()}
    assert leaks(stores) == ["firestore students/audit-probe/sessions/probe"]


# Live grading (#68): the only new data is the content-free grading record.

LIVE_URL = "https://grading-123456789012.us-central1.run.app"


class _ReportingGrader:
    """Stands in for the grading service; the record path is the real one."""

    def has_capacity(self) -> bool:
        return True

    async def grade(self, session: Any) -> dict[str, object]:
        return {
            "contract": "cst.report",
            "contract_version": "2.0.0",
            "synthetic": False,
            "state": "pending",
            "scenario": {"id": session.scenario.id, "version": session.scenario.version},
        }


@pytest.fixture
def live_target(
    client: firestore.Client, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[Api, ScriptedPersona, firestore.Client]]:
    """``emulator_target`` with live grading on: claims in ``grading-records``."""
    for name, value in {
        "CST_GRADING_URL": LIVE_URL,
        "CST_GRADING_AUDIENCE": LIVE_URL,
        "CST_GRADING_RECORDS_DATABASE": "grading-records",
    }.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(main, "HttpGrader", lambda **_: _ReportingGrader())
    monkeypatch.setattr(main, "IdTokenSource", lambda _: None)
    records_db = firestore.Client(
        project=PROJECT, credentials=AnonymousCredentials(), database="grading-records"
    )
    for document in records_db.collection("claims").list_documents():
        document.delete()
    with contextlib.contextmanager(production_app)(monkeypatch) as (target, persona):
        yield target, persona, records_db
    records_db.close()


def test_live_grading_writes_only_content_free_claims(
    client: firestore.Client,
    live_target: tuple[Api, ScriptedPersona, firestore.Client],
) -> None:
    target, persona, records_db = live_target

    scripted_session(target, persona)
    claims = every_document(records_db)
    documents = every_document(client)

    assert claims, "the run claimed no grading record"
    for path, data in claims.items():
        assert path.startswith("claims/"), path
        assert set(json.loads(data)) == {"created_at", "expires_at"}, path
    stores = {
        f"firestore {path}": f"{path} {data}"
        for path, data in {**documents, **claims}.items()
    }
    assert leaks(stores) == []
