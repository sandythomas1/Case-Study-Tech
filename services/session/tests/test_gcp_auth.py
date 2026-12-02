"""The ADC token seam is shared by the persona and Google speech adapters (#20 A1).

The persona adapter's own token tests stay in ``test_agent_platform.py`` and
pass unchanged, so this file only pins where the seam lives.
"""

from cst_session import gcp_auth
from cst_session.persona import agent_platform


def test_the_persona_adapter_uses_the_shared_token_seam() -> None:
    assert agent_platform.AdcTokenSource is gcp_auth.AdcTokenSource
    assert agent_platform.TokenUnavailable is gcp_auth.TokenUnavailable
    assert agent_platform.TokenSource is gcp_auth.TokenSource


def test_the_token_error_message_is_fixed() -> None:
    assert str(gcp_auth.TokenUnavailable()) == "token_unavailable"


def test_the_scope_is_cloud_platform_only() -> None:
    assert gcp_auth.CLOUD_PLATFORM_SCOPE == (
        "https://www.googleapis.com/auth/cloud-platform"
    )
