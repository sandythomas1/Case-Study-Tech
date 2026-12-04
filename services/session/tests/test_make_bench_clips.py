"""The owner-run bench clip script, offline (#20 A8, T3, T9).

A fake transport stands in for Cloud TTS, so nothing here reaches Google.
"""

import asyncio
import base64
import hashlib
import io
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

import pytest

from cst_session.bench import manifest
from cst_session.bench.clips import committed_clips
from cst_session.bench.routes import MAX_AUDIO_BYTES
from cst_session.bench.script import LINES
from cst_session.speech.adapters.google import DEFAULT_VOICE
from cst_session.speech.errors import ProviderUnavailableError, SpeechProviderError
from scripts import make_bench_clips as script
from tests.google_fakes import chunk, synthesize_body, wav

TTS_URL = "https://us-texttospeech.googleapis.com/v1/text:synthesize"
CLIP_RATE = 16_000
PROBE_RATE = 24_000
OTHER_ENTRY = "apps/student/assets/tone.wav " + "a" * 40 + "  # synthetic: a sine tone"
ALLOW_ENTRY = re.compile(
    r"services/session/cst_session/bench/clips/(\d\d)\.pcm ([0-9a-f]{40})  # synthetic: .+"
)


def pcm_for(index: int) -> bytes:
    """Distinct, whole-sample audio for each line."""
    return bytes([index + 1, 0]) * (8_000 + index)


@dataclass
class TtsFake:
    """Answers the probe and each clip request; records every call."""

    probe_status: int = 200
    probe_error: SpeechProviderError | None = None
    clip_pcm: Callable[[int], bytes] = pcm_for
    clip_status: Callable[[int], int] = lambda _index: 200
    before_data: bytes = b""
    posts: list[tuple[str, Mapping[str, object]]] = field(default_factory=list)

    async def post_json(
        self, url: str, body: Mapping[str, object]
    ) -> tuple[int, bytes | None]:
        self.posts.append((url, body))
        if voice_of(body).startswith("en-US-Chirp3-HD-"):
            if self.probe_error is not None:
                raise self.probe_error
            if self.probe_status != 200:
                return self.probe_status, None
            return 200, synthesize_body(wav(bytes(4_800), sample_rate_hz=PROBE_RATE))
        index = len(self.posts) - 2
        if self.clip_status(index) != 200:
            return self.clip_status(index), None
        audio = wav(
            self.clip_pcm(index), sample_rate_hz=CLIP_RATE, before_data=self.before_data
        )
        return 200, synthesize_body(audio)


def voice_of(body: Mapping[str, object]) -> str:
    voice = body["voice"]
    assert isinstance(voice, dict)
    return str(voice["name"])


def rate_of(body: Mapping[str, object]) -> int:
    config = body["audioConfig"]
    assert isinstance(config, dict)
    return int(config["sampleRateHertz"])


@dataclass
class Ran:
    code: int
    out: str
    err: str


def outputs(tmp_path: Path) -> script.Outputs:
    allow = tmp_path / "synthetic-fixtures.allow"
    allow.write_text("# header\n" + OTHER_ENTRY + "\n", encoding="utf-8")
    return script.Outputs(
        clips_dir=tmp_path / "clips",
        manifest=tmp_path / "manifest.py",
        allow_file=allow,
    )


def run(fake: TtsFake, out: script.Outputs) -> Ran:
    stdout, stderr = io.StringIO(), io.StringIO()
    code = asyncio.run(
        script.run(
            fake, persona_voice=DEFAULT_VOICE, outputs=out, out=stdout, err=stderr
        )
    )
    return Ran(code, stdout.getvalue(), stderr.getvalue())


def snapshot(root: Path) -> dict[str, bytes]:
    return {
        str(p.relative_to(root)): p.read_bytes() for p in root.rglob("*") if p.is_file()
    }


def test_the_bench_script_has_32_lines() -> None:
    assert len(LINES) == 32
    assert all(line.strip() for line in LINES)


def test_t3_a_committed_manifest_covers_every_line_or_none() -> None:
    assert set(manifest.CLIP_SHA256) in (set(), set(range(len(LINES))))
    library = committed_clips()
    assert all(library.clip(index) is not None for index in manifest.CLIP_SHA256)


def test_t9_a_voice_not_served_in_us_stops_before_writing_anything(
    tmp_path: Path,
) -> None:
    out = outputs(tmp_path)
    before = snapshot(tmp_path)
    fake = TtsFake(probe_status=404)

    ran = run(fake, out)

    assert ran.code == script.EXIT_STOP != 0
    assert ran.err.strip() == "STOP: voice not served in us"
    assert snapshot(tmp_path) == before
    assert [url for url, _ in fake.posts] == [TTS_URL]


