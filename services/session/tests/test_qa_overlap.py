"""QA for #287: the overlapped spoken turn through the voice route and the real adapters.

``test_lifecycle_overlap.py`` covers ``Sessions.turn`` with fakes. These cover the
two layers around it: what the student receives, and what the persona's HTTP
client is left with. Synthetic, with no network and no real waits.
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.conduct.agent_platform import AgentPlatformConduct
from cst_session.lifecycle import ConductEnded, Sessions, Turned
from cst_session.persona import PersonaReply
from cst_session.persona.agent_platform import AgentPlatformPersona
from cst_session.scenarios import load_catalogue
from cst_session.scenarios.prompts import load_prompts
from cst_session.state import StateCodec
from tests.conduct_fakes import DEMEANING
from tests.lifecycle_fakes import OWNER, FakeClock, SpyGrader, started
from tests.state_fixtures import KEY
from tests.test_agent_platform import MODEL, PROJECT, FixedToken, ok
from tests.test_conduct_agent_platform import verdict
from tests.test_voice_turn_api import HEARD, voice_app

REPLY_CANARY = "CANARY-287-QA reply"
# Stops a broken overlap from waiting for ever. A passing run never reaches it.
HANG_LIMIT_S = 5.0


@pytest.mark.parametrize(
    ("check_fails", "status", "body"),
    [
        (
            False,
            200,
            {
                "heard": HEARD,
                "reply": None,
                "state": None,
                "remaining_ms": None,
                "conduct": "ended",
                "audio": None,
            },
        ),
        (True, 503, {"detail": "conduct_unavailable"}),
    ],
)
def test_a_reply_that_came_first_never_leaves_the_voice_route(
    check_fails: bool,
    status: int,
    body: dict[str, Any],
    capsys: pytest.CaptureFixture[str],
) -> None:
    target = voice_app()
    target.h.conduct.default = DEMEANING
    warned = target.turn(started(target.h)).json()["state"]
    spoken_before = len(target.provider.spoken)
    capsys.readouterr()
    replied = asyncio.Event()

    async def reply(**_: object) -> PersonaReply:
        replied.set()
        return PersonaReply(text=REPLY_CANARY)

    async def assess(**_: object) -> Assessment:
        async with asyncio.timeout(HANG_LIMIT_S):
            await replied.wait()
        if check_fails:
            raise ConductUnavailable()
        return DEMEANING

    target.h.persona.reply = reply  # type: ignore[method-assign]
    target.h.conduct.assess = assess  # type: ignore[method-assign]

    response = target.turn(warned)

    assert replied.is_set()
    assert (response.status_code, response.json()) == (status, body)
    assert len(target.provider.spoken) == spoken_before
    captured = capsys.readouterr()
    assert REPLY_CANARY not in captured.out + captured.err


class HeldBody(httpx.AsyncByteStream):
    """An answer that starts, then never finishes. Records that it was released."""

    def __init__(self) -> None:
        self.reading = asyncio.Event()
        self.released = False

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield b'{"candidates": ['
        self.reading.set()
        await asyncio.Event().wait()

    async def aclose(self) -> None:
        self.released = True


@pytest.mark.parametrize("check_fails", [False, True])
def test_stopping_the_real_persona_call_releases_it_and_the_next_turn_works(
    check_fails: bool,
) -> None:
    held: list[HeldBody] = []
    category = "demeaning_language"

    async def persona_host(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, stream=held[-1]) if held else ok()

    async def conduct_host(_request: httpx.Request) -> httpx.Response:
        if held:
            await held[-1].reading.wait()
            if check_fails:
                return httpx.Response(500)
        return verdict(category=category)

    settings: dict[str, Any] = {
        "project": PROJECT,
        "location": "us",
        "model": MODEL,
        "tokens": FixedToken(),
    }
    sessions = Sessions(
        catalogue=load_catalogue(),
        prompts=load_prompts(),
        codec=StateCodec(KEY),
        persona=AgentPlatformPersona(
            **settings, transport=httpx.MockTransport(persona_host)
        ),
        grader=SpyGrader(),
        conduct=AgentPlatformConduct(
            **settings, transport=httpx.MockTransport(conduct_host)
        ),
        clock=FakeClock(),
    )
    state = sessions.start(
        owner_uid=OWNER,
        scenario_id="routine_intake",
        crisis_opt_in=False,
        save_transcript=False,
    ).state

    async def speak(token: str) -> Turned | ConductEnded:
        async with asyncio.timeout(HANG_LIMIT_S):
            return await sessions.turn(
                owner_uid=OWNER, state=token, text="Synthetic turn.", spoken=True
            )

    async def scenario() -> None:
        nonlocal category
        warned = await speak(state)
        assert isinstance(warned, Turned) and warned.conduct == "warning"

        held.append(HeldBody())
        if check_fails:
            with pytest.raises(ConductUnavailable):
                await speak(warned.state)
        else:
            assert await speak(warned.state) == ConductEnded()
        assert held[-1].released
        assert asyncio.all_tasks() == {asyncio.current_task()}

        held.clear()
        category = "none"
        assert isinstance(await speak(warned.state), Turned)

    asyncio.run(scenario())
