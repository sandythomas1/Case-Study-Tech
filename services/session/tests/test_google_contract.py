from cst_session.speech import ProviderTimeoutError, SpeechProvider
from cst_session.speech.adapters.google import (
    GoogleSpeechProvider,
    GoogleSpeechSettings,
)
from tests.google_fakes import PROJECT, FakeGoogleTransport, Reply
from tests.speech_contract import ProviderCondition, SpeechProviderContract


def make_google(condition: ProviderCondition) -> GoogleSpeechProvider:
    """The adapter on a fake network that behaves the way ``condition`` says.

    Unavailable is a 503 from both APIs. A timeout is the adapter's own
    deadline expiring on a server that never answers.
    """
    settings = GoogleSpeechSettings(
        project=PROJECT, stt_deadline_s=0.05, tts_deadline_s=0.05
    )
    if condition is ProviderCondition.UNAVAILABLE:
        transport = FakeGoogleTransport(
            recognize=Reply(status=503), synthesize=Reply(status=503)
        )
    elif condition is ProviderCondition.TIMEOUT:
        transport = FakeGoogleTransport(
            recognize=Reply(hang=True),
            synthesize=Reply(error=ProviderTimeoutError("speech provider timed out")),
        )
    else:
        transport = FakeGoogleTransport()
    return GoogleSpeechProvider(settings, transport)


class TestGoogleSpeechProviderContract(SpeechProviderContract):
    def make_provider(self, condition: ProviderCondition) -> SpeechProvider:
        return make_google(condition)
