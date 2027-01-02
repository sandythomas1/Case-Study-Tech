"""The timing script, on made-up log lines (#289)."""

import json
from pathlib import Path
from typing import Any

import pytest

from scripts import voice_timings
from scripts.voice_timings import nearest_rank, read_entries, summary

CANARY = "CANARY-289-words"


def line(event: str = "voice_turn", **fields: Any) -> dict[str, Any]:
    return {"jsonPayload": {"event": event, "message": event, **fields}}


def turn(
    *, conduct: float, persona: float, stt: int = 600, tts: int = 1_000
) -> dict[str, Any]:
    """A turn in the new order: it waits for the slower of the two calls."""
    return line(
        stt_ms=stt,
        conduct_ms=conduct,
        persona_ms=persona,
        tts_ms=tts,
        total_ms=stt + max(conduct, persona) + tts,
    )


def run(tmp_path: Path, content: bytes) -> tuple[int, Path]:
    path = tmp_path / "lines.json"
    path.write_bytes(content)
    return voice_timings.main([str(path)]), path


# --- Percentiles -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("values", "percent", "expected"),
    [
        ([5], 50, 5),
        ([5], 95, 5),
        ([4, 1, 3, 2], 50, 2),
        ([4, 1, 3, 2], 95, 4),
        (list(range(1, 31)), 50, 15),
        # 95% of 30 is 28.5, so the 29th value: one slower turn is left above it.
        (list(range(1, 31)), 95, 29),
        (list(range(1, 101)), 95, 95),
    ],
)
def test_percentiles_are_nearest_rank_like_the_bench(
    values: list[float], percent: int, expected: float
) -> None:
    assert nearest_rank(values, percent) == expected


# --- Old order and new -------------------------------------------------------------


def test_the_old_order_waits_for_both_calls_on_every_turn() -> None:
    result = summary([turn(conduct=2_000, persona=1_500)])

    assert result.timed == 1
    assert result.rows["Whole turn, both calls together (measured)"] == (3_600, 3_600)
    assert result.rows["Whole turn, one after the other (calculated)"] == (5_100, 5_100)
    assert result.rows["Saved by running them together"] == (1_500, 1_500)


def test_the_old_order_is_worked_out_per_turn_not_from_percentiles() -> None:
    """The slow check and the slow persona fall on different turns here."""
    result = summary(
        [turn(conduct=4_000, persona=1_000), turn(conduct=1_000, persona=4_000)]
    )

    assert result.rows["Conduct check"] == (1_000, 4_000)
    assert result.rows["Persona reply"] == (1_000, 4_000)
    assert result.rows["Whole turn, both calls together (measured)"] == (5_600, 5_600)
    assert result.rows["Whole turn, one after the other (calculated)"] == (6_600, 6_600)


def test_each_stage_has_its_own_row() -> None:
    result = summary([turn(conduct=2_000, persona=1_500, stt=700, tts=900)])

    assert result.rows["Speech to text"] == (700, 700)
    assert result.rows["Making the speech"] == (900, 900)


# --- What is left out, and said ----------------------------------------------------


def test_turns_without_every_time_are_left_out_and_counted() -> None:
    unspoken = line(stt_ms=1, conduct_ms=1, persona_ms=1, total_ms=3)
    older = line(stt_ms=1, persona_ms=1, tts_ms=1, total_ms=3)

    result = summary([turn(conduct=2_000, persona=1_500), unspoken, older])

    assert result.timed == 1
    assert result.untimed == {"a time is missing": 2}
    assert result.rows["Speech to text"] == (600, 600)


