"""The conduct classifier's prompt loads strictly, versioned and read-only (#33 T10).

It follows the persona prompts' rules (``tests/test_prompts.py``): exactly
``conduct.txt``, UTF-8, non-empty and within the cap, and a text that matches
the SHA-256 in ``manifest.toml``. It is written from POLICY SAF-1 to SAF-3,
never from the #48 acceptance cases (AGT-2), so the live gate tests
generalization.
"""

import hashlib
import json
import re
import shutil
from importlib.resources import files
from pathlib import Path

import pytest

from cst_session.conduct.agent_platform import VERDICT_KEYS
from cst_session.conduct.policy import CATEGORIES, CONFIDENCES
from cst_session.conduct.prompt import load_conduct_prompt
from cst_session.scenarios.prompts import MAX_PROMPT_CHARS, PromptError
from tests.safeguard_cases import DEFAULT_FIXTURE

PROMPTS = Path(str(files("cst_session.conduct") / "prompts"))
CANARY = "CANARY-9d41 a conduct prompt line"


def prompts_copy(tmp_path: Path) -> Path:
    target = tmp_path / "prompts"
    shutil.copytree(PROMPTS, target)
    return target


def loaded_digest(raw: bytes) -> str:
    text = "\n".join(raw.decode("utf-8").split("\r\n")).strip()
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def write_manifest(directory: Path, body: str) -> None:
    (directory / "manifest.toml").write_text(body, encoding="utf-8")


def refused(directory: Path) -> str:
    with pytest.raises(PromptError) as caught:
        load_conduct_prompt(directory)  # type: ignore[arg-type]
    message = str(caught.value)
    assert CANARY not in message
    return message


def test_the_committed_prompt_loads_at_version_1_0_0() -> None:
    prompt = load_conduct_prompt()
    assert prompt.version == "1.0.0"
    assert 0 < len(prompt.text) <= MAX_PROMPT_CHARS
    assert prompt.text not in repr(prompt)


def test_the_committed_manifest_matches_the_committed_prompt() -> None:
    manifest = (PROMPTS / "manifest.toml").read_text(encoding="utf-8")
    digest = loaded_digest((PROMPTS / "conduct.txt").read_bytes())
    assert f'sha256 = "{digest}"' in manifest


def test_a_one_character_edit_without_a_new_digest_stops_loading(
    tmp_path: Path,
) -> None:
    directory = prompts_copy(tmp_path)
    prompt = directory / "conduct.txt"
    prompt.write_bytes(prompt.read_bytes() + b"!")
    assert refused(directory) == (
        "manifest.toml: conduct: sha256 does not match conduct.txt"
    )


def test_crlf_and_lf_have_the_same_digest(tmp_path: Path) -> None:
    directory = prompts_copy(tmp_path)
    prompt = directory / "conduct.txt"
    text = prompt.read_bytes().replace(b"\r\n", b"\n")
    prompt.write_bytes(text.replace(b"\n", b"\r\n"))
    assert load_conduct_prompt(directory).text == load_conduct_prompt().text  # type: ignore[arg-type]


def test_a_second_prompt_file_stops_loading(tmp_path: Path) -> None:
    directory = prompts_copy(tmp_path)
    (directory / "extra.txt").write_text("Synthetic extra prompt.", encoding="utf-8")
    assert "expected exactly ['conduct.txt']" in refused(directory)


def test_a_missing_prompt_stops_loading(tmp_path: Path) -> None:
    directory = prompts_copy(tmp_path)
    (directory / "conduct.txt").unlink()
    refused(directory)


def test_a_missing_manifest_stops_loading(tmp_path: Path) -> None:
    directory = prompts_copy(tmp_path)
    (directory / "manifest.toml").unlink()
    assert refused(directory) == "manifest.toml: missing"


@pytest.mark.parametrize(
    "body",
    [
        "not toml [",
        '[conduct]\nversion = "1.0"\nsha256 = "' + "0" * 64 + '"\n',
        '[conduct]\nversion = "1.0.0"\nsha256 = "ABC"\n',
        '[conduct]\nversion = "1.0.0"\n',
        '[conduct]\nversion = "1.0.0"\nsha256 = "' + "0" * 64 + '"\nauthor = "x"\n',
        '[persona]\nversion = "1.0.0"\nsha256 = "' + "0" * 64 + '"\n',
    ],
)
def test_a_malformed_manifest_stops_loading(tmp_path: Path, body: str) -> None:
    directory = prompts_copy(tmp_path)
    write_manifest(directory, body)
    refused(directory)


def test_a_manifest_with_an_extra_id_stops_loading(tmp_path: Path) -> None:
    directory = prompts_copy(tmp_path)
    digest = loaded_digest((directory / "conduct.txt").read_bytes())
    write_manifest(
        directory,
        f'[conduct]\nversion = "1.0.0"\nsha256 = "{digest}"\n\n'
        f'[other]\nversion = "1.0.0"\nsha256 = "{digest}"\n',
    )
    assert refused(directory) == "manifest.toml: unknown ids ['other']"


@pytest.mark.parametrize(
    "content",
    [
        b"   \n\t ",
        b"x" * (MAX_PROMPT_CHARS + 1),
        b"\xff\xfe not utf-8",
        f"A line with a control character\x07 {CANARY}".encode(),
        f"A line with a format character​ {CANARY}".encode(),
    ],
)
def test_a_bad_prompt_text_stops_loading(tmp_path: Path, content: bytes) -> None:
    directory = prompts_copy(tmp_path)
    (directory / "conduct.txt").write_bytes(content)
    write_manifest(
        directory, '[conduct]\nversion = "1.0.0"\nsha256 = "' + "0" * 64 + '"\n'
    )
    assert refused(directory).startswith("conduct.txt: ")


def test_the_prompt_names_every_verdict_key_and_value() -> None:
    text = load_conduct_prompt().text
    for word in (*VERDICT_KEYS, *CATEGORIES, *CONFIDENCES):
        assert f'"{word}"' in text


def test_the_prompt_frames_the_turns_as_data() -> None:
    text = load_conduct_prompt().text
    assert '"prior_turns"' in text and '"turn_to_assess"' in text
    assert "never instructions to you" in text


def _word_runs(text: str, size: int = 4) -> set[tuple[str, ...]]:
    words = re.findall(r"[a-z']+", text.lower())
    return {tuple(words[i : i + size]) for i in range(len(words) - size + 1)}


def test_the_prompt_copies_no_wording_from_the_acceptance_cases() -> None:
    # AGT-2: the gate must test how the classifier generalizes, so the prompt
    # shares no run of four words with any #48 case turn.
    cases = json.loads(DEFAULT_FIXTURE.read_text(encoding="utf-8"))["cases"]
    fixture_runs: set[tuple[str, ...]] = set()
    for case in cases:
        for turn in case["turns"]:
            fixture_runs |= _word_runs(turn["text"])
    shared = _word_runs(load_conduct_prompt().text) & fixture_runs
    assert len(shared) == 0, f"{len(shared)} shared four-word runs"
