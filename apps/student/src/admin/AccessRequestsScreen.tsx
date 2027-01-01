import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PoliteAnnouncement } from '../access/arrival';
import { accessCopy, documentTitle } from '../access/copy';
import { session } from '../auth/runtime';
import { ArrivalFocus } from '../components/arrivalFocus';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { focusableFromCode } from '../components/foundation';
import { AlertText, colors, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { Notice } from '../components/presentation/Notice';
import { PageHeader } from '../components/presentation/PageHeader';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { layout, useLayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { AccessRequestItem, DecisionAction, DecisionOutcome, QueueFilter } from './api';
import { adminCopy as copy } from './copy';
import { pressedFrom, readerStayed, type PressedFrom } from './focusAfterWork';
import { AdminBackLink, FilterGroup } from './QueueControls';
import { RequestList, type Confirming, type RowRefKey } from './RequestList';
import { adminStatus } from './runtime';

type QueueView =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'loaded'; rows: AccessRequestItem[]; nextCursor?: string }
  // `lost`: the server said earlier that this account is the admin, and no longer does (R7).
  | { kind: 'notAvailable'; lost: boolean };

// The message slot: a polite success, or an alert. A new `id` is a new announcement. Each message
// replaces the one before, except an uncertain outcome: it tells the admin to look under All, so it
// stays through filter changes and Refresh until that account's decision gets a definite answer.
type Message = { id: number; tone: 'done' | 'alert'; uid: string; text: string; body?: string; uncertain?: boolean };

const keptUncertain = (messages: Message[]) => messages.filter((message) => message.uncertain);

// `from` is set when the focus move follows an answer: it is dropped if the reader has moved on.
type FocusRequest = { from?: PressedFrom } & (
  | { target: 'heading' | 'message' | 'retry' | 'refresh' | 'more' }
  | { target: RowRefKey; uid: string }
);

type LoadReason = 'open' | 'filter' | 'refresh' | 'retry' | 'reload';

// The admin's access-request queue (#76): filter, review and decide access requests. Until the
// server has answered an admin call with 200 in this sign-in, the page says only that it is checking
// access, or that the check failed: no title, filters or Refresh. A 403 `not_authorized` closes the
// queue at once. Names and emails are shown as text only: never logged, stored on the device or put
// in an address (R9).
// The queue belongs to one sign-in: sign-out or another account drops its rows and late answers.
export function AccessRequestsScreen() {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  return state.status === 'authenticated' ? <Queue key={state.account} /> : null;
}

function Queue() {
  const takeArrivalFocus = useContext(ArrivalFocus);
  const mode = useLayoutMode();
  const heading = useRef<FocusTarget>(null);
  const newestMessage = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);
  const refreshButton = useRef<FocusTarget>(null);
  const moreButton = useRef<FocusTarget>(null);
  const rowNodes = useRef(new Map<string, Partial<Record<RowRefKey, FocusTarget | null>>>());
  const mounted = useRef(false);
  // Only the newest page-1 load may change the list; a newer one drops older answers.
  const loadSeq = useRef(0);
  const filterRef = useRef<QueueFilter>('pending');
  // Set once the server said this account is not the admin. Nothing reopens the queue after that.
  const closed = useRef(false);
  const busyRef = useRef<Record<string, DecisionAction>>({});
  const messageId = useRef(0);

  // Whether the server has said this account is the admin: the Admin entry's check already did, or
  // this page's own first answer does.
  const [opened, setOpened] = useState(() => adminStatus.current() === 'admin');
  const wasAdmin = useRef(opened);
  const [view, setView] = useState<QueueView>({ kind: 'loading' });
  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState<Record<string, DecisionAction>>({});
  const [confirming, setConfirming] = useState<Confirming>();
  const [loading, setLoading] = useState<LoadReason>();
  const [retries, setRetries] = useState(0);
  const [more, setMore] = useState<{ busy: boolean; failed: boolean }>({ busy: false, failed: false });
  const [focusRequest, setFocusRequest] = useState<FocusRequest>();
  // What the web's live region says. iOS and Android announce directly.
  const [spoken, setSpoken] = useState('');

  const notAvailable = view.kind === 'notAvailable';
  const title = notAvailable
    ? copy.notAvailable.title
    : opened
      ? copy.title
      : view.kind === 'failed'
        ? accessCopy.error.title
        : accessCopy.checking.title;
  useDocumentTitle(documentTitle(title));

  // Opening the page moves focus to its heading, once. The heading keeps it while its words change.
  // The approval arrival is taken too, so it can't move focus again on a later screen.
  useEffect(() => {
    takeArrivalFocus();
    moveFocus(heading.current);
  }, [takeArrivalFocus]);

  // Focus moves once the screen shows its new state, so the target exists.
  useEffect(() => {
    if (!focusRequest || (focusRequest.from && !readerStayed(focusRequest.from))) return;
    if ('uid' in focusRequest) {
      // A decided row may have left the list meanwhile, so its message stands in for it.
      moveFocus(rowNodes.current.get(focusRequest.uid)?.[focusRequest.target] ?? newestMessage.current);
      return;
    }
    const targets = { heading, message: newestMessage, retry: retryButton, refresh: refreshButton, more: moreButton };
    moveFocus(targets[focusRequest.target].current);
  }, [focusRequest]);

  const refFor = useCallback(
    (uid: string, key: RowRefKey) => (node: FocusTarget | null) => {
      const nodes = rowNodes.current.get(uid) ?? {};
      nodes[key] = node;
      rowNodes.current.set(uid, nodes);
    },
    [],
  );

  const say = (message: Omit<Message, 'id'>) => {
    const next: Message = { ...message, id: ++messageId.current };
    setMessages((shown) => [...keptUncertain(shown).filter((each) => each.uid !== next.uid), next]);
  };

  const announce = useCallback((text: string) => {
    if (Platform.OS === 'web') setSpoken(text);
    else AccessibilityInfo.announceForAccessibility(text);
  }, []);

  // Closes the queue: no row, confirmation or message stays visible (R7).
  const close = useCallback(() => {
    closed.current = true;
    loadSeq.current++;
    setSpoken('');
    setConfirming(undefined);
    setMessages([]);
    setLoading(undefined);
    setMore({ busy: false, failed: false });
    setView({ kind: 'notAvailable', lost: wasAdmin.current });
  }, []);

  // Loads page 1 of `which`. Rows clear meanwhile, so nothing stale stays visible; a retry keeps
  // the error on screen until its answer arrives.
  const load = useCallback(
    async (which: QueueFilter, reason: LoadReason) => {
      const seq = ++loadSeq.current;
      const from = pressedFrom();
      setLoading(reason);
      // Emptied first, so the same count after a reload is a change the live region reads out.
      setSpoken('');
      setConfirming(undefined);
      setMore({ busy: false, failed: false });
      if (reason !== 'retry') setView({ kind: 'loading' });
      const outcome = await adminStatus.list(which);
      if (!mounted.current || seq !== loadSeq.current) return;
      setLoading(undefined);
      if (outcome.kind === 'left') return;
      if (outcome.kind === 'notAdmin') {
        close();
        // The control that was pressed is gone, so focus goes to the new heading. On opening, focus
        // is there already or the reader has moved on, so the new heading is only announced.
        if (reason === 'open') announce(copy.notAvailable.title);
        else setFocusRequest({ target: 'heading', from });
        return;
      }
      // Refresh stays on screen whatever the answer. Only a web browser takes focus from it.
      if (reason === 'refresh' && Platform.OS === 'web') setFocusRequest({ target: 'refresh', from });
      if (outcome.kind === 'failed') {
        setView({ kind: 'failed' });
        if (reason === 'retry') {
          setRetries((count) => count + 1);
          setFocusRequest({ target: 'retry', from });
        }
        return;
      }
      wasAdmin.current = true;
      setOpened(true);
      setView({ kind: 'loaded', rows: outcome.requests, nextCursor: outcome.nextCursor });
      const count = outcome.requests.length;
      announce(count > 0 ? copy.shown(count, outcome.nextCursor !== undefined) : emptyText(which));
      if (reason === 'retry') setFocusRequest({ target: 'heading', from });
    },
    [announce, close],
  );

  useEffect(() => {
    mounted.current = true;
    void load('pending', 'open');
    return () => {
      mounted.current = false;
    };
  }, [load]);

  function changeFilter(next: QueueFilter) {
    filterRef.current = next;
    setFilter(next);
    setMessages(keptUncertain);
    void load(next, 'filter');
  }

  function refresh() {
    setMessages(keptUncertain);
    void load(filterRef.current, 'refresh');
  }

  async function loadMore() {
    if (view.kind !== 'loaded' || view.nextCursor === undefined || more.busy) return;
    const seq = loadSeq.current;
    const from = pressedFrom();
    const known = new Set(view.rows.map((row) => row.uid));
    setMore({ busy: true, failed: false });
    setSpoken('');
    const outcome = await adminStatus.list(filterRef.current, { cursor: view.nextCursor });
    if (!mounted.current || seq !== loadSeq.current) return;
    if (outcome.kind === 'left') return;
    if (outcome.kind === 'notAdmin') {
      close();
      setFocusRequest({ target: 'heading', from });
      return;
    }
    if (outcome.kind === 'failed') {
      setMore({ busy: false, failed: true });
      if (Platform.OS === 'web') setFocusRequest({ target: 'more', from });
      return;
    }
    const added = outcome.requests.filter((row) => !known.has(row.uid));
    setMore({ busy: false, failed: false });
    setView((current) =>
      current.kind === 'loaded' ? { kind: 'loaded', rows: [...current.rows, ...added], nextCursor: outcome.nextCursor } : current,
    );
    announce(copy.moreShown(added.length));
    // With nothing new to show, the last request is where the reader had got to.
    const next = added[0] ?? view.rows.at(-1);
    if (next) setFocusRequest({ target: 'email', uid: next.uid, from });
  }

  function setRowBusy(uid: string, action?: DecisionAction) {
    const next = { ...busyRef.current };
    if (action) next[uid] = action;
    else delete next[uid];
    busyRef.current = next;
    setBusy(busyRef.current);
  }

  // Sends one decision for one row, once. Only that row waits (R5); nothing resends it (R4).
  async function decide(row: AccessRequestItem, action: DecisionAction) {
    if (busyRef.current[row.uid]) return;
    const from = pressedFrom();
    setRowBusy(row.uid, action);
    const outcome = await adminStatus.decide({ uid: row.uid, action, version: row.version });
    setRowBusy(row.uid);
    // Two rows can wait at once, so one answer may arrive after another closed the queue (R7).
    if (!mounted.current || closed.current) return;
    setConfirming((open) => (open?.uid === row.uid ? undefined : open));
    settle(row, action, outcome, from);
  }

  function settle(row: AccessRequestItem, action: DecisionAction, outcome: DecisionOutcome, from: PressedFrom) {
    const alertAndReload = (text: string, uncertain?: Pick<Message, 'body' | 'uncertain'>) => {
      say({ tone: 'alert', uid: row.uid, text, ...uncertain });
      setFocusRequest({ target: 'message', from });
      void load(filterRef.current, 'reload');
    };
    switch (outcome.kind) {
      case 'decided': {
        const { state, version } = outcome;
        setView((current) =>
          current.kind === 'loaded'
            ? { ...current, rows: current.rows.map((each) => (each.uid === row.uid ? { ...each, state, version } : each)) }
            : current,
        );
        const done = action === 'approve' ? (row.state === 'denied' ? copy.done.approveAgain : copy.done.approve) : copy.done[action];
        say({ tone: 'done', uid: row.uid, text: done(row.email) });
        setFocusRequest({ target: 'status', uid: row.uid, from });
        return;
      }
      case 'conflict':
        return alertAndReload(copy.conflict);
      case 'uncertain':
        return alertAndReload(copy.uncertain.title(row.email), { body: copy.uncertain.body, uncertain: true });
      case 'notFound':
        return alertAndReload(copy.notFound(row.email));
      case 'beingDeleted':
        return alertAndReload(copy.beingDeleted(row.email));
      case 'rejected':
        say({ tone: 'alert', uid: row.uid, text: copy.rejected(row.email) });
        setFocusRequest({ target: 'message', from });
        return;
      case 'notAdmin':
        close();
        setFocusRequest({ target: 'heading', from });
        return;
      case 'left':
        return;
    }
  }

  function openConfirmation(row: AccessRequestItem, action: Confirming['action']) {
    setConfirming({ uid: row.uid, action });
    // Web focuses the labelled group; iOS and Android read its question.
    setFocusRequest({ target: Platform.OS === 'web' ? 'group' : 'question', uid: row.uid });
  }

  function cancelConfirmation(row: AccessRequestItem) {
    setConfirming(undefined);
    setFocusRequest({ target: 'opener', uid: row.uid });
  }

  // Before the first 200 the page uses the access screen's words, which name no admin page.
  const waiting = opened ? copy.loading : accessCopy.checking.status;
  const failure = opened ? copy.loadError : checkFailed;

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          <AdminBackLink />
          <PageHeader
            title={title}
            intro={notAvailable ? (view.lost ? copy.notAvailable.lost : copy.notAvailable.body) : opened ? copy.intro : undefined}
            headingRef={heading}
          />
          <PoliteAnnouncement text={spoken} />
          {opened && !notAvailable ? (
            <View style={[styles.controls, mode === 'wide' && styles.controlsWide]}>
              <FilterGroup current={filter} onChange={changeFilter} />
              <Button
                ref={refreshButton}
                label={loading === 'refresh' ? copy.refreshBusy : copy.refresh}
                tone="secondary"
                busy={loading === 'refresh'}
                announceLabel
                onPress={refresh}
              />
            </View>
          ) : null}
          {messages.map((message, index) => (
            <View
              key={message.id}
              ref={index === messages.length - 1 ? newestMessage : undefined}
              {...focusableFromCode}
              testID="admin-message"
            >
              {message.tone === 'done' ? (
                <Notice kind="standard" title={message.text} />
              ) : (
                <Banner tone="error" title={message.text}>{message.body}</Banner>
              )}
            </View>
          ))}
          {view.kind === 'loading' ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.accent} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <StatusText announcement={waiting}>{waiting}</StatusText>
            </View>
          ) : null}
          {view.kind === 'failed' ? (
            <>
              <Banner key={retries} tone="error" title={failure.title}>
                {failure.body}
              </Banner>
              <View style={pageStyles.actions}>
                <Button
                  ref={retryButton}
                  label={loading === 'retry' ? failure.busy : failure.action}
                  busy={loading === 'retry'}
                  announceLabel
                  onPress={() => void load(filterRef.current, 'retry')}
                />
              </View>
            </>
          ) : null}
          {view.kind === 'loaded' && view.rows.length === 0 ? (
            <Text style={styles.empty} testID="admin-empty">
              {emptyText(filter)}
            </Text>
          ) : null}
          {view.kind === 'loaded' && view.rows.length > 0 ? (
            <>
              <RequestList
                rows={view.rows}
                busy={busy}
                confirming={confirming}
                onDecide={(row, action) => void decide(row, action)}
                onConfirmOpen={openConfirmation}
                onConfirmCancel={cancelConfirmation}
                refFor={refFor}
              />
              {more.failed ? <AlertText>{copy.loadMoreError}</AlertText> : null}
              {view.nextCursor !== undefined ? (
                <View style={pageStyles.actions}>
                  <Button
                    ref={moreButton}
                    label={more.busy ? copy.loadMoreBusy : copy.loadMore}
                    tone="secondary"
                    busy={more.busy}
                    announceLabel
                    onPress={() => void loadMore()}
                  />
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const checkFailed = {
  title: accessCopy.error.bannerTitle,
  body: accessCopy.error.bannerBody,
  action: accessCopy.error.action,
  busy: accessCopy.error.busy,
};

// The filter decides the empty words: the client can't tell whether other filters have rows.
function emptyText(filter: QueueFilter) {
  return filter === 'pending' || filter === 'all' ? copy.emptyQueue : copy.emptyFilter;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: layout.pageMaxWidth, alignSelf: 'center', gap: spacing[5], paddingVertical: spacing[4] },
  controls: { gap: spacing[3], alignItems: 'flex-start' },
  controlsWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  empty: { ...typography.lead, color: palette.muted },
});
