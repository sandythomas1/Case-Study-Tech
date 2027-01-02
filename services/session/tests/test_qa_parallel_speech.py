"""QA for #288: a spoken turn is faster and is otherwise the turn it was before.

The turns go through the real route on a simulated clock, so the 26 s deadline
is the real one and no test waits for it. The stand-in voice makes its audio
word by word, so the joined audio has to equal the audio of one whole call. The
last tests use the real Google adapter over a fake network. Everything is
synthetic, and nothing reaches a vendor.
"""

import asyncio
import base64
import json
import logging
import random
import selectors
from collections import Counter
from collections.abc import AsyncIterator, Callable, Coroutine
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from cst_session import voice
from cst_session.identity.domain import AccessState
from cst_session.persona.port import PersonaReply
from cst_session.sentences import MIN_SPOKEN_CHARS, spoken_parts
from cst_session.speech import (
    SYNTHESIS_FORMAT,
    AudioFormat,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from cst_session.speech.adapters.google import (
    GoogleSpeechProvider,
    GoogleSpeechSettings,
)
from cst_session.speech.adapters.google_transport import HttpxGoogleTransport
from cst_session.voice import (
    MAX_CONCURRENT_VOICE_TURNS,
    MAX_PARALLEL_PARTS,
    VOICE_TURN_DEADLINE_S,
    VOICE_TURNS_PATH,
)
from tests.api_fakes import TOKEN
from tests.conduct_fakes import DEMEANING
from tests.google_fakes import PROJECT, synthesize_body, wav
from tests.lifecycle_fakes import started
from tests.test_voice_turn_api import SPEECH, SpyProvider, Voice, voice_app

SENTENCES = (
    "I have been staying up until two or three most nights lately.",
    "My roommate keeps asking me if I want to go and get some dinner.",
    "I keep making something up, because it is easier than explaining it.",
    "Then I sleep through my morning class and feel awful about that.",
    "My parents would be so disappointed if they saw that midterm grade.",
    "Is that the kind of thing that people usually come in here for?",
)
THREE = " ".join(SENTENCES[:3])
SIX = " ".join(SENTENCES)
# The moment speech gives up, so the text still goes out inside the deadline.
GIVES_UP_AT_S = VOICE_TURN_DEADLINE_S - 1.0
HANG_LIMIT_S = 10.0


def audio_of(text: str) -> bytes:
    """Two bytes a letter and no mark between words: a join can't hide a mix-up."""
    return b"".join(word.encode("utf-16-le") for word in text.split())


class SimulatedTime(selectors.SelectSelector):
    """Where a loop would sleep until its next timer, the clock jumps there."""

    now = 1_000.0

    def select(
        self, timeout: float | None = None
    ) -> list[tuple[selectors.SelectorKey, int]]:
        if timeout is None:
            return super().select(None)
        ready = super().select(0)
        if not ready and timeout > 0:
            self.now += timeout
        return ready


class SimulatedLoop(asyncio.SelectorEventLoop):
    def __init__(self) -> None:
        self.simulated = SimulatedTime()
        super().__init__(self.simulated)

    def time(self) -> float:
        return self.simulated.now


@dataclass
class TimedSpeech(SpyProvider):
    """Takes ``seconds`` a call, or what ``slow`` says for the sentence spoken.

    ``faults`` maps a sentence to what goes wrong in any call that holds it.
    """

    seconds: float = 1.0
    slow: dict[str, float] = field(default_factory=dict)
    faults: dict[str, str] = field(default_factory=dict)
    running: int = 0
    most_at_once: int = 0
    began: asyncio.Event = field(default_factory=asyncio.Event)

    async def synthesize(
        self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
    ) -> AsyncIterator[bytes]:
        self.spoken.append(text)
        self.running += 1
        self.most_at_once = max(self.most_at_once, self.running)
        self.began.set()
        fault = next((name for key, name in self.faults.items() if key in text), None)
        try:
            if fault == "at once":
                raise ProviderUnavailableError(f"refused: {text}")
            await asyncio.sleep(self.slow.get(text, self.seconds))
            if fault == "timeout":
                raise ProviderTimeoutError(f"slow: {text}")
            if fault == "bug":
                raise RuntimeError(f"unexpected: {text}")
            if fault == "silent":
                return
            words = text.split()
            for number, word in enumerate(words):
                if fault == "mid-stream" and number == len(words) // 2:
                    raise ProviderUnavailableError(f"cut off: {text}")
                await asyncio.sleep(0)
                yield audio_of(word)
        finally:
            self.running -= 1


def simulate[T](scenario: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(scenario, loop_factory=SimulatedLoop)


def app_with(provider: SpyProvider, reply: str) -> Voice:
    target = voice_app(provider)
    target.h.persona.reply_text = reply
    return target


async def post(target: Voice, state: str, token: str = TOKEN) -> httpx.Response:
    """One turn in this loop, so its clock is the test's."""
    transport = httpx.ASGITransport(app=target.client.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://v") as client:
        return await client.post(
            VOICE_TURNS_PATH,
            json={"state": state, "audio": base64.b64encode(SPEECH).decode()},
            headers={"Authorization": f"Bearer {token}"},
        )


async def timed_post(
    target: Voice, monkeypatch: pytest.MonkeyPatch
) -> tuple[httpx.Response, float]:
    """The response to a first turn, and how long it took on the simulated clock."""
    clock = asyncio.get_running_loop().time
    monkeypatch.setattr(voice, "time", SimpleNamespace(perf_counter=clock))
    began = clock()
    response = await post(target, started(target.h))
    return response, clock() - began


def audio_in(response: httpx.Response) -> bytes:
    return base64.b64decode(response.json()["audio"])


def assert_text_only(response: httpx.Response, reply: str) -> None:
    body = response.json()
    assert response.status_code == 200
    assert body["audio"] is None
    assert body["reply"] == reply
    assert body["state"] and body["remaining_ms"] > 0


def only_this_task() -> bool:
    return asyncio.all_tasks() == {asyncio.current_task()}


# --- The turn is the same, and faster ------------------------------------------------


@pytest.mark.parametrize(
    ("reply", "rounds"),
    [(SENTENCES[0], 1), (THREE, 1), (SIX, 2)],
    ids=["one", "three", "six"],
)
def test_a_turn_gives_the_audio_of_one_whole_call_in_the_time_of_a_part(
    reply: str, rounds: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = TimedSpeech(seconds=2.0)
    target = app_with(provider, reply)

    response, took = simulate(timed_post(target, monkeypatch))

    assert response.status_code == 200
    assert response.json()["reply"] == reply
    assert audio_in(response) == audio_of(reply)
    assert took == pytest.approx(2.0 * rounds)
    assert sum(map(len, provider.spoken)) <= len(reply)


def test_every_order_of_finishing_gives_the_same_audio(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    rng = random.Random(288)
    for _ in range(40):
        slow = {sentence: rng.uniform(0.1, 3.0) for sentence in SENTENCES}
        target = app_with(TimedSpeech(slow=slow), SIX)

        response, _took = simulate(timed_post(target, monkeypatch))

        assert audio_in(response) == audio_of(SIX), slow


def test_a_warned_turn_is_spoken_in_parts_and_an_ending_is_not_spoken() -> None:
    provider = TimedSpeech()
    target = app_with(provider, THREE)
    target.h.conduct.default = DEMEANING

    async def scenario() -> tuple[httpx.Response, httpx.Response]:
        warned = await post(target, started(target.h))
        return warned, await post(target, warned.json()["state"])

    warned, ended = simulate(scenario())

    assert warned.json()["conduct"] == "warning"
    assert audio_in(warned) == audio_of(THREE)
    assert ended.json()["conduct"] == "ended"
    assert ended.json()["audio"] is None and ended.json()["reply"] is None
    # Three parts for the warned turn, and no call for the ending.
    assert provider.spoken == list(SENTENCES[:3])


# --- Any failure gives the whole reply as text ---------------------------------------


@pytest.mark.parametrize("failing", [0, 1, 2, 5])
@pytest.mark.parametrize("fault", ["at once", "mid-stream", "timeout", "silent"])
def test_one_bad_part_gives_the_reply_as_text_and_the_next_turn_works(
    fault: str,
    failing: int,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    provider = TimedSpeech(faults={SENTENCES[failing]: fault})
    target = app_with(provider, SIX)

    async def scenario() -> tuple[httpx.Response, httpx.Response]:
        response, _took = await timed_post(target, monkeypatch)
        assert provider.running == 0
        assert only_this_task()
        provider.faults.clear()
        return response, await post(target, response.json()["state"])

    response, after = simulate(scenario())

    assert_text_only(response, SIX)
    assert audio_in(after) == audio_of(SIX)
    events = Counter(
        json.loads(line)["event"] for line in capsys.readouterr().out.splitlines()
    )
    assert events["voice_reply_unspoken"] == 1
    assert events["voice_turn"] == 2


@pytest.mark.parametrize("late", [0, 2, 5])
def test_a_late_part_gives_text_one_second_before_the_deadline(
    late: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = TimedSpeech(slow={SENTENCES[late]: 60.0})
    target = app_with(provider, SIX)

    async def scenario() -> httpx.Response:
        response, took = await timed_post(target, monkeypatch)
        assert took == pytest.approx(GIVES_UP_AT_S)
        assert provider.running == 0
        assert only_this_task()
        return response

    assert_text_only(simulate(scenario()), SIX)


@pytest.mark.parametrize(
    ("persona_s", "spoken"),
    [(GIVES_UP_AT_S - 2.1, True), (GIVES_UP_AT_S - 1.9, False), (25.5, False)],
)
def test_a_slow_persona_leaves_speech_only_what_is_left_of_the_one_deadline(
    persona_s: float, spoken: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = TimedSpeech(seconds=2.0)
    target = app_with(provider, THREE)

    async def slow_reply(**_: object) -> PersonaReply:
        await asyncio.sleep(persona_s)
        return PersonaReply(text=THREE)

    monkeypatch.setattr(target.h.persona, "reply", slow_reply)

    response, took = simulate(timed_post(target, monkeypatch))

    assert took < VOICE_TURN_DEADLINE_S
    if spoken:
        assert audio_in(response) == audio_of(THREE)
    else:
        assert_text_only(response, THREE)


def test_a_turn_stopped_during_speech_leaves_no_call_and_frees_the_student() -> None:
    provider = TimedSpeech(seconds=5.0)
    target = app_with(provider, SIX)

    async def scenario() -> httpx.Response:
        state = started(target.h)
        turn = asyncio.create_task(post(target, state))
        await provider.began.wait()
        await asyncio.sleep(1.0)
        assert provider.running == MAX_PARALLEL_PARTS

        turn.cancel()
        with pytest.raises(asyncio.CancelledError):
            await turn

        assert provider.running == 0
        assert only_this_task()
        # The two queued parts never started, so they were never paid for.
        assert len(provider.spoken) == MAX_PARALLEL_PARTS
        return await post(target, state)

    assert audio_in(simulate(scenario())) == audio_of(SIX)


def test_full_turns_at_once_keep_their_own_audio_and_the_call_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tokens = {
        f"token-{n}": f"synthUid2{n:02d}" for n in range(MAX_CONCURRENT_VOICE_TURNS)
    }
    provider = TimedSpeech(seconds=0.05)
    target = voice_app(provider, tokens=tokens)
    replies = [
        " ".join(f"Student {number}. {sentence}" for sentence in SENTENCES)
        for number in range(len(tokens))
    ]
    waiting = replies.copy()
    everyone = asyncio.Event()

    async def own_reply(**_: object) -> PersonaReply:
        text = waiting.pop()
        if not waiting:
            everyone.set()
        await everyone.wait()
        return PersonaReply(text=text)

    monkeypatch.setattr(target.h.persona, "reply", own_reply)

    async def turn(token: str, uid: str) -> httpx.Response:
        target.store.access[uid] = AccessState.APPROVED
        state = target.h.sessions.start(
            owner_uid=uid,
            scenario_id="routine_intake",
            crisis_opt_in=False,
            save_transcript=False,
        ).state
        return await post(target, state, token)

    async def scenario() -> list[httpx.Response]:
        return await asyncio.gather(*(turn(*pair) for pair in tokens.items()))

    # Real time: four sign-in checks run in threads while other turns have timers.
    responses = asyncio.run(asyncio.wait_for(scenario(), HANG_LIMIT_S))

    assert sorted(response.json()["reply"] for response in responses) == replies
    for response in responses:
        assert audio_in(response) == audio_of(response.json()["reply"])
    assert provider.most_at_once == MAX_CONCURRENT_VOICE_TURNS * MAX_PARALLEL_PARTS


# --- Nothing said is logged (DAT-7) ---------------------------------------------------


@pytest.mark.parametrize(
    ("fault", "status"), [("at once", 200), ("mid-stream", 200), ("bug", 500)]
)
def test_no_log_or_loop_message_holds_the_reply_when_every_part_fails(
    fault: str,
    status: int,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Each error's own message holds the sentence, as a careless provider's might.
    provider = TimedSpeech(faults=dict.fromkeys(SENTENCES, fault))
    target = app_with(provider, SIX)
    complaints: list[dict[str, Any]] = []

    async def scenario() -> httpx.Response:
        loop = asyncio.get_running_loop()
        loop.set_debug(True)
        loop.set_exception_handler(lambda _loop, context: complaints.append(context))
        response = await post(target, started(target.h))
        assert provider.running == 0
        assert only_this_task()
        return response

    with caplog.at_level(logging.DEBUG):
        response = simulate(scenario())

    assert response.status_code == status
    if status == 500:
        assert response.json() == {"detail": "Internal server error."}
    assert complaints == []
    printed = capsys.readouterr()
    written = printed.out + printed.err + caplog.text
    assert "unspoken" in written or "unhandled_error" in written
    for sentence in SENTENCES:
        assert sentence[:20] not in written


# --- The real Google adapter over a fake network -------------------------------------


class FixedToken:
    def token(self) -> str:
        return "synthetic-access-token"


@dataclass
class FakeNetwork(httpx.AsyncBaseTransport):
    """Answers each synthesis call by its text, and counts what is still open.

    ``broken`` is refused once every other call is part-way through its body.
    """

    broken: str | None = None
    hang: bool = False
    audio: Callable[[str], bytes] = audio_of
    others: int = 2
    opened: int = 0
    closed: int = 0
    reading: int = 0
    all_reading: asyncio.Event = field(default_factory=asyncio.Event)

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        text = json.loads(request.content)["input"]["text"]
        self.opened += 1
        if text == self.broken:
            await self.all_reading.wait()
            return httpx.Response(500, stream=Body(self, b"", hang=False))
        body = synthesize_body(wav(self.audio(text)))
        return httpx.Response(200, stream=Body(self, body, hang=self.hang))


@dataclass
class Body(httpx.AsyncByteStream):
    network: FakeNetwork
    content: bytes
    hang: bool

    async def __aiter__(self) -> AsyncIterator[bytes]:
        half = len(self.content) // 2
        yield self.content[:half]
        if self.hang:
            self.network.reading += 1
            if self.network.reading == self.network.others:
                self.network.all_reading.set()
            await asyncio.Event().wait()
        yield self.content[half:]

    async def aclose(self) -> None:
        self.network.closed += 1


def google(network: FakeNetwork) -> GoogleSpeechProvider:
    return GoogleSpeechProvider(
        GoogleSpeechSettings(project=PROJECT),
        HttpxGoogleTransport(FixedToken(), transport=network),
    )


def in_time[T](scenario: Coroutine[Any, Any, T]) -> T:
    """In real time, because the adapter fetches its token in a thread."""
    return asyncio.run(asyncio.wait_for(scenario, HANG_LIMIT_S))


def test_google_parts_join_into_the_audio_of_the_whole_reply() -> None:
    network = FakeNetwork()

    spoken = in_time(voice.spoken_audio(google(network), SIX, 60.0))

    assert spoken == audio_of(SIX)
    assert network.opened == network.closed == len(SENTENCES)


def test_a_refused_google_part_releases_the_connections_of_the_others() -> None:
    network = FakeNetwork(broken=SENTENCES[1], hang=True)

    async def scenario() -> None:
        assert await voice.spoken_audio(google(network), THREE, 60.0) is None
        assert network.opened == network.closed == 3
        assert only_this_task()

    in_time(scenario())


def test_a_stopped_turn_releases_every_google_connection() -> None:
    network = FakeNetwork(hang=True, others=3)

    async def scenario() -> None:
        turn = asyncio.create_task(voice.spoken_audio(google(network), THREE, 60.0))
        await network.all_reading.wait()
        assert network.closed == 0

        turn.cancel()
        with pytest.raises(asyncio.CancelledError):
            await turn

        assert network.opened == network.closed == 3

    in_time(scenario())


@pytest.mark.parametrize("odd", [0, 1, 2])
def test_a_google_part_of_an_odd_length_never_shifts_the_ones_after_it(
    odd: int,
) -> None:
    def audio(text: str) -> bytes:
        return audio_of(text) + (b"\0" if text == SENTENCES[odd] else b"")

    network = FakeNetwork(audio=audio)

    assert in_time(voice.spoken_audio(google(network), THREE, 60.0)) is None


# --- Splitting: no word is lost, repeated or moved -----------------------------------

AWKWARD = (
    "I midterm Dr. Lee J. R. e.g. a.m. U.S. 7.5 $3.50 2:30 1. fine. Really? Wow! "
    "what?! okay… but... . ! ” “No.” (left.) ‘so.’ — - * **Right.** 😢 done.😅 "
    "Ничего. 不知道。 لماذا؟ ¿Es así?"
)


def test_random_replies_keep_every_word_in_order() -> None:
    rng = random.Random(288)
    for _ in range(3_000):
        words = rng.choices(AWKWARD.split(), k=rng.randint(1, 90))
        reply = "".join(word + rng.choice((" ", "  ", "\n", "\n\n")) for word in words)

        parts = spoken_parts(reply)

        assert " ".join(parts).split() == words
        assert sum(map(len, parts)) <= len(reply)
        if len(parts) > 1:
            assert min(map(len, parts)) >= MIN_SPOKEN_CHARS


@pytest.mark.parametrize(
    "reply",
    [
        "i dont know i just keep lying there thinking about the exam " * 6,
        "I keep going over the same problem again and again, and " * 30
        + "then I stop.",
        "我最近一直睡不着。我的父母什么都不知道。" * 6,
    ],
    ids=["no punctuation", "one very long sentence", "another alphabet"],
)
def test_a_reply_with_no_place_to_split_is_spoken_whole(reply: str) -> None:
    assert spoken_parts(reply) == [reply.strip()]


def test_a_mixed_mark_and_a_closing_quote_end_a_sentence() -> None:
    first = "My dad asked how I could possibly get a fifty-two on it?!"
    second = "He said, “You are not even trying, and we both know it!”"
    third = "I just sat there and did not say anything to him at all."

    assert spoken_parts(f"{first} {second}\n{third}") == [first, second, third]
