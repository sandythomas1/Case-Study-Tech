"""Tests for scripts/demo_preflight.py (stdlib unittest only, #186).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import io
import re
import subprocess
import sys
import threading
import unittest
from collections.abc import Mapping
from contextlib import redirect_stderr
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _ROOT / "scripts" / "demo_preflight.py"
_SPEC = importlib.util.spec_from_file_location("demo_preflight", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
preflight = importlib.util.module_from_spec(_SPEC)
sys.modules["demo_preflight"] = preflight
_SPEC.loader.exec_module(preflight)

TOKEN = "ya29.synthetic-test-token-" + "x" * 24  # A fake; never a real credential.
GEMINI = preflight.model_url()
SESSION = f"{preflight.GATEWAY_URL}/v1/sessions/health"
LIBRARY = f"{preflight.GATEWAY_URL}/v1/scenarios"


class FakeFetch:
    """Answers each URL from a table of status sequences, and records every call."""

    def __init__(self, answers: Mapping[str, list[int]] | None = None) -> None:
        self.answers = {url: list(codes) for url, codes in (answers or {}).items()}
        self.calls: list[tuple[str, dict[str, str]]] = []

    def __call__(self, url: str, headers: Mapping[str, str]) -> int:
        self.calls.append((url, dict(headers)))
        codes = self.answers.get(url)
        if codes:
            return codes.pop(0) if len(codes) > 1 else codes[0]
        return int(next(c.expected for c in preflight.checks() if c.url == url))


def run(fetch: FakeFetch, token: str | None = TOKEN, attempts: int = 3) -> tuple[int, list[str]]:
    lines: list[str] = []
    code = preflight.preflight(
        out=lines.append,
        fetch=fetch,
        token_source=lambda: token,
        attempts=attempts,
        wait_seconds=0,
        sleep=lambda _: None,
    )
    return code, lines


def line_for(lines: list[str], name_part: str) -> str:
    return next(line for line in lines if name_part in line)


class ChecksTest(unittest.TestCase):
    def test_every_required_check_is_present_in_dependency_order(self) -> None:
        names = [c.name for c in preflight.checks()]
        self.assertEqual(len(names), 5)
        self.assertIn("web app", names[0])
        self.assertIn("accounts", names[1])
        self.assertIn("session", names[2])
        self.assertIn("library", names[3])
        self.assertIn("Gemini", names[4])

    def test_only_the_gemini_lookup_is_authenticated(self) -> None:
        authenticated = [c for c in preflight.checks() if c.authenticated]
        self.assertEqual([c.url for c in authenticated], [GEMINI])

    def test_every_url_is_a_fixed_health_or_catalogue_endpoint(self) -> None:
        allowed = {
            preflight.WEB_APP_URL,
            f"{preflight.GATEWAY_URL}/health",
            SESSION,
            LIBRARY,
            GEMINI,
        }
        self.assertEqual({c.url for c in preflight.checks()}, allowed)
        for check in preflight.checks():
            self.assertTrue(check.url.startswith("https://"), check.url)
            self.assertNotIn("generateContent", check.url)

    def test_gemini_lookup_uses_the_us_host_never_global(self) -> None:
        self.assertTrue(GEMINI.startswith("https://aiplatform.us.rep.googleapis.com/"))

    def test_persona_model_matches_terraform(self) -> None:
        main_tf = (_ROOT / "infra" / "session-grading" / "main.tf").read_text(encoding="utf-8")
        match = re.search(r'persona_model\s*=\s*"([^"]+)"', main_tf)
        assert match is not None
        self.assertEqual(preflight.PERSONA_MODEL, match.group(1))

    def test_library_route_must_refuse_anonymous_callers(self) -> None:
        library = next(c for c in preflight.checks() if c.url == LIBRARY)
        self.assertEqual(library.expected, 401)
        self.assertIn("STOP", library.hint_for(200))


class HeadersTest(unittest.TestCase):
    def test_unauthenticated_checks_carry_no_credentials(self) -> None:
        for check in preflight.checks():
            if not check.authenticated:
                self.assertEqual(preflight.headers_for(check, TOKEN), {})

    def test_gemini_check_carries_the_token_and_the_quota_project(self) -> None:
        gemini = next(c for c in preflight.checks() if c.authenticated)
        self.assertEqual(
            preflight.headers_for(gemini, TOKEN),
            {"Authorization": f"Bearer {TOKEN}", "x-goog-user-project": preflight.DEV_PROJECT},
        )

    def test_credentials_are_refused_for_any_other_host(self) -> None:
        for url in ("https://evil.example/v1", "https://aiplatform.us.rep.googleapis.com.evil.example/x",
                    preflight.GATEWAY_URL + "/health"):
            check = preflight.Check("x", url, 200, authenticated=True)
            with self.assertRaises(ValueError):
                preflight.headers_for(check, TOKEN)

    def test_missing_token_is_refused(self) -> None:
        gemini = next(c for c in preflight.checks() if c.authenticated)
        with self.assertRaises(ValueError):
            preflight.headers_for(gemini, None)


class RunCheckTest(unittest.TestCase):
    def setUp(self) -> None:
        self.session = next(c for c in preflight.checks() if c.url == SESSION)
        self.sleeps: list[float] = []

    def run_session(self, codes: list[int], attempts: int = 4) -> Any:
        return preflight.run_check(
            self.session, None, FakeFetch({SESSION: codes}), attempts, 7.0, self.sleeps.append
        )

    def test_passes_first_time_without_waiting(self) -> None:
        result = self.run_session([200])
        self.assertTrue(result.passed)
        self.assertEqual((result.attempts, self.sleeps), (1, []))

    def test_cold_start_503_is_retried_until_healthy(self) -> None:
        result = self.run_session([503, 503, 200])
        self.assertTrue(result.passed)
        self.assertEqual((result.attempts, self.sleeps), (3, [7.0, 7.0]))

    def test_no_answer_is_retried(self) -> None:
        result = self.run_session([0, 200])
        self.assertTrue(result.passed)
        self.assertEqual(result.attempts, 2)

    def test_a_4xx_is_final_and_not_retried(self) -> None:
        result = self.run_session([404, 200])
        self.assertFalse(result.passed)
        self.assertEqual((result.status, result.attempts, self.sleeps), (404, 1, []))

    def test_gives_up_after_the_last_attempt_without_a_trailing_wait(self) -> None:
        result = self.run_session([503], attempts=3)
        self.assertFalse(result.passed)
        self.assertEqual((result.status, result.attempts, len(self.sleeps)), (503, 3, 2))


class PreflightTest(unittest.TestCase):
    def test_all_healthy_exits_zero_and_points_to_the_next_step(self) -> None:
        code, lines = run(FakeFetch())
        self.assertEqual(code, 0)
        self.assertEqual(sum(line.startswith("PASS") for line in lines), 5)
        self.assertIn("two scenarios", lines[-1])

    def test_session_unreachable_fails_clearly(self) -> None:
        code, lines = run(FakeFetch({SESSION: [0]}))
        self.assertEqual(code, 1)
        line = line_for(lines, "session service")
        self.assertTrue(line.startswith("FAIL"))
        self.assertIn("no answer after 3 tries", line)
        self.assertIn("Nothing answered", line)
        self.assertIn("FAILED (1 of 5", lines[-1])

    def test_session_still_cold_after_every_try_fails_clearly(self) -> None:
        code, lines = run(FakeFetch({SESSION: [503]}))
        self.assertEqual(code, 1)
        line = line_for(lines, "session service")
        self.assertIn("HTTP 503 after 3 tries", line)
        self.assertIn("Cloud Run > session > Logs", line)

    def test_gemini_unreachable_fails_clearly(self) -> None:
        code, lines = run(FakeFetch({GEMINI: [0]}))
        self.assertEqual(code, 1)
        line = line_for(lines, "Gemini")
        self.assertTrue(line.startswith("FAIL"))
        self.assertIn("Agent Platform didn't answer", line)

    def test_gemini_refusals_say_what_to_do(self) -> None:
        for status, advice in ((401, "gcloud auth login"), (403, preflight.DEV_PROJECT),
                               (404, "persona_model"), (500, "status.cloud.google.com")):
            with self.subTest(status=status):
                code, lines = run(FakeFetch({GEMINI: [status]}))
                self.assertEqual(code, 1)
                self.assertIn(advice, line_for(lines, "Gemini"))

    def test_no_token_fails_gemini_and_still_runs_the_other_checks(self) -> None:
        fetch = FakeFetch()
        code, lines = run(fetch, token=None)
        self.assertEqual(code, 1)
        self.assertIn("no gcloud access token", line_for(lines, "Gemini"))
        self.assertEqual(len(fetch.calls), 4)
        self.assertNotIn(GEMINI, [url for url, _ in fetch.calls])

    def test_every_check_runs_even_after_a_failure(self) -> None:
        fetch = FakeFetch({preflight.WEB_APP_URL: [0], SESSION: [404]})
        code, lines = run(fetch, attempts=1)
        self.assertEqual(code, 1)
        self.assertEqual(len([line for line in lines if line[:4] in ("PASS", "FAIL")]), 5)
        self.assertIn("FAILED (2 of 5", lines[-1])

    def test_an_open_library_route_is_a_stop_the_line_failure(self) -> None:
        code, lines = run(FakeFetch({LIBRARY: [200]}))
        self.assertEqual(code, 1)
        self.assertIn("STOP", line_for(lines, "library"))

    def test_the_token_is_sent_only_to_agent_platform(self) -> None:
        fetch = FakeFetch()
        run(fetch)
        for url, headers in fetch.calls:
            if url == GEMINI:
                self.assertEqual(headers["Authorization"], f"Bearer {TOKEN}")
            else:
                self.assertEqual(headers, {}, url)

    def test_the_token_never_appears_in_the_output(self) -> None:
        for answers in ({}, {GEMINI: [0]}, {GEMINI: [401]}, {GEMINI: [403]}, {SESSION: [503]}):
            with self.subTest(answers=answers):
                _, lines = run(FakeFetch(answers))
                self.assertNotIn(TOKEN, "\n".join(lines))
                self.assertNotIn("Bearer", "\n".join(lines))


class GcloudTokenTest(unittest.TestCase):
    @staticmethod
    def runner(stdout: str = "", returncode: int = 0, error: BaseException | None = None) -> Any:
        def run(args: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
            if error is not None:
                raise error
            return subprocess.CompletedProcess(args, returncode, stdout, "stderr " + TOKEN)
        return run

    def token(self, **kwargs: Any) -> str | None:
        result: str | None = preflight.gcloud_access_token(
            run=self.runner(**kwargs), which=lambda _: sys.executable
        )
        return result

    def test_gcloud_in_the_current_folder_is_never_run(self) -> None:
        ran: list[list[str]] = []

        def spy(args: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
            ran.append(args)
            return subprocess.CompletedProcess(args, 0, TOKEN, "")

        for found in (".\\gcloud.CMD", "gcloud", str(Path.cwd() / "gcloud.cmd")):
            with self.subTest(found=found):
                self.assertIsNone(preflight.gcloud_access_token(run=spy, which=lambda _, f=found: f))
        self.assertEqual(ran, [])

    def test_trusted_executable(self) -> None:
        elsewhere = Path(sys.executable).resolve()
        folder = elsewhere.parent.parent
        self.assertEqual(preflight.trusted_executable(str(elsewhere), cwd=folder), str(elsewhere))
        self.assertIsNone(preflight.trusted_executable(str(elsewhere), cwd=elsewhere.parent))
        self.assertIsNone(preflight.trusted_executable("gcloud.cmd", cwd=folder))
        self.assertIsNone(preflight.trusted_executable(None, cwd=folder))

    def test_returns_the_trimmed_token(self) -> None:
        self.assertEqual(self.token(stdout=TOKEN + "\r\n"), TOKEN)

    def test_no_gcloud_on_path(self) -> None:
        self.assertIsNone(preflight.gcloud_access_token(run=self.runner(stdout=TOKEN),
                                                        which=lambda _: None))

    def test_failures_return_none(self) -> None:
        cases: dict[str, dict[str, Any]] = {
            "non-zero exit": {"stdout": TOKEN, "returncode": 1},
            "empty output": {"stdout": "  \n"},
            "unexpected multi-line output": {"stdout": "Updates are available\n" + TOKEN},
            "cannot start": {"error": OSError("no such file")},
            "timeout": {"error": subprocess.TimeoutExpired("gcloud", 60)},
        }
        for name, kwargs in cases.items():
            with self.subTest(name):
                self.assertIsNone(self.token(**kwargs))


class _Handler(BaseHTTPRequestHandler):
    seen: list[tuple[str, str | None]] = []

    def do_GET(self) -> None:  # noqa: N802 (http.server's naming)
        type(self).seen.append((self.path, self.headers.get("Authorization")))
        if self.path == "/garbage":
            self.wfile.write(b"NOT-HTTP garbage\r\n\r\n")
            return
        if self.path == "/ok":
            self.send_response(200)
        elif self.path == "/cold":
            self.send_response(503)
        elif self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/elsewhere")
        else:
            self.send_response(404)
        self.send_header("Content-Length", "4")
        self.end_headers()
        self.wfile.write(b"body")

    def log_message(self, format: str, *args: Any) -> None:
        return


class FetchStatusTest(unittest.TestCase):
    server: HTTPServer
    base: str
    thread: threading.Thread

    @classmethod
    def setUpClass(cls) -> None:
        cls.server = HTTPServer(("127.0.0.1", 0), _Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self) -> None:
        _Handler.seen = []

    def test_returns_the_status_code(self) -> None:
        self.assertEqual(preflight.fetch_status(f"{self.base}/ok", {}), 200)
        self.assertEqual(preflight.fetch_status(f"{self.base}/cold", {}), 503)
        self.assertEqual(preflight.fetch_status(f"{self.base}/missing", {}), 404)

    def test_a_redirect_is_reported_and_never_followed(self) -> None:
        status = preflight.fetch_status(f"{self.base}/redirect", {"Authorization": "Bearer t"})
        self.assertEqual(status, 302)
        self.assertEqual([path for path, _ in _Handler.seen], ["/redirect"])

    def test_headers_reach_the_named_url(self) -> None:
        preflight.fetch_status(f"{self.base}/ok", {"Authorization": "Bearer t"})
        self.assertEqual(_Handler.seen, [("/ok", "Bearer t")])

    def test_a_malformed_reply_is_no_answer_not_a_crash(self) -> None:
        self.assertEqual(preflight.fetch_status(f"{self.base}/garbage", {}), preflight.UNREACHABLE)

    def test_nothing_listening_is_no_answer(self) -> None:
        probe = HTTPServer(("127.0.0.1", 0), _Handler)
        port = probe.server_address[1]
        probe.server_close()
        self.assertEqual(preflight.fetch_status(f"http://127.0.0.1:{port}/ok", {}),
                         preflight.UNREACHABLE)


class MainTest(unittest.TestCase):
    def test_attempts_out_of_range_is_rejected(self) -> None:
        with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
            preflight.main(["demo_preflight.py", "--attempts", "0"])


if __name__ == "__main__":
    unittest.main()
