import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import type { FocusTarget } from '../components/foundation';
import { ClientAvatar } from '../components/icons/ClientAvatar';
import { moveFocus, StatusText } from '../components/Page';
import { useConnectivity } from '../preparation/connectivity';
import { Notice } from '../components/presentation/Notice';
import { palette } from '../theme/palette';
import { useLayoutMode } from '../theme/layout';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { VoicePort, VoiceReplyAudio } from '../voice/port';
import { sessionCopy } from './copy';
import { SessionCard } from './SessionCard';
import { EndFailed, PrivacyCover, scrollerMinHeight } from './SessionParts';
import type { StartRequest } from './startRequest';
import { holdsConversation, outOfTime, type ConversationController } from './useConversation';
import { pillWords, voiceAnnouncement, voicePill, type VoiceMoment } from './voiceState';

const copy = sessionCopy.voice;

// The session area can overflow on a small screen, so on the web it takes focus and scrolls by
// keyboard (WCAG 2.1.1), named with the side card's existing words. React Native's ScrollView props
// omit tabIndex, but the web build passes it through.
const scrollableByKeyboard: object = Platform.OS === 'web' ? { tabIndex: 0, role: 'region', 'aria-label': copy.side.eyebrow } : {};

type VoiceSessionProps = {
  request: StartRequest;
  name: string;
  voice: VoicePort;
  controller: ConversationController;
  // A dialog is open: no speech becomes a turn until it closes (the timer keeps running).
  paused: boolean;
  endAgainButton: RefObject<FocusTarget | null>;
  // The client's voice started or stopped, so the timer holds its warnings meanwhile.
  onSpeakingChange(speaking: boolean): void;
  // End session was pressed; focus goes back to `opener` if the student keeps practicing.
  onEnd(opener: RefObject<FocusTarget | null>): void;
  onUseText(): void;
};

// A reply that is playing, with its words in case it can't be heard (R5).
type Playing = { audio: VoiceReplyAudio; reply: string };

