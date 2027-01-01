"""Fail when the student client could call a speech vendor directly or ship a key (#20 T1, #23).

The client talks only to the API Gateway (RC-06, ARCHITECTURE §5). A vendor host or SDK in the
client means a direct call, and an `EXPO_PUBLIC_*KEY` variable is inlined into the public web
export. This scans the client source and config and every exported bundle (web, Android, iOS),
as bytes, so Hermes bytecode and source maps are covered too. Standard library only.

The credential rules back up the gitleaks scan of the same bundles (#23). gitleaks expects a
quote, space or line end after a Google key, but Hermes packs its strings together with nothing
between them, so a key compiled into an Android or iOS bundle passes gitleaks. These rules match
the credential's own shape and need nothing around it. They also run with the NUL bytes removed,
because Hermes stores a string holding any non-ASCII character as UTF-16. A key with no fixed shape
(Deepgram's is plain hex) can't be matched this way; the host, SDK and public-variable rules cover
that case. A key that is split, reversed or encoded passes too: this catches accidents, not intent.

A target that is missing, or a directory with no files, fails: a moved or empty export must not
pass by finding nothing.

Usage (from the repository root, after `npm run export:*` in apps/student):
    python scripts/ci/check_client_vendor_free.py            # the default client targets
    python scripts/ci/check_client_vendor_free.py PATH ...   # specific files or directories
"""

from __future__ import annotations

import re
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLIENT = ROOT / "apps" / "student"
DEFAULT_TARGETS = (
    CLIENT / "src",
    CLIENT / "app.json",
    CLIENT / "app.config.ts",
    CLIENT / "eas.json",
    CLIENT / "dist",
)

# Hosts and packages, not vendor names: the bench harness may name a provider ("deepgram") when
# it asks the server to use one. `speech.googleapis` also matches us-speech and texttospeech.
RULES: tuple[tuple[str, re.Pattern[bytes]], ...] = (
    ("Deepgram host", re.compile(rb"deepgram\.com", re.IGNORECASE)),
    ("Deepgram SDK", re.compile(rb"@deepgram/", re.IGNORECASE)),
    ("Google speech host", re.compile(rb"speech\.googleapis", re.IGNORECASE)),
    ("Google speech SDK", re.compile(rb"@google-cloud/(speech|text-to-speech)", re.IGNORECASE)),
    ("public key variable", re.compile(rb"EXPO_PUBLIC_[A-Z0-9_]*(KEY|SECRET|TOKEN)[A-Z0-9_]*")),
)
CREDENTIAL_RULES: tuple[tuple[str, re.Pattern[bytes]], ...] = (
    ("Google API key", re.compile(rb"AIza[0-9A-Za-z_-]{35}")),
    ("Google OAuth client secret", re.compile(rb"GOCSPX-[0-9A-Za-z_-]{28}")),
    ("Google access token", re.compile(rb"ya29\.[0-9A-Za-z_-]{20}")),
    ("private key", re.compile(rb"-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----")),
)


class TargetError(ValueError):
    """A target is missing or holds no files, so the check would prove nothing."""


@dataclass(frozen=True)
class Finding:
    path: Path
    line: int
    rule: str


def files_in(target: Path) -> Iterator[Path]:
    if target.is_file():
        yield target
        return
    if not target.is_dir():
        raise TargetError(f"{_shown(target)} does not exist")
    found = False
    for path in sorted(target.rglob("*")):
        if path.is_file():
            found = True
            yield path
    if not found:
        raise TargetError(f"{_shown(target)} holds no files")


def scan_file(path: Path) -> list[Finding]:
    data = path.read_bytes()
    findings = _matches(path, data, RULES + CREDENTIAL_RULES)
    if b"\x00" in data:
        caught = {finding.rule for finding in findings}
        utf16 = _matches(path, data.replace(b"\x00", b""), CREDENTIAL_RULES)
        findings += [finding for finding in utf16 if finding.rule not in caught]
    return findings


def _matches(
    path: Path, data: bytes, rules: tuple[tuple[str, re.Pattern[bytes]], ...]
) -> list[Finding]:
    return [
        Finding(path, data.count(b"\n", 0, match.start()) + 1, rule)
        for rule, pattern in rules
        for match in pattern.finditer(data)
    ]


def scan(targets: list[Path]) -> tuple[int, list[Finding]]:
    checked = 0
    findings: list[Finding] = []
    for target in targets:
        for path in files_in(target):
            checked += 1
            findings += scan_file(path)
    return checked, findings


def _shown(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def main(argv: list[str]) -> int:
    targets = [Path(arg) for arg in argv[1:]] or list(DEFAULT_TARGETS)
    try:
        checked, findings = scan(targets)
    except (TargetError, OSError) as error:
        print(f"::error::Client vendor check: {error}", file=sys.stderr)
        return 1
    for finding in findings:
        # The rule name only: the matched text could be part of a key.
        print(
            f"::error file={_shown(finding.path)},line={finding.line}::"
            f"{finding.rule} in the client (it may call only the API Gateway and holds no key)",
            file=sys.stderr,
        )
    if findings:
        return 1
    print(f"No vendor host, SDK, public key variable or credential in {checked} client files.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
