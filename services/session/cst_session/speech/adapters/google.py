"""Google speech adapter: Speech-to-Text V2 Chirp 3 and Cloud Text-to-Speech (#20, D-1).

Data handling (POLICY DAT-4 to DAT-7, threat model T6 and T9)
-------------------------------------------------------------
* Both APIs are called over REST on the ``us`` regional hosts only. The host
  maps are closed, and settings refuse every other location, ``global``
  included, so audio and text never leave the ``us`` multi-region.
* Speech-to-Text uses the synchronous ``recognize`` method only. Its results
  come back in the response and are never written to storage by Google
  (setting 10). The URL builders are the only way this module makes a URL,
  and they take no method or path.
* Text-to-Speech requests name a voice from a closed allow-list and never set
  a model, so no generative TTS model can be reached (setting 11).
* Audio and text stay in memory. Error messages are fixed strings that never
  include audio, transcript text, synthesis input or vendor error bodies, and
  every library error is raised ``from None``.

Wire format
-----------
* STT: ``POST /v2/projects/{project}/locations/us/recognizers/_:recognize``
  with ``chirp_3`` and explicit LINEAR16 at 16 kHz mono, which is the
  interface's transcription format. The stream is buffered into one call, so
  there are no partial events, and past 60 s the call is refused.
* TTS: ``POST /v1/text:synthesize`` with LINEAR16 at 24 kHz, which Google
  returns as a WAV file. The header is parsed strictly and the samples are
  yielded in 100 ms chunks.
"""

import asyncio
import base64
import binascii
import json
import math
import re
import struct
from collections.abc import AsyncIterable, AsyncIterator, Mapping
from dataclasses import dataclass
from typing import Final, Protocol

from cst_session.speech.errors import (
    ProviderTimeoutError,
    ProviderUnavailableError,
    UnsupportedAudioError,
)
from cst_session.speech.interface import (
    BYTES_PER_SAMPLE,
    SYNTHESIS_FORMAT,
    TRANSCRIPTION_FORMAT,
    AudioFormat,
    TranscriptEvent,
    is_whole_samples,
)

STT_HOSTS: Final = {"us": "https://us-speech.googleapis.com"}
TTS_HOSTS: Final = {"us": "https://us-texttospeech.googleapis.com"}
STT_MODEL: Final = "chirp_3"
LANGUAGE_CODE: Final = "en-US"
DEFAULT_VOICE: Final = "en-US-Chirp3-HD-Aoede"
STT_DEADLINE_S: Final = 10.0
TTS_DEADLINE_S: Final = 10.0

# The synchronous method takes at most one minute of audio.
MAX_SYNC_AUDIO_SECONDS: Final = 60
MAX_SYNC_AUDIO_BYTES: Final = (
    MAX_SYNC_AUDIO_SECONDS * TRANSCRIPTION_FORMAT.sample_rate_hz * BYTES_PER_SAMPLE
)
CHUNK_MS: Final = 100

_VOICE: Final = re.compile(r"en-US-(Chirp3-HD-[A-Za-z]+|Standard-[A-Z])", re.ASCII)
_PROJECT: Final = re.compile(r"[a-z][a-z0-9-]{4,28}[a-z0-9]", re.ASCII)
_PCM_FORMAT_TAG: Final = 1
_FMT_MIN_BYTES: Final = 16

_REFUSED: Final = "speech provider refused the request"
_UNREADABLE: Final = "speech provider sent an unreadable response"
_BAD_FORMAT: Final = "speech provider returned an unexpected format"
_TIMED_OUT: Final = "speech provider timed out"


class GoogleConfigError(ValueError):
    """The Google speech settings are not allowed. Stops startup."""


class GoogleTransport(Protocol):
    """The network seam.

    ``post_json`` returns the status and, for a 2xx only, the body. Any other
    status gives ``None``: a failed call's body is never read. Implementations
    raise ``ProviderUnavailableError`` or ``ProviderTimeoutError`` for every
    network failure, never a library error.
    """

    async def post_json(
        self, url: str, body: Mapping[str, object]
    ) -> tuple[int, bytes | None]: ...


@dataclass(frozen=True)
class GoogleSpeechSettings:
    """Adapter settings. They come from the environment, never from a request."""

    project: str
    location: str = "us"
    voice: str = DEFAULT_VOICE
    stt_deadline_s: float = STT_DEADLINE_S
    tts_deadline_s: float = TTS_DEADLINE_S

    def __post_init__(self) -> None:
        _require_location(self.location)
        if not _PROJECT.fullmatch(self.project):
            raise GoogleConfigError("CST_PROJECT_ID is not a valid project id")
        _require_voice(self.voice)
        for deadline in (self.stt_deadline_s, self.tts_deadline_s):
            if not (math.isfinite(deadline) and deadline > 0):
                raise GoogleConfigError(
                    "speech deadlines must be positive numbers of seconds"
                )


