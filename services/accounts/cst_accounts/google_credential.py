"""Replay protection for a Google credential, before it is exchanged (#104).

The claims read here are NOT verified. That is sound only because the exact same string then
goes to Identity Platform, which verifies Google's signature over these bytes. So a stolen
credential can't be edited to pass, and nothing here may be used as an identity.
"""

import base64
import hashlib
import hmac
import json
import re
from typing import Any, Final

from .domain import Rejected

# 32 random bytes in base64url without padding.
NONCE_PATTERN: Final = r"^[A-Za-z0-9_-]{43}$"
_SEGMENTS: Final = re.compile(r"[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+", re.ASCII)


def _unique(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    claims = dict(pairs)
    if len(claims) != len(pairs):
        raise ValueError
    return claims


def _unverified_claims(credential: str) -> dict[str, Any]:
    match = _SEGMENTS.fullmatch(credential)
    if match is None:
        raise Rejected()
    payload = match[1]
    try:
        raw = base64.b64decode(payload + "=" * (-len(payload) % 4), b"-_", validate=True)
        claims = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
    except (ValueError, RecursionError):
        # The error text can hold the credential, so it is dropped.
        raise Rejected() from None
    if not isinstance(claims, dict):
        raise Rejected()
    return claims


def check_nonce(credential: str, nonce: str | None) -> None:
    """Refuse a credential that wasn't issued for this sign-in attempt.

    The web app gives Google the SHA-256 of a one-time value and sends the value itself here, so
    a stolen credential is not enough. iOS and Android can't do that yet (#248). Their credential
    names the app as ``azp`` and the web client as ``aud``; a web credential names one client twice.
    """
    claims = _unverified_claims(credential)
    if nonce is None:
        audience, party = claims.get("aud"), claims.get("azp")
        native = (
            isinstance(audience, str)
            and isinstance(party, str)
            and bool(audience)
            and bool(party)
            and audience != party
        )
        if not native:
            raise Rejected()
        return
    claim = claims.get("nonce")
    expected = hashlib.sha256(nonce.encode()).hexdigest()
    # Compared as bytes: compare_digest refuses text that isn't ASCII.
    if not isinstance(claim, str) or not hmac.compare_digest(
        claim.encode("utf-8", "surrogatepass"), expected.encode()
    ):
        raise Rejected()
