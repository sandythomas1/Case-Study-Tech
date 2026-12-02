"""Speech provider selection from the environment (#20, AC5, T7).

``SpeechSettings`` reads the variables Terraform sets on the session service,
and ``build_speech_providers`` turns them into ready providers. ``main.py``
calls it once at startup. Choosing another provider is an env change, and a
new vendor touches only this package. Each adapter module is imported only
when its provider is built, so a vendor's client library is never loaded for
nothing.

Nothing here is read from a request. A location or host off the pinned ``us``
endpoints, an unknown provider name or a missing Deepgram key stops startup,
and ``hide_input_in_errors`` keeps every value, the key included, out of the
error.
"""

from collections.abc import Callable, Mapping
from typing import Annotated, Final, Literal, Self

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from cst_session.speech.interface import SpeechProvider

ProviderName = Literal["google", "deepgram"]
PROVIDER_NAMES: Final[tuple[ProviderName, ...]] = ("google", "deepgram")
_DEEPGRAM_KEY_ENV: Final = "CST_DEEPGRAM_API_KEY"


class SpeechSettings(BaseSettings):
    # No .env file: the Deepgram key comes only from the runtime environment,
    # which Cloud Run fills from Secret Manager.
    model_config = SettingsConfigDict(
        env_prefix="CST_SPEECH_", extra="ignore", hide_input_in_errors=True
    )

    project_id: str = Field(validation_alias="CST_PROJECT_ID")
    provider: ProviderName | None = None
    bench: Literal["enabled", "disabled", ""] = "disabled"
    bench_providers: tuple[ProviderName, ...] = ()
    location: str = "us"
    stt_host: str | None = None
    tts_host: str | None = None
    google_voice: str | None = None
    deepgram_voice: str | None = None
    deepgram_api_key: Annotated[
        SecretStr | None, Field(validation_alias=_DEEPGRAM_KEY_ENV)
    ] = None

    @property
    def bench_enabled(self) -> bool:
        return self.bench == "enabled"

    @property
    def enabled_providers(self) -> tuple[ProviderName, ...]:
        """The selected provider, then the bench's, each once."""
        names = [self.provider] if self.provider else []
        if self.bench_enabled:
            names += self.bench_providers
        return tuple(dict.fromkeys(names))

    @field_validator("location")
    @classmethod
    def _pinned_location(cls, location: str) -> str:
        from cst_session.speech.adapters.google import STT_HOSTS

        if location not in STT_HOSTS:
            raise ValueError("CST_SPEECH_LOCATION must be us")
        return location

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        from cst_session.speech.adapters.google import STT_HOSTS, TTS_HOSTS

        for given, pinned in (
            (self.stt_host, STT_HOSTS[self.location]),
            (self.tts_host, TTS_HOSTS[self.location]),
        ):
            if given is not None and f"https://{given}" != pinned:
                raise ValueError("the speech hosts must be the pinned us endpoints")
        if self.bench_enabled and not self.bench_providers:
            raise ValueError("CST_SPEECH_BENCH_PROVIDERS must name a provider")
        if len(set(self.bench_providers)) != len(self.bench_providers):
            raise ValueError("CST_SPEECH_BENCH_PROVIDERS must not repeat a provider")
        if "deepgram" in self.enabled_providers and not _has_key(self.deepgram_api_key):
            raise ValueError(
                f"{_DEEPGRAM_KEY_ENV} is required when Deepgram is enabled"
            )
        return self


def build_speech_providers(settings: SpeechSettings) -> Mapping[str, SpeechProvider]:
    """One provider per enabled name. Opens no connection.

    Raises ``ValueError`` for a voice or project the adapter refuses.
    """
    return {name: _BUILDERS[name](settings) for name in settings.enabled_providers}


def _has_key(key: SecretStr | None) -> bool:
    return key is not None and bool(key.get_secret_value().strip())


def _google(settings: SpeechSettings) -> SpeechProvider:
    from cst_session.gcp_auth import AdcTokenSource
    from cst_session.speech.adapters.google import (
        DEFAULT_VOICE,
        GoogleSpeechProvider,
        GoogleSpeechSettings,
    )
    from cst_session.speech.adapters.google_transport import HttpxGoogleTransport

    google_settings = GoogleSpeechSettings(
        project=settings.project_id,
        location=settings.location,
        voice=settings.google_voice or DEFAULT_VOICE,
    )
    return GoogleSpeechProvider(google_settings, HttpxGoogleTransport(AdcTokenSource()))


def _deepgram(settings: SpeechSettings) -> SpeechProvider:
    from cst_session.speech.adapters.deepgram import (
        DEFAULT_VOICE,
        DeepgramSettings,
        DeepgramSpeechProvider,
    )
    from cst_session.speech.adapters.deepgram_transport import HttpxWebsocketsTransport

    key = settings.deepgram_api_key
    if key is None:
        raise ValueError(f"{_DEEPGRAM_KEY_ENV} is required when Deepgram is enabled")
    try:
        deepgram_settings = DeepgramSettings(
            api_key=key.get_secret_value(),
            voice=settings.deepgram_voice or DEFAULT_VOICE,
        )
    except ValueError as error:
        raise ValueError(str(error)) from None
    return DeepgramSpeechProvider(deepgram_settings, HttpxWebsocketsTransport())


_BUILDERS: Final[Mapping[ProviderName, Callable[[SpeechSettings], SpeechProvider]]] = {
    "google": _google,
    "deepgram": _deepgram,
}
