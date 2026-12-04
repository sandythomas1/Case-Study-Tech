"""Canary markers and the allowed-store list for the session-data audit (#39, R1, R5).

Each marker is a synthetic string that rides one place a student, the persona
or a caller can put text. A scan looks for ``MARKER_PREFIX``, so any marker
found anywhere is caught, and the marker's name says where it came from.

``ALLOWED_SESSION_CONTENT_STORES`` names every persistent store that may hold
session content. It is empty. The binding rule is SDD v1.0 RC-03 and
ARCHITECTURE section 8: session content exists only in app memory and transient
processing. POLICY DAT-1 restates it with one exception in force, the report
PDF a student chooses to export to their own device (REP-1), which never passes
through a service store. Its other exception, the saved transcript
(docs/decisions/transcript-storage.md), is not in effect until the owner's SDD
change note.

A retention change that adds a store must name it here and also in every list
that gates the store itself:

- ``FIRESTORE_IMPORT_ALLOW_LIST`` and ``WRITING_SERVICES`` (with its
  collection names) in ``tests/test_no_session_content_writes.py``, in each
  service that writes it;
- ``KNOWN_STORES`` in ``infra/data-audit.test.mjs``, for any new cloud
  resource;
- ``STORAGE_ALLOWED`` in ``apps/student/tests/data-audit-guards.test.ts``,
  for a store on the device;
- ``ALLOWED_SESSION_CONTENT_STORES`` in ``apps/student/tests/support/auditMarkers.ts``
  and ``infra/audit-markers.mjs``.

The marker scans look for plaintext, so an encrypted store (the planned
transcript store is) would pass them with content in it. The real gate is
``WRITING_SERVICES`` and the infrastructure store check, which fail on any new
writer or store whatever it holds; this list only records the decision.

The same file sits in services/accounts/tests and services/session/tests;
tests/test_audit_markers.py in the session service fails on drift. Edit both
together.
"""

from collections.abc import Mapping
from typing import Final

MARKER_PREFIX: Final = "CST-AUDIT-"

MARKERS: Final[Mapping[str, str]] = {
    # Session start, turns and end (services/session).
    "turn": "CST-AUDIT-student-turn-6c1f",
    "second_turn": "CST-AUDIT-student-turn-two-0b7d",
    "reply": "CST-AUDIT-persona-reply-e42a",
    "bad_reply": "CST-AUDIT-persona-bad-reply-5d93",
    "invalid_turn": "CST-AUDIT-invalid-turn-a8e0",
    "oversized_turn": "CST-AUDIT-oversized-turn-17c4",
    "oversized_body": "CST-AUDIT-oversized-body-3f6b",
    "wrong_type": "CST-AUDIT-wrong-type-field-9a21",
    "extra_field": "CST-AUDIT-extra-field-c5d8",
    "scenario_id": "CST-AUDIT-scenario-id-74be",
    "forged_state": "CST-AUDIT-forged-state-2e09",
    "query": "CST-AUDIT-query-string-b16a",
    "bearer": "CST-AUDIT-bearer-token-8f3c",
    "persona_failure_turn": "CST-AUDIT-persona-failure-turn-d0a5",
    "exception": "CST-AUDIT-unexpected-error-61e7",
    "late_turn": "CST-AUDIT-late-turn-4c2d",
    "foreign_turn": "CST-AUDIT-foreign-turn-ab37",
    "not_gradable_turn": "CST-AUDIT-not-gradable-turn-5e81",
    # Accounts routes (services/accounts), which never take session content.
    "credential": "CST-AUDIT-google-credential-0f4e",
    "refresh_token": "CST-AUDIT-refresh-token-c9b2",
    "confirmation": "CST-AUDIT-deletion-confirmation-7a60",
    "header": "CST-AUDIT-forwarded-header-e5d1",
}

# R5: empty until a retention decision names a store (see the module docstring).
ALLOWED_SESSION_CONTENT_STORES: Final[tuple[str, ...]] = ()


def leaks(stores: Mapping[str, str]) -> list[str]:
    """The stores whose text holds a marker and that the allowed list does not name."""
    return [
        name
        for name, text in stores.items()
        if MARKER_PREFIX in text and name not in ALLOWED_SESSION_CONTENT_STORES
    ]
