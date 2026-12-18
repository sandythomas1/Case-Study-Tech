import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PoliteAnnouncement } from '../access/arrival';
import { documentTitle } from '../access/copy';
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
import { AdminBackLink, FilterGroup } from './QueueControls';
import { RequestList, type Confirming, type RowRefKey } from './RequestList';
import { adminStatus } from './runtime';

type QueueView =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'loaded'; rows: AccessRequestItem[]; nextCursor?: string }
  // `lost`: this account was the admin earlier on this page and no longer is (R7).
  | { kind: 'notAvailable'; lost: boolean };

// The one message slot: a polite success, or an alert. A new `id` is a new announcement.
type Message = { id: number; tone: 'done' | 'alert'; text: string };

type FocusRequest =
  | { target: 'heading' | 'message' | 'retry' }
  | { target: RowRefKey; uid: string };

type LoadReason = 'open' | 'filter' | 'refresh' | 'retry' | 'reload';

// The admin's access-request queue (#76): filter, review and decide access requests. Only the
// server's 200 shows it; a 403 `not_authorized` closes it at once. Names and emails are shown as
// text only: never logged, stored on the device or put in an address (R9).
// The queue belongs to one sign-in: sign-out or another account drops its rows and late answers.
export function AccessRequestsScreen() {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  return state.status === 'authenticated' ? <Queue key={state.account} /> : null;
}

