"""Transfer the restricted API key into Secret Manager without printing it.

Run only after Terraform has created the named key and secret. Authentication is
the current gcloud principal; no downloaded service-account key is required.
Name the key to copy. There is no default, because after a rotation it would be
the retired key (docs/runbooks/key-rotation.md):

    python infra/accounts/bootstrap_identity_secret.py --key-id=accounts-identity-2
"""

import argparse
import base64
import json
import re
import subprocess
import urllib.error
import urllib.request

PROJECT = "casestudy-tech-dev-2e03d0"
# Only this server key and its numbered replacements, so no other key can reach the secret.
KEY_ID = re.compile(r"accounts-identity(-[0-9]{1,4})?")


def checked_key_id(value: str) -> str:
    if not KEY_ID.fullmatch(value):
        raise argparse.ArgumentTypeError("expected accounts-identity or accounts-identity-<number>")
    return value


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Copy the identity API key into Secret Manager.")
    parser.add_argument("--key-id", type=checked_key_id, required=True)
    key_id = parser.parse_args(argv).key_id
    token = subprocess.check_output(
        ["gcloud.cmd", "auth", "print-access-token", "--project=" + PROJECT, "--quiet"],
        text=True,
    ).strip()
    headers = {
        "Authorization": "Bearer " + token,
        "x-goog-user-project": PROJECT,
        "Content-Type": "application/json",
    }

    def request(url: str, body: dict | None = None) -> dict:
        data = None if body is None else json.dumps(body).encode()
        with urllib.request.urlopen(
            urllib.request.Request(url, data=data, headers=headers), timeout=30
        ) as response:
            return json.load(response)

    key = request(
        f"https://apikeys.googleapis.com/v2/projects/{PROJECT}/locations/global/keys/{key_id}/keyString"
    )["keyString"]
    request(
        f"https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets/accounts-identity-api-key:addVersion",
        {"payload": {"data": base64.b64encode(key.encode()).decode()}},
    )
    print("Restricted Identity Platform key transferred to Secret Manager.")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as error:
        # Never print response bodies, request headers, API-key URLs or values.
        raise SystemExit(f"Secret bootstrap failed: HTTP {error.code}") from None
