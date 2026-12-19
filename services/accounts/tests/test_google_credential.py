"""The nonce check before the Google exchange (#104). Every credential is synthetic and unsigned."""

import base64
import hashlib
import json

import pytest

from cst_accounts.domain import Rejected
from cst_accounts.google_credential import check_nonce

NONCE = "n" * 43
DIGEST = hashlib.sha256(NONCE.encode()).hexdigest()
WEB = {"aud": "web.example.test", "azp": "web.example.test"}
NATIVE = {"aud": "web.example.test", "azp": "ios.example.test"}


def segment(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def credential(claims: object) -> str:
    return raw_credential(json.dumps(claims).encode())


def raw_credential(payload: bytes) -> str:
    return ".".join((segment(b'{"alg":"none"}'), segment(payload), segment(b"unsigned")))


def test_the_matching_nonce_is_accepted():
    check_nonce(credential({**WEB, "nonce": DIGEST}), NONCE)


@pytest.mark.parametrize(
    "claim",
    [None, "", NONCE, DIGEST.upper(), DIGEST[:-1], "é" * 64, "\ud800", 7, [DIGEST], {"x": DIGEST}],
)
def test_any_other_nonce_claim_is_refused(claim):
    with pytest.raises(Rejected):
        check_nonce(credential({**WEB, "nonce": claim}), NONCE)


def test_a_sent_nonce_needs_a_claim_even_on_a_native_credential():
    for claims in (WEB, NATIVE):
        with pytest.raises(Rejected):
            check_nonce(credential(claims), NONCE)


def test_a_web_credential_without_its_nonce_is_refused():
    for claims in (WEB, {**WEB, "nonce": DIGEST}):
        with pytest.raises(Rejected):
            check_nonce(credential(claims), None)


def test_a_native_credential_works_without_a_nonce_until_248():
    # Google's iOS library may add a nonce of its own, which the app never sees.
    check_nonce(credential(NATIVE), None)
    check_nonce(credential({**NATIVE, "nonce": "library-made"}), None)


@pytest.mark.parametrize(
    "claims",
    [
        {},
        {"aud": "web.example.test"},
        {"azp": "ios.example.test"},
        {"aud": "", "azp": "ios.example.test"},
        {"aud": "web.example.test", "azp": ""},
        {"aud": ["web.example.test"], "azp": "web.example.test"},
        {"aud": "web.example.test", "azp": None},
        {"aud": "web.example.test", "azp": 7},
    ],
)
def test_odd_or_missing_clients_never_count_as_native(claims):
    with pytest.raises(Rejected):
        check_nonce(credential(claims), None)


GOOD = json.dumps({**NATIVE, "nonce": DIGEST}).encode()


BROKEN = {
    "empty": "",
    "one part": "not-a-credential",
    "two parts": "a.b",
    "four parts": "a.b.c.d",
    "trailing newline": raw_credential(GOOD) + "\n",
    "leading space": " " + raw_credential(GOOD),
    "stray padding": raw_credential(GOOD).replace(".", ".=", 1),
    "impossible base64 length": "a.abcde.c",
    "not JSON": raw_credential(b"not json"),
    "not UTF-8": raw_credential(b"\xff\xfe"),
    "a list": raw_credential(b"[]"),
    "null": raw_credential(b"null"),
    # As deep as the route's 8192-character limit allows.
    "deep nesting": raw_credential(b"[" * 6000),
    "two azp": raw_credential(GOOD[:-1] + b',"azp":"other.example.test"}'),
    "two nonces": raw_credential(GOOD[:-1] + b',"nonce":"' + DIGEST.encode() + b'"}'),
    "nested duplicate": raw_credential(GOOD[:-1] + b',"x":{"y":1,"y":2}}'),
}


@pytest.mark.parametrize("broken", BROKEN.values(), ids=BROKEN.keys())
@pytest.mark.parametrize("nonce", [None, NONCE], ids=["no nonce", "nonce"])
def test_a_malformed_credential_is_refused_without_its_text(broken, nonce):
    with pytest.raises(Rejected) as error:
        check_nonce(broken, nonce)
    assert str(error.value) == ""
    assert error.value.__cause__ is None
    assert error.value.__suppress_context__ or error.value.__context__ is None
