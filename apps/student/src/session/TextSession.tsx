import { useEffect, type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import type { FocusTarget } from '../components/foundation';
import type { TextFieldInput } from '../components/TextField';
import { useConnectivity } from '../preparation/connectivity';
import { palette } from '../theme/palette';
import { useLayoutMode } from '../theme/layout';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Composer } from './Composer';
import { canEdit, canSend, type Conversation } from './conversation';
import { sessionCopy as copy } from './copy';
import { EndFailed, partStyles, PrivacyCover } from './SessionParts';
import { Thread } from './Thread';
import { outOfTime, type ConversationController } from './useConversation';

type TextSessionProps = {
  controller: ConversationController;
  name: string;
  // The message box, so the screen can move focus to it.
  input: RefObject<TextFieldInput | null>;
  endAgainButton: RefObject<FocusTarget | null>;
  // The student switched here from voice, so the screen says the conversation carries on (R4).
  continuedFromVoice: boolean;
};

// The text practice session's body (#32, Fig. 5, ui.md): the thread and the message box under the
// shared session header. Nothing here uses audio, the microphone or the voice adapter (R5 of #43).
export function TextSession({ controller, name, input, endAgainButton, continuedFromVoice }: TextSessionProps) {
  const mode = useLayoutMode();
  const { online } = useConnectivity();
  const { conversation, away } = controller;
  const { phase } = conversation;

  // Arriving from voice, the student carries on typing at once.
  useEffect(() => {
    if (continuedFromVoice) input.current?.focus();
  }, [continuedFromVoice, input]);

  function send() {
    // Focus stays in the box while the client replies, wherever Send was pressed.
    if (controller.sendText()) input.current?.focus();
  }

  return (
    <View style={[styles.conversation, mode === 'wide' && styles.conversationWide]}>
      <Thread
        clientName={name}
        turns={conversation.turns}
        pending={conversation.pending !== undefined && phase.name !== 'retry' ? conversation.pending : undefined}
        replying={phase.name === 'sending'}
        afterLostAttempt={conversation.afterLostAttempt}
        continuedFromVoice={continuedFromVoice}
      />
      <View style={styles.bottom}>
        {online === false ? (
          <Banner tone="warning" title={copy.offline.title}>{copy.offline.body}</Banner>
        ) : null}
        {phase.name === 'retry' ? (
          <View style={partStyles.problem}>
            <Banner tone="error" title={copy.turnFailed.title}>{copy.turnFailed.body}</Banner>
            <Button tone="quiet" label={copy.turnFailed.action} disabled={!canSend(conversation)} onPress={send} />
          </View>
        ) : null}
        {conversation.notice === 'end-failed' ? <EndFailed button={endAgainButton} onTryAgain={controller.finish} /> : null}
        <ComposerArea
          conversation={conversation}
          name={name}
          online={online !== false}
          input={input}
          onDraft={controller.setDraft}
          onSend={send}
        />
      </View>
      {away ? <PrivacyCover /> : null}
    </View>
  );
}

type ComposerAreaProps = {
  conversation: Conversation;
  name: string;
  online: boolean;
  input: RefObject<TextFieldInput | null>;
  onDraft(text: string): void;
  onSend(): void;
};

// The message box, or what replaces it once no more messages can be sent.
function ComposerArea({ conversation, name, online, input, onDraft, onSend }: ComposerAreaProps) {
  const { phase } = conversation;
  if (outOfTime(conversation)) return <Text style={styles.closed}>{copy.timeUpClosed}</Text>;
  if (phase.name === 'turn-limit' || (phase.name === 'ending' && phase.resume === 'turn-limit'))
    return <Banner tone="warning" title={copy.turnLimit.title}>{copy.turnLimit.body}</Banner>;
  const sending = phase.name === 'sending';
  return (
    <Composer
      clientName={name}
      value={sending ? '' : conversation.draft}
      editable={canEdit(conversation)}
      sending={sending}
      sendable={online && canSend(conversation)}
      rejected={conversation.notice === 'not-sent'}
      onChange={onDraft}
      onSend={onSend}
      inputRef={input}
    />
  );
}

const styles = StyleSheet.create({
  conversation: { flex: 1, width: '100%' },
  // A centred card on wide screens (web-17).
  conversationWide: {
    maxWidth: 820,
    alignSelf: 'center',
    marginVertical: spacing[6],
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  bottom: {
    gap: spacing[3],
    padding: spacing[4],
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.white,
  },
  closed: { ...typography.label, color: palette.ink },
});
