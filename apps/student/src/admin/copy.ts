// The words of the admin access-request queue (#76), verbatim from specs/76-admin-queue-screen/ui.md §6.
// Until the server first says who this is, the page uses the checking and error words in
// src/access/copy.ts instead. The only other visible text is each request's email and name, shown as
// plain text (R9).
export const adminCopy = {
  entry: {
    heading: 'Admin',
    link: 'Review access requests',
  },
  title: 'Access requests',
  intro: 'Approve new students or change who has access.',
  back: 'Back',
  filters: {
    label: 'Show requests',
    // Issue, verbatim
    pending: 'Pending',
    approved: 'Approved',
    denied: 'Denied',
    all: 'All',
  },
  refresh: 'Refresh',
  refreshBusy: 'Refreshing…',
  columns: {
    email: 'Google email',
    name: 'Name',
    requested: 'Requested',
    status: 'Status',
    actions: 'Actions',
  },
  noName: 'No name on the account',
  noTime: 'Time not available',
  state: {
    pending: 'Pending',
    approved: 'Approved',
    denied: 'Denied',
  },
  actions: {
    // Issue, verbatim
    approve: 'Approve',
    deny: 'Deny',
    revoke: 'Revoke',
    approveAgain: 'Approve again',
    busyApprove: 'Approving…',
    busyDeny: 'Denying…',
    busyRevoke: 'Revoking…',
  },
  // A button's accessible name starts with its visible label (WCAG 2.5.3).
  actionName: (label: string, email: string) => `${label}, ${email}`,
  confirmDeny: {
    question: (email: string) => `Deny access for ${email}?`,
    body: "This account won't be able to practice or ask for access again. You can still approve it later.",
    confirm: 'Deny access',
  },
  confirmRevoke: {
    question: (email: string) => `Revoke access for ${email}?`,
    body: 'This account loses access right away, even during a practice session. Its saved scores are kept. You can approve it again later.',
    confirm: 'Revoke access',
  },
  cancel: 'Cancel',
  done: {
    approve: (email: string) => `Access approved for ${email}.`,
    deny: (email: string) => `Request denied for ${email}.`,
    revoke: (email: string) => `Access revoked for ${email}.`,
    approveAgain: (email: string) => `Access approved again for ${email}.`,
  },
  // Issue, verbatim
  conflict: 'This request changed. Refresh to see its current status.',
  uncertain: {
    title: (email: string) => `We couldn't confirm whether your decision for ${email} was saved.`,
    body: 'Look for this account under All and check its status before you decide again.',
  },
  notFound: (email: string) => `The request from ${email} no longer exists. The account may have been deleted.`,
  beingDeleted: (email: string) => `${email} is being deleted, so its access can't be changed.`,
  // A 400: the server refused the decision before changing anything.
  rejected: (email: string) =>
    `We couldn't save that decision for ${email}. Nothing was changed. Refresh, then try again.`,
  loading: 'Loading access requests…',
  loadError: {
    title: "We couldn't load access requests.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Loading access requests…',
  },
  shown: (count: number, more: boolean) =>
    `${count === 1 ? 'One request shown.' : `${count} requests shown.`}${more ? ' More are available.' : ''}`,
  moreShown: (count: number) => (count === 1 ? 'One more request shown.' : `${count} more requests shown.`),
  loadMore: 'Load more requests',
  loadMoreBusy: 'Loading more requests…',
  loadMoreError: "We couldn't load more requests. Try again.",
  // Issue, verbatim
  emptyQueue: 'No access requests to review.',
  emptyFilter: 'No requests match this filter.',
  notAvailable: {
    title: "This page isn't available",
    body: 'Access requests can only be reviewed by the program administrator.',
    lost: 'Your account can no longer review access requests, so the list was closed.',
  },
} as const;
