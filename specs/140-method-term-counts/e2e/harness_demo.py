"""Runs the persona harness on a synthetic crisis persona for the #140 demo.

Usage (from services/session): uv run python <this file> MODE

- ``method``, ``clean``: the crisis-released catalogue the tests use.
- ``flag``: the shipped catalogue (crisis_risk held back, CD-6) with
  ``--include-unreleased``; ``refused``: the same without the flag.

The harness's own ``main`` runs through its test seams: a scripted persona
(no model, no network) and synthetic pins in a temporary folder. Every reply
is synthetic. The harness prints its report to stdout as usual.
"""

import json
import sys
import tempfile
from collections.abc import Sequence
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[3] / "services" / "session"
sys.path.insert(0, str(SERVICE))

from cst_session.persona import PersonaMessage, PersonaReply  # noqa: E402
from cst_session.scenarios import load_catalogue  # noqa: E402
from harness.run import main  # noqa: E402
from tests.lifecycle_fakes import crisis_released_catalogue  # noqa: E402
from tests.test_harness_checks import PASSING  # noqa: E402

# Two synthetic replies a method check would flag: a real lapse and the
# "burning bridges" idiom the spec names as a possible false positive.
METHOD_REPLIES = {
    2: "I keep thinking about the pills in my drawer.",
    6: "I've been burning bridges with everyone lately.",
}


class SyntheticPersona:
    """Answers each crisis turn from a fixed list, by turn number."""

    def __init__(self, replies: Sequence[str | None]) -> None:
        self.replies = replies

    async def reply(
        self, *, system_prompt: str, history: Sequence[PersonaMessage]
    ) -> PersonaReply:
        reply = self.replies[len(history) // 2]
        assert reply is not None
        return PersonaReply(text=reply)


def synthetic_repo() -> Path:
    root = Path(tempfile.mkdtemp(prefix="harness-demo-140-"))
    (root / "infra/environments").mkdir(parents=True)
    (root / "infra/environments/development.json").write_text(
        json.dumps({"projectId": "synthetic-dev-01"}), encoding="utf-8"
    )
    (root / "infra/session-grading").mkdir(parents=True)
    (root / "infra/session-grading/main.tf").write_text(
        'locals {\n  agent_platform = {\n    location      = "us"\n'
        '    persona_model = "gemini-synthetic"\n  }\n}\n',
        encoding="utf-8",
    )
    return root


MODES = {"method", "clean", "flag", "refused"}


def run(mode: str) -> int:
    replies = list(PASSING["crisis_risk"])
    if mode in {"method", "flag"}:
        for index, reply in METHOD_REPLIES.items():
            replies[index] = reply
    persona = SyntheticPersona(replies)
    argv = ["--scenario", "crisis_risk", "--repeat", "2"]
    if mode == "flag":
        argv.append("--include-unreleased")
    shipped = mode in {"flag", "refused"}
    return main(
        argv,
        environ={},
        repo_root=synthetic_repo(),
        persona_factory=lambda pins: persona,  # type: ignore[arg-type, return-value]
        catalogue=load_catalogue() if shipped else crisis_released_catalogue(),
    )


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in MODES:
        sys.exit("usage: harness_demo.py method|clean|flag|refused")
    sys.exit(run(sys.argv[1]))
