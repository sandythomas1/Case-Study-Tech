"""Demo only: save one synthetic score through the real #40 writer, on the emulator, and read it back."""

import asyncio
import json
import os
import sys
from decimal import Decimal
from uuid import uuid4

from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore

from cst_grading.ports import ScoreCandidate
from cst_grading.score_store import FirestoreScoreReceipt

assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
PROJECT = "demo-casestudy-tech"
uid, session = f"demo{uuid4().hex[:8]}", str(uuid4())
levels = (("empathic_engagement", 4), ("active_listening_responding", 4),
          ("questioning_exploration", 3), ("collaboration_autonomy_cultural_humility", 4),
          ("structure_professionalism", 3), ("scenario_specific_competence", 4))
candidate = ScoreCandidate(session_id=session, owner_uid=uid, scenario_id="crisis_risk",
                           categories=levels, value=Decimal("3.7"), display="3.7",
                           safety_result="met")  # type: ignore[arg-type]
writer = FirestoreScoreReceipt(lambda: firestore.AsyncClient(project=PROJECT,
                                                              credentials=AnonymousCredentials()))


async def twice() -> str:
    # One writer and one event loop, so a refusal can only come from Firestore itself.
    await writer.acknowledge(candidate)
    try:
        await writer.acknowledge(candidate)
    except Exception as error:  # noqa: BLE001
        return f"refused: {type(error.__cause__).__name__}"
    return "saved again (wrong)"


second = asyncio.run(twice())
client = firestore.Client(project=PROJECT, credentials=AnonymousCredentials())
stored = client.collection("students").document(uid).collection("scores").document(session).get()
records = list(client.collection("students").document(uid).collection("scores").stream())
record = stored.to_dict() or {}
record["completed_at"] = f"{record['completed_at'].isoformat()} (server time)"
json.dump({"path": f"students/<uid>/scores/{session}", "records_for_this_student": len(records),
           "same_session_again": second, "record": record}, sys.stdout, indent=2)
