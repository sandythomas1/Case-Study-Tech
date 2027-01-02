"""A reply's sentences are spoken at the same time (#288).

The provider is a double that holds each part until the test lets it go, so the
order in which parts finish is the test's choice. Everything is synthetic.
"""

import asyncio
import json
from collections.abc import AsyncIterator, Coroutine
from dataclasses import dataclass, field
from typing import Any

import pytest

from cst_session import voice
from cst_session.sentences import spoken_parts
from cst_session.speech import (
    SYNTHESIS_FORMAT,
    AudioFormat,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from cst_session.voice import MAX_PARALLEL_PARTS
from tests.test_voice_turn_api import SpyProvider

REPLY = " ".join(
    f"Synthetic sentence number {name} is long enough to stand alone."
    for name in ("one", "two", "three")
)
PARTS = spoken_parts(REPLY)
HANG_LIMIT_S = 5.0


def audio_of(part: str) -> bytes:
    """Bytes that name their part, a whole number of samples."""
    return part.encode().ljust(80, b"\0")


@dataclass
class HeldSpeech(SpyProvider):
    """Speaks each part once its gate opens. Records what ran and what stopped."""

    fail: dict[str, Exception] = field(default_factory=dict)
    silent: frozenset[str] = frozenset()
    gates: dict[str, asyncio.Event] = field(default_factory=dict)
    running: set[str] = field(default_factory=set)
    most_at_once: int = 0
    stopped: list[str] = field(default_factory=list)

    async def synthesize(
        self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
    ) -> AsyncIterator[bytes]:
        self.spoken.append(text)
        self.running.add(text)
        self.most_at_once = max(self.most_at_once, len(self.running))
        try:
            await self.gate(text).wait()
            if text in self.fail:
                raise self.fail[text]
            if text not in self.silent:
                audio = audio_of(text)
                yield audio[:40]
                yield audio[40:]
        except asyncio.CancelledError:
            self.stopped.append(text)
            raise
        finally:
            self.running.discard(text)

    def gate(self, text: str) -> asyncio.Event:
        return self.gates.setdefault(text, asyncio.Event())


def play[T](scenario: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(asyncio.wait_for(scenario, HANG_LIMIT_S))


async def settle() -> None:
    for _ in range(20):
        await asyncio.sleep(0)


def speak(
    provider: SpyProvider, reply: str = REPLY, budget_s: float = 60.0
) -> "asyncio.Task[bytes | None]":
    return asyncio.ensure_future(voice.spoken_audio(provider, reply, budget_s))


def events(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


def test_r1_the_sentences_are_spoken_at_the_same_time() -> None:
    async def scenario() -> None:
        provider = HeldSpeech()
        task = speak(provider)
        await settle()

        assert provider.running == set(PARTS)

        for part in PARTS:
            provider.gate(part).set()
        assert await task is not None

    play(scenario())


@pytest.mark.parametrize("order", [(0, 1, 2), (2, 1, 0), (1, 2, 0)])
def test_r4_the_audio_keeps_the_reply_order(order: tuple[int, ...]) -> None:
    async def scenario() -> bytes | None:
        provider = HeldSpeech()
        task = speak(provider)
        for index in order:
            await settle()
            provider.gate(PARTS[index]).set()
        return await task

    assert play(scenario()) == b"".join(audio_of(part) for part in PARTS)


def test_r1_a_long_reply_never_runs_more_than_the_limit_at_once() -> None:
    reply = " ".join(
        f"Synthetic sentence number {number} is long enough to stand alone."
        for number in range(MAX_PARALLEL_PARTS * 3)
    )

    async def scenario() -> HeldSpeech:
        provider = HeldSpeech()
        task = speak(provider, reply)
        for part in spoken_parts(reply):
            await settle()
            provider.gate(part).set()
        assert await task == b"".join(audio_of(part) for part in spoken_parts(reply))
        return provider

    assert play(scenario()).most_at_once == MAX_PARALLEL_PARTS


def test_r2_a_reply_sends_no_more_characters_than_it_has() -> None:
    provider = SpyProvider()

    assert asyncio.run(voice.spoken_audio(provider, REPLY, 60.0))

    assert sum(len(text) for text in provider.spoken) <= len(REPLY)
    assert " ".join(provider.spoken) == REPLY


@pytest.mark.parametrize("failing", range(3))
@pytest.mark.parametrize(
    ("error", "code"),
    [
        (ProviderUnavailableError("down"), "speech_unavailable"),
        (ProviderTimeoutError("slow"), "speech_timeout"),
    ],
)
def test_r5_one_failed_sentence_drops_all_the_audio_and_stops_the_rest(
    failing: int, error: Exception, code: str, capsys: pytest.CaptureFixture[str]
) -> None:
    async def scenario() -> HeldSpeech:
        provider = HeldSpeech(fail={PARTS[failing]: error})
        task = speak(provider)
        await settle()
        provider.gate(PARTS[failing]).set()

        assert await task is None
        assert provider.running == set()
        assert asyncio.all_tasks() == {asyncio.current_task()}
        return provider

    provider = play(scenario())

    assert sorted(provider.stopped) == sorted(
        part for index, part in enumerate(PARTS) if index != failing
    )
    (event,) = events(capsys)
    assert (event["event"], event["error_code"]) == ("voice_reply_unspoken", code)


@pytest.mark.parametrize("budget_s", [60.0, 0.01])
def test_r6_no_call_is_running_at_the_moment_the_audio_is_given_up(
    budget_s: float,
) -> None:
    async def scenario() -> None:
        provider = HeldSpeech(fail={PARTS[0]: ProviderUnavailableError("down")})
        if budget_s > 1:
            provider.gate(PARTS[0]).set()

        # Awaited directly: a task of its own would give the stopped calls one
        # more step to end, and hide a return that didn't wait for them.
        assert await voice.spoken_audio(provider, REPLY, budget_s) is None

        assert provider.running == set()
        assert asyncio.all_tasks() == {asyncio.current_task()}

    play(scenario())


def test_r5_two_failed_sentences_are_reported_once(
    capsys: pytest.CaptureFixture[str],
) -> None:
    async def scenario() -> None:
        provider = HeldSpeech(
            fail=dict.fromkeys(PARTS[:2], ProviderUnavailableError("down"))
        )
        for part in PARTS:
            provider.gate(part).set()
        assert await speak(provider) is None

    play(scenario())

    assert [event["event"] for event in events(capsys)] == ["voice_reply_unspoken"]


def test_r5_a_sentence_without_audio_drops_all_of_it(
    capsys: pytest.CaptureFixture[str],
) -> None:
    async def scenario() -> None:
        provider = HeldSpeech(silent=frozenset({PARTS[1]}))
        for part in PARTS[:2]:
            provider.gate(part).set()
        assert await speak(provider) is None
        assert provider.stopped == [PARTS[2]]

    play(scenario())

    (event,) = events(capsys)
    assert (event["event"], event["error_code"]) == (
        "voice_reply_unspoken",
        "speech_unavailable",
    )


@pytest.mark.parametrize("reply", ["", "  "])
def test_r5_a_reply_with_nothing_to_say_is_not_silent_audio(
    reply: str, capsys: pytest.CaptureFixture[str]
) -> None:
    provider = SpyProvider(synthesize_error=ValueError("empty"))

    assert asyncio.run(voice.spoken_audio(provider, reply, 60.0)) is None

    assert provider.spoken == [reply]
    assert [event["event"] for event in events(capsys)] == ["voice_reply_unspoken"]


def test_r5_one_late_sentence_gives_up_and_stops_the_rest(
    capsys: pytest.CaptureFixture[str],
) -> None:
    async def scenario() -> None:
        provider = HeldSpeech()
        provider.gate(PARTS[0]).set()

        assert await speak(provider, budget_s=0.01) is None

        assert sorted(provider.stopped) == sorted(PARTS[1:])
        assert asyncio.all_tasks() == {asyncio.current_task()}

    play(scenario())

    (event,) = events(capsys)
    assert (event["event"], event["error_code"]) == (
        "voice_reply_unspoken",
        "speech_timeout",
    )


def test_r6_a_cancelled_turn_stops_every_sentence() -> None:
    async def scenario() -> None:
        provider = HeldSpeech()
        task = speak(provider)
        await settle()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

        assert sorted(provider.stopped) == sorted(PARTS)
        assert asyncio.all_tasks() == {asyncio.current_task()}

    play(scenario())
