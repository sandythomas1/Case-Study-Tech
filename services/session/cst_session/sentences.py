"""Where a persona reply may be split (#265, #288).

``SENTENCE_END`` is the one rule for where a sentence ends. The persona adapter
uses it to trim a reply cut off at the output cap. ``spoken_parts`` uses it to
split a reply into parts that are spoken at the same time. Pure text functions:
nothing here keeps or logs what it is given (POLICY DAT-7).
"""

import re
from itertools import pairwise
from typing import Final

# A sentence ends at . ! ? or …, then any closing quotes or brackets, then a
# space or the end of the text. The period after a title ("Dr. Lee") is not an
# end, so a cut reply never stops at "I saw Dr." (QA, #265).
_TITLES: Final = ("Mr", "Mrs", "Ms", "Dr", "Prof", "St")
_NOT_AFTER_TITLE: Final = "".join(rf"(?<!\b{title})" for title in _TITLES)
SENTENCE_END: Final = re.compile(
    rf"(?:[!?\u2026]|{_NOT_AFTER_TITLE}\.)[\"'\u201d\u2019)\]]*(?=\s|$)"
)

# The shortest part worth its own speech call. Speech made from a few words
# sounds clipped, so a short sentence is spoken together with its neighbor.
MIN_SPOKEN_CHARS: Final = 40

# A speaker trails off here and goes on, so it is no place to join two clips.
_TRAILING_OFF: Final = ("...", "\u2026")
_CLOSERS: Final = "\"'\u201d\u2019)]"
# "J. R.", "U.S.", "a.m." and "e.g." end in one letter and a period, and the
# sentence usually goes on. Kept apart from SENTENCE_END, so #265 doesn't change.
_ABBREVIATION: Final = re.compile(r"(?<![^\W\d_])[^\W\d_]\.$")


def spoken_parts(reply: str) -> list[str]:
    """``reply`` in order, as parts that each sound natural when spoken alone.

    Each part is a slice of ``reply``, so together they never hold more
    characters than it does. An empty reply gives no parts.
    """
    cuts = [0]
    for end in SENTENCE_END.finditer(reply):
        if _long_enough(reply[cuts[-1] : end.end()]) and _is_a_pause(reply, end):
            cuts.append(end.end())
    if len(cuts) > 1 and not _long_enough(reply[cuts[-1] :]):
        cuts.pop()
    parts = [reply[start:end].strip() for start, end in pairwise([*cuts, len(reply)])]
    return [part for part in parts if part]


def _long_enough(text: str) -> bool:
    return len(text.strip()) >= MIN_SPOKEN_CHARS


def _is_a_pause(reply: str, end: re.Match[str]) -> bool:
    """Whether a speaker would stop at ``end``, rather than carry on."""
    said = reply[: end.end()].rstrip(_CLOSERS)
    if said.endswith(_TRAILING_OFF) or _ABBREVIATION.search(said):
        return False
    return not reply[end.end() :].lstrip()[:1].islower()