def recognize_url(*, project: str, location: str) -> str:
    """The synchronous ``recognize`` URL on the implicit recognizer."""
    host = _require_location(location, STT_HOSTS)
    return f"{host}/v2/projects/{project}/locations/{location}/recognizers/_:recognize"


def synthesize_url(*, location: str) -> str:
    """The ``text:synthesize`` URL on the regional host."""
    host = _require_location(location, TTS_HOSTS)
    return f"{host}/v1/text:synthesize"


def build_recognize_request(audio: bytes) -> dict[str, object]:
    return {
        "config": {
            "model": STT_MODEL,
            "languageCodes": [LANGUAGE_CODE],
            "explicitDecodingConfig": {
                "encoding": "LINEAR16",
                "sampleRateHertz": TRANSCRIPTION_FORMAT.sample_rate_hz,
                "audioChannelCount": 1,
            },
        },
        "content": base64.b64encode(audio).decode("ascii"),
    }


def build_synthesize_request(
    text: str, *, voice: str, sample_rate_hz: int
) -> dict[str, object]:
    """The request body. It names a voice and never a model (setting 11)."""
    _require_voice(voice)
    return {
        "input": {"text": text},
        "voice": {"languageCode": LANGUAGE_CODE, "name": voice},
        "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": sample_rate_hz},
    }


def pcm_from_wav(raw: bytes, *, sample_rate_hz: int) -> bytes:
    """The samples of a PCM, mono, 16-bit WAV at ``sample_rate_hz``.

    Anything else raises ``ProviderUnavailableError`` with a fixed message.
    """
    if len(raw) < 12 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise ProviderUnavailableError(_BAD_FORMAT)
    fmt_seen = False
    for name, payload in _riff_chunks(raw):
        if name == b"fmt ":
            _require_pcm_format(payload, sample_rate_hz)
            fmt_seen = True
        elif name == b"data":
            if not fmt_seen or not payload or not is_whole_samples(payload):
                raise ProviderUnavailableError(_BAD_FORMAT)
            return payload
    raise ProviderUnavailableError(_BAD_FORMAT)


