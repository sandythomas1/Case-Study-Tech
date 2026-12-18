"""Tests for the operator scripts in infra/accounts (#23; stdlib unittest only, no network)."""

from __future__ import annotations

import argparse
import importlib.util
import sys
import unittest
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
        for status, location in ((403, None), (426, None), (301, f"https://{HOST}/health"),
                                 (302, f"https://{HOST}/health"), (308, f"https://{HOST}/")):
            with self.subTest(status=status):
                self.assertTrue(gateway.plaintext_refused(status, location, HOST))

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


class KeyIdTest(unittest.TestCase):
    def test_the_server_key_and_its_replacements_are_accepted(self) -> None:
        for key_id in ("accounts-identity", "accounts-identity-2", "accounts-identity-10"):
            self.assertEqual(bootstrap.checked_key_id(key_id), key_id)

    def test_any_other_key_or_a_path_is_refused(self) -> None:
        for key_id in ("", "browser-key", "accounts-identity-", "accounts-identity-x",
                       "accounts-identity/../other", "accounts-identity-2\n"):
            with self.subTest(key_id), self.assertRaises(argparse.ArgumentTypeError):
                bootstrap.checked_key_id(key_id)


if __name__ == "__main__":
    unittest.main()