// The voice session's body (rows 10–11, R3–R5, R7): the client, a status pill, Mute, "Use text
// instead" and End session, under the shared session header. It listens while it is the student's
// turn, plays each reply, and shows a reply as text when it can't be spoken. It shows no transcript,
// level meter or recording indicator (SES-7, RC-03), and keeps nothing said beyond the conversation.
export function VoiceSession(props: VoiceSessionProps) {
  const { request, name, voice, controller, paused, onSpeakingChange } = props;
  const { conversation, away, takeVoiceTurn, focusWhenFree } = controller;
  const phase = conversation.phase.name;
  const mode = useLayoutMode();
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState<Playing>();
  // The latest reply shown as text, and whether replies can't be heard right now (R5).
  const [textReply, setTextReply] = useState<VoiceMoment['textReply']>();
  const [cantHear, setCantHear] = useState(false);
  const [turnFailed, setTurnFailed] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [retryingVoice, setRetryingVoice] = useState(false);
  const [retryMisses, setRetryMisses] = useState(0);
  const [resumedAnnouncement, setResumedAnnouncement] = useState(0);
  const shownReplies = useRef(0);
  const mounted = useRef(true);
  const interruptedHeading = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);
  const muteButton = useRef<FocusTarget>(null);
  const endButton = useRef<FocusTarget>(null);
  const stage = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Each session starts unmuted, as its button says. The adapter outlives a session that ended muted.
  useEffect(() => voice.setMuted(false), [voice]);

  // The device's connection, as text mode reads it (#32). Offline holds listening as Mute does.
  const offline = useConnectivity().online === false;

  const studentsTurn = phase === 'active' || phase === 'retry';
  const listening = studentsTurn && !away && !muted && !paused && !offline && !interrupted && playing === undefined;

  function showAsText(reply: string) {
    shownReplies.current += 1;
    setTextReply({ id: shownReplies.current, text: reply });
    setCantHear(true);
  }

  // Whether the time ran out, for a turn that lands after it: its handler is older than that.
  const timeIsOver = useRef(false);
  useEffect(() => {
    timeIsOver.current = outOfTime(conversation);
  }, [conversation]);

  // Listens for one turn at a time while it is the student's turn. Going away, muting, a dialog or
  // leaving voice stops the listen; whatever was being said is dropped, never sent.
  useEffect(() => {
    if (!listening) return;
    const stop = new AbortController();
    void takeVoiceTurn(voice, stop.signal, (outcome) => {
      // Nothing that lands after the time ran out is shown or played, as in text (issue 255).
      if (timeIsOver.current) return;
      if (outcome.kind === 'reply') {
        setTurnFailed(false);
        if (outcome.audio) setPlaying({ audio: outcome.audio, reply: outcome.reply });
        else showAsText(outcome.reply);
      } else if (outcome.kind === 'interrupted') {
        setTurnFailed(false);
        setRetryMisses(0);
        setInterrupted(true);
        voice.release();
      } else if (outcome.kind === 'retryable' || outcome.kind === 'rejected') setTurnFailed(true);
    });
    return () => stop.abort();
  }, [listening, takeVoiceTurn, voice]);

  // Plays the reply. Time up, the end or leaving voice stops it at once.
  useEffect(() => {
    if (!playing) return;
    if (!studentsTurn) {
      setPlaying(undefined);
      return;
    }
    const stop = new AbortController();
    void voice.speak(playing.audio, { signal: stop.signal }).then((outcome) => {
      if (stop.signal.aborted) return;
      if (outcome === 'spoken') {
        setCantHear(false);
        setTextReply(undefined);
      } else showAsText(playing.reply);
      setPlaying(undefined);
    });
    return () => stop.abort();
  }, [playing, studentsTurn, voice]);

  // The timer holds its warnings while the client speaks. The hold ends one commit after the client's
  // turn does, so the announcer has written "Listening to you." before a held warning is said (D-16):
  // on the web both are live regions, and the same commit would put the timer's first.
  const speaking = playing !== undefined;
  const [releasing, setReleasing] = useState(false);
  useEffect(() => {
    if (speaking) onSpeakingChange(true);
    else setReleasing(true);
  }, [speaking, onSpeakingChange]);
  useEffect(() => {
    if (!releasing) return;
    setReleasing(false);
    onSpeakingChange(false);
  }, [releasing, onSpeakingChange]);
  useEffect(() => () => onSpeakingChange(false), [onSpeakingChange]);

  // A reply shown as text, or a warning, appears at the top of the session area: scroll there so it is
  // never left under the controls. Without motion when the device asks for less.
  const endFailed = conversation.notice === 'end-failed';
  // It asks the student to say their last turn again, which they can't once the time is up.
  const showTurnFailed = turnFailed && !outOfTime(conversation);
  const notices = [
    cantHear && textReply ? `reply ${textReply.id}` : '',
    cantHear ? 'cant-hear' : '',
    offline ? 'offline' : '',
    showTurnFailed ? 'turn-failed' : '',
    endFailed ? 'end-failed' : '',
  ].filter((notice) => notice !== '');
  const noticeKey = notices.join('|');
  const shownNotices = useRef<string[]>([]);
  useEffect(() => {
    const current = noticeKey === '' ? [] : noticeKey.split('|');
    const appeared = current.some((notice) => !shownNotices.current.includes(notice));
    shownNotices.current = current;
    if (appeared) stage.current?.scrollTo({ y: 0, animated: !reduced });
  }, [noticeKey, reduced]);

  const pill = voicePill({ sending: phase === 'sending', speaking, muted, anyTurns: conversation.turns.length > 0 });
  const talking = studentsTurn || phase === 'sending';
  const showsEnd = holdsConversation(conversation) && !outOfTime(conversation);

  const showInterrupted = interrupted && !outOfTime(conversation);
  const ending = phase === 'ending';

  useEffect(() => {
    if (showInterrupted) focusWhenFree(() => moveFocus(interruptedHeading.current));
  }, [showInterrupted, focusWhenFree]);

  useEffect(() => {
    if (showInterrupted && retryMisses > 0) focusWhenFree(() => moveFocus(retryButton.current));
  }, [showInterrupted, retryMisses, focusWhenFree]);

  useEffect(() => {
    if (resumedAnnouncement === 0) return;
    focusWhenFree(() => moveFocus(muteButton.current ?? endButton.current));
  }, [resumedAnnouncement, focusWhenFree]);

  async function retryVoice() {
    if (retryingVoice) return;
    setRetryingVoice(true);
    try {
      const status = await voice.checkConnection();
      if (!mounted.current) return;
      if (status === 'ready') {
        setRetryMisses(0);
        setInterrupted(false);
        setResumedAnnouncement((count) => count + 1);
      } else {
        setRetryMisses((count) => count + 1);
      }
    } catch {
      if (mounted.current) setRetryMisses((count) => count + 1);
    } finally {
      if (mounted.current) setRetryingVoice(false);
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    voice.setMuted(next);
  }

  // The controls sit in a footer outside the scrolling content, so "Use text instead" and End stay in
  // view however much the banners and the reply card take (R4). They come after it in focus order.
  return (
    <View style={styles.body}>
      <View style={[styles.columns, mode === 'wide' && styles.columnsWide]}>
        <View style={styles.main}>
          {showInterrupted ? (
            <ScrollView
              ref={stage}
              testID="voice-stage"
              {...scrollableByKeyboard}
              style={styles.scroll}
              contentContainerStyle={styles.stage}
            >
              {endFailed ? <EndFailed button={props.endAgainButton} onTryAgain={controller.finish} /> : null}
              <SessionCard
                eyebrow={copy.interrupted.eyebrow}
                title={copy.interrupted.title}
                level={2}
                body={[copy.interrupted.body]}
                tone="amber"
                alert
                headingRef={interruptedHeading}
              >
                {retryMisses > 0 ? (
                  <StatusText key={retryMisses} announcement={copy.interrupted.stillUnavailable} style={styles.stillDown}>
                    {copy.interrupted.stillUnavailable}
                  </StatusText>
                ) : null}
                <Button
                  ref={retryButton}
                  label={retryingVoice ? copy.interrupted.retrying : copy.interrupted.retry}
                  busy={retryingVoice}
                  announceLabel
                  disabled={ending}
                  onPress={() => void retryVoice()}
                />
                <Button tone="secondary" label={copy.continueInText} disabled={ending} onPress={props.onUseText} />
              </SessionCard>
            </ScrollView>
          ) : (
            <>
              <ScrollView
                ref={stage}
                testID="voice-stage"
                {...scrollableByKeyboard}
                style={styles.scroll}
                contentContainerStyle={styles.stage}
              >
                {voice.demo ? <Notice kind="neutral" title={copy.demo.title}>{copy.demo.body(name)}</Notice> : null}
                {cantHear ? <Banner tone="info" title={copy.cantHear.title(name)}>{copy.cantHear.body(name)}</Banner> : null}
                {offline ? <Banner tone="warning" title={sessionCopy.offline.title}>{copy.offline.body}</Banner> : null}
                {showTurnFailed ? <Banner tone="error" title={copy.turnFailed.title}>{copy.turnFailed.body}</Banner> : null}
                {endFailed ? <EndFailed button={props.endAgainButton} onTryAgain={controller.finish} /> : null}
                {cantHear && textReply ? (
                  <View testID="voice-reply" style={styles.reply}>
                    <Text style={styles.replyLabel}>{copy.replyLabel(name)}</Text>
                    <Text style={styles.replyText}>{textReply.text}</Text>
                  </View>
                ) : null}
                <View style={styles.client}>
                  <Rings active={pill === 'speaking'} />
                  <ClientAvatar tone={request.avatarTone ?? 'sage'} size={160} badge={false} />
                </View>
                {talking ? (
                  <View testID="voice-pill" style={[styles.pill, pill === 'speaking' && styles.pillSpeaking]}>
                    <Text style={styles.pillText}>{pillWords(pill, name)}</Text>
                  </View>
                ) : (
                  <Closed conversation={controller.conversation} />
                )}
                {talking && conversation.turns.length === 0 ? <Text style={styles.ready}>{sessionCopy.thread.ready(name)}</Text> : null}
              </ScrollView>
              <View testID="voice-controls" style={[styles.controls, mode === 'wide' && styles.controlsWide]}>
                {talking ? (
                  // Only while the student can talk: gone once the time is up, at the turn limit and while ending.
                  <Button ref={muteButton} tone="secondary" icon="mic" label={muted ? copy.unmute : copy.mute} fill={mode !== 'wide'} onPress={toggleMute} />
                ) : null}
                <Button tone={Platform.OS === 'web' ? 'quiet' : 'secondary'} label={copy.useText} fill={mode !== 'wide'} onPress={props.onUseText} />
                {showsEnd ? (
                  <Button
                    ref={endButton}
                    label={sessionCopy.end.label}
                    fill={mode !== 'wide'}
                    disabled={phase === 'sending'}
                    onPress={() => props.onEnd(endButton)}
                  />
                ) : null}
              </View>
            </>
          )}
        </View>
        {mode === 'wide' ? <SideCard request={request} /> : null}
      </View>
      <Announcer moment={{ pill, textReply }} name={name} active={talking && !showInterrupted} />
      {away ? <PrivacyCover /> : null}
    </View>
  );
}

