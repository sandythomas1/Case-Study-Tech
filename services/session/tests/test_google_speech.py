"""The Google adapter's request shapes, host pins, parsing and errors (#20, T6, T9).

Every call goes to ``FakeGoogleTransport``. Nothing reaches Google, and the
audio is generated (DAT-6).
"""

import asyncio
import base64
import inspect
import json
import re
import struct

import pytest

from cst_session.speech import (
    ProviderTimeoutError,
    ProviderUnavailableError,
    SpeechProviderError,
    TranscriptEvent,
    UnsupportedAudioError,
)
from cst_session.speech.adapters import google
from cst_session.speech.adapters.google import (
    MAX_SYNC_AUDIO_BYTES,
    STT_HOSTS,
    TTS_HOSTS,
    GoogleConfigError,
    GoogleSpeechProvider,
    GoogleSpeechSettings,
    build_recognize_request,
    build_synthesize_request,
    pcm_from_wav,
    recognize_url,
    synthesize_url,
)
from tests.google_fakes import (
    PROJECT,
    FakeGoogleTransport,
    Reply,
    chunk,
    recognize_body,
    synthesize_body,
    wav,
)
from tests.synthetic_audio import sine_tone, stream, tone_chunks

CANARY = "CANARY-9c41-speech-text"
SETTINGS = GoogleSpeechSettings(project=PROJECT)


def provider(
    transport: FakeGoogleTransport | None = None,
    settings: GoogleSpeechSettings = SETTINGS,
) -> tuple[GoogleSpeechProvider, FakeGoogleTransport]:
    transport = transport or FakeGoogleTransport()
    return GoogleSpeechProvider(settings, transport), transport


async def _transcribe(
    target: GoogleSpeechProvider, chunks: list[bytes]
) -> tuple[list[TranscriptEvent], SpeechProviderError | None]:
    events: list[TranscriptEvent] = []
    try:
        async for event in target.transcribe(stream(chunks)):
            events.append(event)
    except SpeechProviderError as error:
        return events, error
    return events, None


async def _synthesize(
    target: GoogleSpeechProvider, text: str = "What brings you in today?"
) -> tuple[list[bytes], SpeechProviderError | None]:
    chunks: list[bytes] = []
    try:
        async for piece in target.synthesize(text):
            chunks.append(piece)
    except SpeechProviderError as error:
        return chunks, error
    return chunks, None


def transcribe(
    target: GoogleSpeechProvider, chunks: list[bytes]
) -> tuple[list[TranscriptEvent], SpeechProviderError | None]:
    return asyncio.run(_transcribe(target, chunks))


def synthesize(
    target: GoogleSpeechProvider, text: str = "What brings you in today?"
) -> tuple[list[bytes], SpeechProviderError | None]:
    return asyncio.run(_synthesize(target, text))


def keys_anywhere(value: object) -> set[str]:
    if isinstance(value, dict):
        found = set(value)
        for item in value.values():
            found |= keys_anywhere(item)
        return found
    if isinstance(value, list):
        return set().union(*(keys_anywhere(item) for item in value))
    return set()


# Hosts and locations (T9)


def test_the_host_maps_are_closed_and_us_only() -> None:
    assert STT_HOSTS == {"us": "https://us-speech.googleapis.com"}
    assert TTS_HOSTS == {"us": "https://us-texttospeech.googleapis.com"}


@pytest.mark.parametrize(
    "location", ["global", "GLOBAL", "", "us-central1", "eu", "us ", "europe-west4"]
)
def test_settings_refuse_any_location_but_us(location: str) -> None:
    with pytest.raises(GoogleConfigError) as caught:
        GoogleSpeechSettings(project=PROJECT, location=location)
    assert str(caught.value) == "CST_SPEECH_LOCATION must be one of: us"


@pytest.mark.parametrize(
    "project", ["", "Bad_Project", "a", "x" * 40, "cst-1/../../other"]
)
def test_settings_refuse_a_malformed_project(project: str) -> None:
    with pytest.raises(GoogleConfigError):
        GoogleSpeechSettings(project=project)


def test_the_recognize_url_is_the_sync_method_on_the_implicit_recognizer() -> None:
    assert recognize_url(project=PROJECT, location="us") == (
        "https://us-speech.googleapis.com/v2/projects/cst-synthetic-01"
        "/locations/us/recognizers/_:recognize"
    )


def test_the_synthesize_url_is_the_us_endpoint() -> None:
    assert synthesize_url(location="us") == (
        "https://us-texttospeech.googleapis.com/v1/text:synthesize"
    )


