"""One round trip per enabled speech provider, through the real adapters (#20 A9).

Owner-run only: ``uv run pytest -m live tests/live/test_live_speech.py`` from
``services/session``. The default ``uv run pytest`` skips it (``addopts`` in
``pyproject.toml``). It needs:

- ``CST_PROJECT_ID`` and the same ``CST_SPEECH_*`` settings the service gets
  (``CST_SPEECH_BENCH=enabled`` and ``CST_SPEECH_BENCH_PROVIDERS``), plus
  ``CST_DEEPGRAM_API_KEY`` in the environment when Deepgram is enabled;
- application default credentials for the ``cst-session`` service account
  (``gcloud auth application-default login --impersonate-service-account=...``),
  so a pass shows that account can transcribe and synthesize with no Speech
  IAM role;
- the committed bench clips (``scripts/make_bench_clips.py`` has run).

It checks shape and timing only and prints nothing. A failure message holds
counts and durations, never a transcript or audio (DAT-7).
"""

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator

import pytest

from cst_session.bench import manifest
from cst_session.bench.clips import committed_clips
from cst_session.speech.adapters.factory import (
    PROVIDER_NAMES,
    SpeechSettings,
    build_speech_providers,
)
from cst_session.speech.interface import SpeechProvider, TranscriptEvent

CLIP_INDEX = 0
CHUNK_BYTES = 3_200  # 100 ms of 16 kHz s16le mono
SYNTHETIC_LINE = "Thanks for coming in today."
ROUND_TRIP_LIMIT_S = 30.0

pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(
        not os.environ.get("CST_PROJECT_ID"),
        reason="CST_PROJECT_ID is not set: export the dev project's speech settings",
    ),
    pytest.mark.skipif(
        not manifest.CLIP_SHA256,
        reason="no committed bench clips: run scripts/make_bench_clips.py first",
    ),
]


def enabled_provider(name: str) -> SpeechProvider:
    providers = build_speech_providers(SpeechSettings())
    if name not in providers:
        pytest.skip(f"{name} is not enabled in CST_SPEECH_BENCH_PROVIDERS")
    return providers[name]


async def chunks(audio: bytes) -> AsyncIterator[bytes]:
    for start in range(0, len(audio), CHUNK_BYTES):
        yield audio[start : start + CHUNK_BYTES]


async def transcribe(provider: SpeechProvider, audio: bytes) -> list[TranscriptEvent]:
    return [event async for event in provider.transcribe(chunks(audio))]


async def synthesize(provider: SpeechProvider, text: str) -> bytes:
    return b"".join([part async for part in provider.synthesize(text)])


@pytest.mark.parametrize("name", PROVIDER_NAMES)
def test_the_provider_transcribes_a_committed_clip(
    name: str, caplog: pytest.LogCaptureFixture, capsys: pytest.CaptureFixture[str]
) -> None:
    provider = enabled_provider(name)
    clip = committed_clips().clip(CLIP_INDEX)
    assert clip is not None, "the committed clip does not match its manifest hash"
    caplog.set_level(logging.DEBUG)

    started = time.monotonic()
    events = asyncio.run(transcribe(provider, clip))
    elapsed = time.monotonic() - started

    final = " ".join(event.text for event in events if event.is_final).strip()
    assert final, f"{name} returned no final transcript ({len(events)} events)"
    assert elapsed < ROUND_TRIP_LIMIT_S, f"{name} took {elapsed:.1f} s"
    printed = capsys.readouterr()
    for leak in (caplog.text, printed.out, printed.err):
        assert final not in leak, f"{name}: the transcript reached a log or stdout"


@pytest.mark.parametrize("name", PROVIDER_NAMES)
def test_the_provider_synthesizes_a_line(
    name: str, caplog: pytest.LogCaptureFixture, capsys: pytest.CaptureFixture[str]
) -> None:
    provider = enabled_provider(name)
    caplog.set_level(logging.DEBUG)

    started = time.monotonic()
    audio = asyncio.run(synthesize(provider, SYNTHETIC_LINE))
    elapsed = time.monotonic() - started

    assert audio, f"{name} returned no audio"
    assert len(audio) % 2 == 0, f"{name} returned a partial sample ({len(audio)} bytes)"
    assert elapsed < ROUND_TRIP_LIMIT_S, f"{name} took {elapsed:.1f} s"
    printed = capsys.readouterr()
    for leak in (caplog.text, printed.out, printed.err):
        assert SYNTHETIC_LINE not in leak, f"{name}: the line reached a log or stdout"
