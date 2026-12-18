"""Read-only access/CORS smoke checks for the explicit development gateway.

The deletion-route probe has no identity credential and must be rejected before
any mutation. Never add a real student token to this script or its logs.
"""

import http.client
import urllib.error
import urllib.request
from urllib.parse import urlsplit

GATEWAY = "https://accounts-7tnmor5w.uc.gateway.dev"
ORIGIN = "https://casestudy-tech-dev-2e03d0.web.app"
# Private services: only their own callers may invoke them, always over HTTPS.
PRIVATE_SERVICES = (
    "https://accounts-447ob3nwoa-uc.a.run.app",
    "https://session-447ob3nwoa-uc.a.run.app",
    "https://grading-447ob3nwoa-uc.a.run.app",
)
REDIRECTS = frozenset({301, 302, 307, 308})


def plaintext_refused(
    status: int, location: str | None, host: str, *, private: bool = False
) -> bool:
    """True when a plain-HTTP request was refused, or redirected to HTTPS on the same host (#23).

    A 403 counts only for a private service. It shows that a caller with no credential is refused
    over plain HTTP, not what a caller with one would get: sending a credential in the clear to
    find out is exactly what this must not do. The callers' own HTTPS-only addresses cover that.
    """
    if status in REDIRECTS:
        target = urlsplit(location or "")
        return target.scheme == "https" and target.hostname == host
    return status == 426 or (private and status == 403)


def check_plaintext(base: str, *, private: bool = False) -> None:
    host = urlsplit(base).hostname or ""
    connection = http.client.HTTPConnection(host, timeout=30)
    try:
        # No credential and no body: this request is sent in the clear on purpose.
        connection.request("GET", "/health")
        response = connection.getresponse()
        status, location = response.status, response.getheader("Location")
    finally:
        connection.close()
    if not plaintext_refused(status, location, host, private=private):
        raise SystemExit(f"FAIL http://{host}: HTTP {status} served over plain HTTP")
    outcome = "redirected to HTTPS" if status in REDIRECTS else "refused"
    print(f"PASS http://{host}: plain HTTP {outcome} (HTTP {status})")


def main() -> None:
    checks = [
        ("GET", "/health", {}, None, 200),
        ("GET", "/v1/me", {}, None, 401),
        ("GET", "/v1/scores", {"Authorization": "Bearer invalid"}, None, 401),
        ("GET", "/v1/access", {}, None, 401),
        (
            "POST",
            "/v1/access/request",
            {"Content-Type": "application/json"},
            b"{}",
            401,
        ),
        (
            "POST",
            "/v1/account/deletion",
            {"Content-Type": "application/json"},
            b'{"confirmation":"DELETE"}',
            401,
        ),
        (
            "OPTIONS",
            "/v1/scores",
            {
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
            None,
            200,
        ),
        (
            "OPTIONS",
            "/v1/scores",
            {
                "Origin": "https://untrusted.example",
                "Access-Control-Request-Method": "GET",
            },
            None,
            400,
        ),
    ]
    for method, path, headers, body, expected in checks:
        request = urllib.request.Request(
            GATEWAY + path, data=body, headers=headers, method=method
        )
        try:
            response = urllib.request.urlopen(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            if response.status != expected:
                raise SystemExit(
                    f"FAIL {method} {path}: HTTP {response.status}, expected {expected}"
                )
            if method == "OPTIONS":
                permission = response.headers.get("Access-Control-Allow-Origin")
                if headers["Origin"] == ORIGIN and permission != ORIGIN:
                    raise SystemExit("FAIL: allowlisted preflight permission missing.")
                if headers["Origin"] != ORIGIN and permission is not None:
                    raise SystemExit("FAIL: untrusted origin received CORS permission.")
        print(f"PASS {method} {path}: HTTP {expected}")
    for base in (GATEWAY, ORIGIN):
        check_plaintext(base)
    for base in PRIVATE_SERVICES:
        check_plaintext(base, private=True)


if __name__ == "__main__":
    main()
