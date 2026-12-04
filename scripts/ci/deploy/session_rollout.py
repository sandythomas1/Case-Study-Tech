"""Decide how this deploy rolls the session service (#171). Standard library only.

The session service refuses to start without CST_STATE_SIGNING_KEY, and the key may reach only a
reviewed session image, never Google's `hello` placeholder
(docs/runbooks/session-grading-deploy.md step 3). So the live service decides:

- target `built`, key mounted        -> roll the image this deploy built.
- target `built`, no key yet          -> wait: keep the live image until the owner's one-time key
                                         step puts the built image and the key in one revision.
- target the placeholder, key mounted -> refuse: that would hand the key to a third-party image.
- target the placeholder, no key      -> roll the placeholder.

It reads env variable names only, never a value, and prints `action=` and `image=` lines for
$GITHUB_OUTPUT.

Usage (from the repository root):
    python scripts/ci/deploy/session_rollout.py --live-json session.json --target T --built B
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

KEY_ENV = "CST_STATE_SIGNING_KEY"
BUILT = "built"
DIGEST = r"@sha256:[0-9a-f]{64}"
# Kept in step with deploy_config.py, which validated the target before this runs.
PLACEHOLDER_IMAGE = re.compile(rf"^us-docker\.pkg\.dev/cloudrun/container/hello{DIGEST}$")
BUILT_IMAGE = re.compile(rf"^[a-z]+-[a-z]+[0-9]-docker\.pkg\.dev/[a-z][a-z0-9-]{{4,28}}[a-z0-9]/practice/session{DIGEST}$")


class RolloutError(ValueError):
    """The rollout would break a rule, or its inputs are not what the workflow promises."""


@dataclass(frozen=True)
class Decision:
    action: str  # "roll" or "wait"
    image: str


def _container(describe: Any) -> dict[str, Any]:
    if not isinstance(describe, dict):
        raise RolloutError("the describe output is not a JSON object")
    template = ((describe.get("spec") or {}).get("template") or {}).get("spec") or {}
    containers = template.get("containers")
    if not isinstance(containers, list) or len(containers) != 1 or not isinstance(containers[0], dict):
        raise RolloutError("the session service must have exactly one container")
    return containers[0]


def _mounts_key(container: dict[str, Any]) -> bool:
    env = container.get("env", [])
    if not isinstance(env, list):
        raise RolloutError("the container env is not a list")
    return any(isinstance(entry, dict) and entry.get("name") == KEY_ENV for entry in env)


def decide(describe: Any, target: str, built: str) -> Decision:
    if not BUILT_IMAGE.fullmatch(built):
        raise RolloutError("the built image is not a digest in this project's practice repository")
    container = _container(describe)
    live_image = container.get("image")
    if not isinstance(live_image, str) or not live_image:
        raise RolloutError("the session service has no image")
    has_key = _mounts_key(container)
    if target == BUILT:
        return Decision("roll", built) if has_key else Decision("wait", live_image)
    if PLACEHOLDER_IMAGE.fullmatch(target):
        if has_key:
            raise RolloutError(
                "the session service mounts the state signing key, so it must not run the placeholder"
            )
        return Decision("roll", target)
    raise RolloutError("the target must be 'built' or the digest-pinned placeholder")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=Path(argv[0]).name)
    parser.add_argument("--live-json", required=True, type=Path)
    parser.add_argument("--target", required=True)
    parser.add_argument("--built", required=True)
    args = parser.parse_args(argv[1:])
    try:
        try:
            describe = json.loads(args.live_json.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise RolloutError(f"cannot read the live service: {error.__class__.__name__}") from None
        decision = decide(describe, args.target, args.built)
    except RolloutError as error:
        print(f"::error::Session rollout refused: {error}", file=sys.stderr)
        return 1
    print(f"action={decision.action}")
    print(f"image={decision.image}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
