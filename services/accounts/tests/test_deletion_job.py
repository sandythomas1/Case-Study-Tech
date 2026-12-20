"""The deletion job is the only thing that disables a user (#104), so its steps are held here."""

import runpy
import sys
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock, Mock, call, patch

import pytest

from cst_accounts.deletion import process_deletions
from cst_accounts.domain import DeletionRequest, Unavailable
from cst_accounts.firebase import FirebaseUsers

NOW = datetime(2026, 1, 1, tzinfo=UTC)
STEPS = [
    call.users.disable("student-a"),
    call.store.erase_student_data("student-a"),
    call.users.delete("student-a"),
    call.store.complete_deletion("student-a", NOW),
]


def sweep(failing: str | None = None) -> tuple[dict[str, int], Any]:
    job = Mock()
    job.store.due_deletions.return_value = [DeletionRequest("student-a", NOW)]
    if failing is not None:
        owner, step = failing.split(".")
        getattr(getattr(job, owner), step).side_effect = Unavailable()
    result = process_deletions(job.users, job.store, NOW)
    return result, job.mock_calls[1:]


def test_the_job_disables_then_erases_then_deletes_then_completes():
    result, calls = sweep()
    assert calls == STEPS
    assert result == {"completed": 1, "failed": 0, "overdue": 0}


@pytest.mark.parametrize(
    ("failing", "done"),
    [
        ("users.disable", 1),
        ("store.erase_student_data", 2),
        ("users.delete", 3),
        ("store.complete_deletion", 4),
    ],
)
def test_a_failed_step_stops_there_and_leaves_the_request_for_a_retry(failing, done):
    result, calls = sweep(failing)
    assert calls == [*STEPS[:done], call.store.retry_deletion("student-a", NOW)]
    assert result == {"completed": 0, "failed": 1, "overdue": 0}


def test_disabling_a_user_also_revokes_the_tokens():
    app = Mock()
    with (
        patch("cst_accounts.firebase.auth.update_user") as update,
        patch("cst_accounts.firebase.auth.revoke_refresh_tokens") as revoke,
    ):
        FirebaseUsers(app).disable("student-a")
    update.assert_called_once_with("student-a", disabled=True, app=app)
    revoke.assert_called_once_with("student-a", app=app)


def test_the_job_entrypoint_runs_with_the_project_id_only(monkeypatch, tmp_path):
    # An empty folder, so a developer's own .env can't supply the key.
    monkeypatch.chdir(tmp_path)
    for name in ("CST_IDENTITY_API_KEY", "CST_REQUEST_URI"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CST_PROJECT_ID", "demo-casestudy-tech")
    # Run afresh, as the job does, and put the imported module back afterwards.
    monkeypatch.delitem(sys.modules, "cst_accounts.main", raising=False)
    app = Mock(project_id="demo-casestudy-tech")
    with (
        patch("firebase_admin.get_app", return_value=app),
        patch("google.cloud.firestore.Client", MagicMock()),
        pytest.raises(SystemExit) as finished,
    ):
        runpy.run_module("cst_accounts.main", run_name="__main__")
    assert finished.value.code == 0
