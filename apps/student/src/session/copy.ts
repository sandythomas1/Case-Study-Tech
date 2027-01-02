import { productName } from '../access/copy';
import { MAX_MESSAGE_CHARACTERS } from './conversation';
import type { EndReason } from './sessionApi';

// Every word the text session screen shows or says (#32, ui.md). Plain, calm and in the second
// person, like the preparation screen. The client's name comes from the scenario the student chose;
// nothing here is built from what the student or the client said, except the client-turn
// announcement, which reads the reply out once.

const MESSAGE_LIMIT = MAX_MESSAGE_CHARACTERS;
// Where the character counter appears.
export const COUNTER_FROM = 1800;

// 2000 as "2,000". Written out so it doesn't depend on the device's number formatting.
export const formatCount = (count: number) => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const sessionCopy = {
  // When the start request doesn't carry the client's name.
  fallbackName: 'Your client',
  subtitle: 'Simulated client',
  starting: (name: string) => `Starting your session with ${name}…`,
  end: { label: 'End session' },
  confirmEnd: {
    title: 'End this session?',
    body: "You won't be able to continue this conversation, and anything you haven't sent will be cleared.",
    confirm: 'End session',
    cancel: 'Keep practicing',
  },
  leave: {
    title: 'Leave this session?',
    body: "Your conversation will be cleared and won't be scored.",
    confirm: 'Leave session',
    cancel: 'Keep practicing',
  },
  // Asked instead of `leave` while the feedback is on its way: the session is over by then (issue 251).
  leaveWaiting: {
    title: 'Leave before your feedback is ready?',
    body: "If you leave now, you won't see the feedback for this session.",
    confirm: 'Leave',
    cancel: 'Keep waiting',
  },
  thread: {
    name: 'Practice conversation',
    ready: (name: string) => `${name} is ready. You start the conversation.`,
    replying: (name: string) => `${name} is replying…`,
    student: (turn: number) => `You · turn ${turn}`,
    client: (name: string, turn: number) => `${name} · turn ${turn}`,
    // Read out once when a client turn arrives (D-18).
    announce: (name: string, reply: string) => `${name}: ${reply}`,
  },
  // Shown for the whole session that replaced a lost attempt.
  newAttempt: { title: 'This is a new conversation.', body: 'The incomplete attempt was not scored.' },
  composer: {
    label: 'Your response',
    placeholder: (name: string) => `Write a response to ${name}…`,
    // While the client replies the box is read-only, and says so.
    placeholderWaiting: (name: string) => `You can write again when ${name} replies.`,
    send: 'Send',
    sendName: 'Send message',
    counter: (count: number) => `${formatCount(count)} of ${formatCount(MESSAGE_LIMIT)} characters`,
    charactersLeft: (left: number) => `${formatCount(left)} characters left.`,
    // `over` is how many characters past the limit the message is.
    tooLong: (over: number) =>
      `Your message is ${over === 1 ? '1 character' : `${formatCount(over)} characters`} over the ${formatCount(MESSAGE_LIMIT)}-character limit. Shorten it to send.`,
    rejected: "This message can't be sent. Change it and send it again.",
  },
  turnFailed: {
    title: "Your message wasn't sent.",
    body: 'Your conversation is still here. Check your internet connection, then try again.',
    action: 'Try again',
  },
  turnLimit: {
    title: 'This conversation has reached its message limit.',
    body: "Your last message wasn't sent. End the session when you're ready.",
  },
  // Said to screen readers once, when the time runs out.
  timeUp: 'Time is up. The session has ended.',
  timeUpClosed: "Time's up. You can't send more messages.",
  endFailed: {
    title: "We couldn't end the session.",
    body: 'Your conversation is still here. Check your internet connection, then try again.',
    action: 'Try again',
  },
  offline: {
    title: "You're offline.",
    body: "Practice requires an internet connection. Your conversation is still here, and the time keeps running. You can send again when you're back online.",
  },
  unavailable: {
    title: "This scenario isn't available.",
    body: 'Go back to the library to choose a scenario.',
  },
  optIn: {
    title: 'This scenario needs one more step.',
    body: 'Go back to preparation, read the content notice and tick the box to start.',
  },
  startFailed: {
    title: "We couldn't start your session.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Starting session…',
  },
  noSession: {
    title: 'No practice session is open.',
    body: "Choose a scenario in the library to start one. A conversation can't be picked up again after the app reloads.",
  },
  // Every word voice mode adds (#43, ui.md). The words new to the app were approved by the owner on
  // 2026-12-03, so a wording change is one edit here. Words voice reuses stay where they are above.
  voice: {
    // A build with no voice adapter (S7).
    title: "Voice practice isn't available yet.",
    body: 'You can practice this scenario in text instead.',
    continueInText: 'Continue in text',
    useText: 'Use text instead',
    check: {
      title: 'Voice check',
      eyebrow: (name: string) => `Ready for ${name}`,
      checking: 'Checking your connection and microphone…',
      ready: 'Everything looks ready.',
      // Online, but voice can't run right now.
      unreachable: "Voice practice isn't responding right now. Try again, or use text instead.",
      begin: 'Begin session',
      // One accessible element per row: "Connection, Stable and ready".
      row: (label: string, status: string) => `${label}, ${status}`,
      connection: {
        label: 'Connection',
        checking: 'Checking…',
        ready: 'Stable and ready',
        offline: 'Not connected',
        unreachable: "Voice isn't responding",
      },
      microphone: {
        label: 'Microphone',
        checking: 'Checking…',
        prompting: 'Allow access when your device asks',
        ready: 'Allowed and ready',
        notChecked: 'Not checked yet',
      },
    },
    // The microphone can't be used: the check is replaced by this card, and voice never starts (SES-6).
    denied: {
      eyebrow: 'Microphone unavailable',
      title: 'Microphone access is off.',
      body: 'No audio was captured. You can continue this practice by typing instead.',
      retry: 'Retry microphone permission',
      // After Retry, when the microphone is still blocked.
      againWeb: 'Your browser is still blocking the microphone. Allow it for this site in your browser settings, then try again.',
      againNative: `Microphone access is still off. Turn it on for ${productName} in your device's Settings, then try again.`,
    },
    unusable: {
      title: "We couldn't use your microphone.",
      body: 'No audio was captured. Check that a microphone is connected and not in use by another app, or continue this practice by typing instead.',
    },
    // The status pill is plain text; the announcer says only real turn changes (D-16).
    pill: {
      listening: 'Listening to you',
      speaking: (name: string) => `${name} is speaking`,
      muted: 'Microphone muted',
    },
    announce: { listening: 'Listening to you.', muted: 'Microphone muted.' },
    // A changing label, never a pressed state (D-24).
    mute: 'Mute microphone',
    unmute: 'Unmute microphone',
    // A reply that can't be spoken is shown as text (R5).
    cantHear: {
      title: (name: string) => `You can't hear ${name} right now.`,
      body: (name: string) => `${name}'s replies will show here as text. You can keep talking, or use text instead.`,
    },
    replyLabel: (name: string) => `${name}'s reply`,
    // A spoken turn that didn't reach the client: the student says it again (text mode keeps its own words).
    turnFailed: {
      title: "Your last turn didn't go through.",
      body: "Your conversation is still here. Say it again when you're ready. If it keeps happening, check your internet connection.",
    },
    // Voice or transcription dropped, with the conversation still intact in app memory (#44, REC-1, row 12).
    // `body` adds REC-4's explicit "No score has been saved."; `retrying` and `stillUnavailable` are new
    // recovery strings for #44 Deep review.
    interrupted: {
      eyebrow: 'Connection interrupted',
      title: 'Voice connection dropped. Your conversation is safe.',
      body: 'Everything said so far is still here. No score has been saved.',
      retry: 'Retry voice',
      retrying: 'Checking voice…',
      stillUnavailable: 'Voice connection is still unavailable. Retry voice, or continue in text.',
    },
    // Offline in voice, under the existing "You're offline." title: listening waits for the connection.
    offline: {
      body: "Practice requires an internet connection. Your conversation is still here, and the time keeps running. You can keep talking when you're back online.",
    },
    // The end dialog's body in voice: there is no unsent text to clear.
    confirmEndBody: "You won't be able to continue this conversation.",
    // On the text screen after a switch from voice, for the rest of the session (R4).
    continued: { title: 'Your conversation continues in text.', body: 'Every turn so far is kept, and the time keeps running.' },
    // Only in a demo build, for the whole session (S7).
    demo: {
      title: 'Voice demo',
      body: (name: string) => `${name}'s replies are sample lines. This isn't a real practice session.`,
    },
    // The wide web side card (Figma, SDD v1.0 per D-39).
    side: {
      eyebrow: 'Your session',
      length: (minutes: number) => `${minutes}-minute practice`,
      modes: 'Voice and text are available',
      temporary: 'Audio and conversation are temporary. Only scores are retained.',
    },
  },
  // The strip under the session header once a turn drew the conduct warning, for the rest of the
  // session (#33, SAF-2, capture *-15).
  conductWarning: { title: 'Please keep language respectful.', body: 'Repeating this will end the session.' },
  // The safeguards ended the session (#33, SAF-1, SAF-2, capture *-16). The report's conduct card
  // reads the same eyebrow, heading and body (W65, W76, W79).
  conductEnded: {
    eyebrow: 'Session ended',
    title: 'This session has ended. No score was generated or saved.',
    body: "Your conversation has been cleared and wasn't saved.",
    action: 'Return to scenarios',
  },
  lost: {
    eyebrow: 'Attempt interrupted',
    title: "This attempt can't continue and won't be scored.",
    body: 'Something went wrong and the conversation was lost. Nothing from it was scored or saved. You can start again with a new conversation.',
    restart: 'Start a new text session',
  },
  // Covers the conversation while the app is out of sight (DAT-1). Never says "paused": the clock keeps running.
  hidden: { title: 'Conversation hidden', body: 'It shows again when you come back.' },
  ended: {
    student: { title: 'Session ended', body: (name: string) => `You ended your practice with ${name}.` },
    timeLimit: {
      title: "Time's up",
      body: (name: string) => `Your practice time with ${name} is over, and the session has ended.`,
    },
    // Why the session wasn't scored, by the reason the session service gave. Each one says that no
    // score was saved and what happened to the conversation (REC-4). A session that had already
    // ended is told in the not_gradable words, and a failed grading opens the report screen's own
    // card instead (#68), so neither has words here.
    unscored: {
      grading_unavailable:
        "Feedback reports aren't available in this version yet, so this session wasn't scored. Your conversation has been cleared and wasn't saved.",
      empty_session: 'No messages were sent, so there was nothing to score. Nothing from this session was saved.',
      not_gradable:
        "This session couldn't be scored, and no score was saved. Your conversation has been cleared and wasn't saved.",
      unknown: "This session wasn't scored, and no score was saved. Your conversation has been cleared and wasn't saved.",
    } satisfies Record<Exclude<EndReason, 'already_ended' | 'grading_failed'>, string>,
    again: 'Practice this scenario again',
  },
  backToLibrary: 'Back to library',
  backToPreparation: 'Back to preparation',
  documentTitle: { active: (name: string) => `Practice with ${name}`, ended: 'Session ended' },
} as const;
