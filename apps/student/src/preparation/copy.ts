// Every word the preparation screen adds around the scenario (Fig. 4, matrix rows 04 to 07). The
// scenario's own words (title, client name, objective, format, feedback timing, content notice and
// opt-in statement) come from the session service; nothing here is built from any other field.
export const preparationCopy = {
  // The heading while the scenario is loading, or when it can't be shown.
  title: 'Preparation',
  back: 'Back to library',
  loading: 'Loading scenario…',
  objective: 'Your objective',
  setup: 'Session setup',
  rows: { format: 'Conversation', length: 'Length', feedback: 'Feedback' },
  contentNotice: 'Content notice',
  // The two ways to begin (D-8): each button starts its own format, so there is no format choice.
  start: { voice: 'Start voice practice', text: 'Start in text' },
  // Above the start buttons only while the opt-in is unticked. Offline needs no hint: the banner says why.
  optInHint: 'Tick the box above to start this scenario.',
  // Says what the student needs, never that practice could go ahead without a connection (R6).
  offline: {
    title: "You're offline.",
    body: 'Practice requires an internet connection.',
    action: 'Retry connection',
  },
  error: {
    title: "We couldn't load this scenario.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Loading scenario…',
  },
  // A missing, unknown or unreleased scenario (R1).
  unavailable: {
    title: "This scenario isn't available.",
    body: 'Go back to the library to choose a scenario.',
  },
} as const;

export const preparationHeading = (clientName: string) => `Prepare to meet ${clientName}`;

export const sessionLength = (minutes: number) => `${minutes}-minute session`;
