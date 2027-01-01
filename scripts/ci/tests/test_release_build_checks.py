"""Tests for scripts/ci/release_build_checks.py and the release-builds workflow's invariants (#69).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import re
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(_ROOT / "scripts" / "ci"))

import release_build_checks as checks  # noqa: E402

_WORKFLOW = _ROOT / ".github" / "workflows" / "release-builds.yml"

# The release block exactly as `expo prebuild` generates it (Expo SDK 58, React Native 0.88).
_GENERATED = """android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"
        }
    }
}
"""


class RequireConfigTest(unittest.TestCase):
    def test_passes_with_both_values(self) -> None:
        checks.require_config(
            {"EXPO_PUBLIC_API_URL": "https://api.example.test", "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID": "id.example.test"}
        )

    def test_names_every_missing_value(self) -> None:
        with self.assertRaisesRegex(checks.CheckError, "EXPO_PUBLIC_API_URL, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID"):
            checks.require_config({"EXPO_PUBLIC_API_URL": "  "})

    def test_rejects_a_non_https_api_url(self) -> None:
        with self.assertRaisesRegex(checks.CheckError, "https"):
            checks.require_config(
                {"EXPO_PUBLIC_API_URL": "http://api.example.test", "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID": "id"}
            )


class UnsignReleaseTest(unittest.TestCase):
    def test_removes_signing_from_release_only(self) -> None:
        result = checks.unsign_release(_GENERATED)
        release = result[result.index("release {") :]
        self.assertNotIn("signingConfig", release.split("\n        }")[0])
        self.assertIn("debug {\n            signingConfig signingConfigs.debug", result)
        self.assertIn("minifyEnabled enableMinifyInReleaseBuilds", release)

    def test_is_idempotent(self) -> None:
        once = checks.unsign_release(_GENERATED)
        self.assertEqual(once, checks.unsign_release(once))

    def test_fails_without_a_release_block(self) -> None:
        with self.assertRaisesRegex(checks.CheckError, "No release build type"):
            checks.unsign_release("android {\n    buildTypes {\n    }\n}\n")

    def test_fails_when_signing_is_set_another_way(self) -> None:
        text = _GENERATED.replace(
            "signingConfig signingConfigs.debug\n            minify",
            "signingConfig = signingConfigs.debug\n            minify",
        )
        with self.assertRaisesRegex(checks.CheckError, "still sets a signing config"):
            checks.unsign_release(text)


class SignatureFindingsTest(unittest.TestCase):
    def _bundle(self, names: list[str], tail: bytes = b"") -> Path:
        folder = Path(tempfile.mkdtemp())
        path = folder / "app-release.aab"
        with zipfile.ZipFile(path, "w") as archive:
            for name in names:
                archive.writestr(name, "x")
        if tail:
            with path.open("ab") as handle:
                handle.write(tail)
        return path

    def test_unsigned_bundle_has_no_findings(self) -> None:
        bundle = self._bundle(["base/manifest/AndroidManifest.xml", "META-INF/MANIFEST.MF"])
        self.assertEqual(checks.signature_findings(bundle), [])

    def test_reports_jar_signature_files(self) -> None:
        bundle = self._bundle(["META-INF/MANIFEST.MF", "META-INF/ANDROIDD.SF", "META-INF/ANDROIDD.RSA"])
        self.assertEqual(checks.signature_findings(bundle), ["META-INF/ANDROIDD.SF", "META-INF/ANDROIDD.RSA"])

    def test_reports_a_sig_block_file(self) -> None:
        bundle = self._bundle(["base/manifest/AndroidManifest.xml", "META-INF/SIG-UPLOAD"])
        self.assertEqual(checks.signature_findings(bundle), ["META-INF/SIG-UPLOAD"])

    def test_reports_a_v2_signing_block(self) -> None:
        bundle = self._bundle(["classes.dex"], tail=b"\0APK Sig Block 42")
        self.assertIn("APK Signing Block (v2+)", checks.signature_findings(bundle))

    def test_rejects_a_non_zip(self) -> None:
        path = Path(tempfile.mkdtemp()) / "not.aab"
        path.write_bytes(b"plain")
        with self.assertRaises(checks.CheckError):
            checks.signature_findings(path)

    def test_cli_exit_codes(self) -> None:
        unsigned = self._bundle(["classes.dex"])
        signed = self._bundle(["META-INF/CERT.RSA"])
        self.assertEqual(checks.main(["assert-unsigned", str(unsigned)]), 0)
        self.assertEqual(checks.main(["assert-unsigned", str(signed)]), 1)
        self.assertEqual(checks.main(["unknown"]), 2)


_WRAPPER = """distributionBase=GRADLE_USER_HOME
distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip
validateDistributionUrl=true
"""


class PinGradleTest(unittest.TestCase):
    def test_appends_the_reviewed_checksum(self) -> None:
        pinned = checks.pin_gradle(_WRAPPER)
        self.assertTrue(pinned.endswith(f"distributionSha256Sum={checks.GRADLE_SHA256}\n"))
        self.assertIn("validateDistributionUrl=true", pinned)

    def test_is_idempotent(self) -> None:
        once = checks.pin_gradle(_WRAPPER)
        self.assertEqual(checks.pin_gradle(once), once)

    def test_rejects_an_unreviewed_version(self) -> None:
        with self.assertRaisesRegex(checks.CheckError, "Unreviewed Gradle"):
            checks.pin_gradle(_WRAPPER.replace("9.4.1", "9.5.0"))

    def test_rejects_a_different_pinned_checksum(self) -> None:
        with self.assertRaisesRegex(checks.CheckError, "different Gradle sha256"):
            checks.pin_gradle(_WRAPPER + "distributionSha256Sum=" + "0" * 64 + "\n")


class WorkflowInvariantsTest(unittest.TestCase):
    """The release workflow builds and uploads; it never signs, deploys or reads a secret (AG-7, AG-9)."""

    def setUp(self) -> None:
        self.text = _WORKFLOW.read_text(encoding="utf-8")

    def test_reads_no_secret_and_no_cloud_identity(self) -> None:
        self.assertNotIn("secrets.", self.text)
        self.assertNotIn("id-token", self.text)
        self.assertNotRegex(self.text, r"google-github-actions|gcloud|firebase")

    def test_permissions_are_read_only(self) -> None:
        self.assertRegex(self.text, r"(?m)^permissions:\n  contents: read\n")
        self.assertEqual(self.text.count("permissions:"), 1)

    def test_triggers_are_manual_and_staging_only(self) -> None:
        on_block = self.text.split("\non:\n", 1)[1].split("\n\n", 1)[0]
        self.assertEqual(on_block.strip(), "workflow_dispatch:\n  push:\n    branches: [staging]")

    def test_every_action_is_pinned_to_a_commit(self) -> None:
        for line in re.findall(r"uses: (\S+)", self.text):
            self.assertRegex(line, r"@[0-9a-f]{40}$")

    def test_android_bundle_is_unsigned_before_upload(self) -> None:
        unsign = self.text.index("release_build_checks.py\" unsign")
        build = self.text.index("bundleRelease")
        prove = self.text.index("assert-unsigned")
        upload = self.text.index("student-android-unsigned")
        self.assertLess(unsign, build)
        self.assertLess(build, prove)
        self.assertLess(prove, upload)

    def test_guard_checks_the_file_that_is_uploaded(self) -> None:
        checked = re.search(r"assert-unsigned (\S+)", self.text).group(1)
        uploaded = re.findall(r"path: (\S+)", self.text)
        self.assertIn(f"apps/student/{checked}", uploaded)

    def test_gradle_is_pinned_before_the_build(self) -> None:
        self.assertLess(self.text.index("pin-gradle"), self.text.index("bundleRelease"))

    def test_every_job_builds_only_staging(self) -> None:
        jobs = self.text.split("\njobs:\n", 1)[1]
        names = re.findall(r"(?m)^  ([a-z-]+):$", jobs)
        self.assertEqual(len(names), jobs.count("if: github.ref == 'refs/heads/staging'"))

    def test_no_dependency_cache(self) -> None:
        self.assertNotRegex(self.text, r"(?m)^\s+cache:|actions/cache@")


if __name__ == "__main__":
    unittest.main()
