"""Static checks that keep tests/grading_identity.tftest.hcl complete (#204, security finding S12).

The mocked plan cannot enumerate every project IAM binding, so the tftest lists them by hand. These
checks fail if main.tf gains a project-level IAM resource that the tftest does not check, or grants
a project role in a form the tftest cannot see (binding, policy). Reads repository files only.

Run: python -m unittest discover -s infra/session-grading -p "test_*.py" -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parent
MAIN_TF = MODULE / "main.tf"
IDENTITY_TEST = MODULE / "tests" / "grading_identity.tftest.hcl"


def uncommented(text: str) -> str:
    return "\n".join(line.split("#", 1)[0] for line in text.splitlines())


class GradingIdentityTerraformTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.main = uncommented(MAIN_TF.read_text(encoding="utf-8"))
        cls.test = uncommented(IDENTITY_TEST.read_text(encoding="utf-8"))

    def test_every_project_iam_member_is_checked_by_the_tftest(self) -> None:
        members = re.findall(r'resource "google_project_iam_member" "([a-z_]+)"', self.main)
        self.assertIn("runtime", members)
        for name in members:
            with self.subTest(binding=name):
                self.assertIn(f"google_project_iam_member.{name}", self.test)

    def test_every_custom_role_is_in_the_tftest_lookup(self) -> None:
        roles = re.findall(r'resource "google_project_iam_custom_role" "([a-z_]+)"', self.main)
        for name in roles:
            with self.subTest(role=name):
                self.assertIn(f"google_project_iam_custom_role.{name},", self.test)

    def test_no_authoritative_project_iam_resource_exists(self) -> None:
        # A binding or policy would grant roles outside the member list the tftest checks.
        for kind in ("google_project_iam_binding", "google_project_iam_policy"):
            with self.subTest(kind=kind):
                self.assertNotIn(kind, self.main)

    def test_grading_has_one_conditional_firestore_grant(self) -> None:
        # #40: the score record grant is the only binding to cst-grading besides model inference.
        grading = re.findall(
            r'resource "google_project_iam_member" "([a-z_]+)" \{[^}]*identity\["grading"\]', self.main
        )
        self.assertEqual(grading, ["score_record_write"])
        block = self.main[self.main.index('resource "google_project_iam_member" "score_record_write"') :]
        self.assertIn("condition {", block[: block.index("\n}\n")])

    def test_grading_has_no_runtime_binding(self) -> None:
        runtime = self.main[self.main.index('resource "google_project_iam_member" "runtime"') :]
        runtime = runtime[: runtime.index("\n}")]
        self.assertNotIn("grading", runtime)


if __name__ == "__main__":
    unittest.main()
