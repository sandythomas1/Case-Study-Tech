"""The conduct classifier's prompt, versioned and loaded read-only (#33, owner decision 1A).

``prompts/conduct.txt`` is the classifier's system instruction and
``prompts/manifest.toml`` records its version and SHA-256. Loading follows the
persona prompts' rules exactly (``scenarios/prompts.py``, whose checks this
module reuses): only ``conduct.txt``, UTF-8, not blank, within
``MAX_PROMPT_CHARS``, no control or format characters except tab and newline,
and a text that matches its recorded digest. Any failure raises ``PromptError``
naming the file, never prompt content, so a bad prompt stops the service at
startup.

There is no write path. The prompt changes only through a reviewed commit.
"""

from dataclasses import dataclass, field
from importlib.resources import files
from importlib.resources.abc import Traversable
from typing import Final

from cst_session.scenarios.prompts import (
    MANIFEST,
    PromptError,
    prompt_digest,
    read_manifest,
    read_prompt_text,
)

CONDUCT_PROMPT_ID: Final = "conduct"
_FILE: Final = f"{CONDUCT_PROMPT_ID}.txt"


@dataclass(frozen=True, slots=True)
class ConductPrompt:
    """The loaded prompt and its recorded version."""

    text: str = field(repr=False)
    version: str


def load_conduct_prompt(directory: Traversable | None = None) -> ConductPrompt:
    """Load and check the conduct prompt and its manifest from ``directory``.

    The default directory is the packaged ``conduct/prompts/``.
    """
    root = (
        directory if directory is not None else files("cst_session.conduct") / "prompts"
    )
    found = sorted(
        entry.name for entry in root.iterdir() if entry.name.endswith(".txt")
    )
    if found != [_FILE]:
        raise PromptError(f"expected exactly {[_FILE]}, found {found}")
    recorded = read_manifest(root / MANIFEST, (CONDUCT_PROMPT_ID,))[CONDUCT_PROMPT_ID]
    text = read_prompt_text(_FILE, (root / _FILE).read_bytes())
    if prompt_digest(text) != recorded.sha256:
        raise PromptError(
            f"{MANIFEST}: {CONDUCT_PROMPT_ID}: sha256 does not match {_FILE}"
        )
    return ConductPrompt(text=text, version=recorded.version)
