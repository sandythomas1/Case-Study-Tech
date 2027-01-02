"""Make the clips the owner listens to before #288 is deployed. Owner-run only.

Run from ``services/session``, signed in with owner ADC
(``gcloud auth application-default login``)::

    uv run python -m scripts.make_speech_samples --quota-project <dev project id>

It speaks three made-up replies with the persona's voice, each one twice: in a
single call, as the app does today, and with its sentences spoken at the same
time and joined by the service's own code. It writes six WAV files and a page
that plays them to ``tmp/speech-samples/``, which git ignores. Nothing is
written unless every clip works.

About 1,150 characters are sent, which costs about $0.03 at the Chirp 3 HD
price. Like the bench clips, it refuses any project but the development one. It
prints times and lengths only, never a reply or a token (DAT-7).
"""

import argparse
import asyncio
import io
import os
import sys
import time
import wave
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import Final, TextIO

from cst_session.bench import BENCH_PROJECT
from cst_session.speech import SpeechProvider, SpeechProviderError
from cst_session.speech.adapters.google import (
    GoogleSpeechProvider,
    GoogleSpeechSettings,
)
from cst_session.speech.interface import BYTES_PER_SAMPLE, SYNTHESIS_FORMAT
from cst_session.voice import spoken_audio

# Its own names, so this script outlives the bench (#156).
QUOTA_PROJECT_ENV: Final = "CST_SPEECH_QUOTA_PROJECT"
OUT_DIR: Final = Path(__file__).resolve().parents[3] / "tmp" / "speech-samples"
# Longer than any real turn allows, so a slow call is heard and not cut off.
BUDGET_S: Final = 30.0
EXIT_FAILED: Final = 1

# Made up. They hold what can make a join sound wrong: a question, a trailing
# off, short answers, a name with a title, and a change of mood.
REPLIES: Final = (
    "Yeah, I guess. I have been staying up until two or three most nights, just "
    "scrolling on my phone. Then I sleep through my morning class and feel awful "
    "about it. Is that the kind of thing people usually come in here for?",
    "My advisor, Dr. Lee, told me I should talk to somebody. I said I was fine, "
    "but... I do not think she believed me. Honestly, I am not sure that I believe "
    "me either!",
    "I do not know. My roommate keeps asking if I want to get dinner, and I keep "
    "making something up. It is easier than explaining it. Sorry, that probably "
    "sounds really bad when I say it out loud.",
)


class SampleError(Exception):
    """A clip could not be made. The message is fixed and holds no content."""


@dataclass(frozen=True)
class Clip:
    name: str
    label: str
    pcm: bytes
    took_s: float

    @property
    def length_s(self) -> float:
        return len(self.pcm) / (SYNTHESIS_FORMAT.sample_rate_hz * BYTES_PER_SAMPLE)


async def in_one_call(provider: SpeechProvider, reply: str) -> bytes:
    try:
        return b"".join([chunk async for chunk in provider.synthesize(reply)])
    except SpeechProviderError:
        return b""


async def make_samples(provider: SpeechProvider) -> list[tuple[Clip, Clip]]:
    """Each reply in one call and then joined, all or nothing."""
    pairs: list[tuple[Clip, Clip]] = []
    for number, reply in enumerate(REPLIES, start=1):
        started = time.perf_counter()
        single = await in_one_call(provider, reply)
        between = time.perf_counter()
        joined = await spoken_audio(provider, reply, BUDGET_S)
        ended = time.perf_counter()
        if not single or not joined:
            raise SampleError(f"reply {number} could not be spoken")
        pairs.append(
            (
                Clip(f"{number}-one-call.wav", "One call", single, between - started),
                Clip(f"{number}-joined.wav", "Joined", joined, ended - between),
            )
        )
    return pairs


def wav_bytes(pcm: bytes) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(SYNTHESIS_FORMAT.channels)
        out.setsampwidth(BYTES_PER_SAMPLE)
        out.setframerate(SYNTHESIS_FORMAT.sample_rate_hz)
        out.writeframes(pcm)
    return buffer.getvalue()


def page(pairs: Sequence[tuple[Clip, Clip]]) -> str:
    """One page with a player for each clip, next to what it says."""
    sections = "".join(
        f"<section><h2>Reply {number}</h2><p>{escape(reply)}</p>"
        + "".join(
            f"<p><label>{clip.label}<br>"
            f'<audio controls src="{clip.name}"></audio></label></p>'
            for clip in pair
        )
        + "</section>"
        for number, (reply, pair) in enumerate(
            zip(REPLIES, pairs, strict=True), start=1
        )
    )
    return (
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        "<title>Joined speech samples</title>"
        "<style>body{font:16px/1.5 system-ui;max-width:40rem;margin:2rem auto;"
        "padding:0 1rem}</style>"
        "<h1>Does the joined speech sound natural?</h1>"
        "<p>Listen for clicks, gaps that are too long, and changes of tone where "
        f"one sentence meets the next.</p>{sections}</html>"
    )


async def run(
    provider: SpeechProvider,
    *,
    out_dir: Path = OUT_DIR,
    out: TextIO = sys.stdout,
    err: TextIO = sys.stderr,
) -> int:
    """Speak, then write. Returns the process exit code."""
    try:
        pairs = await make_samples(provider)
    except SampleError as exc:
        err.write(f"FAILED: {exc}. No file was written.\n")
        return EXIT_FAILED
    out_dir.mkdir(parents=True, exist_ok=True)
    for number, pair in enumerate(pairs, start=1):
        for clip in pair:
            (out_dir / clip.name).write_bytes(wav_bytes(clip.pcm))
            out.write(
                f"reply {number}, {clip.label.lower()}: made in {clip.took_s:.2f} s, "
                f"{clip.length_s:.1f} s long\n"
            )
    index = out_dir / "index.html"
    index.write_text(page(pairs), encoding="utf-8")
    out.write(f"Open this page to listen: {index}\n")
    return 0


def parse_args(
    argv: Sequence[str] | None = None, environ: Mapping[str, str] = os.environ
) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="make_speech_samples", description="Make the joined speech samples."
    )
    parser.add_argument(
        "--quota-project",
        default=environ.get(QUOTA_PROJECT_ENV),
        help=f"project billed for the calls (or {QUOTA_PROJECT_ENV})",
    )
    args = parser.parse_args(argv)
    if args.quota_project != BENCH_PROJECT:
        parser.error(
            f"--quota-project or {QUOTA_PROJECT_ENV} must be the development "
            f"project, {BENCH_PROJECT}"
        )
    return args


async def _main(args: argparse.Namespace) -> int:
    from cst_session.gcp_auth import AdcTokenSource
    from cst_session.speech.adapters.google_transport import HttpxGoogleTransport

    transport = HttpxGoogleTransport(AdcTokenSource(), quota_project=args.quota_project)
    settings = GoogleSpeechSettings(project=args.quota_project)
    try:
        return await run(GoogleSpeechProvider(settings, transport))
    finally:
        await transport.aclose()


def main(argv: Sequence[str] | None = None) -> int:
    return asyncio.run(_main(parse_args(argv)))


if __name__ == "__main__":
    raise SystemExit(main())
