"""The owner-run listening samples, offline (#288 R7). Nothing here reaches Google."""

import asyncio
import io
import wave
from pathlib import Path

import pytest

from cst_session.bench import BENCH_PROJECT
from cst_session.sentences import spoken_parts
from cst_session.speech import ProviderUnavailableError
from scripts import make_speech_samples as script
from scripts.make_speech_samples import REPLIES
from tests.test_voice_turn_api import REPLY_AUDIO, SpyProvider


def run(provider: SpyProvider, out_dir: Path) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    code = asyncio.run(script.run(provider, out_dir=out_dir, out=out, err=err))
    return code, out.getvalue(), err.getvalue()


def test_each_reply_is_spoken_in_one_call_and_then_in_parts(tmp_path: Path) -> None:
    provider = SpyProvider()

    code, _, _ = run(provider, tmp_path)

    assert code == 0
    expected = [text for reply in REPLIES for text in (reply, *spoken_parts(reply))]
    assert provider.spoken == expected


def test_every_sample_reply_has_a_join_to_listen_to() -> None:
    assert len(REPLIES) >= 3
    assert all(len(spoken_parts(reply)) > 1 for reply in REPLIES)


def test_the_clips_play_at_the_right_speed_and_the_page_names_them(
    tmp_path: Path,
) -> None:
    run(SpyProvider(), tmp_path)

    clips = sorted(path.name for path in tmp_path.glob("*.wav"))
    page = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert len(clips) == 2 * len(REPLIES)
    assert all(f'src="{name}"' in page for name in clips)
    with wave.open(str(tmp_path / "1-one-call.wav"), "rb") as clip:
        assert (clip.getframerate(), clip.getnchannels(), clip.getsampwidth()) == (
            24_000,
            1,
            2,
        )
        assert clip.readframes(clip.getnframes()) == REPLY_AUDIO * 2


@pytest.mark.parametrize(
    "provider",
    [
        SpyProvider(synthesize_error=ProviderUnavailableError("down")),
        SpyProvider(synthesize_chunks=0),
    ],
)
def test_a_failed_clip_writes_nothing(provider: SpyProvider, tmp_path: Path) -> None:
    out_dir = tmp_path / "samples"

    code, out, err = run(provider, out_dir)

    assert (code, out) == (1, "")
    assert err == "FAILED: reply 1 could not be spoken. No file was written.\n"
    assert not out_dir.exists()


def test_it_prints_no_reply_text(tmp_path: Path) -> None:
    _, out, err = run(SpyProvider(), tmp_path)

    assert all(
        part not in out + err for reply in REPLIES for part in spoken_parts(reply)
    )


@pytest.mark.parametrize("argv", [[], ["--quota-project", "another-project"]])
def test_any_other_project_is_refused(
    argv: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit) as stopped:
        script.parse_args(argv, environ={})
    assert stopped.value.code == 2
    assert BENCH_PROJECT in capsys.readouterr().err


def test_the_clips_go_to_a_folder_git_ignores() -> None:
    repo = Path(__file__).resolve().parents[3]
    assert script.OUT_DIR.parent == repo / "tmp"
    assert "tmp/" in (repo / ".gitignore").read_text(encoding="utf-8").splitlines()
