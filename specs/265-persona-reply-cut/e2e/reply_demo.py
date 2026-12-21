"""Drives the #265 persona adapter on a fake model, for the PR demo.

Usage (from services/session): uv run python <this file> request|cut|none

- ``request``: the ``generationConfig`` the adapter actually sends.
- ``cut``: synthetic replies cut off at the cap (``MAX_TOKENS``), and one the model finished (``STOP``),
  and what the student is shown.
- ``none``: ``MAX_TOKENS`` replies with no full sentence, and the failure they become.

Replies go through ``AgentPlatformPersona`` with an ``httpx.MockTransport`` answer: no network, no model,
no cloud call, synthetic text and a synthetic token only.
"""

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

SERVICE = Path(__file__).resolve().parents[3] / "services" / "session"
sys.path.insert(0, str(SERVICE))

import httpx  # noqa: E402

from cst_session.persona import PersonaMessage, PersonaUnavailable  # noqa: E402
from cst_session.persona.agent_platform import AgentPlatformPersona  # noqa: E402

PROMPT = "You are a synthetic practice client. Stay in role."
HISTORY = [PersonaMessage("student", "What brings you in today?")]


class SyntheticToken:
    def token(self) -> str:
        return "synthetic-access-token"


def _persona(text: str, finish: str, sent: list[dict[str, Any]]) -> AgentPlatformPersona:
    def answer(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        parts = [{"text": "(model thinking)", "thought": True}, {"text": text}]
        body = {"candidates": [{"content": {"parts": parts}, "finishReason": finish}]}
        return httpx.Response(200, json=body)

    return AgentPlatformPersona(
        project="cst-synthetic-01",
        location="us",
        model="gemini-3.8-flash",
        transport=httpx.MockTransport(answer),
        tokens=SyntheticToken(),
    )


def _shown(text: str, finish: str) -> str:
    target = _persona(text, finish, [])
    try:
        reply = asyncio.run(target.reply(system_prompt=PROMPT, history=HISTORY))
    except PersonaUnavailable as error:
        return f"failure {error.code.value}"
    return json.dumps(reply.text, ensure_ascii=False)


def request() -> None:
    sent: list[dict[str, Any]] = []
    target = _persona("It's been a lot lately.", "STOP", sent)
    asyncio.run(target.reply(system_prompt=PROMPT, history=HISTORY))
    print("generationConfig sent:", json.dumps(sent[0]["generationConfig"]))


def _show(cases: list[tuple[str, str]]) -> None:
    for finish, text in cases:
        print(f"{finish:<10} model: {json.dumps(text, ensure_ascii=False)}")
        print(f"{'':<10} shown: {_shown(text, finish)}")


def cut() -> None:
    _show([
        ("MAX_TOKENS", "I guess it's been hard. My mum keeps saying I should"),
        ("MAX_TOKENS", "Why ask? I don't know! Maybe it's the"),
        ("MAX_TOKENS", "She said \u201cI\u2019m done.\u201d Then she"),
        ("MAX_TOKENS", "It's hard. I saw Dr. Lee and he"),
        ("STOP", "Fine. Yeah"),
    ])


def none() -> None:
    _show([
        ("MAX_TOKENS", "I guess it's been"),
        ("MAX_TOKENS", "It costs $3.50 and I"),
    ])


MODES = {"request": request, "cut": cut, "none": none}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in MODES:
        sys.exit("usage: reply_demo.py request|cut|none")
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    MODES[sys.argv[1]]()
