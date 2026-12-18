import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { Button } from '../components/Button';
import { moveFocus, styles as pageStyles, type FocusTarget } from '../components/Page';
import { useDocumentTitle } from '../components/useDocumentTitle';
import type { ScenarioId } from '../library/scenarios';
import type { VoicePort } from '../voice/port';
import { sessionCopy as copy } from './copy';
import { PracticeSession, preparationFor } from './PracticeSession';
import { SessionCard } from './SessionCard';
import type { StartRequest } from './startRequest';

type SessionScreenProps = {
  // What the preparation screen handed over, read once when the route opened. Undefined after a
  // reload or a deep link, which can't pick a conversation up again (R5, R7).
  request: StartRequest | undefined;
  // The build's voice adapter (#43). None until a live adapter exists, except in a demo build.
  voice?: VoicePort | null;
};

// The practice session (#32, #43, Fig. 5, ui.md). The conversation and its signed state live only
// in this screen's memory: nothing said here reaches storage, the URL, logs or analytics (R5, DAT-1).
// Voice reaches speech only through the voice adapter; text never touches it.
export function SessionScreen({ request, voice = null }: SessionScreenProps) {
  // The student chose voice in a build without it, then chose text instead: the same start request.
  const [textInstead, setTextInstead] = useState(false);
  if (!request) return <NoSession />;
  if (request.format === 'voice' && !voice && !textInstead)
    return <VoiceNotYet scenarioId={request.scenarioId} onContinueInText={() => setTextInstead(true)} />;
  return <PracticeSession request={request} voice={textInstead ? null : voice} />;
}

type Action = { label: string; onPress(): void };

// A whole-screen message: no start was handed over, or voice isn't available in this build.
function Message({ title, body, action, other }: { title: string; body: string; action: Action; other?: Action }) {
  const heading = useRef<FocusTarget>(null);
  useDocumentTitle(documentTitle(title));
  useEffect(() => moveFocus(heading.current), []);
  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <SessionCard title={title} level={1} body={[body]} headingRef={heading}>
          <Button label={action.label} onPress={action.onPress} />
          {other ? <Button tone="quiet" label={other.label} onPress={other.onPress} /> : null}
        </SessionCard>
      </ScrollView>
    </SafeAreaView>
  );
}

function NoSession() {
  const router = useRouter();
  return (
    <Message
      title={copy.noSession.title}
      body={copy.noSession.body}
      action={{ label: copy.backToLibrary, onPress: () => router.dismissTo('/library') }}
    />
  );
}

// No voice adapter in this build (R8, S7): said plainly before any permission prompt, with text as
// the way on.
function VoiceNotYet({ scenarioId, onContinueInText }: { scenarioId: ScenarioId; onContinueInText(): void }) {
  const router = useRouter();
  return (
    <Message
      title={copy.voice.title}
      body={copy.voice.body}
      action={{ label: copy.voice.continueInText, onPress: onContinueInText }}
      other={{ label: copy.backToPreparation, onPress: () => router.dismissTo(preparationFor(scenarioId)) }}
    />
  );
}
