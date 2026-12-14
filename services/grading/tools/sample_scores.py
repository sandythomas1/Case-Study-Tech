"""#224: seed and remove labeled sample scores for the demo student, for a live demo only.

Live grading writes no numbers until #47, so no real session can show a score in history. For the
demo, the owner decided (2026-12-13, #224): "Seed script via #40 store (Recommended)". This tool
writes a few sample score records through the #40 score store (``FirestoreScoreReceipt``), each
marked ``sample: true`` so the history screen labels it "Sample · not a real session". ``remove``
deletes only records with that mark, never a real one.

Guards, all checked before anything is written or deleted:

- The project must be the dev project. The Firestore emulator's demo project is accepted only while
  ``FIRESTORE_EMULATOR_HOST`` is set (the tests).
- The student must have an approved access record: the demo student the owner approved through the
  normal gate (runbook section 2). Only the record's ``state`` is read, never its name or email.
- ``seed`` refuses if the student already has sample records, so a rerun never piles them up.

It prints counts only: never the uid, a path or a score. Leave out ``--student`` and it asks for the
uid at a hidden prompt, so the uid never lands in the shell's history (security review S3).

Run from services/grading with your Application Default Credentials (runbook section 6):

    uv run python tools/sample_scores.py seed   --project casestudy-tech-dev-2e03d0
    uv run python tools/sample_scores.py remove --project casestudy-tech-dev-2e03d0

Exit 0 when done, 2 when a guard refuses (nothing changed), 1 when Firestore fails.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import os
import re
import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Final, TextIO
from uuid import uuid4

# The grading service's import roots (pyproject.toml pythonpath), so the file also runs directly.
_SERVICE = Path(__file__).resolve().parents[1]
for _root in (_SERVICE.parents[1] / "scripts" / "ci", _SERVICE.parent / "session", _SERVICE):
    if str(_root) not in sys.path:
        sys.path.insert(0, str(_root))

from google.cloud import firestore  # noqa: E402
from google.cloud.firestore_v1.base_query import FieldFilter  # noqa: E402

from cst_grading.contracts import CATEGORY_IDS  # noqa: E402
from cst_grading.policy import aggregate, display  # noqa: E402
from cst_grading.ports import ScoreCandidate  # noqa: E402
from cst_grading.score_store import (  # noqa: E402
    SCORES,
    STUDENTS,
    DeletionPending,
    FirestoreScoreReceipt,
)

DEV_PROJECT: Final = "casestudy-tech-dev-2e03d0"
EMULATOR_PROJECT: Final = "demo-casestudy-tech"
ACCESS: Final = "access"
_STUDENT_UID: Final = re.compile(r"[A-Za-z0-9]{1,128}", re.ASCII)

# Oldest first, so the history shows the last one on top. Only the two scenarios the MVP library
# offers: crisis practice is off (#183), and a crisis sample would need a safety result.
SAMPLES: Final[tuple[tuple[str, tuple[int, ...]], ...]] = (
    ("routine_intake", (2, 3, 2, 3, 2, 2)),
    ("resistant_client", (3, 3, 2, 3, 3, 3)),
    ("routine_intake", (3, 4, 3, 3, 4, 3)),
    ("resistant_client", (4, 4, 3, 4, 3, 4)),
)


class Refused(Exception):
    """A guard refused the request; nothing was written or deleted."""


def sample_candidates(student: str) -> list[ScoreCandidate]:
    """The sample records, scored by grading's own aggregate and display rules (RC-17, D-1)."""
    candidates = []
    for scenario_id, levels in SAMPLES:
        value = aggregate(levels)
        candidates.append(ScoreCandidate(
            session_id=str(uuid4()), owner_uid=student, scenario_id=scenario_id,
            categories=tuple(zip(CATEGORY_IDS, levels, strict=True)),
            value=value, display=display(value), safety_result=None, sample=True,
        ))
    return candidates


def check_target(project: str, student: str) -> None:
    emulated = bool(os.getenv("FIRESTORE_EMULATOR_HOST"))
    if project != DEV_PROJECT and not (emulated and project == EMULATOR_PROJECT):
        raise Refused("Sample scores are only for the dev project. Nothing was changed.")
    if not _STUDENT_UID.fullmatch(student):
        raise Refused("That is not a student id. Nothing was changed.")


def check_approved(client: firestore.Client, student: str) -> None:
    # Only the state field is fetched: the access record also holds the name and email (DAT-7).
    access = client.collection(ACCESS).document(student).get(field_paths=["state"])
    if not access.exists or access.get("state") != "approved":
        raise Refused("That student is not approved. Sample scores are only for the approved "
                      "demo student (runbook section 2). Nothing was changed.")


def _scores(client: firestore.Client, student: str) -> firestore.CollectionReference:
    return client.collection(STUDENTS).document(student).collection(SCORES)


def _sample_records(client: firestore.Client, student: str) -> list[firestore.DocumentSnapshot]:
    return list(_scores(client, student).where(filter=FieldFilter("sample", "==", True)).stream())


def seed(client: firestore.Client, receipt: FirestoreScoreReceipt, student: str) -> int:
    check_approved(client, student)
    if _sample_records(client, student):
        raise Refused("This student already has sample scores. Run remove first. Nothing was changed.")

    async def write_all() -> None:
        # One at a time, so each record gets its own server time and the order is the list order.
        for candidate in sample_candidates(student):
            await receipt.acknowledge(candidate)

    asyncio.run(write_all())
    return len(SAMPLES)


def remove(client: firestore.Client, student: str) -> int:
    check_approved(client, student)
    removed = 0
    for snapshot in _sample_records(client, student):
        # Checked again on the snapshot itself: a record without the mark is never deleted. The delete
        # also requires the record to be unchanged since this read (security review S5).
        if snapshot.get("sample") is True:
            snapshot.reference.delete(option=client.write_option(last_update_time=snapshot.update_time))
            removed += 1
    return removed


def main(
    argv: Sequence[str] | None = None,
    *,
    sync_client: Callable[[str], firestore.Client] = lambda project: firestore.Client(project=project),
    async_client: Callable[[str], firestore.AsyncClient] = lambda project: firestore.AsyncClient(project=project),
    out: TextIO = sys.stdout,
    ask: Callable[[str], str] = getpass.getpass,
) -> int:
    parser = argparse.ArgumentParser(description="Seed or remove labeled sample scores for the demo student (#224).")
    parser.add_argument("action", choices=("seed", "remove"))
    parser.add_argument("--project", required=True)
    parser.add_argument("--student", help="The approved demo student's uid (runbook section 2). "
                        "Leave it out to type it at a hidden prompt instead.")
    args = parser.parse_args(argv)
    try:
        student = args.student if args.student is not None else ask("Demo student uid (hidden): ").strip()
        check_target(args.project, student)
        client = sync_client(args.project)
        if args.action == "seed":
            receipt = FirestoreScoreReceipt(lambda: async_client(args.project))
            count = seed(client, receipt, student)
            print(f"Seeded {count} sample scores, each labeled as sample data.", file=out)
        else:
            count = remove(client, student)
            print(f"Removed {count} sample scores. Real score records are untouched.", file=out)
    except Refused as refusal:
        print(str(refusal), file=out)
        return 2
    except DeletionPending:
        print("This student's account deletion has begun, so no sample was written after that. "
              "Run remove to clear any written before it.", file=out)
        return 1
    except Exception as error:  # noqa: BLE001 -- the reason may name paths or the uid; never echo it
        print(f"Firestore failed ({type(error).__name__}). Check your sign-in and try again.", file=out)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
