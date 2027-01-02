import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { focusableFromCode, moveFocus, type FocusTarget } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { StatusText, styles as pageStyles } from '../components/Page';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { useConnectivity } from '../preparation/connectivity';
import { preparationCopy } from '../preparation/copy';
import { palette } from '../theme/palette';
import { useLayoutMode } from '../theme/layout';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typeFor, typography } from '../theme/typography';
import type { VoicePort } from '../voice/port';
import { sessionCopy } from './copy';
import { SessionCard } from './SessionCard';
import { checkRows, voiceCheckState, type ConnectionCheck, type MicrophoneCheck, type VoiceCheckState } from './voiceState';

const copy = sessionCopy.voice;

type VoiceCheckProps = {
  name: string;
  voice: VoicePort;
  // Leaves the check for the voice session; the session starts then, never during the check.
  onBegin(): void;
  // The text session for the same start request.
  onUseText(): void;
  onBackToPreparation(): void;
};

// The voice check (row 08, R1) and the microphone-denied card (row 09, R2, SES-6). It runs on
// arrival: the connection first, and the microphone only once online. It starts no session, records
// nothing, and voice never starts after a denial.
export function VoiceCheck({ name, voice, onBegin, onUseText, onBackToPreparation }: VoiceCheckProps) {
  const { online, recheck } = useConnectivity();
  const [connection, setConnection] = useState<ConnectionCheck>('checking');
  const [microphone, setMicrophone] = useState<MicrophoneCheck>('not-asked');
  const [retries, setRetries] = useState(0);
  const mounted = useRef(true);
  const state = voiceCheckState({ online, connection, microphone, retries });
  const blocked = state === 'denied' || state === 'denied-again' || state === 'unusable';
  const heading = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The connection first, and only while the device is online.
  useEffect(() => {
    if (online !== true || connection !== 'checking') return;
    let current = true;
    void voice.checkConnection().then((answer) => {
      if (current) setConnection(answer);
    });
    return () => {
      current = false;
    };
  }, [online, connection, voice]);

  // Then the microphone: as it stands, and the device's prompt only when it hasn't been asked yet.
  useEffect(() => {
    if (online !== true || connection !== 'ready' || microphone !== 'not-asked') return;
    let current = true;
    void voice.checkMicrophone().then(async (known) => {
      if (!current) return;
      if (known !== 'unknown') return setMicrophone(known);
      setMicrophone('prompting');
      const answer = await voice.requestMicrophone();
      if (mounted.current) setMicrophone(answer);
    });
    return () => {
      current = false;
    };
  }, [online, connection, microphone, voice]);

  async function retryMicrophone() {
    setRetries((count) => count + 1);
    // Offline asks for nothing: the check asks again once the device is back online.
    if (online !== true || connection !== 'ready') return setMicrophone('not-asked');
    setMicrophone('prompting');
    const answer = await voice.requestMicrophone();
    if (mounted.current) setMicrophone(answer);
  }

  useDocumentTitle(documentTitle(blocked ? (state === 'unusable' ? copy.unusable.title : copy.denied.title) : copy.check.title));

  // The heading on arrival and whenever the card changes; after a second denial, focus stays on Retry.
  // Within the check (checking, then ready) focus stays put.
  const card = state === 'denied-again' ? 'again' : blocked ? 'blocked' : 'check';
  useEffect(() => {
    moveFocus(card === 'again' ? retryButton.current : heading.current);
  }, [card]);

  if (blocked) {
    const unusable = state === 'unusable';
    return (
      <Frame>
        <SessionCard
          icon="mic"
          eyebrow={copy.denied.eyebrow}
          title={unusable ? copy.unusable.title : copy.denied.title}
          level={1}
          body={[unusable ? copy.unusable.body : copy.denied.body]}
          tone="amber"
          headingRef={heading}
        >
          {state === 'denied-again' ? (
            <StatusText announcement={again()} style={styles.again}>{again()}</StatusText>
          ) : null}
          <Button label={copy.continueInText} onPress={onUseText} />
          <Button ref={retryButton} tone="secondary" label={copy.denied.retry} onPress={() => void retryMicrophone()} />
        </SessionCard>
      </Frame>
    );
  }

  return (
    <CheckCard
      name={name}
      state={state}
      connection={connection}
      microphone={microphone}
      heading={heading}
      onBegin={onBegin}
      onUseText={onUseText}
      onRetryConnection={state === 'offline' ? recheck : () => setConnection('checking')}
      onBackToPreparation={onBackToPreparation}
    />
  );
}