@pytest.mark.parametrize(
    ("event", "why"),
    [
        ("voice_turn_unheard", "nothing was heard"),
        ("voice_turn_busy", "the service was busy"),
        ("voice_turn_failed", "speech failed, or the turn hit its time limit"),
        ("conduct_unavailable", "the conduct check failed"),
        ("persona_failed", "the persona failed"),
        ("voice_turn_conduct_ended", "the session ended for conduct"),
        ("state_rejected_time_limit", "the session was refused, such as out of time"),
        ("state_rejected_turn_limit", "the session was refused, such as out of time"),
        ("unhandled_error", "an unexpected error"),
    ],
)
def test_a_turn_that_was_not_timed_is_counted_by_its_reason(
    event: str, why: str
) -> None:
    result = summary([turn(conduct=1, persona=1), line(event, duration_ms=8_000)])

    assert (result.timed, result.untimed) == (1, {why: 1})


def test_other_lines_are_ignored() -> None:
    others = [line("session_turn", duration_ms=5), line("speech_bench_turn", tts_ms=1)]

    result = summary([*others, {}, {"jsonPayload": None}, {"textPayload": CANARY}])

    assert (result.timed, result.untimed) == (0, {})
    assert result.rows == {}


@pytest.mark.parametrize(
    "bad", [True, "2000", None, -1, float("nan"), float("inf"), 10**400, [1]]
)
def test_a_time_that_is_not_a_real_number_is_never_used(bad: object) -> None:
    broken = turn(conduct=1, persona=1)
    broken["jsonPayload"]["conduct_ms"] = bad

    assert summary([broken]).timed == 0


@pytest.mark.parametrize("event", [["voice_turn"], {"voice_turn": 1}, None, 5])
def test_an_event_that_is_not_a_name_is_ignored(event: object) -> None:
    entry = {"jsonPayload": {"event": event}}

    assert summary([entry]).untimed == {}


# --- The file ----------------------------------------------------------------------


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "utf-16"])
def test_it_reads_a_file_saved_by_either_shell(tmp_path: Path, encoding: str) -> None:
    path = tmp_path / "lines.json"
    path.write_bytes(json.dumps([turn(conduct=1, persona=1)]).encode(encoding))

    assert summary(read_entries(path)).timed == 1


def test_it_prints_numbers_and_fixed_words_only(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    entry = turn(conduct=2_000, persona=1_500)
    entry["jsonPayload"]["session_id"] = CANARY
    entry["labels"] = {CANARY: CANARY}

    code, _ = run(tmp_path, json.dumps([entry, {"textPayload": CANARY}]).encode())

    out, err = capsys.readouterr()
    assert code == 0 and err == ""
    assert CANARY not in out
    assert "Turns timed: 1" in out and "Not timed" not in out
    assert "3.60" in out and "5.10" in out


@pytest.mark.parametrize(
    "content",
    [
        b"",
        CANARY.encode(),
        b'{"jsonPayload": {}}',
        f'["{CANARY}"]'.encode(),
        b"\xff\xfe\x00",
        b"[" * 200_000,
    ],
)
def test_a_file_that_is_not_log_lines_is_refused_without_quoting_it(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], content: bytes
) -> None:
    code, _ = run(tmp_path, content)

    out, err = capsys.readouterr()
    assert code == 1 and out == ""
    assert "not a list of log lines" in err
    assert CANARY not in err


def test_a_missing_file_is_a_plain_message(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert voice_timings.main([str(tmp_path / "none.json")]) == 1
    assert "can't be read" in capsys.readouterr().err


def test_no_timed_turn_is_said_plainly(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    older = line(stt_ms=1, persona_ms=1, tts_ms=1, total_ms=3)

    code, _ = run(tmp_path, json.dumps([older, line("persona_failed")]).encode())

    err = capsys.readouterr().err
    assert code == 1
    assert "No timed spoken turn" in err
    assert "Not timed, a time is missing: 1" in err
    assert "Not timed, the persona failed: 1" in err


def test_the_report_names_each_turn_it_did_not_time(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    entries = [turn(conduct=1, persona=1), *[line("voice_turn_unheard")] * 2]

    code, _ = run(tmp_path, json.dumps(entries).encode())

    out = capsys.readouterr().out
    assert code == 0
    assert "Turns timed: 1" in out
    assert "Not timed, nothing was heard: 2" in out
