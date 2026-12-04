import { useRouter } from 'expo-router';
import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import type { AvatarTone } from '../components/icons/ClientAvatar';
import type { LibraryScenario } from '../library/scenarios';
import { setStartRequest, type PracticeFormat } from '../session/startRequest';
import { palette } from '../theme/palette';
import type { LayoutMode } from '../theme/layout';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { preparationCopy as copy } from './copy';
import type { StartGate } from './startGate';

type StartButtonsProps = {
  scenario: LibraryScenario;
  // The client's portrait colour, which the session screen shows beside the name.
  avatarTone: AvatarTone;
  gate: StartGate;
  optedIn: boolean;
  mode: LayoutMode;
};

// "Start voice practice" and "Start in text" (D-8 = A), at the end of the setup panel so the content
// notice comes first (SES-1, RC-13). Wide screens stack them full width with voice on top (Fig. 4);
// stacked screens put them side by side at equal height. Both are disabled while the start gate is
// closed (R5, SES-2, SES-3), and an unticked opt-in shows a hint above them that both buttons are
// described by. A start hands the scenario, the format and the opt-in to the session screen in app
// memory, never in the URL (R7), with the client's name and portrait colour for the session header and
// the scenario's title, length and feedback timing for the voice side card (#43). Both formats open
// /library/session, which runs the voice check, or says voice isn't available in a build without it.
export function StartButtons({ scenario, avatarTone, gate, optedIn, mode }: StartButtonsProps) {
  const router = useRouter();
  const hintId = `${useId()}-start-hint`;
  const closed = gate !== null;
  const description = gate === 'opt-in' ? { id: hintId, text: copy.optInHint } : undefined;

  function start(format: PracticeFormat) {
    if (closed) return;
    setStartRequest({
      scenarioId: scenario.id,
      format,
      optedIn,
      clientName: scenario.clientName,
      avatarTone,
      scenarioTitle: scenario.title,
      timeLimitMinutes: scenario.timeLimitMinutes,
      feedbackTiming: scenario.feedbackTiming,
    });
    router.push('/library/session');
  }

  return (
    <View style={styles.starts}>
      {description ? <Text nativeID={hintId} style={styles.hint}>{description.text}</Text> : null}
      <View style={mode === 'wide' ? styles.column : styles.row}>
        <View style={mode === 'wide' ? null : styles.half}>
          <Button
            label={copy.start.voice}
            icon="mic"
            fill
            disabled={closed}
            description={description}
            onPress={() => start('voice')}
          />
        </View>
        <View style={mode === 'wide' ? null : styles.half}>
          <Button
            tone="secondary"
            label={copy.start.text}
            fill
            disabled={closed}
            description={description}
            onPress={() => start('text')}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  starts: { gap: spacing[2] },
  hint: { ...typography.body, color: palette.muted },
  column: { gap: spacing[3] },
  // Both halves stretch to the taller one; a label that doesn't fit wraps inside its button.
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing[3] },
  half: { flex: 1 },
});
