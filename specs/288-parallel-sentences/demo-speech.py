"""Shows how a reply is split, spoken and joined (#288).

The voice is a stand-in that waits 0.4 s and then 6 ms a character, so a whole
reply takes the 1.7 s seen on the bench. How that time divides is a guess, so
these times show the effect and prove nothing about the live gain (#289 times
that). The splitting, the joining and the failure handling are the real code,
and every line is made up. It makes no cloud call.

Run from ``services/session``:

    PYTHONPATH=. uv run --frozen python ../../specs/288-parallel-sentences/demo-speech.py SCENE
"""

import asyncio
import contextlib
import io
import json
import sys
import time
from collections.abc import AsyncIterator

from cst_session.sentences import spoken_parts
from cst_session.speech import SYNTHESIS_FORMAT, AudioFormat, ProviderUnavailableError
from cst_session.voice import spoken_audio
from scripts.make_speech_samples import REPLIES
from tests.test_voice_turn_api import SpyProvider

REPLY = REPLIES[0]
START_S, PER_CHAR_S = 0.4, 0.006


class TimedVoice(SpyProvider):
    """Speaks each part after a wait that grows with its length."""

    failing = ""

    async def synthesize(
        self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
    ) -> AsyncIterator[bytes]:
        self.spoken.append(text)
        try:
            length = 0 if text == self.failing else len(text)
            await asyncio.sleep(START_S + PER_CHAR_S * length)
        except asyncio.CancelledError:
            print(f"stopped       {text[:60]}...")
            raise
        if text == self.failing:
            raise ProviderUnavailableError("down")
        yield text.encode().ljust(2 * len(text), b"\0")


def split() -> None:
    for number, reply in enumerate(REPLIES, start=1):
        for index, part in enumerate(spoken_parts(reply), start=1):
            print(f"reply {number}, part {index}  {part}")


async def times() -> None:
    voice = TimedVoice()
    started = time.perf_counter()
    single = b"".join([chunk async for chunk in voice.synthesize(REPLY)])
    between = time.perf_counter()
    joined = await spoken_audio(voice, REPLY, 10.0)
    ended = time.perf_counter()
    assert joined is not None
    print(f"one call      {between - started:.1f} s")
    print(f"joined        {ended - between:.1f} s, {len(spoken_parts(REPLY))} parts")
    words = joined.replace(b"\0", b" ").decode().split()
    print(f"same words in the same order: {words == REPLY.split()}")
    print(f"characters sent: {len(voice.spoken[0])} before, "
          f"{sum(map(len, voice.spoken[1:]))} now")
    assert words == REPLY.split() and single


async def failed() -> None:
    voice = TimedVoice()
    voice.failing = min(spoken_parts(REPLY), key=len)
    log = io.StringIO()
    print(f"this part fails: {voice.failing[:60]}...")
    with contextlib.redirect_stdout(log):
        audio = await spoken_audio(voice, REPLY, 10.0)
    for line in log.getvalue().splitlines():
        if line.startswith("{"):
            event = json.loads(line)
            print(f"log           {event['event']}, {event['error_code']}")
        else:
            print(line)
    print(f"audio         {audio}, so the app shows the reply as text")
    assert audio is None


if __name__ == "__main__":
    scene = sys.argv[1]
    if scene == "split":
        split()
    else:
        asyncio.run({"times": times, "failed": failed}[scene]())