// The line under a second denial, in the words of the place the student can change it.
const again = () => (Platform.OS === 'web' ? copy.denied.againWeb : copy.denied.againNative);

type CheckCardProps = {
  name: string;
  state: Exclude<VoiceCheckState, 'denied' | 'denied-again' | 'unusable'>;
  connection: ConnectionCheck;
  microphone: MicrophoneCheck;
  heading: Ref<FocusTarget>;
  onBegin(): void;
  onUseText(): void;
  onRetryConnection(): void;
  onBackToPreparation(): void;
};

function CheckCard({ name, state, connection, microphone, heading, onBegin, onUseText, onRetryConnection, onBackToPreparation }: CheckCardProps) {
  const mode = useLayoutMode();
  const rows = checkRows(state, connection, microphone);
  const notConnected = state === 'offline' || state === 'unreachable';
  return (
    <Frame>
      <View testID="voice-check" style={styles.card}>
        <View style={styles.words}>
          <View style={styles.icon}>
            <Icon name="mic" size={28} color={palette.teal} />
          </View>
          <Text style={styles.eyebrow}>{copy.check.eyebrow(name)}</Text>
          <Text ref={heading} role="heading" aria-level={1} {...focusableFromCode} style={[typeFor('pageTitle', mode), styles.title]}>
            {copy.check.title}
          </Text>
          {state === 'checking' || state === 'prompting' ? (
            <StatusText announcement={copy.check.checking} style={styles.intro}>{copy.check.checking}</StatusText>
          ) : null}
          {state === 'ready' ? (
            <StatusText announcement={copy.check.ready} style={styles.intro}>{copy.check.ready}</StatusText>
          ) : null}
          {state === 'unreachable' ? (
            <StatusText announcement={copy.check.unreachable} style={styles.intro}>{copy.check.unreachable}</StatusText>
          ) : null}
        </View>
        <View style={styles.rows}>
          <StatusRow label={copy.check.connection.label} {...rows.connection} />
          <StatusRow label={copy.check.microphone.label} {...rows.microphone} />
        </View>
        {state === 'offline' ? (
          <Banner tone="warning" title={preparationCopy.offline.title}>{preparationCopy.offline.body}</Banner>
        ) : null}
        <View style={pageStyles.actions}>
          {notConnected ? <Button tone="quiet" label={preparationCopy.offline.action} onPress={onRetryConnection} /> : null}
          {state === 'ready' ? <Button label={copy.check.begin} onPress={onBegin} /> : null}
          <Button
            tone={Platform.OS === 'web' ? 'quiet' : 'secondary'}
            label={copy.useText}
            disabled={state === 'offline'}
            onPress={onUseText}
          />
          {notConnected ? <Button tone="quiet" label={sessionCopy.backToPreparation} onPress={onBackToPreparation} /> : null}
        </View>
      </View>
    </Frame>
  );
}

// One status row, read as one element: "Connection, Stable and ready". The tick is decorative. On a
// phone the label sits above the status in every row, so the rows look alike however the words wrap.
function StatusRow({ label, words, ready }: { label: string; words: string; ready: boolean }) {
  const mode = useLayoutMode();
  return (
    <View
      accessible
      accessibilityLabel={copy.check.row(label, words)}
      testID="voice-check-row"
      style={[styles.row, mode === 'stacked' && styles.rowStacked]}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowStatus}>
        {ready ? <Icon name="check" size={20} color={palette.teal} /> : null}
        <Text style={styles.rowWords}>{words}</Text>
      </View>
    </View>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={[pageStyles.scroll, styles.centre]}>{children}</ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centre: { justifyContent: 'center' },
  card: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[6],
    gap: spacing[6],
  },
  words: { gap: spacing[3] },
  icon: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: palette.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: { ...typography.eyebrow, color: palette.teal },
  title: { color: palette.ink },
  intro: { ...typography.lead, color: palette.ink },
  rows: { gap: spacing[3] },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.notice,
    padding: spacing[4],
  },
  rowStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', gap: spacing[1] },
  rowLabel: { ...typography.label, color: palette.ink },
  rowStatus: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], flexShrink: 1 },
  rowWords: { ...typography.body, color: palette.muted, flexShrink: 1 },
  again: { ...typography.lead, color: palette.ink },
});
