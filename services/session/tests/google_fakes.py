"""A scripted stand-in for Google's Speech-to-Text and Text-to-Speech REST APIs.

``FakeGoogleTransport`` records every URL and body it is handed, so tests can
check what would have gone on the wire. It never opens a socket. The audio is
generated (POLICY DAT-6).
"""

import asyncio
import base64
import json
import struct
from collections.abc import Mapping
from dataclasses import dataclass, field

from cst_session.speech.errors import SpeechProviderError

PROJECT = "cst-synthetic-01"


def wav(
    pcm: bytes,
    *,
    sample_rate_hz: int = 24_000,
    channels: int = 1,
    bits_per_sample: int = 16,
    format_tag: int = 1,
    before_data: bytes = b"",
) -> bytes:
    """A RIFF/WAVE file around ``pcm``, as Cloud TTS returns for LINEAR16."""
    block_align = channels * bits_per_sample // 8
    fmt = struct.pack(
        "<HHIIHH",
        format_tag,
        channels,
        sample_rate_hz,
        sample_rate_hz * block_align,
        block_align,
        bits_per_sample,
    )
    chunks = (
        b"fmt "
        + struct.pack("<I", len(fmt))
        + fmt
        + before_data
        + b"data"
        + struct.pack("<I", len(pcm))
        + pcm
    )
    return b"RIFF" + struct.pack("<I", 4 + len(chunks)) + b"WAVE" + chunks


def chunk(name: bytes, payload: bytes) -> bytes:
    """One RIFF sub-chunk, padded to an even length."""
    padding = b"\x00" if len(payload) % 2 else b""
    return name + struct.pack("<I", len(payload)) + payload + padding


def synthesize_body(audio: bytes) -> bytes:
    return json.dumps({"audioContent": base64.b64encode(audio).decode()}).encode()


def recognize_body(*transcripts: str) -> bytes:
    return json.dumps(
        {
            "results": [
                {
                    "alternatives": [{"transcript": text, "confidence": 0.9}],
                    "resultEndOffset": "1.5s",
                    "languageCode": "en-us",
                }
                for text in transcripts
            ],
            "metadata": {"totalBilledDuration": "2s"},
        }
    ).encode()


@dataclass
class Reply:
    """How the fake answers one kind of call."""

    status: int = 200
    body: bytes | None = None
    error: SpeechProviderError | None = None
    hang: bool = False


@dataclass(frozen=True)
class Post:
    url: str
    body: Mapping[str, object]


@dataclass
class FakeGoogleTransport:
    """A ``GoogleTransport`` that answers recognize and synthesize from scripts."""

    recognize: Reply = field(
        default_factory=lambda: Reply(body=recognize_body("I have been feeling"))
    )
    synthesize: Reply = field(
        default_factory=lambda: Reply(body=synthesize_body(wav(bytes(48_000))))
    )
    posts: list[Post] = field(default_factory=list)

    async def post_json(
        self, url: str, body: Mapping[str, object]
    ) -> tuple[int, bytes | None]:
        self.posts.append(Post(url, body))
        reply = self.recognize if url.endswith(":recognize") else self.synthesize
        if reply.hang:
            await asyncio.Event().wait()
        if reply.error is not None:
            raise reply.error
        if not 200 <= reply.status < 300:
            return reply.status, None
        return reply.status, reply.body