def test_t9_a_refused_probe_never_falls_back_to_another_host(tmp_path: Path) -> None:
    fake = TtsFake(probe_error=ProviderUnavailableError("speech provider unavailable"))

    ran = run(fake, outputs(tmp_path))

    assert ran.code == script.EXIT_STOP
    assert len(fake.posts) == 1
    assert fake.posts[0][0] == TTS_URL


def test_t9_every_call_goes_to_the_us_host_and_names_no_model(tmp_path: Path) -> None:
    fake = TtsFake()

    assert run(fake, outputs(tmp_path)).code == 0

    assert len(fake.posts) == 1 + len(LINES)
    assert {url for url, _ in fake.posts} == {TTS_URL}
    assert all("global" not in url for url, _ in fake.posts)
    assert all("modelName" not in repr(body) for _, body in fake.posts)


def test_the_probe_uses_the_persona_voice_and_the_clips_a_standard_voice_at_16k(
    tmp_path: Path,
) -> None:
    fake = TtsFake()

    run(fake, outputs(tmp_path))

    (_, probe), *clips = fake.posts
    assert (voice_of(probe), rate_of(probe)) == (DEFAULT_VOICE, PROBE_RATE)
    assert {(voice_of(body), rate_of(body)) for _, body in clips} == {
        (script.CLIP_VOICE, CLIP_RATE)
    }
    assert script.CLIP_VOICE.startswith("en-US-Standard-")


def test_the_clips_are_raw_pcm_with_the_riff_header_stripped(tmp_path: Path) -> None:
    out = outputs(tmp_path)

    run(TtsFake(before_data=chunk(b"LIST", b"INFOsynthetic")), out)

    for index in range(len(LINES)):
        written = (out.clips_dir / f"{index:02d}.pcm").read_bytes()
        assert written == pcm_for(index)
        assert not written.startswith(b"RIFF")


def test_a_clip_of_exactly_20_seconds_is_kept(tmp_path: Path) -> None:
    out = outputs(tmp_path)

    ran = run(TtsFake(clip_pcm=lambda _index: bytes(MAX_AUDIO_BYTES)), out)

    assert ran.code == 0
    assert (
        (out.clips_dir / "00.pcm").stat().st_size
        == MAX_AUDIO_BYTES
        == 20 * CLIP_RATE * 2
    )


def test_a_clip_over_20_seconds_fails_the_run_and_writes_nothing(
    tmp_path: Path,
) -> None:
    out = outputs(tmp_path)
    before = snapshot(tmp_path)

    def long_last(index: int) -> bytes:
        return bytes(MAX_AUDIO_BYTES + 2) if index == len(LINES) - 1 else pcm_for(index)

    ran = run(TtsFake(clip_pcm=long_last), out)

    assert ran.code == script.EXIT_FAILED != 0
    assert "clip 31 is longer than 20 s" in ran.err
    assert snapshot(tmp_path) == before


def test_one_refused_clip_fails_the_run_and_writes_nothing(tmp_path: Path) -> None:
    out = outputs(tmp_path)
    before = snapshot(tmp_path)

    ran = run(TtsFake(clip_status=lambda index: 500 if index == 5 else 200), out)

    assert ran.code == script.EXIT_FAILED
    assert "clip 05 could not be synthesized" in ran.err
    assert snapshot(tmp_path) == before


def test_t3_the_manifest_holds_the_sha256_of_every_clip(tmp_path: Path) -> None:
    out = outputs(tmp_path)
    run(TtsFake(), out)

    namespace: dict[str, object] = {}
    exec(out.manifest.read_text(encoding="utf-8"), namespace)

    assert namespace["CLIP_SHA256"] == {
        index: hashlib.sha256(pcm_for(index)).hexdigest() for index in range(len(LINES))
    }


def test_t3_the_committed_manifest_is_exactly_what_the_script_renders() -> None:
    committed = Path(manifest.__file__).read_text(encoding="utf-8")
    assert script.render_manifest(manifest.CLIP_SHA256) == committed


