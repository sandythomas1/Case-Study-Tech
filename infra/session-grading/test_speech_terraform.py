"""Static checks of the speech bake-off Terraform (#20) that a mocked plan cannot express.

tests/speech_bakeoff.tftest.hcl checks values in a plan. These check absence and lifecycle
settings by reading the configuration: no Data Access audit config (T6-2), no secret version
or secret data (T7), no predefined speech role (T8), and the Deepgram secret's import and
delete guards (T7). Reads repository files only.

Run: python -m unittest discover -s infra/session-grading -p "test_*.py" -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parent
INFRA = MODULE.parent
MAIN_TF = MODULE / "main.tf"


def terraform_files() -> list[Path]:
    return sorted(
        path
        for path in INFRA.rglob("*.tf")
        if not {".terraform", "node_modules"}.intersection(path.parts)
    )


def block(text: str, header: str) -> str:
    """The text of the HCL block that starts with ``header`` (up to its matching brace)."""
    start = text.index(header)
    opening = text.index("{", start)
    depth = 0
    for index in range(opening, len(text)):
        depth += {"{": 1, "}": -1}.get(text[index], 0)
        if depth == 0:
            return text[start : index + 1]
    raise AssertionError(f"unbalanced braces after {header}")


def uncommented(text: str) -> str:
    return "\n".join(line.split("#", 1)[0] for line in text.splitlines())


class SpeechTerraformTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.main = uncommented(MAIN_TF.read_text(encoding="utf-8"))

    def test_no_module_configures_audit_logs(self) -> None:
        # T6-2: Data Access logs on speech or TTS may record request fields such as TTS input.
        for path in terraform_files():
            with self.subTest(path=path.relative_to(INFRA).as_posix()):
                text = uncommented(path.read_text(encoding="utf-8"))
                self.assertNotRegex(text, r"google_[a-z_]*iam_audit_config")
                self.assertNotIn("allServices", text)

    def test_no_secret_value_can_enter_configuration_or_state(self) -> None:
        self.assertNotIn("google_secret_manager_secret_version", self.main)
        self.assertNotIn("secret_data", self.main)

    def test_no_predefined_speech_role_is_granted(self) -> None:
        for path in terraform_files():
            with self.subTest(path=path.relative_to(INFRA).as_posix()):
                text = uncommented(path.read_text(encoding="utf-8"))
                self.assertNotRegex(text, r'"roles/(speech|cloudtts|texttospeech)[^"]*"')
                self.assertNotIn('"roles/editor"', text)
                self.assertNotIn('"roles/owner"', text)

    def test_the_deepgram_secret_is_imported_with_both_delete_guards(self) -> None:
        imported = block(self.main, "import {")
        self.assertIn("to = google_secret_manager_secret.deepgram_api_key", imported)
        self.assertIn(
            'id = "projects/${var.project_id}/secrets/deepgram-api-key"', imported
        )
        secret = block(
            self.main, 'resource "google_secret_manager_secret" "deepgram_api_key"'
        )
        self.assertRegex(secret, r"lifecycle\s*\{\s*prevent_destroy\s*=\s*true\s*\}")
        self.assertRegex(secret, r"deletion_protection\s*=\s*true")
        self.assertRegex(secret, r"replication\s*\{\s*auto\s*\{\s*\}\s*\}")

    def test_the_deepgram_accessor_binding_is_authoritative(self) -> None:
        self.assertNotRegex(self.main, r"google_secret_manager_secret_iam_member")
        binding = block(
            self.main,
            'resource "google_secret_manager_secret_iam_binding" "deepgram_api_key"',
        )
        self.assertIn('identity["session"]', binding)
        self.assertNotIn('identity["grading"]', binding)

    def test_the_key_reaches_the_container_only_by_reference(self) -> None:
        self.assertRegex(
            self.main,
            r'for_each = var\.inject_deepgram_api_key \? \[1\] : \[\]\s*content \{\s*'
            r'name = "CST_DEEPGRAM_API_KEY"\s*value_source \{\s*secret_key_ref \{',
        )


if __name__ == "__main__":
    unittest.main()
