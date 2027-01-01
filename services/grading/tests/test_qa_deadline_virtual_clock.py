"""QA proof for #264 at the real deadlines, on a virtual clock.

``test_deadline_chain.py`` proves the timing behaviour with scaled-down deadlines. These tests run
the production defaults instead (``AgentPlatformGrader`` at ``DEADLINE_S``, ``GradingApplication``
at ``GRADE_DEADLINE_S``, wired as ``main.production_grading`` wires them) on an event loop whose
clock jumps forward whenever the loop would otherwise sit idle. A 60 s model call therefore takes
milliseconds of wall time, while every ``asyncio.timeout`` and ``asyncio.sleep`` sees full seconds.

The fake model answers through ``httpx.MockTransport``: no network, no model, no cloud call.
"""

import asyncio
import json
import selectors
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from check_report_contract import check_report

from cst_grading.application import GRADE_DEADLINE_S, GradingApplication
from cst_grading.contracts import accept_handoff, load_anchors
from cst_grading.provider import DEADLINE_S, AgentPlatformGrader
from tests.fakes import handoff, proposal_dict
from tests.test_deadline_chain import _terraform_seconds

NEVER_S = 10_000.0
# Real time the loop waits for genuine I/O (the token thread, the mock transport) before it
# fast-forwards the virtual clock to the next timer.
REAL_IDLE_WAIT_S = 0.5


class _FastForwardSelector(selectors.DefaultSelector):  # type: ignore[misc,valid-type]
    def __init__(self, loop: "VirtualClockLoop") -> None:
        super().__init__()
        self._loop = loop

    def select(self, timeout: float | None = None) -> list[tuple[selectors.SelectorKey, int]]:
        real = REAL_IDLE_WAIT_S if timeout is None else min(timeout, REAL_IDLE_WAIT_S)
        events = super().select(real)
        if not events and timeout is not None:
            self._loop.virtual_now += timeout
        return events


class VirtualClockLoop(asyncio.SelectorEventLoop):
    """An event loop whose ``time()`` only advances by the idle waits it skips."""

    def __init__(self) -> None:
        self.virtual_now = 0.0
        super().__init__(_FastForwardSelector(self))

    def time(self) -> float:
        return self.virtual_now


def _run_virtual(coro_factory: Callable[[], Awaitable[Any]]) -> tuple[Any, float]:
    """Run a coroutine on the virtual clock; return its result and the virtual seconds it took."""

    async def timed() -> tuple[Any, float]:
        loop = asyncio.get_running_loop()
        started = loop.time()
        result = await coro_factory()
        return result, loop.time() - started

    with asyncio.Runner(loop_factory=VirtualClockLoop) as runner:
        return runner.run(timed())


class Tokens:
    def token(self) -> str:
        return "synthetic-token"


class HangingValidator:
    """A #36 contextual validator that never answers, so only the whole-grade deadline can end it."""

    async def validate(self, **kwargs: Any) -> bool:
        await asyncio.sleep(NEVER_S)
        return True


def _model_answering_after(delay_s: float) -> httpx.MockTransport:
    session = accept_handoff(handoff())
    proposal = json.dumps(proposal_dict(session, load_anchors()))
    envelope = json.dumps({"candidates": [{"content": {"role": "model", "parts": [{"text": proposal}]},
                                           "finishReason": "STOP", "index": 0}]}).encode("utf-8")

    async def handler(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(delay_s)
        return httpx.Response(200, content=envelope)

    return httpx.MockTransport(handler)


async def _grade(model_delay_s: float, *, model_deadline_s: float = DEADLINE_S,
                 evidence: HangingValidator | None = None) -> dict[str, Any]:
    # Production shape (main.production_grading): default deadlines on both layers.
    grader = AgentPlatformGrader(project="synthetic-project", tokens=Tokens(),
                                 transport=_model_answering_after(model_delay_s),
                                 deadline_s=model_deadline_s)
    try:
        return await GradingApplication(grader=grader, evidence=evidence).grade(handoff())
    finally:
        await grader.aclose()


def test_the_virtual_clock_really_waits_in_full_seconds() -> None:
    # Guard for the harness itself: a sleep advances virtual time by exactly its length.
    _, elapsed = _run_virtual(lambda: asyncio.sleep(75))
    assert elapsed == pytest.approx(75, abs=0.01)


@pytest.mark.parametrize("model_call_s", [46, 60, 80, 99])
def test_ac1_a_model_call_past_45s_and_inside_the_deadline_gets_a_report(model_call_s: int) -> None:
    report, elapsed = _run_virtual(lambda: _grade(model_call_s))
    assert report["state"] == "narrative_only", report.get("failure")
    assert elapsed == pytest.approx(model_call_s, abs=0.5)
    assert elapsed < _terraform_seconds("grading_timeout_seconds")


def test_ac1_the_same_46s_call_failed_under_the_old_45s_deadline() -> None:
    # Reproduces #264: the bug the new deadline fixes.
    report, elapsed = _run_virtual(lambda: _grade(46, model_deadline_s=45))
    assert report["state"] == "failed"
    assert report["failure"]["reason"] == "timeout"
    assert elapsed == pytest.approx(45, abs=0.5)


def test_ac2_a_model_call_that_never_answers_ends_as_a_timeout_report_at_100s() -> None:
    report, elapsed = _run_virtual(lambda: _grade(NEVER_S))
    assert elapsed == pytest.approx(DEADLINE_S, abs=0.5)
    assert elapsed < GRADE_DEADLINE_S < _terraform_seconds("grading_timeout_seconds")
    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "timeout", "conversation_available": False}
    assert report["score_record_saved"] is False
    assert not {"categories", "overall", "scale", "strengths", "next_steps"} & report.keys()
    assert check_report(json.loads(json.dumps(report)), load_anchors().rubric()) == []


def test_ac2_a_grade_that_stalls_after_a_99s_model_call_ends_at_the_110s_whole_grade_deadline() -> None:
    report, elapsed = _run_virtual(lambda: _grade(99, evidence=HangingValidator()))
    assert elapsed == pytest.approx(GRADE_DEADLINE_S, abs=0.5)
    assert elapsed < _terraform_seconds("grading_timeout_seconds")
    assert report["failure"] == {"reason": "timeout", "conversation_available": False}
    assert report["score_record_saved"] is False
    assert check_report(json.loads(json.dumps(report)), load_anchors().rubric()) == []
