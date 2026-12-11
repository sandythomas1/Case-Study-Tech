"""Speech provider selection from the environment only (#20 A3, AC5, T7).

``SpeechSettings`` reads the names Terraform sets on the session service. A
swap is an env change, and a new vendor touches only ``speech/adapters/``.
Nothing here reaches a network or reads a real secret.
"""

import ast
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

from cst_session.speech import SpeechProvider
from cst_session.speech.adapters.factory import (
    PROVIDER_NAMES,
    SpeechSettings,
    build_speech_providers,
)

SERVICE_ROOT = Path(__file__).resolve().parents[1]
PACKAGE = SERVICE_ROOT / "cst_session"
ADAPTERS = PACKAGE / "speech" / "adapters"
# Repeated filler, not key-shaped, so the secret scan stays quiet without an ignore entry.
KEY = "x" * 24
VENDOR_NAMES = ("deepgram", "chirp", "texttospeech", "speech.googleapis", "aura-2")
ENV_NAMES = (
    "CST_PROJECT_ID",
    "CST_SPEECH_PROVIDER",
    "CST_SPEECH_BENCH",
    "CST_SPEECH_BENCH_PROVIDERS",
    "CST_SPEECH_LOCATION",
    "CST_SPEECH_STT_HOST",
    "CST_SPEECH_TTS_HOST",
    "CST_SPEECH_GOOGLE_VOICE",
    "CST_SPEECH_DEEPGRAM_VOICE",
    "CST_DEEPGRAM_API_KEY",
)
TERRAFORM = {
    "CST_PROJECT_ID": "cst-synthetic-01",
    "CST_SPEECH_LOCATION": "us",
    "CST_SPEECH_STT_HOST": "us-speech.googleapis.com",
    "CST_SPEECH_TTS_HOST": "us-texttospeech.googleapis.com",
}


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name in ENV_NAMES:
        monkeypatch.delenv(name, raising=False)
    for name, value in TERRAFORM.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


def bench(env: pytest.MonkeyPatch, providers: str) -> None:
    env.setenv("CST_SPEECH_BENCH", "enabled")
    env.setenv("CST_SPEECH_BENCH_PROVIDERS", providers)


def test_terraform_defaults_enable_no_provider_and_no_bench(
    env: pytest.MonkeyPatch,
) -> None:
    settings = SpeechSettings()

    assert settings.provider is None
    assert settings.bench_enabled is False
    assert settings.enabled_providers == ()
    assert build_speech_providers(settings) == {}


def test_the_bench_enables_its_listed_providers(env: pytest.MonkeyPatch) -> None:
    bench(env, '["google", "deepgram"]')
    env.setenv("CST_DEEPGRAM_API_KEY", KEY)

    providers = build_speech_providers(SpeechSettings())

    assert list(providers) == ["google", "deepgram"]
    assert all(isinstance(p, SpeechProvider) for p in providers.values())
    assert type(providers["google"]).__name__ == "GoogleSpeechProvider"
    assert type(providers["deepgram"]).__name__ == "DeepgramSpeechProvider"


def test_the_selected_provider_is_built_alone(env: pytest.MonkeyPatch) -> None:
    env.setenv("CST_SPEECH_PROVIDER", "google")

    assert list(build_speech_providers(SpeechSettings())) == ["google"]


def test_the_selected_and_bench_providers_are_built_once_each(
    env: pytest.MonkeyPatch,
) -> None:
    env.setenv("CST_SPEECH_PROVIDER", "google")
    bench(env, '["google"]')

    assert list(build_speech_providers(SpeechSettings())) == ["google"]


def test_bench_providers_are_ignored_while_the_bench_is_off(
    env: pytest.MonkeyPatch,
) -> None:
    env.setenv("CST_SPEECH_BENCH_PROVIDERS", '["google", "deepgram"]')

    assert SpeechSettings().enabled_providers == ()


@pytest.mark.parametrize("value", ["disabled", ""])
def test_any_bench_value_but_enabled_is_off(
    env: pytest.MonkeyPatch, value: str
) -> None:
    env.setenv("CST_SPEECH_BENCH", value)
    assert SpeechSettings().bench_enabled is False


@pytest.mark.parametrize("value", ["on", "true", "1", "Enabled", "yes"])
def test_an_unknown_bench_value_is_refused(env: pytest.MonkeyPatch, value: str) -> None:
    env.setenv("CST_SPEECH_BENCH", value)
    with pytest.raises(ValidationError):
        SpeechSettings()


@pytest.mark.parametrize("name", ["openai", "Google", "fake", "google ", "azure"])
def test_an_unknown_provider_name_is_refused(
    env: pytest.MonkeyPatch, name: str
) -> None:
    env.setenv("CST_SPEECH_PROVIDER", name)
    with pytest.raises(ValidationError) as caught:
        SpeechSettings()
    assert "input_value" not in str(caught.value)


@pytest.mark.parametrize(
    "providers", ['["google", "openai"]', '"google"', "google,deepgram", "[]"]
)
def test_unknown_or_malformed_bench_providers_are_refused(
    env: pytest.MonkeyPatch, providers: str
) -> None:
    bench(env, providers)
    with pytest.raises((ValidationError, ValueError)):
        SpeechSettings()


