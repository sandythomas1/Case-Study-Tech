import { productName } from '../access/copy';

// Every word the sign-in card shows (issue 164). Fixed client text only: nothing from a server response.
export const signInCopy = {
  // The product name keeps its words together (no-break spaces), so a narrow screen wraps the
  // heading before the name rather than inside it.
  heading: `Sign in to ${productName.replace(/ /g, '\u00A0')}`,
  intro: 'A space to practice counseling with simulated clients. Reflect on your skills before working with real people.',
  googleAction: 'Sign in with Google',
  busy: 'Signing in…',
  trust: 'Use your university Google account. Google confirms who you are.',
  helper: "First time here? After you sign in, you'll request access. You can start once it's approved.",
  googleUnreachable: { title: "We couldn't reach Google sign-in.", body: 'Check your connection and try again.' },
  googleUnavailable: { title: "Google sign-in isn't available right now.", body: 'Please try again later.' },
  // The session's refused sign-in message, split for the banner. The session still sends it whole.
  signInFailed: { title: "We couldn't sign you in.", body: 'Please try again in a moment.' },
} as const;

// The educational boundary that POLICY ETH-1 (RC-21) requires on the welcome and sign-in screens.
// The lead sentence is drawn in bold, so it is kept apart from the rest.
export const educationalBoundary = {
  lead: 'For education and practice only.',
  rest:
    `${productName} doesn't serve real clients, diagnose, recommend treatment, or provide emergency services. ` +
    "It doesn't conduct a validated suicide-risk assessment, certify competence, or replace a licensed " +
    'instructor or supervisor.',
} as const;

export const EDUCATIONAL_BOUNDARY = `${educationalBoundary.lead} ${educationalBoundary.rest}`;
