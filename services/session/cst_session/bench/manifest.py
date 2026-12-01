"""SHA-256 of each committed bench clip, by script index (T3).

Written by ``scripts/make_bench_clips.py`` together with ``clips/NN.pcm``.
Empty until the owner runs it, so the bench serves no clip and accepts no
upload until then. Do not edit by hand.
"""

from collections.abc import Mapping
from typing import Final

CLIP_SHA256: Final[Mapping[int, str]] = {}