def test_a_duplicate_bench_provider_is_refused(env: pytest.MonkeyPatch) -> None:
    bench(env, '["google", "google"]')
    with pytest.raises(ValidationError):
        SpeechSettings()


def test_the_deepgram_key_is_required_only_when_deepgram_is_enabled(
    env: pytest.MonkeyPatch,
) -> None:
    bench(env, '["google"]')
    assert list(build_speech_providers(SpeechSettings())) == ["google"]

    bench(env, '["google", "deepgram"]')
    with pytest.raises(ValidationError) as caught:
        SpeechSettings()
    assert "CST_DEEPGRAM_API_KEY" in str(caught.value)


def test_a_blank_deepgram_key_is_refused(env: pytest.MonkeyPatch) -> None:
    env.setenv("CST_SPEECH_PROVIDER", "deepgram")
    env.setenv("CST_DEEPGRAM_API_KEY", "   ")
    with pytest.raises(ValidationError):
        SpeechSettings()


def test_the_key_never_shows_in_settings_errors_or_providers(
    env: pytest.MonkeyPatch,
) -> None:
    env.setenv("CST_SPEECH_PROVIDER", "deepgram")
    env.setenv("CST_DEEPGRAM_API_KEY", KEY)
    settings = SpeechSettings()
    providers = build_speech_providers(settings)

    assert KEY not in repr(settings) and KEY not in str(settings)
    assert KEY not in repr(providers)

    env.setenv("CST_SPEECH_DEEPGRAM_VOICE", "Not A Voice")
    with pytest.raises(ValueError) as caught:
        build_speech_providers(SpeechSettings())
    assert KEY not in str(caught.value)
    assert SpeechSettings.model_config.get("hide_input_in_errors") is True
    assert SpeechSettings.model_config.get("env_file") is None


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("CST_SPEECH_LOCATION", "global"),
        ("CST_SPEECH_LOCATION", "us-central1"),
        ("CST_SPEECH_STT_HOST", "speech.googleapis.com"),
        ("CST_SPEECH_STT_HOST", "evil.example.com"),
        ("CST_SPEECH_TTS_HOST", "texttospeech.googleapis.com"),
        ("CST_SPEECH_TTS_HOST", "https://us-texttospeech.googleapis.com"),
    ],
)
def test_a_location_or_host_off_the_pinned_us_endpoints_stops_startup(
    env: pytest.MonkeyPatch, name: str, value: str
) -> None:
    env.setenv(name, value)
    with pytest.raises(ValidationError):
        SpeechSettings()


def test_the_google_voice_is_checked_against_the_allow_list(
    env: pytest.MonkeyPatch,
) -> None:
    env.setenv("CST_SPEECH_PROVIDER", "google")
    env.setenv("CST_SPEECH_GOOGLE_VOICE", "en-US-Neural2-A")
    with pytest.raises(ValueError):
        build_speech_providers(SpeechSettings())


def test_the_names_are_closed() -> None:
    assert PROVIDER_NAMES == ("google", "deepgram")


def test_vendor_modules_are_imported_only_when_built() -> None:
    """Lazy imports: the factory pulls in only the adapters it builds."""
    code = (
        "import sys, os\n"
        "os.environ.update(CST_PROJECT_ID='cst-synthetic-01', CST_SPEECH_PROVIDER='google')\n"
        "from cst_session.speech.adapters import factory\n"
        "loaded = lambda: {m for m in sys.modules if 'adapters.' in m or m == 'websockets'}\n"
        "print(sorted(loaded()))\n"
        "factory.build_speech_providers(factory.SpeechSettings())\n"
        "print(sorted(loaded()))\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=SERVICE_ROOT,
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    before, after = result.stdout.splitlines()
    assert before == "['cst_session.speech.adapters.factory']"
    assert "google" in after and "deepgram" not in after and "websockets" not in after


def _code_strings_outside_adapters() -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for path in PACKAGE.rglob("*.py"):
        if path.is_relative_to(ADAPTERS) or "__pycache__" in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                found.append((str(path.relative_to(SERVICE_ROOT)), node.value))
            elif isinstance(node, ast.Name | ast.alias):
                name = node.id if isinstance(node, ast.Name) else node.name
                found.append((str(path.relative_to(SERVICE_ROOT)), name))
    return found


def test_no_vendor_name_or_module_appears_outside_the_adapters() -> None:
    hits = [
        (path, text)
        for path, text in _code_strings_outside_adapters()
        if any(vendor in text.lower() for vendor in VENDOR_NAMES)
    ]
    assert hits == []


def test_session_code_reaches_vendors_only_through_the_factory() -> None:
    importers = []
    for path in PACKAGE.rglob("*.py"):
        if path.is_relative_to(ADAPTERS) or "__pycache__" in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = node.module or ""
                modules = [f"{base}.{alias.name}" for alias in node.names]
            else:
                continue
            importers += [
                f"{path.name}: {module}"
                for module in modules
                if "adapters" in module
                and not module.endswith("adapters.factory")
                and ".factory." not in module
            ]
    assert importers == []
