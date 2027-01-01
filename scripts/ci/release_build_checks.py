"""Guards for the release-builds workflow (#69). Standard library only.

  require-config            fail unless the public client configuration is set
  unsign <build.gradle>     remove the signing config from the generated release build type
  pin-gradle <wrapper.properties>  require the reviewed Gradle version and pin its sha256
  assert-unsigned <bundle>  fail if an AAB/APK carries any signature

The Android release bundle must leave CI unsigned: the owner signs it later with a key that never
enters the repository or the workflow (#69, AG-7, AG-9).
"""

from __future__ import annotations

import os
import re
import sys
import zipfile
from pathlib import Path

PUBLIC_CONFIG = ("EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID")

# The Gradle distribution `expo prebuild` asks for, and its published sha256
# (https://services.gradle.org/distributions/gradle-9.4.1-bin.zip.sha256, 2026-12-14). The wrapper
# checks the download against it. A new Expo template that wants another version fails here until
# the pin is reviewed (docs/decisions/ci-tool-gradle.md).
GRADLE_DISTRIBUTION_URL = r"https\://services.gradle.org/distributions/gradle-9.4.1-bin.zip"
GRADLE_SHA256 = "2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb"

# Signature files a v1 (JAR) signed bundle or APK carries. An AAB is only ever JAR-signed.
_SIGNATURE_FILE = re.compile(r"^META-INF/([^/]+\.(SF|RSA|DSA|EC)|SIG-[^/]+)$", re.IGNORECASE)
# APK Signature Scheme v2+ block magic, which sits outside the zip entries.
_APK_SIG_BLOCK_MAGIC = b"APK Sig Block 42"

_RELEASE_BLOCK = re.compile(r"(\n(\s*)release\s*\{\n)(.*?)(\n\2\})", re.DOTALL)
_SIGNING_LINE = re.compile(r"^\s*signingConfig\s+\S+\s*$\n?", re.MULTILINE)


class CheckError(Exception):
    """A release-build guard failed; the message says what to fix."""


def require_config(environ: dict[str, str]) -> None:
    missing = [name for name in PUBLIC_CONFIG if not environ.get(name, "").strip()]
    if missing:
        raise CheckError(
            "Missing repository variable(s): "
            + ", ".join(missing)
            + ". Set them under Settings > Secrets and variables > Actions > Variables."
        )
    url = environ["EXPO_PUBLIC_API_URL"].strip()
    if not url.startswith("https://"):
        raise CheckError("EXPO_PUBLIC_API_URL must be an https:// URL.")


def unsign_release(gradle_text: str) -> str:
    """Return the build file with every signingConfig line removed from the release build type."""
    match = _RELEASE_BLOCK.search(gradle_text)
    if match is None:
        raise CheckError("No release build type found in the generated build.gradle.")
    body = _SIGNING_LINE.sub("", match.group(3))
    if "signingConfig" in body:
        raise CheckError("The release build type still sets a signing config.")
    return gradle_text[: match.start(3)] + body + gradle_text[match.end(3) :]


def pin_gradle(properties_text: str) -> str:
    """Return the wrapper properties with the reviewed distribution's sha256 pinned."""
    values = dict(
        line.split("=", 1) for line in properties_text.splitlines() if "=" in line and not line.startswith("#")
    )
    url = values.get("distributionUrl", "")
    if url != GRADLE_DISTRIBUTION_URL:
        raise CheckError(f"Unreviewed Gradle distribution {url!r}; update the pin in release_build_checks.py.")
    if "distributionSha256Sum" in values:
        if values["distributionSha256Sum"] != GRADLE_SHA256:
            raise CheckError("The wrapper already pins a different Gradle sha256.")
        return properties_text
    return properties_text.rstrip("\n") + f"\ndistributionSha256Sum={GRADLE_SHA256}\n"


def signature_findings(bundle: Path) -> list[str]:
    """Names of the signatures a bundle carries; empty when it is unsigned."""
    if not zipfile.is_zipfile(bundle):
        raise CheckError(f"{bundle} is not a zip archive.")
    with zipfile.ZipFile(bundle) as archive:
        findings = [name for name in archive.namelist() if _SIGNATURE_FILE.match(name)]
    if _APK_SIG_BLOCK_MAGIC in bundle.read_bytes():
        findings.append("APK Signing Block (v2+)")
    return findings


def main(argv: list[str]) -> int:
    try:
        if argv[:1] == ["require-config"] and len(argv) == 1:
            require_config(dict(os.environ))
            print("Public client configuration is set.")
        elif argv[:1] == ["unsign"] and len(argv) == 2:
            path = Path(argv[1])
            path.write_text(unsign_release(path.read_text(encoding="utf-8")), encoding="utf-8")
            print(f"Removed release signing from {path}.")
        elif argv[:1] == ["pin-gradle"] and len(argv) == 2:
            path = Path(argv[1])
            path.write_text(pin_gradle(path.read_text(encoding="utf-8")), encoding="utf-8")
            print(f"Pinned the Gradle distribution sha256 in {path}.")
        elif argv[:1] == ["assert-unsigned"] and len(argv) == 2:
            findings = signature_findings(Path(argv[1]))
            if findings:
                raise CheckError("The bundle is signed: " + ", ".join(findings))
            print(f"{argv[1]} carries no signature.")
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except (CheckError, OSError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
