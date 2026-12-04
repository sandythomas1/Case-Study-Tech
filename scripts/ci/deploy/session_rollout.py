"""Decide how this deploy rolls the session service (#171). Standard library only.

The session service refuses to start without CST_STATE_SIGNING_KEY, and no secret may reach a
third-party image such as Google's `hello` placeholder (docs/runbooks/session-grading-deploy.md
step 3). So the live service decides:

- target `built`, signing key mounted -> roll the image this deploy built.
- target `built`, no signing key yet  -> wait: keep the live image until the owner's one-time key
                                         step puts the built image and the key in one revision.
- target the placeholder, any secret mounted (env secret ref or secret volume) -> refuse.
- target the placeholder, no secret   -> roll the placeholder.

The workflow runs this twice: once to decide, and again on a fresh read just before the update,
so a change made in between (the owner's step 3a) stops the rollout instead of being overwritten.

It reads env names and secret references only, never a value, and prints `action=` and `image=`
lines for $GITHUB_OUTPUT.

Usage (from the repository root):
    python scripts/ci/deploy/session_rollout.py --live-json session.json --target T --built B \
        --repository R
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
REPOSITORY = re.compile(
    r"^[a-z]+-[a-z]+[0-9]-docker\.pkg\.dev/[a-z][a-z0-9-]{4,28}[a-z0-9]/practice/session$"
)
SAFE_IMAGE = re.compile(r"^[\x21-\x7e]+$")  # printable, no whitespace or control characters


class RolloutError(ValueError):
    """The rollout would break a rule, or its inputs are not what the workflow promises."""


@dataclass(frozen=True)
class Decision:
    action: str  # "roll" or "wait"
    image: str

    def lines(self) -> list[str]:
        return [f"action={self.action}", f"image={self.image}"]


def _template(describe: Any) -> dict[str, Any]:
    if not isinstance(describe, dict):
        raise RolloutError("the describe output is not a JSON object")
    template = ((describe.get("spec") or {}).get("template") or {}).get("spec") or {}
    if not isinstance(template, dict):
        raise RolloutError("the service has no revision template")
    return template


def _container(template: dict[str, Any]) -> dict[str, Any]:
    containers = template.get("containers")
    if not isinstance(containers, list) or len(containers) != 1 or not isinstance(containers[0], dict):
        raise RolloutError("the session service must have exactly one container")
    return containers[0]


def _env(container: dict[str, Any]) -> list[Any]:
    env = container.get("env", [])
    if not isinstance(env, list):
        raise RolloutError("the container env is not a list")
    return env


def _mounts_signing_key(container: dict[str, Any]) -> bool:
    return any(isinstance(e, dict) and e.get("name") == KEY_ENV for e in _env(container))


def _mounts_any_secret(template: dict[str, Any], container: dict[str, Any]) -> bool:
    if _mounts_signing_key(container):
        return True
    for entry in _env(container):
        if isinstance(entry, dict) and (entry.get("valueFrom") or {}).get("secretKeyRef"):
            return True
    volumes = template.get("volumes") or []
    if not isinstance(volumes, list):
        raise RolloutError("the template volumes are not a list")
    return any(isinstance(v, dict) and "secret" in v for v in volumes)


def decide(describe: Any, target: str, built: str, repository: str) -> Decision:
    if not REPOSITORY.fullmatch(repository):
        raise RolloutError("the repository is not a practice/session repository")
    if not re.fullmatch(rf"{re.escape(repository)}{DIGEST}", built):
        raise RolloutError("the built image is not a digest in this project's practice repository")
    template = _template(describe)
    container = _container(template)
    live_image = container.get("image")
    if not isinstance(live_image, str) or not SAFE_IMAGE.fullmatch(live_image):
        raise RolloutError("the session service has no usable image")
    if target == BUILT:
        return Decision("roll", built) if _mounts_signing_key(container) else Decision("wait", live_image)
    if PLACEHOLDER_IMAGE.fullmatch(target):
        if _mounts_any_secret(template, container):
            raise RolloutError("the session service mounts a secret, so it must not run the placeholder")
        return Decision("roll", target)
    raise RolloutError("the target must be 'built' or the digest-pinned placeholder")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=Path(argv[0]).name)
    parser.add_argument("--live-json", required=True, type=Path)
    parser.add_argument("--target", required=True)
    parser.add_argument("--built", required=True)
    parser.add_argument("--repository", required=True)
    args = parser.parse_args(argv[1:])
    try:
        try:
            describe = json.loads(args.live_json.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise RolloutError(f"cannot read the live service: {error.__class__.__name__}") from None
        decision = decide(describe, args.target, args.built, args.repository)
    except RolloutError as error:
        print(f"::error::Session rollout refused: {error}", file=sys.stderr)
        return 1
    for line in decision.lines():
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
