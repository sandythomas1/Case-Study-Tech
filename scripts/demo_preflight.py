"""Pre-flight check before recording a live demo on the dev web app (#186).

Run it right before the warm-up turn in docs/runbooks/live-demo.md. It answers one question: can the
demo reach the web app, both services and Gemini? Each check calls a health or catalogue endpoint
and nothing else:

- the dev web app answers;
- accounts and session answer /health through the gateway, after a cold start if need be;
- the scenario library route exists and refuses an anonymous caller (401), so the deployed gateway
  has it. Whether it lists two scenarios is checked by eye after sign-in (it needs an approved student);
- the persona model's Agent Platform catalogue entry is readable in the `us` region with your gcloud
  login. This is a free lookup. Nothing is generated.

It prints one line per check with a status code and what to do next. It never prints a token, a
response body or session content. Your gcloud access token is held in memory, sent only to the
Agent Platform `us` host, and never follows a redirect. Standard library only.

Usage (from the repository root, signed in with `gcloud auth login`):
    python scripts/demo_preflight.py
"""

from __future__ import annotations

import argparse
import http.client
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

DEV_PROJECT = "casestudy-tech-dev-2e03d0"
WEB_APP_URL = f"https://{DEV_PROJECT}.web.app"
GATEWAY_URL = "https://accounts-7tnmor5w.uc.gateway.dev"
AGENT_PLATFORM_HOST = "https://aiplatform.us.rep.googleapis.com"
# Keep in step with `persona_model` in infra/session-grading/main.tf (a unit test enforces it).
PERSONA_MODEL = "gemini-3.8-flash"
REQUEST_TIMEOUT_S = 30

UNREACHABLE = 0  # The status this script records when nothing answered.

Fetch = Callable[[str, Mapping[str, str]], int]
TokenSource = Callable[[], "str | None"]


@dataclass(frozen=True)
class Check:
    name: str
    url: str
    expected: int
    authenticated: bool = False
    # Advice per status code; key UNREACHABLE covers "no answer". `default_hint` covers the rest.
    hints: Mapping[int, str] = field(default_factory=dict)
    default_hint: str = ""

    def hint_for(self, status: int) -> str:
        return self.hints.get(status, self.default_hint)


@dataclass(frozen=True)
class Result:
    check: Check
    status: int
    attempts: int

    @property
    def passed(self) -> bool:
        return self.status == self.check.expected


_PROMOTE = "Promote dev to staging (the owner's merge) and wait for the deploy to finish."
_NETWORK = "Nothing answered. Check your network, then the service in the Cloud Run console."


def model_url(model: str = PERSONA_MODEL) -> str:
    return f"{AGENT_PLATFORM_HOST}/v1beta1/publishers/google/models/{model}"