def test_the_allow_list_gets_one_entry_per_clip_and_keeps_the_rest(
    tmp_path: Path,
) -> None:
    out = outputs(tmp_path)
    run(TtsFake(), out)

    lines = out.allow_file.read_text(encoding="utf-8").splitlines()
    entries = [m for line in lines if (m := ALLOW_ENTRY.fullmatch(line))]

    assert OTHER_ENTRY in lines and "# header" in lines
    assert [int(m[1]) for m in entries] == list(range(len(LINES)))
    for m in entries:
        assert m[2] == script.git_blob_sha(pcm_for(int(m[1])))


def test_the_git_blob_sha_matches_git() -> None:
    # Both values are what `git hash-object --no-filters --stdin` prints.
    assert script.git_blob_sha(b"") == "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
    assert (
        script.git_blob_sha(b"bench\x00\x01")
        == "e8393a3b00164739e56be9b239e79740693e1607"
    )


def test_a_rerun_with_the_same_audio_changes_no_file(tmp_path: Path) -> None:
    out = outputs(tmp_path)
    first = run(TtsFake(), out)
    after_first = snapshot(tmp_path)
    mtimes = {p: p.stat().st_mtime_ns for p in tmp_path.rglob("*") if p.is_file()}

    second = run(TtsFake(), out)

    assert first.out.endswith(f"{len(LINES) + 2} files changed\n")
    assert second.out.endswith("0 files changed\n")
    assert snapshot(tmp_path) == after_first
    assert {p: p.stat().st_mtime_ns for p in mtimes} == mtimes


def test_dat7_the_output_holds_no_script_text_or_audio(tmp_path: Path) -> None:
    ran = run(TtsFake(), outputs(tmp_path))
    printed = ran.out + ran.err

    assert ran.code == 0
    for line in LINES:
        assert line not in printed
    for index in range(len(LINES)):
        assert base64.b64encode(pcm_for(index)).decode()[:16] not in printed
    assert re.fullmatch(
        r"(clip \d\d: +[\d.]+ s  sha256 [0-9a-f]{64}\n){32}.+\n", ran.out
    )


def test_dat7_a_stop_prints_no_script_text(tmp_path: Path) -> None:
    ran = run(TtsFake(probe_status=403), outputs(tmp_path))

    assert ran.out == ""
    assert all(line not in ran.err for line in LINES)


@pytest.mark.parametrize(
    ("argv", "environ"),
    [
        ([], {}),
        (["--quota-project", "other-project-123"], {}),
        ([], {"CST_BENCH_QUOTA_PROJECT": "other-project-123"}),
        (["--quota-project", ""], {}),
    ],
)
def test_t9_a_quota_project_other_than_the_bench_project_is_refused(
    argv: list[str],
    environ: dict[str, str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit) as exited:
        script.parse_args(argv, environ)

    assert exited.value.code == 2
    err = capsys.readouterr().err
    assert err.rstrip().endswith(script.QUOTA_PROJECT_MESSAGE)
    assert "other-project-123" not in err


def test_the_bench_project_is_the_one_main_pins() -> None:
    from cst_session import main

    assert script.BENCH_PROJECT == main.BENCH_PROJECT


def test_the_quota_project_comes_from_a_flag_or_the_environment() -> None:
    assert script.parse_args(
        ["--quota-project", script.BENCH_PROJECT], {}
    ).quota_project == (script.BENCH_PROJECT)
    env = {script.QUOTA_PROJECT_ENV: script.BENCH_PROJECT}
    assert script.parse_args([], env).quota_project == script.BENCH_PROJECT
    with pytest.raises(SystemExit):
        script.parse_args([], {})
    with pytest.raises(SystemExit):
        script.parse_args(["--quota-project", "Not A Project"], {})


@pytest.mark.parametrize(
    "flag",
    [
        ["--persona-voice", "en-US-Standard-C"],
        ["--persona-voice", "global"],
        ["--clip-voice", "en-US-Chirp3-HD-Aoede"],
        ["--clip-voice", "en-GB-Standard-A"],
    ],
)
def test_a_voice_of_the_wrong_kind_is_refused(flag: list[str]) -> None:
    with pytest.raises(SystemExit):
        script.parse_args(["--quota-project", script.BENCH_PROJECT, *flag], {})


def test_the_persona_voice_defaults_to_the_configured_one() -> None:
    env = {script.PERSONA_VOICE_ENV: "en-US-Chirp3-HD-Kore"}
    args = script.parse_args(["--quota-project", script.BENCH_PROJECT], env)
    assert args.persona_voice == "en-US-Chirp3-HD-Kore"
    assert script.parse_args(
        ["--quota-project", script.BENCH_PROJECT], {}
    ).persona_voice == (DEFAULT_VOICE)