function Queue() {
  const takeArrivalFocus = useContext(ArrivalFocus);
  const mode = useLayoutMode();
  const heading = useRef<FocusTarget>(null);
  const messageRef = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);
  const rowNodes = useRef(new Map<string, Partial<Record<RowRefKey, FocusTarget | null>>>());
  const mounted = useRef(false);
  // Only the newest page-1 load may change the list; a newer one drops older answers.
  const loadSeq = useRef(0);
  const filterRef = useRef<QueueFilter>('pending');
  const hadQueue = useRef(false);
  // Set once the server said this account is not the admin. Nothing reopens the queue after that.
  const closed = useRef(false);
  const busyRef = useRef<Record<string, DecisionAction>>({});
  const messageId = useRef(0);

  const [view, setView] = useState<QueueView>({ kind: 'loading' });
  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState<Record<string, DecisionAction>>({});
  const [confirming, setConfirming] = useState<Confirming>();
  const [loading, setLoading] = useState<LoadReason>();
  const [retries, setRetries] = useState(0);
  const [more, setMore] = useState<{ busy: boolean; failed: boolean }>({ busy: false, failed: false });
  const [focusRequest, setFocusRequest] = useState<FocusRequest>();
  // What the web's live region says. iOS and Android announce directly.
  const [spoken, setSpoken] = useState('');

  const notAvailable = view.kind === 'notAvailable';
  const title = notAvailable ? copy.notAvailable.title : copy.title;
  useDocumentTitle(documentTitle(title));

  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);

  // Focus moves once the screen shows its new state, so the target exists.
  useEffect(() => {
    if (!focusRequest) return;
    if ('uid' in focusRequest) moveFocus(rowNodes.current.get(focusRequest.uid)?.[focusRequest.target] ?? null);
    else if (focusRequest.target === 'heading') moveFocus(heading.current);
    else if (focusRequest.target === 'message') moveFocus(messageRef.current);
    else moveFocus(retryButton.current);
  }, [focusRequest]);

  const refFor = useCallback(
    (uid: string, key: RowRefKey) => (node: FocusTarget | null) => {
      const nodes = rowNodes.current.get(uid) ?? {};
      nodes[key] = node;
      rowNodes.current.set(uid, nodes);
    },
    [],
  );

  const say = (tone: Message['tone'], text: string) => setMessage({ id: ++messageId.current, tone, text });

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
    setMessage(undefined);
    setLoading(undefined);
    setMore({ busy: false, failed: false });
    setView({ kind: 'notAvailable', lost: hadQueue.current });
  }, []);

  // Loads page 1 of `which`. Rows clear meanwhile, so nothing stale stays visible; a retry keeps
  // the error on screen until its answer arrives.
  const load = useCallback(
    async (which: QueueFilter, reason: LoadReason) => {
      const seq = ++loadSeq.current;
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
        // The control that was pressed is gone, so focus goes to the new heading.
        if (reason !== 'open') setFocusRequest({ target: 'heading' });
        return;
      }
      if (outcome.kind === 'failed') {
        setView({ kind: 'failed' });
        if (reason === 'retry') {
          setRetries((count) => count + 1);
          setFocusRequest({ target: 'retry' });
        }
        return;
      }
      hadQueue.current = true;
      setView({ kind: 'loaded', rows: outcome.requests, nextCursor: outcome.nextCursor });
      const count = outcome.requests.length;
      announce(count > 0 ? copy.shown(count, outcome.nextCursor !== undefined) : emptyText(which));
      if (reason === 'retry') setFocusRequest({ target: 'heading' });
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
    setMessage(undefined);
    void load(next, 'filter');
  }

  function refresh() {
    setMessage(undefined);
    void load(filterRef.current, 'refresh');
  }

  async function loadMore() {
    if (view.kind !== 'loaded' || view.nextCursor === undefined || more.busy) return;
    const seq = loadSeq.current;
    const known = new Set(view.rows.map((row) => row.uid));
    setMore({ busy: true, failed: false });
    setSpoken('');
    const outcome = await adminStatus.list(filterRef.current, { cursor: view.nextCursor });
    if (!mounted.current || seq !== loadSeq.current) return;
    if (outcome.kind === 'left') return;
    if (outcome.kind === 'notAdmin') {
      close();
      setFocusRequest({ target: 'heading' });
      return;
    }
    if (outcome.kind === 'failed') {
      setMore({ busy: false, failed: true });
      return;
    }
    const added = outcome.requests.filter((row) => !known.has(row.uid));
    setMore({ busy: false, failed: false });
    setView((current) =>
      current.kind === 'loaded' ? { kind: 'loaded', rows: [...current.rows, ...added], nextCursor: outcome.nextCursor } : current,
    );
    announce(copy.moreShown(added.length));
    if (added[0]) setFocusRequest({ target: 'email', uid: added[0].uid });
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
    setRowBusy(row.uid, action);
    const outcome = await adminStatus.decide({ uid: row.uid, action, version: row.version });
    setRowBusy(row.uid);
    // Two rows can wait at once, so one answer may arrive after another closed the queue (R7).
    if (!mounted.current || closed.current) return;
    setConfirming((open) => (open?.uid === row.uid ? undefined : open));
    settle(row, action, outcome);
  }

  function settle(row: AccessRequestItem, action: DecisionAction, outcome: DecisionOutcome) {
    const alertAndReload = (text: string) => {
      say('alert', text);
      setFocusRequest({ target: 'message' });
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
        say('done', done(row.email));
        setFocusRequest({ target: 'status', uid: row.uid });
        return;
      }
      case 'conflict':
        return alertAndReload(copy.conflict);
      case 'uncertain':
        return alertAndReload(copy.uncertain(row.email));
      case 'notFound':
        return alertAndReload(copy.notFound);
      case 'beingDeleted':
        return alertAndReload(copy.beingDeleted(row.email));
      case 'rejected':
        say('alert', copy.rejected(row.email));
        setFocusRequest({ target: 'message' });
        return;
      case 'notAdmin':
        close();
        setFocusRequest({ target: 'heading' });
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

  return (
    <SafeAreaView style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          <AdminBackLink />
          <PageHeader
            title={title}
            intro={notAvailable ? (view.lost ? copy.notAvailable.lost : copy.notAvailable.body) : copy.intro}
            headingRef={heading}
          />
          <PoliteAnnouncement text={spoken} />
          {notAvailable ? null : (
            <>
              <View style={[styles.controls, mode === 'wide' && styles.controlsWide]}>
                <FilterGroup current={filter} onChange={changeFilter} />
                <Button
                  label={loading === 'refresh' ? copy.refreshBusy : copy.refresh}
                  tone="secondary"
                  busy={loading === 'refresh'}
                  announceLabel
                  onPress={refresh}
                />
              </View>
              {message ? (
                <View ref={messageRef} {...focusableFromCode} testID="admin-message">
                  {message.tone === 'done' ? (
                    <Notice key={message.id} kind="standard" title={message.text} />
                  ) : (
                    <Banner key={message.id} tone="error" title={message.text} />
                  )}
                </View>
              ) : null}
              {view.kind === 'loading' ? (
                <View style={styles.loading}>
                  <ActivityIndicator color={colors.accent} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                  <StatusText announcement={copy.loading}>{copy.loading}</StatusText>
                </View>
              ) : null}
              {view.kind === 'failed' ? (
                <>
                  <Banner key={retries} tone="error" title={copy.loadError.title}>
                    {copy.loadError.body}
                  </Banner>
                  <View style={pageStyles.actions}>
                    <Button
                      ref={retryButton}
                      label={loading === 'retry' ? copy.loadError.busy : copy.loadError.action}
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
                    heading={copy.filters[filter]}
                    mode={mode}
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
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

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
