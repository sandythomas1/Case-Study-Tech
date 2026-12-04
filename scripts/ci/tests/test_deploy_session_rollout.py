"""Tests for scripts/ci/deploy/session_rollout.py (stdlib unittest only, #171).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import copy
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from typing import Any

_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _ROOT / "scripts" / "ci" / "deploy" / "session_rollout.py"
_SPEC = importlib.util.spec_from_file_location("session_rollout", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
session_rollout = importlib.util.module_from_spec(_SPEC)
sys.modules["session_rollout"] = session_rollout
_SPEC.loader.exec_module(session_rollout)

HELLO = "us-docker.pkg.dev/cloudrun/container/hello@sha256:" + "a" * 64
BUILT = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:" + "b" * 64
OLDER = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:" + "c" * 64
KEY_ENV = {
    "name": "CST_STATE_SIGNING_KEY",
    "valueFrom": {"secretKeyRef": {"key": "latest", "name": "session-state-signing-key"}},
}
PLAIN_ENV = {"name": "CST_PROJECT_ID", "value": "casestudy-tech-dev-2e03d0"}
REPOSITORY = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session"


def live(image: str, *, key: bool) -> dict[str, Any]:
    """The shape `gcloud run services describe --format=json` returns."""
    env = [PLAIN_ENV, KEY_ENV] if key else [PLAIN_ENV]
    return {"spec": {"template": {"spec": {"containers": [{"image": image, "env": env}]}}}}


class DecideTest(unittest.TestCase):
    def test_built_with_the_key_mounted_rolls_the_built_image(self) -> None:
        for current in (OLDER, BUILT):
            with self.subTest(current=current):
                decision = session_rollout.decide(live(current, key=True), "built", BUILT, REPOSITORY)
                self.assertEqual((decision.action, decision.image), ("roll", BUILT))

    def test_built_without_the_key_waits_on_the_live_image(self) -> None:
        # First deploy after #171: the placeholder runs, the image exists, the owner adds the key.
        decision = session_rollout.decide(live(HELLO, key=False), "built", BUILT, REPOSITORY)
        self.assertEqual((decision.action, decision.image), ("wait", HELLO))

    def test_placeholder_without_the_key_rolls_the_placeholder(self) -> None:
        decision = session_rollout.decide(live(HELLO, key=False), HELLO, BUILT, REPOSITORY)
        self.assertEqual((decision.action, decision.image), ("roll", HELLO))

    def test_placeholder_is_refused_once_the_key_is_mounted(self) -> None:
        # The key must never reach a third-party image (AC4).
        for current in (BUILT, HELLO):
            with self.subTest(current=current), self.assertRaises(session_rollout.RolloutError):
                session_rollout.decide(live(current, key=True), HELLO, BUILT, REPOSITORY)

    def test_key_is_found_among_other_env_entries_and_by_name_only(self) -> None:
        describe = live(OLDER, key=False)
        container = describe["spec"]["template"]["spec"]["containers"][0]
        container["env"] = [PLAIN_ENV, {"name": "CST_STATE_SIGNING_KEY", "value": "x"}]
        decision = session_rollout.decide(describe, "built", BUILT, REPOSITORY)
        self.assertEqual(decision.action, "roll")

    def test_a_lookalike_env_name_is_not_the_key(self) -> None:
        describe = live(HELLO, key=False)
        container = describe["spec"]["template"]["spec"]["containers"][0]
        container["env"].append({"name": "CST_STATE_SIGNING_KEY_OLD", "value": "x"})
        self.assertEqual(session_rollout.decide(describe, "built", BUILT, REPOSITORY).action, "wait")

    def test_rejected_targets_and_built_images(self) -> None:
        cases: dict[str, tuple[str, str]] = {
            "tag target": ("us-docker.pkg.dev/cloudrun/container/hello:latest", BUILT),
            "practice digest as target": (BUILT, BUILT),
            "empty target": ("", BUILT),
            "built image is a tag": ("built", BUILT.split("@")[0] + ":latest"),
            "built image in another repository": (
                "built",
                "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/accounts@sha256:"
                + "b" * 64,
            ),
            "built image in another registry": ("built", "docker.io/library/nginx@sha256:" + "b" * 64),
            "built image with a newline": ("built", BUILT + "\nimage=evil"),
            "built image in another project's practice repository": (
                "built",
                "us-central1-docker.pkg.dev/other-project-123/practice/session@sha256:" + "b" * 64,
            ),
        }
        for label, (target, built) in cases.items():
            with self.subTest(label), self.assertRaises(session_rollout.RolloutError):
                session_rollout.decide(live(HELLO, key=False), target, built, REPOSITORY)

    def test_malformed_describe_output_fails_closed(self) -> None:
        good = live(HELLO, key=False)
        no_containers = copy.deepcopy(good)
        no_containers["spec"]["template"]["spec"]["containers"] = []
        two_containers = copy.deepcopy(good)
        two_containers["spec"]["template"]["spec"]["containers"] *= 2
        no_image = copy.deepcopy(good)
        del no_image["spec"]["template"]["spec"]["containers"][0]["image"]
        env_not_a_list = copy.deepcopy(good)
        env_not_a_list["spec"]["template"]["spec"]["containers"][0]["env"] = {"name": "x"}
        for label, describe in {
            "not an object": [good],
            "no spec": {},
            "no containers": no_containers,
            "two containers": two_containers,
            "no image": no_image,
            "env not a list": env_not_a_list,
        }.items():
            with self.subTest(label), self.assertRaises(session_rollout.RolloutError):
                session_rollout.decide(describe, "built", BUILT, REPOSITORY)

    def test_placeholder_is_refused_while_any_secret_is_mounted(self) -> None:
        # Security review: the Deepgram key (#20 O5) or a secret volume must not reach hello either.
        deepgram = live(BUILT, key=False)
        deepgram["spec"]["template"]["spec"]["containers"][0]["env"].append(
            {
                "name": "CST_DEEPGRAM_API_KEY",
                "valueFrom": {"secretKeyRef": {"key": "latest", "name": "deepgram-api-key"}},
            }
        )
        volume = live(BUILT, key=False)
        volume["spec"]["template"]["spec"]["volumes"] = [{"name": "k", "secret": {"secretName": "x"}}]
        for label, describe in (("secret env", deepgram), ("secret volume", volume)):
            with self.subTest(label), self.assertRaises(session_rollout.RolloutError):
                session_rollout.decide(describe, HELLO, BUILT, REPOSITORY)

    def test_a_non_secret_volume_does_not_block_the_placeholder(self) -> None:
        describe = live(HELLO, key=False)
        describe["spec"]["template"]["spec"]["volumes"] = [{"name": "tmp", "emptyDir": {}}]
        self.assertEqual(session_rollout.decide(describe, HELLO, BUILT, REPOSITORY).action, "roll")

    def test_a_live_image_with_whitespace_or_control_characters_is_refused(self) -> None:
        for image in (HELLO + "\nimage=evil", HELLO + " x", "a\tb"):
            with self.subTest(image=image), self.assertRaises(session_rollout.RolloutError):
                session_rollout.decide(live(image, key=False), "built", BUILT, REPOSITORY)

    def test_a_container_without_env_has_no_key(self) -> None:
        describe = live(HELLO, key=False)
        del describe["spec"]["template"]["spec"]["containers"][0]["env"]
        self.assertEqual(session_rollout.decide(describe, "built", BUILT, REPOSITORY).action, "wait")


class MainTest(unittest.TestCase):
    def run_main(self, describe: Any, target: str, built: str = BUILT) -> tuple[int, str, str]:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "session.json"
            path.write_text(json.dumps(describe), encoding="utf-8")
            out, err = io.StringIO(), io.StringIO()
            argv = [
                "session_rollout.py", "--live-json", str(path), "--target", target,
                "--built", built, "--repository", REPOSITORY,
            ]
            with redirect_stdout(out), redirect_stderr(err):
                code = session_rollout.main(argv)
        return code, out.getvalue(), err.getvalue()

    def test_prints_the_action_and_image_for_github_output(self) -> None:
        code, out, _ = self.run_main(live(OLDER, key=True), "built")
        self.assertEqual(code, 0)
        self.assertEqual(out.splitlines(), ["action=roll", f"image={BUILT}"])

    def test_wait_prints_the_live_image(self) -> None:
        code, out, _ = self.run_main(live(HELLO, key=False), "built")
        self.assertEqual((code, out.splitlines()), (0, ["action=wait", f"image={HELLO}"]))

    def test_refusal_prints_nothing_to_stdout_and_never_an_env_value(self) -> None:
        code, out, err = self.run_main(live(BUILT, key=True), HELLO)
        self.assertEqual((code, out), (1, ""))
        self.assertIn("mounts a secret", err)
        self.assertNotIn("session-state-signing-key", err)

    def test_unreadable_file_fails(self) -> None:
        out, err = io.StringIO(), io.StringIO()
        argv = [
            "session_rollout.py", "--live-json", "missing.json", "--target", "built",
            "--built", BUILT, "--repository", REPOSITORY,
        ]
        with redirect_stdout(out), redirect_stderr(err):
            self.assertEqual(session_rollout.main(argv), 1)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
