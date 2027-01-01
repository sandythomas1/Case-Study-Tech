"""Prints the #264 grading deadlines and runs real grades on a virtual clock, for the PR demo.

Usage (from services/grading): uv run python <this file> chain|slow|hang

- ``chain``: the AD-3 timeout chain, read from the code constants and infra/session-grading/main.tf.
- ``slow``: grades whose fake model call takes 46, 60 and 99 s at the new 100 s deadline, and the
  same 46 s call at the old 45 s deadline.
- ``hang``: a model call that never answers, and a grade that stalls after a 99 s model call.

Grades run through ``GradingApplication`` and ``AgentPlatformGrader`` with their production default
deadlines. The model is an ``httpx.MockTransport`` answer on the virtual clock from
``tests/test_qa_deadline_virtual_clock.py``: no network, no model, no cloud call, synthetic
handoff fixtures only. Times shown are virtual seconds.
"""

import json
import sys
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[3] / "services" / "grading"
sys.path[:0] = [str(SERVICE), str(SERVICE.parent / "session"), str(SERVICE.parents[1] / "scripts/ci")]

from cst_grading.application import GRADE_DEADLINE_S  # noqa: E402
from cst_grading.provider import DEADLINE_S  # noqa: E402
from tests.test_deadline_chain import _terraform_seconds  # noqa: E402
from tests.test_qa_deadline_virtual_clock import (  # noqa: E402
    NEVER_S,
    HangingValidator,
    _grade,
    _run_virtual,
)


def chain() -> None:
    links = [
        ("model call", "provider.DEADLINE_S", DEADLINE_S),
        ("whole grade", "application.GRADE_DEADLINE_S", GRADE_DEADLINE_S),
        ("grading request", "main.tf grading_timeout_seconds",
         _terraform_seconds("grading_timeout_seconds")),
        ("session -> grading", "main.tf session_grading_client_seconds",
         _terraform_seconds("session_grading_client_seconds")),
    ]
    for label, source, seconds in links:
        print(f"{label:<19} {seconds:>4} s   {source}")
    values = [seconds for _, _, seconds in links]
    ordered = all(a < b for a, b in zip(values, values[1:], strict=False))
    print(f"AD-3 order {' < '.join(str(v) for v in values)}: {'holds' if ordered else 'BROKEN'}")


def _line(label: str, report: dict, elapsed: float) -> str:
    failure = report.get("failure")
    outcome = report["state"] if failure is None else f"failed reason={failure['reason']}"
    return f"{label:<38} {elapsed:6.1f} s  -> {outcome}"


def slow() -> None:
    for delay in (46, 60, 99):
        report, elapsed = _run_virtual(lambda delay=delay: _grade(delay))
        print(_line(f"model answers at {delay} s, deadline {DEADLINE_S} s", report, elapsed))
    report, elapsed = _run_virtual(lambda: _grade(46, model_deadline_s=45))
    print(_line("model answers at 46 s, OLD deadline 45 s", report, elapsed))


def hang() -> None:
    report, elapsed = _run_virtual(lambda: _grade(NEVER_S))
    print(_line("model never answers", report, elapsed))
    report, elapsed = _run_virtual(lambda: _grade(99, evidence=HangingValidator()))
    print(_line("99 s model call, then a stalled check", report, elapsed))
    print("report:", json.dumps({k: report[k] for k in ("state", "failure", "score_record_saved",
                                                         "actions")}))


MODES = {"chain": chain, "slow": slow, "hang": hang}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in MODES:
        sys.exit("usage: deadline_demo.py chain|slow|hang")
    MODES[sys.argv[1]]()