@pytest.mark.parametrize("builder", ["recognize_url", "synthesize_url"])
def test_the_url_builders_refuse_global(builder: str) -> None:
    with pytest.raises(GoogleConfigError):
        if builder == "recognize_url":
            recognize_url(project=PROJECT, location="global")
        else:
            synthesize_url(location="global")


def test_no_batch_or_operations_url_can_be_built() -> None:
    # Setting 10: never BatchRecognize, whose results can be written to storage.
    # The builders take no method or path, and the module names no other method.
    assert list(inspect.signature(recognize_url).parameters) == ["project", "location"]
    assert list(inspect.signature(synthesize_url).parameters) == ["location"]
    source = inspect.getsource(google).lower()
    for forbidden in ("batchrecognize", "batch_recognize", "operations", "longrunning"):
        assert forbidden not in source, forbidden


def test_every_call_goes_to_a_pinned_url() -> None:
    target, transport = provider()
    transcribe(target, tone_chunks())
    synthesize(target)

    assert [post.url for post in transport.posts] == [
        recognize_url(project=PROJECT, location="us"),
        synthesize_url(location="us"),
    ]


# Speech-to-text request and response


def test_the_recognize_request_is_chirp_3_linear16_16k_inline() -> None:
    audio = sine_tone(200)

    assert build_recognize_request(audio) == {
        "config": {
            "model": "chirp_3",
            "languageCodes": ["en-US"],
            "explicitDecodingConfig": {
                "encoding": "LINEAR16",
                "sampleRateHertz": 16_000,
                "audioChannelCount": 1,
            },
        },
        "content": base64.b64encode(audio).decode(),
    }


def test_transcription_buffers_the_stream_into_one_call() -> None:
    chunks = tone_chunks(4)
    target, transport = provider()

    events, error = transcribe(target, chunks)

    assert error is None
    (post,) = transport.posts
    assert base64.b64decode(str(post.body["content"])) == b"".join(chunks)
    assert events == [TranscriptEvent("I have been feeling", is_final=True)]


def test_results_are_joined_into_one_final_transcript() -> None:
    transport = FakeGoogleTransport(
        recognize=Reply(body=recognize_body("I have been", "feeling stuck."))
    )
    events, _ = transcribe(provider(transport)[0], tone_chunks())

    assert events == [TranscriptEvent("I have been feeling stuck.", is_final=True)]


def test_no_results_is_an_empty_final_transcript() -> None:
    transport = FakeGoogleTransport(recognize=Reply(body=b'{"metadata": {}}'))
    events, error = transcribe(provider(transport)[0], tone_chunks())

    assert error is None
    assert events == [TranscriptEvent("", is_final=True)]


@pytest.mark.parametrize(
    "body",
    [
        b"not json",
        b"[]",
        b'{"results": "x"}',
        b'{"results": [{"alternatives": [{"transcript": 5}]}]}',
        b'{"results": [5]}',
        b"\xff\xfe",
    ],
)
def test_an_unreadable_recognize_response_is_unavailable(body: bytes) -> None:
    transport = FakeGoogleTransport(recognize=Reply(body=body))
    events, error = transcribe(provider(transport)[0], tone_chunks())

    assert isinstance(error, ProviderUnavailableError)
    assert events == []


def test_audio_at_the_sync_limit_is_sent() -> None:
    target, transport = provider()
    events, error = transcribe(target, [bytes(MAX_SYNC_AUDIO_BYTES)])

    assert error is None and events[-1].is_final
    assert len(transport.posts) == 1


def test_audio_past_the_sync_limit_is_refused_before_any_call() -> None:
    assert MAX_SYNC_AUDIO_BYTES == 1_920_000  # 60 s of 16 kHz s16le
    target, transport = provider()

    events, error = transcribe(target, [bytes(MAX_SYNC_AUDIO_BYTES), bytes(2)])

    assert isinstance(error, UnsupportedAudioError)
    assert events == [] and transport.posts == []


@pytest.mark.parametrize("chunks", [[], [b""], [b"\x00"], [sine_tone(100), b"\x01"]])
def test_bad_audio_is_refused_before_any_call(chunks: list[bytes]) -> None:
    target, transport = provider()

    _, error = transcribe(target, chunks)

    assert isinstance(error, UnsupportedAudioError)
    assert transport.posts == []


# Text-to-speech request (setting 11)


