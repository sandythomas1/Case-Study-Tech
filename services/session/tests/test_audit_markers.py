"""The session-data audit files shared by every service stay identical (#39, T1).

Each listed file sits in ``services/<name>/tests`` of every service and picks
its per-service lists by directory name, like ``tests/test_logging_calls.py``.
Edit one copy, then copy it over the others. CI runs each service from its own
directory with the whole repository checked out, so paths are resolved from
this file.
"""

from pathlib import Path

import pytest

SERVICES = Path(__file__).resolve().parents[2]
SHARED = (
    "audit_markers.py",
    "test_native_telemetry_off.py",
    "test_no_session_content_writes.py",
    "test_no_telemetry_dependencies.py",
)


@pytest.mark.parametrize("name", SHARED)
def test_every_service_holds_the_same_copy(name: str) -> None:
    copies = sorted(SERVICES.glob(f"*/tests/{name}"))

    assert {copy.parts[-3] for copy in copies} >= {"accounts", "session"}
    assert len({copy.read_bytes() for copy in copies}) == 1, name
