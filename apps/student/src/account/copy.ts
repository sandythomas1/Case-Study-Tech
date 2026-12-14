// Every word the Account screen and its actions show. Fixed client text only: the screen shows no
// name, email or other identity (owner, 2026-12-14, #60 F-4: "Figma rows, no identity").
export const accountCopy = {
  eyebrow: 'Account',
  title: 'Your account',
  signOut: { title: 'Sign out', helper: 'Leave your account on this device.', action: 'Sign out' },
  deleteAccount: { title: 'Delete account', helper: 'Ask to delete your account and saved scores.', action: 'Delete account' },
  deletionFailed: "We couldn't confirm your deletion request. Check your connection and try again.",
  dialog: {
    title: 'Delete your account?',
    body: "Your account and saved scores will be permanently deleted within 30 days. This can't be undone. You'll be signed out right away.",
    confirm: 'Delete my account',
    busy: 'Requesting deletion…',
  },
} as const;
