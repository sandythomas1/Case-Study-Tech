"""Print p50 and p95 for spoken turns, from saved log lines (#289). Owner-run.

Save the ``voice_turn`` lines to a file, then run from ``services/session``::

    uv run python -m scripts.voice_timings <file.json>

The command that saves them is in ``docs/decisions/voice-latency.md``.

A spoken turn runs the conduct check and the persona together (#287), so it
waits for the slower one. One after the other, it would have waited for both.
So each timed turn gives both totals: the measured one, and the measured one
plus the faster call's time.

It prints numbers and fixed words only (DAT-7). The times are the service's own.
They leave out the network, the gateway, the sign-in check and the pause the app
waits for before it sends.

Turns that failed or ended have no time. They are counted by their reason. A
turn refused for its audio, its scenario or its text writes no line, so the
counts can fall short of the turns spoken. In rare cases a turn writes two.
"""

import argparse
import json
import math
import sys
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

TURN_EVENT: Final = "voice_turn"
# A turn with no reply writes one of these and no ``voice_turn`` line. A typed
# turn can write some of them too.
UNTIMED: Final = {
    "voice_turn_unheard": "nothing was heard",
    "voice_turn_busy": "the service was busy",
    "voice_turn_failed": "speech failed, or the turn hit its time limit",
    "conduct_unavailable": "the conduct check failed",
    "persona_failed": "the persona failed",
    "voice_turn_conduct_ended": "the session ended for conduct",
    "unhandled_error": "an unexpected error",
}
_REFUSED_PREFIX: Final = "state_rejected_"
_REFUSED: Final = "the session was refused, such as out of time"
_TIME_MISSING: Final = "a time is missing"
_TIME_LIMIT_MS: Final = 2**63  # as in content_free_log
_UTF16_MARKS: Final = (b"\xff\xfe", b"\xfe\xff")


class NotLogLinesError(ValueError):
    """The file isn't a saved list of log lines. The message never quotes it."""

    def __init__(self) -> None:
        super().__init__("The file is not a list of log lines saved as JSON.")


@dataclass(frozen=True, slots=True)
class Turn:
    """One timed spoken turn, in milliseconds."""

    stt: float
    conduct: float
    persona: float
    speech: float
    total: float

    @property
    def saved(self) -> float:
        """What running both calls together saved: the faster call's time."""
        return min(self.conduct, self.persona)


@dataclass(frozen=True, slots=True)
class Summary:
    """``untimed`` counts turns by why they have no time.

    ``rows`` maps a label to its p50 and p95, in milliseconds.
    """

    timed: int
    untimed: dict[str, int]
    rows: dict[str, tuple[float, float]]


_ROWS: Final[tuple[tuple[str, Callable[[Turn], float]], ...]] = (
    ("Speech to text", lambda turn: turn.stt),
    ("Conduct check", lambda turn: turn.conduct),
    ("Persona reply", lambda turn: turn.persona),
    ("Making the speech", lambda turn: turn.speech),
    ("Whole turn, both calls together (measured)", lambda turn: turn.total),
    (
        "Whole turn, one after the other (calculated)",
        lambda turn: turn.total + turn.saved,
    ),
    ("Saved by running them together", lambda turn: turn.saved),
)


def nearest_rank(values: Sequence[float], percent: int) -> float:
    """The nearest-rank percentile, as the speech bench counts it (#20)."""
    rank = max(1, math.ceil(percent * len(values) / 100))
    return sorted(values)[rank - 1]


def _milliseconds(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    # False for NaN and infinity too, and safe for a whole number of any size.
    return value if 0 <= value < _TIME_LIMIT_MS else None


def _turn(fields: dict[str, Any]) -> Turn | None:
    """The turn, or ``None`` when any time is missing.

    A turn with no spoken reply has no ``tts_ms``, and one from before #289 has
    no ``conduct_ms``.
    """
    names = ("stt_ms", "conduct_ms", "persona_ms", "tts_ms", "total_ms")
    times = [_milliseconds(fields.get(name)) for name in names]
    known = [time for time in times if time is not None]
    return Turn(*known) if len(known) == len(names) else None


def _why_untimed(event: str) -> str | None:
    return _REFUSED if event.startswith(_REFUSED_PREFIX) else UNTIMED.get(event)


def summary(entries: Iterable[dict[str, Any]]) -> Summary:
    turns: list[Turn] = []
    untimed: Counter[str] = Counter()
    for entry in entries:
        fields = entry.get("jsonPayload")
        if not isinstance(fields, dict):
            continue
        event = fields.get("event")
        if not isinstance(event, str):
            continue
        turn = _turn(fields) if event == TURN_EVENT else None
        why = _TIME_MISSING if event == TURN_EVENT else _why_untimed(event)
        if turn is not None:
            turns.append(turn)
        elif why is not None:
            untimed[why] += 1
    rows = {
        label: (nearest_rank(values, 50), nearest_rank(values, 95))
        for label, pick in _ROWS
        if (values := [pick(turn) for turn in turns])
    }
    return Summary(len(turns), dict(untimed), rows)


def read_entries(path: Path) -> list[dict[str, Any]]:
    """The saved entries. Windows PowerShell may save UTF-16 or a UTF-8 mark."""
    raw = path.read_bytes()
    encoding = "utf-16" if raw.startswith(_UTF16_MARKS) else "utf-8-sig"
    try:
        entries = json.loads(raw.decode(encoding))
    except (ValueError, RecursionError):
        raise NotLogLinesError from None
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        raise NotLogLinesError
    return entries


def _untimed_lines(result: Summary) -> list[str]:
    return [f"Not timed, {why}: {count}" for why, count in result.untimed.items()]


def _report(result: Summary) -> str:
    lines = [
        f"Turns timed: {result.timed}",
        *_untimed_lines(result),
        "",
        f"{'Seconds':<46}{'p50':>7}{'p95':>7}",
    ]
    for label, (p50, p95) in result.rows.items():
        lines.append(f"{label:<46}{p50 / 1000:>7.2f}{p95 / 1000:>7.2f}")
    return "\n".join(lines)


def _refuse(message: str) -> int:
    sys.stderr.write(message + "\n")
    return 1


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="p50 and p95 for spoken turns.")
    parser.add_argument("file", type=Path, help="log lines saved as a JSON list")
    path: Path = parser.parse_args(argv).file
    try:
        result = summary(read_entries(path))
    except OSError:
        return _refuse("The file can't be read.")
    except NotLogLinesError as error:
        return _refuse(str(error))
    if not result.timed:
        return _refuse(
            "\n".join(["No timed spoken turn in the file.", *_untimed_lines(result)])
        )
    sys.stdout.write(_report(result) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
