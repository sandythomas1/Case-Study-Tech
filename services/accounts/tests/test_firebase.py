"""Test the real provider adapter with SDK/network boundaries replaced."""

import json
import logging
from unittest.mock import Mock, patch
from urllib.parse import parse_qs

import httpx
import pytest
from test_google_credential import DIGEST, NATIVE, NONCE, WEB, credential

from cst_accounts.domain import DeletionPending, ProfileUnusable, Rejected, Unavailable
from cst_accounts.firebase import FirebaseIdentity, FirebaseUsers

# iOS and Android send no nonce until #248.
NATIVE_CREDENTIAL = credential(NATIVE)


@pytest.mark.parametrize(
    "claims",
    [
        {},
        {"uid": "a", "firebase": {"sign_in_provider": "password"}},
        {"uid": "a", "firebase": {"sign_in_provider": "custom"}},
        {"uid": "bad/path", "firebase": {"sign_in_provider": "google.com"}},
    ],
)
def test_other_providers_and_invalid_claims_are_rejected(claims):
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with patch(
        "cst_accounts.firebase.auth.verify_id_token", return_value=claims
    ) as verify:
        with pytest.raises(Rejected):
            provider.verify("signed-token")
        assert verify.call_args.kwargs["check_revoked"] is True


def test_google_verified_subject_is_used():
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with patch(
        "cst_accounts.firebase.auth.verify_id_token",
        return_value={"uid": "a", "firebase": {"sign_in_provider": "google.com"}},
    ):
        assert provider.verify("signed-token").uid == "a"


def test_provider_network_failure_is_unavailable_not_authorized():
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with (
        patch(
            "cst_accounts.firebase.auth.verify_id_token",
            side_effect=ConnectionError("private-marker"),
        ),
        pytest.raises(Unavailable),
    ):
        provider.verify("credential")


def test_exchange_fixes_provider_and_does_not_accept_client_request_uri():
    def handler(request):
        assert request.url.host == "identitytoolkit.googleapis.com"
        assert b"google.com" in request.content
        assert b"https://example.invalid" in request.content
        return httpx.Response(
            200,
            json={"idToken": "signed", "refreshToken": "refresh", "expiresIn": "3600"},
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        assert provider.exchange(NATIVE_CREDENTIAL).expires_in == 3600


def test_a_web_exchange_forwards_the_checked_credential_and_the_raw_nonce():
    bodies = []

    def handler(request):
        bodies.append(parse_qs(json.loads(request.content)["postBody"]))
        return httpx.Response(
            200,
            json={"idToken": "signed", "refreshToken": "refresh", "expiresIn": "3600"},
        )

    web = credential({**WEB, "nonce": DIGEST})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        provider.exchange(web, NONCE)
        provider.exchange(NATIVE_CREDENTIAL)
    assert bodies == [
        {"id_token": [web], "providerId": ["google.com"], "nonce": [NONCE]},
        {"id_token": [NATIVE_CREDENTIAL], "providerId": ["google.com"]},
    ]


@pytest.mark.parametrize(
    ("stolen", "nonce"),
    [
        (credential({**WEB, "nonce": DIGEST}), None),
        (credential({**WEB, "nonce": DIGEST}), "m" * 43),
        (credential(WEB), NONCE),
        ("not-a-credential", NONCE),
        ("not-a-credential", None),
    ],
)
def test_a_credential_without_its_nonce_never_reaches_the_provider(stolen, nonce):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(500)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        with pytest.raises(Rejected):
            provider.exchange(stolen, nonce)
    assert calls == []


def test_only_the_job_adapter_can_disable_or_delete_a_user():
    for name in ("disable", "delete"):
        assert not hasattr(FirebaseIdentity, name)
        assert hasattr(FirebaseUsers, name)


def test_api_key_travels_in_a_header_never_in_the_url():
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.host == "securetoken.googleapis.com":
            return httpx.Response(
                200,
                json={"id_token": "s", "refresh_token": "r", "expires_in": "3600"},
            )
        return httpx.Response(
            200, json={"idToken": "s", "refreshToken": "r", "expiresIn": "3600"}
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        provider.exchange(NATIVE_CREDENTIAL)
        provider.refresh("refresh")
    assert [r.url.host for r in seen] == [
        "identitytoolkit.googleapis.com",
        "securetoken.googleapis.com",
    ]
    for request in seen:
        assert request.headers["x-goog-api-key"] == "test-project-key"
        assert not request.url.query
        assert "test-project-key" not in str(request.url)


def _refused(request):
    return httpx.Response(400, json={"error": {"message": "INVALID"}})


def _unreachable(request):
    raise httpx.ConnectError("no route", request=request)


@pytest.mark.parametrize("handler", [_refused, _unreachable])
def test_the_api_key_and_the_tokens_never_reach_a_log(handler, caplog, capfd):
    secrets = ("test-project-key", NATIVE_CREDENTIAL, "student-refresh-token")
    # Covers the adapter's own logs and errors. The mock transport skips httpcore, whose DEBUG
    # lines would carry headers, so its level is asserted below.
    caplog.set_level(logging.DEBUG)
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), secrets[0], "https://example.invalid", client
        )
        for attempt in (
            lambda: provider.exchange(secrets[1]),
            lambda: provider.refresh(secrets[2]),
        ):
            with pytest.raises((Rejected, Unavailable)) as error:
                attempt()
            assert not any(secret in str(error.value) for secret in secrets)
    for name in ("httpx", "httpcore"):
        assert logging.getLogger(name).getEffectiveLevel() >= logging.WARNING
    out, err = capfd.readouterr()
    logged = out + err + caplog.text
    assert not any(secret in logged for secret in secrets)