def checks(model: str = PERSONA_MODEL) -> list[Check]:
    """The checks, in the order the demo depends on them."""
    return [
        Check(
            "dev web app",
            WEB_APP_URL,
            200,
            hints={UNREACHABLE: _NETWORK},
            default_hint="Firebase Hosting isn't serving the app. Check the last staging deploy.",
        ),
        Check(
            "accounts service (sign-in and approval)",
            f"{GATEWAY_URL}/health",
            200,
            hints={UNREACHABLE: _NETWORK},
            default_hint="Open Cloud Run > accounts > Logs, or roll back per docs/runbooks/ci-deploy.md.",
        ),
        Check(
            "session service",
            f"{GATEWAY_URL}/v1/sessions/health",
            200,
            hints={UNREACHABLE: _NETWORK, 404: "The gateway has no session route. " + _PROMOTE},
            default_hint="Open Cloud Run > session > Logs, or roll back per docs/runbooks/ci-deploy.md.",
        ),
        Check(
            "scenario library route (refuses anonymous callers)",
            f"{GATEWAY_URL}/v1/scenarios",
            401,
            hints={
                UNREACHABLE: _NETWORK,
                404: "The deployed gateway has no library route. " + _PROMOTE,
                200: "STOP: the library answered without sign-in. Don't record; tell the owner.",
            },
            default_hint="Open Cloud Run > session > Logs.",
        ),
        Check(
            f"Gemini ({model}, us region)",
            model_url(model),
            200,
            authenticated=True,
            hints={
                UNREACHABLE: "Agent Platform didn't answer. Check your network and "
                "https://status.cloud.google.com, then use the backup slides.",
                401: "Your gcloud login was refused. Run `gcloud auth login`, then retry.",
                403: f"Your gcloud login can't use {DEV_PROJECT}. Sign in as the project owner.",
                404: "The model isn't in the us region. Check persona_model in "
                "infra/session-grading/main.tf.",
            },
            default_hint="Agent Platform is failing. Check https://status.cloud.google.com.",
        ),
    ]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect, so a request can't carry its headers to another URL.

    Returning None makes urllib raise HTTPError with the 3xx code, which the check reports as a
    failure with that code.
    """

    def redirect_request(self, *args: object, **kwargs: object) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirect())


def fetch_status(url: str, headers: Mapping[str, str]) -> int:
    """GET the URL and return only its status code. The body is never read."""
    request = urllib.request.Request(url, method="GET")
    for name, value in headers.items():
        request.add_unredirected_header(name, value)
    try:
        with _OPENER.open(request, timeout=REQUEST_TIMEOUT_S) as response:
            return int(response.status)
    except urllib.error.HTTPError as error:
        error.close()
        return int(error.code)
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError):
        # A malformed reply counts as no answer, so the remaining checks still run.
        return UNREACHABLE


def trusted_executable(found: str | None, cwd: Path | None = None) -> str | None:
    """Accept only an absolute path outside the current folder.

    On Windows, `shutil.which` looks in the current folder before PATH, so a `gcloud.cmd` left in
    the repository would otherwise run with the owner's login.
    """
    if found is None or not os.path.isabs(found):
        return None
    here = (cwd or Path.cwd()).resolve()
    return None if Path(found).resolve().parent == here else found


def gcloud_access_token(
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    which: Callable[[str], str | None] = shutil.which,
) -> str | None:
    """Your gcloud access token, or None. gcloud's output is never printed."""
    gcloud = trusted_executable(which("gcloud"))
    if gcloud is None:
        return None
    try:
        completed = run(
            [gcloud, "auth", "print-access-token"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    token = completed.stdout.strip()
    if completed.returncode != 0 or not token or any(c.isspace() for c in token):
        return None
    return token


def headers_for(check: Check, token: str | None) -> dict[str, str]:
    """Credentials go only to the Agent Platform host, and only for an authenticated check."""
    if not check.authenticated:
        return {}
    if token is None or not check.url.startswith(AGENT_PLATFORM_HOST + "/"):
        raise ValueError("refusing to send credentials for this check")
    return {"Authorization": f"Bearer {token}", "x-goog-user-project": DEV_PROJECT}


def retryable(status: int) -> bool:
    """No answer, or a 5xx: a scale-to-zero service can need a few tries to start."""
    return status == UNREACHABLE or status >= 500


def run_check(
    check: Check,
    token: str | None,
    fetch: Fetch = fetch_status,
    attempts: int = 4,
    wait_seconds: float = 10.0,
    sleep: Callable[[float], None] = time.sleep,
) -> Result:
    status = UNREACHABLE
    attempt = 0
    for attempt in range(1, attempts + 1):
        status = fetch(check.url, headers_for(check, token))
        if status == check.expected or not retryable(status):
            break
        if attempt < attempts:
            sleep(wait_seconds)
    return Result(check, status, attempt)


def describe(result: Result) -> str:
    code = "no answer" if result.status == UNREACHABLE else f"HTTP {result.status}"
    tries = "" if result.attempts == 1 else f" after {result.attempts} tries"
    if result.passed:
        return f"PASS  {result.check.name}: {code}{tries}"
    return f"FAIL  {result.check.name}: {code}{tries}. {result.check.hint_for(result.status)}"


def preflight(
    out: Callable[[str], None] = print,
    fetch: Fetch = fetch_status,
    token_source: TokenSource = gcloud_access_token,
    attempts: int = 4,
    wait_seconds: float = 10.0,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """Run every check, even after a failure, and return the exit code."""
    token = token_source()
    failures = 0
    for check in checks():
        if check.authenticated and token is None:
            out(
                f"FAIL  {check.name}: no gcloud access token. Install the Google Cloud CLI and "
                "run `gcloud auth login`, then retry."
            )
            failures += 1
            continue
        result = run_check(check, token, fetch, attempts, wait_seconds, sleep)
        out(describe(result))
        failures += 0 if result.passed else 1
    if failures:
        out(
            f"Pre-flight FAILED ({failures} of {len(checks())} checks). Don't record yet: fix it, "
            "or present the hidden backup slide for each step that depends on it."
        )
        return 1
    out("Pre-flight passed. Next: sign in and check the library shows two scenarios, then warm up.")
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--attempts", type=int, default=4, choices=range(1, 11), metavar="1-10",
                        help="tries per check for no answer or a 5xx (default 4)")
    args = parser.parse_args(argv[1:])
    return preflight(attempts=args.attempts)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