// What replaces the pill once no more turns can be taken, in #32's words.
function Closed({ conversation }: { conversation: ConversationController['conversation'] }) {
  const { phase } = conversation;
  if (outOfTime(conversation)) return <Text style={styles.closed}>{sessionCopy.timeUpClosed}</Text>;
  if (phase.name === 'turn-limit' || (phase.name === 'ending' && phase.resume === 'turn-limit'))
    return <Banner tone="warning" title={sessionCopy.turnLimit.title}>{sessionCopy.turnLimit.body}</Banner>;
  return null;
}

// Says only the moments ui.md lists, one at a time and politely, and only while turns are being taken
// (`active`). On the web a hidden live region that is there from the start says them; on iOS and
// Android the screen reader is asked to, in turn.
function Announcer({ moment, name, active }: { moment: VoiceMoment; name: string; active: boolean }) {
  const last = useRef<VoiceMoment>(undefined);
  const [said, setSaid] = useState<{ key: number; messages: string[] }>();
  const { pill, textReply } = moment;

  useEffect(() => {
    const next = { pill, textReply };
    const messages = active ? voiceAnnouncement(last.current, next, name) : [];
    last.current = active ? next : undefined;
    if (messages.length === 0) return;
    if (Platform.OS === 'web') setSaid((before) => ({ key: (before?.key ?? 0) + 1, messages }));
    else messages.forEach((message) => AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true }));
  }, [pill, textReply, name, active]);

  if (Platform.OS !== 'web') return null;
  return (
    <View testID="voice-announcer" accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
      {said ? said.messages.map((message, index) => <Text key={`${said.key}-${index}`}>{message}</Text>) : null}
    </View>
  );
}

