import { useId, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button } from '../components/Button';
import { focusableFromCode, type FocusTarget } from '../components/foundation';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { AccessRequestItem, DecisionAction, RequestState } from './api';
import { adminCopy as copy } from './copy';
import { requestedTime } from './format';

// What a row's buttons do: approve or approve again send at once; deny and revoke ask first.
export type RowAction = 'approve' | 'deny' | 'revoke';
export type Confirming = { uid: string; action: 'deny' | 'revoke' };
export type RowRefKey = 'email' | 'status' | 'opener' | 'group' | 'question';
type RefFor = (uid: string, key: RowRefKey) => (node: FocusTarget | null) => void;

type RowProps = {
  row: AccessRequestItem;
  // The action this row is sending, if any. Only this row's buttons wait (R5).
  busy?: DecisionAction;
  confirming?: Confirming['action'];
  onDecide(row: AccessRequestItem, action: DecisionAction): void;
  onConfirmOpen(row: AccessRequestItem, action: Confirming['action']): void;
  onConfirmCancel(row: AccessRequestItem): void;
  refFor: RefFor;
};

type RequestListProps = Omit<RowProps, 'row' | 'busy' | 'confirming'> & {
  rows: readonly AccessRequestItem[];
  busy: Readonly<Record<string, DecisionAction>>;
  confirming?: Confirming;
};

// Narrower than this, five columns are too cramped to read and an ordinary email breaks mid-word in
// the confirmation, so this list uses cards. Only this list: the page keeps the app's own breakpoint.
const TABLE_MIN_WIDTH = 1040;

// The requests: a table with a header row on the web when there is room for it, and one card per
// request with every value labelled by its column header everywhere else, so headers are never lost (R8).
export function RequestList({ rows, busy, confirming, ...handlers }: RequestListProps) {
  const { width } = useWindowDimensions();
  const rowProps = (row: AccessRequestItem): RowProps => ({
    row,
    busy: busy[row.uid],
    confirming: confirming?.uid === row.uid ? confirming.action : undefined,
    ...handlers,
  });
  if (Platform.OS === 'web' && width >= TABLE_MIN_WIDTH)
    return (
      <View role="table" aria-label={copy.title} style={styles.table} testID="admin-requests">
        <View role="row" style={[styles.tableRow, styles.headerRow]}>
          {columns.map((column) => (
            <View key={column} role="columnheader" style={[styles.cell, cellWidths[column]]}>
              <Text style={styles.columnHeader}>{copy.columns[column]}</Text>
            </View>
          ))}
        </View>
        {rows.map((row) => <TableRow key={row.uid} {...rowProps(row)} />)}
      </View>
    );
  return (
    <View role="list" aria-label={copy.title} style={styles.cards} testID="admin-requests">
      {rows.map((row) => <RequestCard key={row.uid} {...rowProps(row)} />)}
    </View>
  );
}

const columns = ['email', 'name', 'requested', 'status', 'actions'] as const;

function TableRow(props: RowProps) {
  const { row, refFor } = props;
  return (
    <View role="row" style={styles.tableRow} testID={`admin-request-${row.uid}`}>
      <View role="cell" style={[styles.cell, cellWidths.email]}>
        <Text ref={refFor(row.uid, 'email')} {...focusableFromCode} style={[styles.email, styles.wrapAnywhere]}>{row.email}</Text>
      </View>
      <View role="cell" style={[styles.cell, cellWidths.name]}>
        <NameText name={row.name} />
      </View>
      <View role="cell" style={[styles.cell, cellWidths.requested]}>
        <Text style={styles.value}>{requestedTime(row.requestedAt) ?? copy.noTime}</Text>
      </View>
      <View role="cell" style={[styles.cell, cellWidths.status]}>
        <StatusPill state={row.state} statusRef={refFor(row.uid, 'status')} />
      </View>
      <View role="cell" style={[styles.cell, cellWidths.actions]}>
        <RowControls {...props} />
      </View>
    </View>
  );
}