class GoogleSpeechProvider:
    """A ``SpeechProvider`` backed by Chirp 3 sync recognition and Cloud TTS."""

    def __init__(
        self, settings: GoogleSpeechSettings, transport: GoogleTransport
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._recognize_url = recognize_url(
            project=settings.project, location=settings.location
        )
        self._synthesize_url = synthesize_url(location=settings.location)

    def __repr__(self) -> str:
        return f"GoogleSpeechProvider(voice={self._settings.voice!r})"

    async def transcribe(
        self,
        audio: AsyncIterable[bytes],
        audio_format: AudioFormat = TRANSCRIPTION_FORMAT,
    ) -> AsyncIterator[TranscriptEvent]:
        _require_format(audio_format, TRANSCRIPTION_FORMAT)
        buffered = await _buffer(audio)
        raw = await self._post(
            self._recognize_url,
            build_recognize_request(buffered),
            self._settings.stt_deadline_s,
        )
        yield TranscriptEvent(text=_transcript(raw), is_final=True)

    async def synthesize(
        self,
        text: str,
        audio_format: AudioFormat = SYNTHESIS_FORMAT,
    ) -> AsyncIterator[bytes]:
        if not text.strip():
            raise ValueError("text to synthesize must not be empty")
        _require_format(audio_format, SYNTHESIS_FORMAT)
        body = build_synthesize_request(
            text,
            voice=self._settings.voice,
            sample_rate_hz=SYNTHESIS_FORMAT.sample_rate_hz,
        )
        raw = await self._post(
            self._synthesize_url, body, self._settings.tts_deadline_s
        )
        pcm = pcm_from_wav(
            audio_content(raw), sample_rate_hz=SYNTHESIS_FORMAT.sample_rate_hz
        )
        step = SYNTHESIS_FORMAT.sample_rate_hz * BYTES_PER_SAMPLE * CHUNK_MS // 1000
        for start in range(0, len(pcm), step):
            yield pcm[start : start + step]

    async def _post(
        self, url: str, body: Mapping[str, object], deadline_s: float
    ) -> bytes:
        try:
            async with asyncio.timeout(deadline_s):
                status, raw = await self._transport.post_json(url, body)
        except TimeoutError:
            raise ProviderTimeoutError(_TIMED_OUT) from None
        if not 200 <= status < 300 or raw is None:
            raise ProviderUnavailableError(_REFUSED)
        return raw


def _require_location(location: str, hosts: Mapping[str, str] = STT_HOSTS) -> str:
    host = hosts.get(location)
    if host is None:
        raise GoogleConfigError(
            "CST_SPEECH_LOCATION must be one of: " + ", ".join(sorted(hosts))
        )
    return host


def _require_voice(voice: str) -> None:
    if not _VOICE.fullmatch(voice):
        raise GoogleConfigError(
            "the Google voice must be an en-US Chirp 3 HD or Standard voice"
        )


def _require_format(actual: AudioFormat, expected: AudioFormat) -> None:
    if actual != expected:
        raise UnsupportedAudioError("audio format is not supported")


async def _buffer(audio: AsyncIterable[bytes]) -> bytes:
    """The whole stream, checked chunk by chunk before any billed call."""
    chunks: list[bytes] = []
    size = 0
    async for chunk in audio:
        if not chunk or not is_whole_samples(chunk):
            raise UnsupportedAudioError("audio chunk is not whole 16-bit samples")
        size += len(chunk)
        if size > MAX_SYNC_AUDIO_BYTES:
            raise UnsupportedAudioError("audio is longer than the provider accepts")
        chunks.append(chunk)
    if not chunks:
        raise UnsupportedAudioError("no audio was received")
    return b"".join(chunks)


def _json_object(raw: bytes) -> dict[str, object]:
    try:
        payload = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ProviderUnavailableError(_UNREADABLE) from None
    if not isinstance(payload, dict):
        raise ProviderUnavailableError(_UNREADABLE)
    return payload


def _transcript(raw: bytes) -> str:
    """The top alternative of every result, joined with spaces."""
    results = _json_object(raw).get("results", [])
    if not isinstance(results, list):
        raise ProviderUnavailableError(_UNREADABLE)
    parts: list[str] = []
    for result in results:
        if not isinstance(result, dict):
            raise ProviderUnavailableError(_UNREADABLE)
        alternatives = result.get("alternatives", [])
        if not isinstance(alternatives, list):
            raise ProviderUnavailableError(_UNREADABLE)
        if not alternatives:
            continue
        top = alternatives[0]
        text = top.get("transcript", "") if isinstance(top, dict) else None
        if not isinstance(text, str):
            raise ProviderUnavailableError(_UNREADABLE)
        if text.strip():
            parts.append(text.strip())
    return " ".join(parts)


def audio_content(raw: bytes) -> bytes:
    """The WAV bytes in a ``text:synthesize`` response, or a fixed-message error."""
    content = _json_object(raw).get("audioContent")
    if not isinstance(content, str) or not content:
        raise ProviderUnavailableError(_UNREADABLE)
    try:
        return base64.b64decode(content, validate=True)
    except (binascii.Error, ValueError):
        raise ProviderUnavailableError(_UNREADABLE) from None


def _riff_chunks(raw: bytes) -> list[tuple[bytes, bytes]]:
    """The sub-chunks after the RIFF header. A chunk past the end is refused."""
    chunks: list[tuple[bytes, bytes]] = []
    position = 12
    while position + 8 <= len(raw):
        name = raw[position : position + 4]
        (size,) = struct.unpack_from("<I", raw, position + 4)
        start = position + 8
        end = start + size
        if end > len(raw):
            raise ProviderUnavailableError(_BAD_FORMAT)
        chunks.append((name, raw[start:end]))
        position = end + (size & 1)
    return chunks


def _require_pcm_format(payload: bytes, sample_rate_hz: int) -> None:
    if len(payload) < _FMT_MIN_BYTES:
        raise ProviderUnavailableError(_BAD_FORMAT)
    tag, channels, rate, byte_rate, block_align, bits = struct.unpack_from(
        "<HHIIHH", payload
    )
    expected = (
        _PCM_FORMAT_TAG,
        1,
        sample_rate_hz,
        sample_rate_hz * BYTES_PER_SAMPLE,
        BYTES_PER_SAMPLE,
        8 * BYTES_PER_SAMPLE,
    )
    if (tag, channels, rate, byte_rate, block_align, bits) != expected:
        raise ProviderUnavailableError(_BAD_FORMAT)
