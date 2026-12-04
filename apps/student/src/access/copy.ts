import type { AccessNoticeKind } from '../auth/session';

// Every word the access screen shows. Fixed client text only: nothing from a server response.
export const productName = 'CaseStudy Tech';

export const accessCopy = {
  checking: { title: 'Checking your access', status: 'Checking your access…' },
  missing: {
    title: 'Request access',
    intro: 'Your account needs to be approved before you can start practicing.',
    action: 'Request access',
    busy: 'Sending request…',
  },
  pending: {
    title: 'Waiting for approval',
    intro: 'Your request is waiting for approval. You can close the app and come back later.',
    action: 'Check again',
    busy: 'Checking…',
  },
  denied: {
    title: 'Access not granted',
    intro: "This account doesn't have access to practice sessions. If you think this is a mistake, contact your program administrator.",
  },
  error: {
    title: "We couldn't check your access",
    bannerTitle: 'Please try again.',
    bannerBody: 'If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Checking…',
  },
  accountHeading: 'Your account',
  approved: 'Your access is approved.',
} as const;

// done: a success, drawn with a tick. neutral: news that is not a success. error: an alert.
export type NoticeCopy = { tone: 'done' | 'neutral' | 'error'; title: string; body?: string };

export const noticeCopy: Record<AccessNoticeKind, NoticeCopy> = {
  saved: { tone: 'done', title: 'Your request is saved.' },
  stillWaiting: { tone: 'neutral', title: 'Still waiting for approval.' },
  changed: { tone: 'neutral', title: 'Your access has changed.' },
  requestFailed: { tone: 'error', title: "We couldn't send your request.", body: 'Check your connection and try again.' },
  checkFailed: { tone: 'error', title: "We couldn't check right now.", body: 'Try again in a moment.' },
  profileUnusable: {
    tone: 'error',
    title: "We couldn't send your request.",
    body: "This account can't be used to request access. Sign out and try a different Google account, or contact your program administrator.",
  },
};

// The web document title for a screen whose level-1 heading is `heading`.
export const documentTitle = (heading: string) => `${heading} · ${productName}`;