function RequestCard(props: RowProps) {
  const { row, refFor } = props;
  return (
    <View role="listitem" style={styles.card} testID={`admin-request-${row.uid}`}>
      <Text ref={refFor(row.uid, 'email')} role="heading" aria-level={2} {...focusableFromCode} style={[styles.cardEmail, styles.wrapAnywhere]}>
        {row.email}
      </Text>
      <Labelled label={copy.columns.name}>
        <NameText name={row.name} />
      </Labelled>
      <Labelled label={copy.columns.requested}>
        <Text style={styles.value}>{requestedTime(row.requestedAt) ?? copy.noTime}</Text>
      </Labelled>
      <Labelled label={copy.columns.status}>
        <StatusPill state={row.state} statusRef={refFor(row.uid, 'status')} />
      </Labelled>
      <RowControls {...props} />
    </View>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.labelled}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function NameText({ name }: { name: string }) {
  return name.trim() ? (
    <Text style={[styles.value, styles.name, styles.wrapAnywhere]}>{name}</Text>
  ) : (
    <Text style={[styles.value, styles.muted]}>{copy.noName}</Text>
  );
}

// The status word carries the meaning; the colour pair only repeats it.
function StatusPill({ state, statusRef }: { state: RequestState; statusRef(node: FocusTarget | null): void }) {
  return (
    <View style={[styles.pill, pillStyles[state]]}>
      <Text ref={statusRef} {...focusableFromCode} style={[styles.pillText, pillTextStyles[state]]}>
        {copy.state[state]}
      </Text>
    </View>
  );
}

function RowControls(props: RowProps) {
  return props.confirming ? <Confirmation {...props} action={props.confirming} /> : <RowActions {...props} />;
}

const busyLabels: Record<DecisionAction, string> = {
  approve: copy.actions.busyApprove,
  deny: copy.actions.busyDeny,
  revoke: copy.actions.busyRevoke,
};

function RowActions({ row, busy, onDecide, onConfirmOpen, refFor }: RowProps) {
  const button = (action: DecisionAction, label: string, tone: 'primary' | 'secondary' | 'quiet', onPress: () => void, opener = false) => {
    const shown = busy === action ? busyLabels[action] : label;
    return (
      <Button
        key={action}
        ref={opener ? refFor(row.uid, 'opener') : undefined}
        label={shown}
        tone={tone}
        busy={busy === action}
        disabled={busy !== undefined && busy !== action}
        announceLabel
        accessibilityLabel={copy.actionName(shown, row.email)}
        onPress={onPress}
      />
    );
  };
  return (
    <View style={styles.actions}>
      {row.state === 'pending'
        ? [
            button('approve', copy.actions.approve, 'primary', () => onDecide(row, 'approve')),
            button('deny', copy.actions.deny, 'quiet', () => onConfirmOpen(row, 'deny'), true),
          ]
        : null}
      {row.state === 'approved' ? button('revoke', copy.actions.revoke, 'quiet', () => onConfirmOpen(row, 'revoke'), true) : null}
      {row.state === 'denied' ? button('approve', copy.actions.approveAgain, 'secondary', () => onDecide(row, 'approve')) : null}
    </View>
  );
}

type KeyDown = { nativeEvent: { key: string }; preventDefault(): void };

// Deny and Revoke ask first, in place of the row's buttons: a group named by its question, which
// takes focus when it opens. Cancel, or Escape on web, closes it (R3, R8).
function Confirmation({ row, action, busy, onDecide, onConfirmCancel, refFor }: RowProps & { action: Confirming['action'] }) {
  const questionId = useId();
  const bodyId = useId();
  const words = action === 'deny' ? copy.confirmDeny : copy.confirmRevoke;
  const sending = busy === action;
  const onKeyDown =
    Platform.OS === 'web'
      ? (event: KeyDown) => {
          if (event.nativeEvent.key !== 'Escape' || sending) return;
          event.preventDefault();
          onConfirmCancel(row);
        }
      : undefined;
  return (
    <View
      ref={refFor(row.uid, 'group')}
      role="group"
      aria-labelledby={questionId}
      aria-describedby={bodyId}
      {...focusableFromCode}
      onKeyDown={onKeyDown}
      style={styles.confirm}
      testID="admin-confirmation"
    >
      <Text ref={refFor(row.uid, 'question')} nativeID={questionId} style={[styles.question, styles.wrapAnywhere]}>
        {words.question(row.email)}
      </Text>
      {/* The name is the account's own text, so it stays out of the app's sentences. */}
      <Labelled label={copy.columns.name}>
        <NameText name={row.name} />
      </Labelled>
      <Text nativeID={bodyId} style={styles.value}>{words.body}</Text>
      <View style={styles.actions}>
        <Button
          label={sending ? busyLabels[action] : words.confirm}
          tone="danger"
          busy={sending}
          announceLabel
          onPress={() => onDecide(row, action)}
        />
        <Button label={copy.cancel} tone="quiet" disabled={sending} onPress={() => onConfirmCancel(row)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  table: { borderWidth: 1, borderColor: palette.border, borderRadius: radii.notice, backgroundColor: palette.white, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: palette.border },
  headerRow: { borderTopWidth: 0, backgroundColor: palette.ivory },
  cell: { padding: spacing[3], gap: spacing[1] },
  columnHeader: { ...typography.meta, color: palette.ink },
  email: { ...typography.label, color: palette.ink },
  // Beside its label, a long name shrinks to the space left instead of running out of the card.
  name: { flexShrink: 1 },
  // Long addresses and names wrap at any character instead of overflowing (web only; native wraps by itself).
  wrapAnywhere: Platform.OS === 'web' ? ({ wordBreak: 'break-word', overflowWrap: 'anywhere' } as object) : {},
  value: { ...typography.body, color: palette.ink },
  muted: { color: palette.muted },
  cards: { gap: spacing[3] },
  card: { backgroundColor: palette.white, borderRadius: radii.notice, borderWidth: 1, borderColor: palette.border, padding: spacing[4], gap: spacing[2] },
  cardEmail: { ...typography.label, fontSize: 18, lineHeight: 24, color: palette.ink },
  labelled: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing[3], rowGap: spacing[1] },
  label: { ...typography.small, color: palette.muted, minWidth: 88 },
  pill: { alignSelf: 'flex-start', borderRadius: radii.pill, paddingHorizontal: spacing[2], paddingVertical: 2 },
  pillText: { ...typography.meta },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], paddingTop: spacing[1] },
  confirm: { gap: spacing[2], padding: spacing[3], borderRadius: radii.control, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.ivory },
  question: { ...typography.label, color: palette.ink },
});

const cellWidths = StyleSheet.create({
  email: { flexGrow: 3, flexShrink: 1, flexBasis: 0 },
  name: { flexGrow: 2, flexShrink: 1, flexBasis: 0 },
  requested: { flexGrow: 2, flexShrink: 1, flexBasis: 0 },
  status: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 96 },
  actions: { flexGrow: 3, flexShrink: 1, flexBasis: 0 },
});

// Existing palette pairs only, each already checked by the palette tests.
const pillStyles = StyleSheet.create({
  pending: { backgroundColor: palette.amber },
  approved: { backgroundColor: palette.sage },
  denied: { backgroundColor: palette.rose },
});

const pillTextStyles = StyleSheet.create({
  pending: { color: palette.amberInk },
  approved: { color: palette.tealDark },
  denied: { color: palette.red },
});