@pytest.mark.parametrize(
    "voice",
    ["en-US-Chirp3-HD-Aoede", "en-US-Chirp3-HD-Charon", "en-US-Standard-C"],
)
def test_allowed_voices(voice: str) -> None:
    assert GoogleSpeechSettings(project=PROJECT, voice=voice).voice == voice


@pytest.mark.parametrize(
    "voice",
    [
        "",
        "Aoede",
        "en-US-Neural2-A",
        "en-US-Studio-O",
        "en-US-Wavenet-D",
        "en-US-Journey-F",
        "en-US-Polyglot-1",
        "en-GB-Standard-A",
        "en-US-Chirp-HD-F",
        "en-US-Chirp3-HD-",
        "en-US-Standard-AA",
        "en-US-Chirp3-HD-Aoede\n",
        "gemini-2.5-flash-tts",
    ],
)
def test_voices_outside_the_allow_list_are_refused(voice: str) -> None:
    with pytest.raises(GoogleConfigError):
        GoogleSpeechSettings(project=PROJECT, voice=voice)


def test_the_synthesize_request_has_no_model_name() -> None:
    body = build_synthesize_request(
        "What brings you in today?",
        voice="en-US-Chirp3-HD-Aoede",
        sample_rate_hz=24_000,
    )

    assert body == {
        "input": {"text": "What brings you in today?"},
        "voice": {"languageCode": "en-US", "name": "en-US-Chirp3-HD-Aoede"},
        "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": 24_000},
    }
    assert "modelName" not in keys_anywhere(body)
    assert "model" not in json.dumps(body).lower()


def test_the_synthesize_builder_refuses_a_voice_outside_the_allow_list() -> None:
    with pytest.raises(GoogleConfigError):
        build_synthesize_request("Hi.", voice="en-US-Neural2-A", sample_rate_hz=24_000)


def test_synthesis_sends_the_configured_voice_at_24k() -> None:
    target, transport = provider()

    chunks, error = synthesize(target)

    assert error is None
    (post,) = transport.posts
    assert post.body == build_synthesize_request(
        "What brings you in today?", voice=SETTINGS.voice, sample_rate_hz=24_000
    )
    assert "modelName" not in keys_anywhere(post.body)


def test_synthesis_yields_the_pcm_in_100_ms_chunks() -> None:
    pcm = sine_tone(250, google.SYNTHESIS_FORMAT)
    transport = FakeGoogleTransport(synthesize=Reply(body=synthesize_body(wav(pcm))))

    chunks, error = synthesize(provider(transport)[0])

    assert error is None
    assert b"".join(chunks) == pcm
    assert [len(piece) for piece in chunks] == [4_800, 4_800, 2_400]


def test_synthesis_refuses_empty_text_without_a_call() -> None:
    target, transport = provider()
    with pytest.raises(ValueError):
        synthesize(target, "   ")
    assert transport.posts == []


# RIFF parsing


PCM = sine_tone(100, google.SYNTHESIS_FORMAT)


def test_a_canonical_wav_gives_its_pcm() -> None:
    assert pcm_from_wav(wav(PCM), sample_rate_hz=24_000) == PCM


def test_unknown_chunks_before_data_are_skipped() -> None:
    raw = wav(PCM, before_data=chunk(b"LIST", b"INFOabc"))
    assert pcm_from_wav(raw, sample_rate_hz=24_000) == PCM


def test_a_16k_wav_parses_when_16k_is_asked_for() -> None:
    pcm = sine_tone(100)
    assert pcm_from_wav(wav(pcm, sample_rate_hz=16_000), sample_rate_hz=16_000) == pcm


def _truncated_fmt() -> bytes:
    raw = wav(PCM)
    return raw[:20]


def _fmt_size(size: int) -> bytes:
    raw = bytearray(wav(PCM))
    raw[16:20] = struct.pack("<I", size)
    return bytes(raw)


def _data_size(size: int) -> bytes:
    raw = bytearray(wav(PCM))
    raw[40:44] = struct.pack("<I", size)
    return bytes(raw)


BAD_WAVS = {
    "empty": b"",
    "not riff": b"RIFX" + wav(PCM)[4:],
    "not wave": wav(PCM)[:8] + b"AVI " + wav(PCM)[12:],
    "header only": wav(PCM)[:12],
    "truncated fmt": _truncated_fmt(),
    "short fmt": _fmt_size(8),
    "huge fmt": _fmt_size(2**31),
    "rate 22050": wav(PCM, sample_rate_hz=22_050),
    "rate 16000": wav(PCM, sample_rate_hz=16_000),
    "stereo": wav(PCM, channels=2),
    "8-bit": wav(PCM, bits_per_sample=8),
    "float": wav(PCM, format_tag=3),
    "mu-law": wav(PCM, format_tag=7),
    "no data": wav(PCM)[:36],
    "empty data": wav(b""),
    "odd data": wav(PCM + b"\x00"),
    "data past end": _data_size(len(PCM) + 2),
    "data before fmt": b"RIFF"
    + struct.pack("<I", 4 + 8 + len(PCM))
    + b"WAVE"
    + chunk(b"data", PCM),
}


