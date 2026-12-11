"""Grading service content_free_log.py must match accounts byte for byte (#63)."""

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
CANONICAL = REPO_ROOT / "services" / "accounts" / "cst_accounts" / "content_free_log.py"
GRADING_COPY = Path(__file__).resolve().parents[1] / "cst_grading" / "content_free_log.py"


def test_grading_content_free_log_matches_accounts_copy_byte_for_byte() -> None:
    assert GRADING_COPY.read_bytes() == CANONICAL.read_bytes()