// Whether the device asks for less motion (iOS Reduce Motion, Android Remove animations, the web
// media query). Until it answers, nothing moves.
function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (current) setReduced(value);
      },
      () => undefined,
    );
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      current = false;
      subscription?.remove();
    };
  }, []);
  return reduced;
}

const PULSE_MS = 2200;

// The rings around the client while their voice plays. Decorative and hidden from assistive
// technology (D-19); still and grey otherwise, and always still under reduced motion.
function Rings({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  const moving = active && !reduced;
  useEffect(() => {
    if (!moving) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: PULSE_MS, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [moving, pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.3] });
  return (
    <View
      testID="voice-rings"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={styles.rings}
    >
      <Animated.View
        testID={moving ? 'voice-rings-moving' : 'voice-rings-still'}
        style={[styles.ring, active ? styles.ringActive : styles.ringStill, { transform: [{ scale }], opacity }]}
      />
    </View>
  );
}

// The wide web side card (Figma). Scenario configuration only, never anything said; hidden when the
// start request doesn't carry it.
function SideCard({ request }: { request: StartRequest }) {
  const { scenarioTitle, timeLimitMinutes, feedbackTiming } = request;
  if (scenarioTitle === undefined || timeLimitMinutes === undefined || feedbackTiming === undefined) return null;
  return (
    <View testID="voice-side-card" style={styles.side}>
      <Text style={styles.sideEyebrow}>{copy.side.eyebrow}</Text>
      <Text role="heading" aria-level={2} style={styles.sideTitle}>{scenarioTitle}</Text>
      <Text style={styles.sideRow}>{copy.side.length(timeLimitMinutes)}</Text>
      <Text style={styles.sideRow}>{copy.side.modes}</Text>
      <Text style={styles.sideRow}>{feedbackTiming}</Text>
      <Text style={styles.sideNote}>{copy.side.temporary}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills the space under the header from a fixed 0 px basis, so inside the web session screen,
  // which scrolls when short (#45), the stage keeps scrolling on its own and the controls stay put.
  body: { flexGrow: 1, flexShrink: 1, flexBasis: 0, width: '100%' },
  columns: { flex: 1, width: '100%' },
  columnsWide: {
    flexDirection: 'row',
    alignSelf: 'center',
    maxWidth: 1120,
    gap: spacing[6],
    padding: spacing[6],
  },
  main: { flex: 1 },
  scroll: { flex: 1, minHeight: scrollerMinHeight },
  stage: { alignItems: 'center', gap: spacing[5], padding: spacing[4] },
  client: { width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  rings: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 212, height: 212, borderRadius: 106, borderWidth: 6 },
  ringActive: { borderColor: palette.teal },
  ringStill: { borderColor: palette.border },
  pill: {
    borderRadius: radii.pill,
    backgroundColor: palette.sage,
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
  },
  pillSpeaking: { backgroundColor: palette.lavender },
  pillText: { ...typography.label, color: palette.ink, textAlign: 'center' },
  ready: { ...typography.body, color: palette.muted, textAlign: 'center' },
  reply: {
    alignSelf: 'stretch',
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[4],
    gap: spacing[1],
  },
  replyLabel: { ...typography.meta, color: palette.ink },
  replyText: { ...typography.body, color: palette.ink },
  controls: {
    gap: spacing[3],
    padding: spacing[4],
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.white,
  },
  controlsWide: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  closed: { ...typography.label, color: palette.ink, textAlign: 'center' },
  side: {
    alignSelf: 'flex-start',
    width: 300,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[5],
    gap: spacing[2],
  },
  sideEyebrow: { ...typography.eyebrow, color: palette.teal },
  sideTitle: { ...typography.h2, color: palette.ink },
  sideRow: { ...typography.body, color: palette.ink },
  sideNote: { ...typography.meta, fontWeight: '400', color: palette.muted },
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
  stillDown: { ...typography.body, color: palette.ink },
});
