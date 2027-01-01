"""Invariants of the #120 image scan in .github/workflows/deploy.yml (stdlib unittest only).

The scan can only be proven live (a deploy run), but the files can prove its shape: the job that
builds and scans can never reach Google Cloud, Trivy is a checksum-pinned binary and never an
action, a finding fails the run, the deploy job pushes only the images the scan job scanned, and an
image the deploy reuses is scanned before it is rolled (threat model T5a, T6).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import datetime
import re
import sys
import unittest
from pathlib import Path

# Shared parsers; this keeps the import working when the file is run on its own, too.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_deploy_workflow_invariants import _jobs, _lines, _uncommented  # noqa: E402

_ROOT = Path(__file__).resolve().parents[3]
_WORKFLOWS = _ROOT / ".github" / "workflows"
_DEPLOY = _WORKFLOWS / "deploy.yml"
_INSTALL = _ROOT / "scripts" / "ci" / "install-trivy.sh"
_SCAN = _ROOT / "scripts" / "ci" / "scan-image.sh"
_IGNORE = _ROOT / ".github" / "trivyignore"

_REQUIRED_FLAGS = [
    "--scanners vuln,secret",
    "--pkg-types os,library",
    "--severity HIGH,CRITICAL",
    "--ignore-unfixed",
    "--exit-code 1",
]
_QUIET_FLAGS = "readonly QUIET_FLAGS=(--disable-telemetry --skip-version-check)"
_CREDENTIAL_VARIABLES = [
    "GOOGLE_APPLICATION_CREDENTIALS",
    "CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE",
    "GOOGLE_GHA_CREDS_PATH",
    "ACTIONS_ID_TOKEN_REQUEST_TOKEN",
    "ACTIONS_ID_TOKEN_REQUEST_URL",
]
_MAX_EXCEPTION_DAYS = 30


def _shell_lines(path: Path) -> str:
    """A shell script's text without comment lines, continuations joined."""
    lines = [line for line in path.read_text(encoding="utf-8").splitlines() if not line.lstrip().startswith("#")]
    return "\n".join(lines).replace("\\\n", " ")


def _ignore_entries(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]


def _expiry(entry: str) -> datetime.date | None:
    match = re.search(r"\bexp:(\d{4}-\d{2}-\d{2})\b", entry)
    return datetime.date.fromisoformat(match.group(1)) if match else None


def _entry_has_expiry(entry: str) -> bool:
    return _expiry(entry) is not None


def _too_far_out(entry: str, today: datetime.date) -> bool:
    """True when an entry's expiry is more than 30 days after `today` (the cap in .github/trivyignore)."""
    expiry = _expiry(entry)
    return expiry is not None and expiry > today + datetime.timedelta(days=_MAX_EXCEPTION_DAYS)


class ScanJobTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        jobs = _jobs(_lines(_DEPLOY))
        cls.scan = _uncommented(jobs["scan"])
        cls.development = _uncommented(jobs["development"])

    def test_the_scan_job_cannot_reach_google_cloud(self) -> None:
        permissions = re.search(r"(?m)^    permissions:\n((?:      .*\n?)+)", self.scan + "\n")
        assert permissions is not None, "the scan job sets no permissions"
        self.assertEqual(permissions.group(1).strip(), "contents: read")
        for fragment in ("id-token", "environment:", "google-github-actions/auth", "gcloud", "secrets."):
            with self.subTest(fragment=fragment):
                self.assertNotIn(fragment, self.scan)

    def test_the_scan_job_runs_only_for_staging_and_the_deploy_waits_for_it(self) -> None:
        self.assertRegex(self.scan, r"(?m)^    if: github\.ref == 'refs/heads/staging'\s*$")
        self.assertRegex(self.development, r"(?m)^    needs: scan\s*$")

    def test_every_built_image_is_scanned_before_it_is_handed_over(self) -> None:
        scan_step = self.scan.index('bash scripts/ci/scan-image.sh "$name" "$RUNNER_TEMP/images/$name.tar"')
        self.assertIn("for name in accounts session grading; do", self.scan)
        self.assertLess(self.scan.index("bash scripts/ci/install-trivy.sh"), scan_step)
        self.assertLess(self.scan.index("docker save --output"), scan_step)
        self.assertLess(scan_step, self.scan.index("actions/upload-artifact@"))
        self.assertNotIn("continue-on-error", self.scan)

    def test_the_deploy_job_builds_nothing_and_pushes_only_the_scanned_archives(self) -> None:
        self.assertNotIn("docker build", self.development)
        load = self.development.index('docker load --input "$RUNNER_TEMP/images/$name.tar"')
        check = self.development.index('if [ "$loaded" != "$expected" ]')
        for name in ("accounts", "session", "grading"):
            with self.subTest(image=name):
                upper = name.upper()
                self.assertIn(f"{upper}_ID: ${{{{ needs.scan.outputs.{name}_id }}}}", self.development)
                self.assertIn(f"{upper}_IMAGE: ${{{{ needs.scan.outputs.{name}_image }}}}", self.development)
        auth = self.development.index("google-github-actions/auth@")
        push = self.development.index('docker push "$tagged"')
        self.assertLess(load, check)
        self.assertLess(check, auth)
        self.assertLess(auth, push)

    def test_a_reused_image_is_scanned_before_it_is_rolled(self) -> None:
        reuse = self.development[self.development.index("already exists; scanning it before reuse") :]
        reuse = reuse[: reuse.index("published=")]
        self.assertIn('docker pull "$repository@$digest"', reuse)
        self.assertIn('bash scripts/ci/scan-image.sh --offline "$name" "$reused"', reuse)
        self.assertNotIn("|| true", reuse)
        self.assertLess(
            self.development.index('bash scripts/ci/scan-image.sh --offline "$name" "$reused"'),
            self.development.index("Roll out grading, session and accounts"),
        )

    def test_trivy_and_its_database_are_fetched_before_sign_in(self) -> None:
        auth = self.development.index("google-github-actions/auth@")
        self.assertLess(self.development.index("bash scripts/ci/install-trivy.sh"), auth)
        self.assertLess(self.development.index("bash scripts/ci/scan-image.sh --download-db"), auth)


