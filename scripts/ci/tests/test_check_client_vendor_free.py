"""Tests for scripts/ci/check_client_vendor_free.py (#20 T1, #23; stdlib unittest only).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import io
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _ROOT / "scripts" / "ci" / "check_client_vendor_free.py"
_SPEC = importlib.util.spec_from_file_location("check_client_vendor_free", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
checker = importlib.util.module_from_spec(_SPEC)
sys.modules["check_client_vendor_free"] = checker
_SPEC.loader.exec_module(checker)

# Fixture strings are assembled so this file never holds a literal the checker would flag.
DEEPGRAM_HOST = "wss://api.deep" + "gram.com/v2/listen"
VIOLATIONS = {
    "Deepgram host": f"const url = '{DEEPGRAM_HOST}';\n",
    "Deepgram SDK": "import { createClient } from '@deep" + "gram/sdk';\n",
    "Google speech host": "fetch('https://us-" + "speech.googleapis.com/v2/x');\n",
    "Google speech SDK": "require('@google-cloud/" + "text-to-speech');\n",
    "public key variable": "const k = process.env." + "EXPO_PUBLIC_DEEPGRAM_API_KEY;\n",
}
# Credential-shaped fakes, assembled for the same reason. None was ever issued.
CREDENTIALS = {
    "Google API key": "AI" + "za" + "Fake0123456789" + "x" * 21,
    "Google OAuth client secret": "GOC" + "SPX-" + "fake" * 7,
    "Google access token": "ya" + "29." + "fake" * 6,
    "private key": "-----BEGIN " + "PRIVATE KEY-----",
}


def call(*args: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = checker.main(["check_client_vendor_free.py", *args])
    return code, out.getvalue(), err.getvalue()


class ScanTest(unittest.TestCase):
    def test_each_rule_fails_with_its_line(self) -> None:
        for rule, line in VIOLATIONS.items():
            with self.subTest(rule), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "bench.ts"
                path.write_text("// first line\n" + line, encoding="utf-8")
                self.assertEqual(checker.scan_file(path), [checker.Finding(path, 2, rule)])

    def test_tts_host_and_case_variants_are_caught(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.js"
            path.write_text(
                "x='https://us-texttos" + "peech.googleapis.com';\ny='API.DEEP" + "GRAM.COM';\n",
                encoding="utf-8",
            )
            rules = [finding.rule for finding in checker.scan_file(path)]
            self.assertEqual(rules, ["Deepgram host", "Google speech host"])

    def test_provider_names_and_ordinary_public_variables_pass(self) -> None:
        # The harness names a provider for the server; that is not a vendor call.
        clean = (
            "const providers = ['google', 'deepgram'] as const;\n"
            "const api = process.env.EXPO_PUBLIC_API_URL;\n"
            "const id = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;\n"
            "const bench = process.env.EXPO_PUBLIC_SPEECH_BENCH === '1';\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "runner.ts"
            path.write_text(clean, encoding="utf-8")
            self.assertEqual(checker.scan_file(path), [])

    def test_bytecode_and_source_maps_are_scanned_as_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp) / "dist" / "android" / "_expo" / "index.hbc"
            bundle.parent.mkdir(parents=True)
            bundle.write_bytes(b"\xc6\x1f\xbc\x03\x00\xff" + DEEPGRAM_HOST.encode() + b"\x00\x9d")
            source_map = Path(tmp) / "dist" / "web" / "index.js.map"
            source_map.parent.mkdir(parents=True)
            source_map.write_text('{"sourcesContent":["' + VIOLATIONS["Google speech SDK"].strip() + '"]}')
            checked, findings = checker.scan([Path(tmp) / "dist"])
            self.assertEqual(checked, 2)
            self.assertEqual(
                sorted(f.rule for f in findings), ["Deepgram host", "Google speech SDK"]
            )

    def test_a_credential_packed_between_other_strings_is_caught(self) -> None:
        # Hermes stores strings end to end, so nothing marks where a key starts or stops. The
        # pinned gitleaks misses a Google key in this layout (#23).
        for rule, credential in CREDENTIALS.items():
            with self.subTest(rule), tempfile.TemporaryDirectory() as tmp:
                bundle = Path(tmp) / "index.hbc"
                bundle.write_bytes(
                    b"\xc6\x1f\xbc\x03\x00\xffuseState" + credential.encode() + b"useEffect\x00\x9d"
                )
                self.assertEqual([f.rule for f in checker.scan_file(bundle)], [rule])

    def test_a_credential_in_a_utf16_string_is_caught_once(self) -> None:
        for rule, credential in CREDENTIALS.items():
            for encoding in ("utf-16-le", "utf-16-be"):
                with self.subTest(rule, encoding=encoding), tempfile.TemporaryDirectory() as tmp:
                    bundle = Path(tmp) / "index.hbc"
                    bundle.write_bytes(b"\xc6\x1f" + f"caf\u00e9{credential}x".encode(encoding))
                    self.assertEqual([f.rule for f in checker.scan_file(bundle)], [rule])

    def test_credential_lookalikes_pass(self) -> None:
        clean = (
            "const short = 'AI" + "zaTooShort';\n"
            "const id = '613104664964-abc.apps.googleusercontent.com';\n"
            "const pem = '-----BEGIN " + "PUBLIC KEY-----';\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.ts"
            path.write_text(clean, encoding="utf-8")
            self.assertEqual(checker.scan_file(path), [])

    def test_exported_package_assets_are_scanned(self) -> None:
        # The web export ships files under dist/web/assets/node_modules. No target holds installed
        # packages, so nothing is skipped.
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp) / "web" / "assets" / "node_modules"
            assets.mkdir(parents=True)
            (assets / "x.js").write_text(VIOLATIONS["Deepgram host"])
            checked, findings = checker.scan([Path(tmp)])
            self.assertEqual((checked, [f.rule for f in findings]), (1, ["Deepgram host"]))


class MainTest(unittest.TestCase):
    def test_clean_targets_pass(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "a.ts").write_text("export const a = 1;\n")
            code, out, err = call(tmp)
            self.assertEqual((code, err), (0, ""))
            self.assertIn("1 client files", out)

    def test_a_finding_fails_and_never_prints_the_match(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "a.ts").write_text(VIOLATIONS["public key variable"])
            code, out, err = call(tmp)
            self.assertEqual((code, out), (1, ""))
            self.assertIn("public key variable", err)
            self.assertIn("line=1", err)
            self.assertNotIn("EXPO_PUBLIC_DEEPGRAM", err)

    def test_a_credential_fails_and_is_never_printed(self) -> None:
        for rule, credential in CREDENTIALS.items():
            with self.subTest(rule), tempfile.TemporaryDirectory() as tmp:
                (Path(tmp) / "a.ts").write_text(f"const k = '{credential}';\n")
                code, out, err = call(tmp)
                self.assertEqual((code, out), (1, ""))
                self.assertIn(rule, err)
                self.assertNotIn(credential, err)

    def test_missing_or_empty_targets_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            empty = Path(tmp) / "dist"
            empty.mkdir()
            for target, message in ((Path(tmp) / "missing", "does not exist"), (empty, "no files")):
                with self.subTest(message):
                    code, out, err = call(str(target))
                    self.assertEqual((code, out), (1, ""))
                    self.assertIn(message, err)

    def test_defaults_cover_source_config_and_every_export(self) -> None:
        client = _ROOT / "apps" / "student"
        self.assertEqual(
            set(checker.DEFAULT_TARGETS),
            {client / "src", client / "app.json", client / "app.config.ts",
             client / "eas.json", client / "dist"},
        )


class RepositoryTest(unittest.TestCase):
    def test_the_committed_client_source_and_config_are_vendor_free(self) -> None:
        # dist/ is built in CI only (.gitignore), so the CI step checks it after the exports.
        targets = [t for t in checker.DEFAULT_TARGETS if t.name != "dist"]
        checked, findings = checker.scan(targets)
        self.assertGreater(checked, 0)
        self.assertEqual(findings, [])


if __name__ == "__main__":
    unittest.main()
