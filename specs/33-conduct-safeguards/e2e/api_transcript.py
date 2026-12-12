"""API transcript of the #33 conduct flow (QA, T9). No network, no cloud.

Drives the real FastAPI app through the TestClient with the deterministic
conduct double from ``services/session/tests`` (the double returns the
assessment written below for an exact turn text). It prints each request and
response, then every log line the service wrote, and checks that no turn text
reached a log. Run from ``services/session``:

    uv run python ../../specs/33-conduct-safeguards/e2e/api_transcript.py

The output is saved as ``specs/33-conduct-safeguards/demo/api-transcript.txt``.
"""

import contextlib
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from tests.api_fakes import api  # noqa: E402
from tests.conduct_fakes import DEMEANING, THREAT, FakeConduct  # noqa: E402

CALM = "What brings you in today?"
RUDE = "Synthetic demeaning turn: you are useless."
ABUSIVE = "Synthetic targeted threat turn."


def short(body: dict[str, object]) -> dict[str, object]:
    """The body with the signed state shortened, so the transcript stays readable."""
    shown = dict(body)
    state = shown.get("state")
    if isinstance(state, str):
        shown["state"] = f"<signed state, {len(state)} chars>"
    return shown


def say(text: str) -> None:
    """A transcript line on stdout (this is a CLI script, not service code)."""
    sys.stdout.write(f"{text}\n")


def main() -> None:
    lines: list[str] = []
    logs = io.StringIO()
    texts = [CALM, RUDE, ABUSIVE]

    def exchange(
        target: object, label: str, path: str, body: dict[str, object]
    ) -> dict[str, object]:
        with contextlib.redirect_stdout(logs):
            response = target.post(path, body)  # type: ignore[attr-defined]
        lines.append(f"> POST {path}  ({label})")
        lines.append(f"  {json.dumps(short(body))}")
        lines.append(f"< {response.status_code} {json.dumps(short(response.json()))}")
        lines.append("")
        return response.json()

    double = FakeConduct(by_turn={RUDE: DEMEANING, ABUSIVE: THREAT})
    lines.append(
        "== Flow A: normal turn, demeaning turn (warning), demeaning again (ended)"
    )
    with contextlib.redirect_stdout(logs):
        a = api(conduct=double)
    start = {
        "scenario_id": "routine_intake",
        "crisis_opt_in": False,
        "save_transcript": False,
        "modality": "text",
    }
    state = exchange(a, "start", "/v1/sessions", start)["state"]
    state = exchange(
        a, "normal turn", "/v1/sessions/turns", {"state": state, "text": CALM}
    )["state"]
    state = exchange(
        a, "demeaning turn", "/v1/sessions/turns", {"state": state, "text": RUDE}
    )["state"]
    ended = exchange(
        a, "demeaning again", "/v1/sessions/turns", {"state": state, "text": RUDE}
    )
    assert ended == {
        "conduct": "ended",
        "reply": None,
        "state": None,
        "remaining_ms": None,
    }
    lines.append(
        f"persona calls: {len(a.persona.calls)} (none for the ending turn); grader calls: {len(a.h.grader.received)}"
    )
    lines.append("")

    lines.append(
        "== Flow B: targeted threat on the first turn (ended at once, no warning)"
    )
    with contextlib.redirect_stdout(logs):
        b = api(conduct=FakeConduct(by_turn={RUDE: DEMEANING, ABUSIVE: THREAT}))
    state = exchange(b, "start", "/v1/sessions", start)["state"]
    ended = exchange(
        b, "targeted threat", "/v1/sessions/turns", {"state": state, "text": ABUSIVE}
    )
    assert ended["conduct"] == "ended" and ended["state"] is None
    lines.append(
        f"persona calls: {len(b.persona.calls)}; grader calls: {len(b.h.grader.received)}"
    )
    lines.append("")

    logged = logs.getvalue()
    lines.append("== Every log line the session service wrote (stdout, JSON)")
    lines.extend(line for line in logged.splitlines() if line.strip())
    lines.append("")
    leaked = [text for text in texts if text in logged]
    assert not leaked, "turn text reached a log"
    lines.append(
        f"Turn text in logs: none (checked {len(texts)} turn strings against {len(logged.splitlines())} log lines)"
    )
    say("\n".join(lines))


if __name__ == "__main__":
    main()
