"""Grading deadlines fit the AD-3 timeout chain and still fail closed (#264).

A full 10-minute transcript took longer than the old 45 s model-call deadline. These tests pin the
new deadlines against the Terraform timeouts so the chain can't silently break again, and prove the
deadline behaviour with scaled-down timings (a real 100 s wait has no place in a unit test).
"""

import asyncio
import json
import re
import time

import httpx
import pytest

from cst_grading.application import GRADE_DEADLINE_S, GradingApplication
from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.ports import GradingFailure
from cst_grading.provider import DEADLINE_S, AgentPlatformGrader
from tests.fakes import SyntheticGrader, handoff, proposal_dict

TERRAFORM = ROOT / "infra/session-grading/main.tf"
OLD_MODEL_CALL_DEADLINE_S = 45


class Tokens:
    def token(self) -> str:
        return "synthetic-token"


def _terraform_seconds(name: str) -> int:
    match = re.search(rf"^\s*{name}\s*=\s*(\d+)\s*$", TERRAFORM.read_text(encoding="utf-8"), re.MULTILINE)
    assert match is not None, f"{name} not found in {TERRAFORM}"
    return int(match.group(1))


def _envelope() -> bytes:
    session = accept_handoff(handoff())
    proposal_json = json.dumps(proposal_dict(session, load_anchors()))
    return json.dumps(
        {"candidates": [{"content": {"role": "model", "parts": [{"text": proposal_json}]},
                         "finishReason": "STOP", "index": 0}]}
    ).encode("utf-8")


async def _propose_after(delay_s: float, *, deadline_s: float):
    envelope = _envelope()

    async def handler(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(delay_s)
        return httpx.Response(200, content=envelope)

    grader = AgentPlatformGrader(project="synthetic-project", tokens=Tokens(),
                                 transport=httpx.MockTransport(handler), deadline_s=deadline_s)
    try:
        return await grader.propose(session=accept_handoff(handoff()), anchors=load_anchors(),
                                    prompt=b"System rules")
    finally:
        await grader.aclose()


def test_code_deadlines_sit_inside_the_ad3_chain() -> None:
    grading_request_s = _terraform_seconds("grading_timeout_seconds")
    session_call_s = _terraform_seconds("session_grading_client_seconds")
    assert OLD_MODEL_CALL_DEADLINE_S < DEADLINE_S < GRADE_DEADLINE_S < grading_request_s < session_call_s


def test_deadlines_leave_headroom_before_cloud_run_cuts_the_request() -> None:
    # The grade must time out first so the student gets a retryable `timeout`, not a cut connection.
    assert _terraform_seconds("grading_timeout_seconds") - GRADE_DEADLINE_S >= 5
    assert GRADE_DEADLINE_S - DEADLINE_S >= 5


def test_deadlines_above_the_chain_are_refused() -> None:
    with pytest.raises(ValueError, match="grading_deadline_invalid"):
        AgentPlatformGrader(project="synthetic-project", tokens=Tokens(), deadline_s=DEADLINE_S + 1)
    with pytest.raises(ValueError, match="grading_deadline_invalid"):
        GradingApplication(grader=SyntheticGrader(), deadline_s=GRADE_DEADLINE_S + 1)
    for bad in (0, -1):
        with pytest.raises(ValueError, match="grading_deadline_invalid"):
            AgentPlatformGrader(project="synthetic-project", tokens=Tokens(), deadline_s=bad)
        with pytest.raises(ValueError, match="grading_deadline_invalid"):
            GradingApplication(grader=SyntheticGrader(), deadline_s=bad)


def test_a_slow_model_call_inside_the_deadline_returns_a_proposal() -> None:
    # Scaled: a call that takes 80 % of its deadline, as a 60-80 s full-session grade does of 100 s.
    proposal = asyncio.run(_propose_after(0.4, deadline_s=0.5))
    assert len(proposal.categories) == 6


def test_a_model_call_that_never_answers_fails_as_timeout_at_its_deadline() -> None:
    started = time.monotonic()
    with pytest.raises(GradingFailure, match="timeout"):
        asyncio.run(_propose_after(30, deadline_s=0.3))
    assert time.monotonic() - started < 5


def test_a_grade_past_its_deadline_is_a_retryable_timeout_report() -> None:
    class HangingGrader:
        async def propose(self, **kwargs):
            await asyncio.sleep(30)

    started = time.monotonic()
    report = asyncio.run(GradingApplication(grader=HangingGrader(), deadline_s=0.3).grade(handoff()))
    assert time.monotonic() - started < 5
    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "timeout", "conversation_available": False}
    assert not report["score_record_saved"]