def test_rest_errors_do_not_leak_provider_payloads():
    with httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(400, json={"error": {"message": "private-marker"}})
        )
    ) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        with pytest.raises(Rejected) as error:
            provider.refresh("refresh")
        assert "private-marker" not in str(error.value)


@pytest.mark.parametrize("message", ["USER_DISABLED", "USER_DISABLED : private-marker"])
def test_disabled_account_maps_to_pending_deletion_without_provider_details(message):
    def handler(request):
        return httpx.Response(400, json={"error": {"message": message}})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        for attempt in (
            lambda: provider.exchange(NATIVE_CREDENTIAL),
            lambda: provider.refresh("refresh"),
        ):
            with pytest.raises(DeletionPending) as error:
                attempt()
            assert "private-marker" not in str(error.value)
            assert error.value.__cause__ is None


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(400, json={"error": {"message": "TOKEN_EXPIRED"}}),
        httpx.Response(400, json={"error": "USER_DISABLED"}),
        httpx.Response(400, text="USER_DISABLED"),
        httpx.Response(403, json={"error": {"message": ["USER_DISABLED"]}}),
    ],
)
def test_other_provider_rejections_stay_rejected(response):
    with httpx.Client(transport=httpx.MockTransport(lambda r: response)) as client:
        provider = FirebaseIdentity(
            Mock(), "test-project-key", "https://example.invalid", client
        )
        with pytest.raises(Rejected):
            provider.refresh("refresh")


GOOGLE = {"uid": "a", "firebase": {"sign_in_provider": "google.com"}}


def test_profile_takes_name_and_email_from_the_verified_token():
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {
        **GOOGLE,
        "name": "Synthetic Student",
        "email": "synthetic@test.invalid",
        "email_verified": True,
    }
    with patch(
        "cst_accounts.firebase.auth.verify_id_token", return_value=claims
    ) as verify:
        profile = provider.profile("signed-token")
    assert verify.call_args.kwargs["check_revoked"] is True
    assert (profile.uid, profile.display_name, profile.email) == (
        "a",
        "Synthetic Student",
        "synthetic@test.invalid",
    )


def test_profile_without_a_name_stores_an_empty_name():
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {**GOOGLE, "email": "s@test.invalid", "email_verified": True}
    with patch("cst_accounts.firebase.auth.verify_id_token", return_value=claims):
        assert provider.profile("signed-token").display_name == ""


@pytest.mark.parametrize(
    "extra",
    [
        {},
        {"email": "s@test.invalid"},
        {"email": "s@test.invalid", "email_verified": False},
        {"email": "s@test.invalid", "email_verified": "true"},
        {"email": "no-at-sign", "email_verified": True},
        {"email": 7, "email_verified": True},
        {"email": "a" * 320 + "@x", "email_verified": True},
        {"email": "s@test.invalid", "email_verified": True, "name": 5},
        {"email": "s@test.invalid", "email_verified": True, "name": "n" * 257},
        {"email": "s@test.invalid", "email_verified": 1},
        {"email": "s @test.invalid", "email_verified": True},
        {"email": "s@test.invalid\r\nBcc: x@y", "email_verified": True},
    ],
)
def test_profile_rejects_a_missing_unverified_or_malformed_claim(extra):
    # A stable 403, not 401: signing in again would return the same claims.
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with (
        patch(
            "cst_accounts.firebase.auth.verify_id_token",
            return_value={**GOOGLE, **extra},
        ),
        pytest.raises(ProfileUnusable),
    ):
        provider.profile("signed-token")


@pytest.mark.parametrize(
    "claims",
    [
        {"uid": "a", "firebase": {"sign_in_provider": "password"}},
        {"uid": "bad/path", "firebase": {"sign_in_provider": "google.com"}},
    ],
)
def test_profile_applies_the_same_provider_and_uid_checks_as_verify(claims):
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {**claims, "email": "s@test.invalid", "email_verified": True}
    with (
        patch("cst_accounts.firebase.auth.verify_id_token", return_value=claims),
        pytest.raises(Rejected),
    ):
        provider.profile("signed-token")


def test_profile_outage_is_unavailable_and_hides_the_provider_error():
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with (
        patch(
            "cst_accounts.firebase.auth.verify_id_token",
            side_effect=ConnectionError("synthetic@test.invalid"),
        ),
        pytest.raises(Unavailable) as raised,
    ):
        provider.profile("credential")
    assert raised.value.__cause__ is None


@pytest.mark.parametrize(
    ("raw", "stored"),
    [
        ("Ana Lopez", "Ana Lopez"),
        ("Ana\r\nBcc: x@y", "Ana Bcc: x@y"),
        ("Ana\u202eetouq\u202c", "Anaetouq"),
        ("A\u200bna\u2066\u2069\ufeff", "Ana"),
        ("Cafe\u0301", "Caf\u00e9"),
        ("\u0915\u094d\u200d\u0937", "\u0915\u094d\u200d\u0937"),
        ("  Ana   Lopez \t", "Ana Lopez"),
        ("\x00\x1b[31m", "[31m"),
    ],
)
def test_the_display_name_is_normalized_and_stripped_of_invisible_controls(raw, stored):
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {**GOOGLE, "email": "s@test.invalid", "email_verified": True, "name": raw}
    with patch("cst_accounts.firebase.auth.verify_id_token", return_value=claims):
        assert provider.profile("signed-token").display_name == stored
