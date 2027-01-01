"""Tests for the operator scripts in infra/accounts (#23; stdlib unittest only, no network)."""

from __future__ import annotations

import argparse
import base64
import importlib.util
import io
import json
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import ModuleType
from unittest import mock

_INFRA = Path(__file__).resolve().parents[3] / "infra" / "accounts"


def load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, _INFRA / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


gateway = load("check_gateway")
bootstrap = load("bootstrap_identity_secret")
HOST = "api.example.test"


class PlaintextTest(unittest.TestCase):
    def test_a_refusal_or_an_https_redirect_to_the_same_host_passes(self) -> None:
        for status, location in ((426, None), (301, f"https://{HOST}/health"),
                                 (302, f"https://{HOST}/health"), (308, f"https://{HOST}/")):
            with self.subTest(status=status):
                self.assertTrue(gateway.plaintext_refused(status, location, HOST))

    def test_a_403_counts_only_for_a_private_service(self) -> None:
        self.assertTrue(gateway.plaintext_refused(403, None, HOST, private=True))
        self.assertFalse(gateway.plaintext_refused(403, None, HOST))
        self.assertFalse(gateway.plaintext_refused(200, None, HOST, private=True))

    def test_a_served_response_or_an_unsafe_redirect_fails(self) -> None:
        for status, location in ((200, None), (401, None), (404, None), (500, None), (302, None),
                                 (302, "/health"), (302, f"http://{HOST}/health"),
                                 (302, "https://elsewhere.example/health")):
            with self.subTest(status=status, location=location):
                self.assertFalse(gateway.plaintext_refused(status, location, HOST))

    def test_a_plaintext_answer_stops_the_check(self) -> None:
        with mock.patch.object(gateway.http.client, "HTTPConnection") as connection:
            connection.return_value.getresponse.return_value.status = 200
            with self.assertRaisesRegex(SystemExit, "served over plain HTTP"):
                gateway.check_plaintext(f"https://{HOST}")
            connection.assert_called_once_with(HOST, timeout=30)
            connection.return_value.request.assert_called_once_with("GET", "/health")
            connection.return_value.close.assert_called_once()

    def test_a_403_stops_the_check_unless_the_service_is_private(self) -> None:
        with (
            mock.patch.object(gateway.http.client, "HTTPConnection") as connection,
            redirect_stdout(io.StringIO()) as output,
        ):
            connection.return_value.getresponse.return_value.status = 403
            with self.assertRaisesRegex(SystemExit, "HTTP 403"):
                gateway.check_plaintext(f"https://{HOST}")
            gateway.check_plaintext(f"https://{HOST}", private=True)
        self.assertEqual(output.getvalue(), f"PASS http://{HOST}: plain HTTP refused (HTTP 403)\n")


class KeyIdTest(unittest.TestCase):
    def test_the_server_key_and_its_replacements_are_accepted(self) -> None:
        for key_id in ("accounts-identity", "accounts-identity-2", "accounts-identity-10"):
            self.assertEqual(bootstrap.checked_key_id(key_id), key_id)

    def test_any_other_key_or_a_path_is_refused(self) -> None:
        for key_id in ("", "browser-key", "accounts-identity-", "accounts-identity-x",
                       "accounts-identity/../other", "accounts-identity-2\n"):
            with self.subTest(key_id), self.assertRaises(argparse.ArgumentTypeError):
                bootstrap.checked_key_id(key_id)


class RotationTest(unittest.TestCase):
    """The whole script with gcloud and the network replaced (R4)."""

    def rotate(self, *argv: str) -> tuple[list, str]:
        sent = []

        def urlopen(request, timeout):
            sent.append(request)
            return io.BytesIO(json.dumps({"keyString": "replacement-value"}).encode())

        output = io.StringIO()
        with (
            mock.patch.object(bootstrap.subprocess, "check_output", return_value="owner-token\n"),
            mock.patch.object(bootstrap.urllib.request, "urlopen", urlopen),
            redirect_stdout(output),
            redirect_stderr(output),
        ):
            bootstrap.main(list(argv))
        return sent, output.getvalue()

    def test_the_requested_key_becomes_a_new_version_of_the_same_secret(self) -> None:
        for key_id in ("accounts-identity", "accounts-identity-2"):
            with self.subTest(key_id):
                (read, write), output = self.rotate(f"--key-id={key_id}")
                self.assertTrue(read.full_url.endswith(f"/keys/{key_id}/keyString"), read.full_url)
                self.assertTrue(
                    write.full_url.endswith("/secrets/accounts-identity-api-key:addVersion"),
                    write.full_url,
                )
                stored = base64.b64decode(json.loads(write.data)["payload"]["data"])
                self.assertEqual(stored, b"replacement-value")
                for secret in ("replacement-value", "owner-token"):
                    self.assertNotIn(secret, read.full_url + write.full_url + output)

    def test_a_refused_or_missing_key_id_contacts_nothing(self) -> None:
        # No default: after a rotation it would copy the retired key.
        for argv in (["--key-id=browser-key"], []):
            with (
                self.subTest(argv),
                mock.patch.object(bootstrap.subprocess, "check_output") as gcloud,
                mock.patch.object(bootstrap.urllib.request, "urlopen") as urlopen,
                redirect_stderr(io.StringIO()),
            ):
                with self.assertRaises(SystemExit):
                    bootstrap.main(argv)
                gcloud.assert_not_called()
                urlopen.assert_not_called()


if __name__ == "__main__":
    unittest.main()