@pytest.mark.parametrize("raw", BAD_WAVS.values(), ids=BAD_WAVS.keys())
def test_a_bad_wav_is_unavailable_with_a_fixed_message(raw: bytes) -> None:
    with pytest.raises(ProviderUnavailableError) as caught:
        pcm_from_wav(raw, sample_rate_hz=24_000)
    assert str(caught.value) == "speech provider returned an unexpected format"
    assert caught.value.__cause__ is None


@pytest.mark.parametrize(
    "body",
    [
        b"not json",
        b"{}",
        b'{"audioContent": 5}',
        b'{"audioContent": "@@not base64@@"}',
        b'{"audioContent": ""}',
    ],
)
def test_an_unreadable_synthesize_response_is_unavailable(body: bytes) -> None:
    transport = FakeGoogleTransport(synthesize=Reply(body=body))

    chunks, error = synthesize(provider(transport)[0])

    assert isinstance(error, ProviderUnavailableError)
    assert chunks == []


# Errors (T6, L1)


@pytest.mark.parametrize("status", [400, 401, 403, 404, 429, 500, 503])
@pytest.mark.parametrize("call", ["transcribe", "synthesize"])
def test_an_error_status_is_unavailable_with_a_fixed_message(
    status: int, call: str
) -> None:
    transport = FakeGoogleTransport(
        recognize=Reply(status=status), synthesize=Reply(status=status)
    )
    target = provider(transport)[0]

    if call == "transcribe":
        _, error = transcribe(target, tone_chunks())
    else:
        _, error = synthesize(target)

    assert isinstance(error, ProviderUnavailableError)
    assert str(error) == "speech provider refused the request"


@pytest.mark.parametrize("call", ["transcribe", "synthesize"])
def test_a_deadline_is_a_timeout_raised_from_none(call: str) -> None:
    settings = GoogleSpeechSettings(
        project=PROJECT, stt_deadline_s=0.02, tts_deadline_s=0.02
    )
    transport = FakeGoogleTransport(
        recognize=Reply(hang=True), synthesize=Reply(hang=True)
    )
    target = provider(transport, settings)[0]

    if call == "transcribe":
        _, error = transcribe(target, tone_chunks())
    else:
        _, error = synthesize(target)

    assert isinstance(error, ProviderTimeoutError)
    assert str(error) == "speech provider timed out"
    assert error.__cause__ is None and error.__suppress_context__


def test_no_error_message_carries_content() -> None:
    transport = FakeGoogleTransport(
        recognize=Reply(body=json.dumps({"results": CANARY}).encode()),
        synthesize=Reply(body=json.dumps({"audioContent": CANARY}).encode()),
    )
    target = provider(transport)[0]
    _, stt_error = transcribe(target, tone_chunks())
    _, tts_error = synthesize(target, f"Tell me about {CANARY}.")

    for error in (stt_error, tts_error):
        assert error is not None
        assert CANARY not in str(error) and CANARY not in repr(error)
        assert error.__cause__ is None
        assert error.__context__ is None or error.__suppress_context__


@pytest.mark.parametrize("deadline", [0, -1, float("nan"), float("inf")])
def test_deadlines_must_be_positive_numbers(deadline: float) -> None:
    with pytest.raises(GoogleConfigError):
        GoogleSpeechSettings(project=PROJECT, stt_deadline_s=deadline)
    with pytest.raises(GoogleConfigError):
        GoogleSpeechSettings(project=PROJECT, tts_deadline_s=deadline)


def test_the_provider_repr_holds_no_content_or_project() -> None:
    target, _ = provider()
    shown = repr(target)
    assert PROJECT not in shown
    assert re.fullmatch(r"GoogleSpeechProvider\(voice='[A-Za-z0-9-]+'\)", shown)


def test_events_hide_their_text_from_repr() -> None:
    transport = FakeGoogleTransport(recognize=Reply(body=recognize_body(CANARY)))
    events, _ = transcribe(provider(transport)[0], tone_chunks())
    assert CANARY not in repr(events)
