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
  end: { label: 'End session', busy: 'Ending session…' },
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
  voice: {
    title: "Voice practice isn't available yet.",
    body: 'You can practice this scenario in text instead.',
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
    // score was saved and what happened to the conversation (REC-4). Until feedback reports (#38).
    unscored: {
      grading_unavailable:
        "Feedback reports aren't available in this version yet, so this session wasn't scored. Your conversation has been cleared and wasn't saved.",
      empty_session: 'No messages were sent, so there was nothing to score. Nothing from this session was saved.',
      not_gradable:
        "This session couldn't be scored, and no score was saved. Your conversation has been cleared and wasn't saved.",
      unknown: "This session wasn't scored, and no score was saved. Your conversation has been cleared and wasn't saved.",
    } satisfies Record<EndReason, string>,
    again: 'Practice this scenario again',
  },
  backToLibrary: 'Back to library',
  backToPreparation: 'Back to preparation',
  documentTitle: { active: (name: string) => `Practice with ${name}`, ended: 'Session ended' },
} as const;
