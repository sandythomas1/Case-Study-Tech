"""Run the real grading application with offline #35 test ports and synthetic handoffs."""

import asyncio
import json
import sys
from contextlib import redirect_stdout
from typing import Any

from cst_grading.contracts import accept_handoff
from tests.fakes import (
    SyntheticGrader,
    SyntheticReceipt,
    SyntheticSemanticValidator,
    handoff,
    proposal_dict,
)
from tests.test_application import _configured


async def decision() -> dict[str, Any]:
    """Owner decision 2026-12-11: no contextual verdict means narrative only, never numbers."""
    body = handoff()
    session = accept_handoff(body)
    traceable = proposal_dict(session)
    fabricated = proposal_dict(session)
    fabricated["strengths"][0]["evidence"][0]["quote"] = "Invented transcript wording"
    results: dict[str, Any] = {}
    for name, proposal, validator in (
        ("no_verdict_traceable", traceable, None),
        ("no_verdict_fabricated", fabricated, None),
        ("affirmed_traceable", traceable, SyntheticSemanticValidator()),
    ):
        receipt = SyntheticReceipt()
        app = _configured(grader=SyntheticGrader(proposal), evidence=validator, receipt=receipt)
        results[name] = {"report": await app.grade(body), "receipt_calls": len(receipt.candidates)}
    return results


async def run(case: str) -> dict[str, Any]:
    if case == "decision":
        return await decision()
    scenario = "resistant_client" if case == "labels" else "routine_intake"
    body = handoff(scenario)
    session = accept_handoff(body)
    proposal = proposal_dict(session)
    receipt = SyntheticReceipt()

    if case == "fabricated":
        proposal["next_steps"][0]["evidence"][0]["turn"] = 499
    elif case == "linked":
        proposal["strengths"][0]["text"] = "You invited the client to explain what brought them in."
        proposal["next_steps"][0]["text"] = "Explore how the sleep difficulty affects the next day."
        turn = session.turns[3]
        proposal["next_steps"][0]["evidence"] = [
            {"turn": turn.index, "speaker": turn.speaker, "quote": turn.text}
        ]

    grader = SyntheticGrader(proposal)
    grade = _configured(grader=grader, receipt=receipt, scenario=scenario).grade
    report = await grade(body)

    if case == "fabricated":
        return {"report": report, "receipt_calls": len(receipt.candidates)}
    if case == "linked":
        return {
            "report": report,
            "turns": [
                {"index": turn.index, "speaker": turn.speaker, "text": turn.text}
                for turn in session.turns
            ],
        }

    proposal["strengths"][0]["text"] = "Your MITI score is high."
    rejected = await grade(body)
    return {"report": report, "rejected": rejected, "receipt_calls": len(receipt.candidates)}


if __name__ == "__main__":
    with redirect_stdout(sys.stderr):
        result = asyncio.run(run(sys.argv[1]))
    print(json.dumps(result))
