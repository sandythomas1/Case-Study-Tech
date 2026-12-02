"""The committed synthetic clips and the manifest gate (T3, DAT-6).

A clip is served only when its bytes match the manifest, and an upload is
accepted only when its hash is in the manifest, so the bench never handles
recorded speech. Clips ship in the service image and are read, never written.
"""

import hashlib
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from importlib.resources import files

from . import manifest


def sha256(audio: bytes) -> str:
    return hashlib.sha256(audio).hexdigest()


@dataclass(frozen=True)
class ClipLibrary:
    """The clip hashes by script index, and a reader for each clip's bytes."""

    hashes: Mapping[int, str]
    read: Callable[[int], bytes] = field(repr=False)

    def clip(self, index: int) -> bytes | None:
        """The clip at ``index``, or ``None`` if it is missing or altered."""
        expected = self.hashes.get(index)
        if expected is None:
            return None
        try:
            audio = self.read(index)
        except OSError:
            return None
        return audio if sha256(audio) == expected else None

    def is_synthetic(self, audio: bytes) -> bool:
        """Whether ``audio`` is exactly one of the committed clips."""
        return sha256(audio) in set(self.hashes.values())


def _read_committed(index: int) -> bytes:
    return files(__package__).joinpath("clips", f"{index:02d}.pcm").read_bytes()


def committed_clips() -> ClipLibrary:
    """The clips in ``clips/`` checked against ``manifest.CLIP_SHA256``."""
    return ClipLibrary(hashes=manifest.CLIP_SHA256, read=_read_committed)