class TrivyPinTest(unittest.TestCase):
    def test_trivy_is_a_checksum_pinned_binary(self) -> None:
        script = _shell_lines(_INSTALL)
        self.assertRegex(script, r'readonly TRIVY_VERSION="\d+\.\d+\.\d+"')
        self.assertRegex(script, r'readonly TRIVY_SHA256="[0-9a-f]{64}"')
        self.assertIn('sha256sum --check --strict -', script)
        self.assertLess(script.index("sha256sum --check"), script.index("tar -xzf"))

    def test_no_workflow_uses_a_trivy_action_or_an_unpinned_action(self) -> None:
        for workflow in sorted(_WORKFLOWS.glob("*.yml")):
            text = _uncommented(workflow.read_text(encoding="utf-8"))
            with self.subTest(workflow=workflow.name):
                self.assertNotIn("aquasecurity/", text)
                for ref in re.findall(r"uses:\s*([^\s#]+)", text):
                    self.assertRegex(ref, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$", ref)

    def test_the_scan_fails_on_findings_and_never_loosens(self) -> None:
        script = _shell_lines(_SCAN)
        scan = script[script.index("scan=(") : script.index(")", script.index("scan=("))]
        for flag in _REQUIRED_FLAGS:
            with self.subTest(flag=flag):
                self.assertIn(flag, scan)
        for loosener in ("--exit-code 0", "|| true", "--ignore-policy", "--skip-files", "--skip-dirs"):
            with self.subTest(loosener=loosener):
                self.assertNotIn(loosener, script)
        self.assertIn('--ignorefile "$IGNORE_FILE"', scan)
        self.assertIn('readonly IGNORE_FILE="$repo_root/.github/trivyignore"', script)
        self.assertIn("set -euo pipefail", script)

    def test_every_trivy_call_sends_no_telemetry_or_version_check(self) -> None:
        script = _shell_lines(_SCAN)
        self.assertIn(_QUIET_FLAGS, script)
        self.assertIn('"$TRIVY_BIN" image --download-db-only "${QUIET_FLAGS[@]}"', script)
        self.assertIn('"${QUIET_FLAGS[@]}"', script[script.index("scan=(") :])
        # Two calls: the database download and the scan array, which both scan modes run.
        self.assertEqual(script.count('"$TRIVY_BIN"'), 2, "a Trivy call was added; give it QUIET_FLAGS")

    def test_only_the_offline_scan_skips_the_database_and_it_drops_every_credential(self) -> None:
        script = _shell_lines(_SCAN)
        offline = [line for line in script.splitlines() if "--skip-db-update" in line]
        self.assertEqual(len(offline), 1, offline)
        line = offline[0]
        self.assertRegex(line, r'^\s*env "\$\{unset_credentials\[@\]\}" "\$\{scan\[@\]\}" ')
        for flag in ("--skip-db-update", "--skip-java-db-update", "--offline-scan"):
            with self.subTest(flag=flag):
                self.assertIn(flag, line)
        listed = script[script.index("readonly CREDENTIAL_VARIABLES=(") :]
        listed = listed[: listed.index(")")]
        self.assertEqual(listed.split()[2:], _CREDENTIAL_VARIABLES)
        self.assertIn('unset_credentials+=(-u "$variable")', script)
        self.assertNotIn("--db-repository", line)


class TrivyIgnoreTest(unittest.TestCase):
    def test_every_exception_expires(self) -> None:
        entries = _ignore_entries(_IGNORE.read_text(encoding="utf-8"))
        self.assertEqual([entry for entry in entries if not _entry_has_expiry(entry)], [])

    def test_no_exception_runs_more_than_30_days_from_today(self) -> None:
        # Checked against the day the test runs, so an entry written with a longer expiry fails CI
        # on the PR that adds it. An entry already past its expiry is harmless: Trivy ignores it.
        today = datetime.date.today()
        entries = _ignore_entries(_IGNORE.read_text(encoding="utf-8"))
        self.assertEqual([entry for entry in entries if _too_far_out(entry, today)], [])

    def test_the_expiry_check_catches_what_it_looks_for(self) -> None:
        sample = "# comment\nCVE-2026-1 exp:2027-01-31\nCVE-2026-2\n\n  # indented comment\n"
        entries = _ignore_entries(sample)
        self.assertEqual(entries, ["CVE-2026-1 exp:2027-01-31", "CVE-2026-2"])
        self.assertEqual([_entry_has_expiry(entry) for entry in entries], [True, False])
        today = datetime.date(2026, 12, 20)
        self.assertFalse(_too_far_out("CVE-1 exp:2027-01-19", today))
        self.assertTrue(_too_far_out("CVE-1 exp:2027-01-20", today))
        self.assertFalse(_too_far_out("CVE-1", today))


if __name__ == "__main__":
    unittest.main()
