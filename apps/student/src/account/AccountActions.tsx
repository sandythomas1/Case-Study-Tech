import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { signOutGoogle } from '../auth/GoogleButton';
import { session } from '../auth/runtime';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { AlertText, BodyText, type FocusTarget } from '../components/Page';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { accountCopy as copy } from './copy';

async function forgetGoogleChoice() {
  try {
    await signOutGoogle();
  } catch {
    // Local credentials are already cleared, so protected screens stay closed.
  }
}

type AccountActionsProps = {
  // stacked: the two buttons one under the other (the access screen). rows: the Account screen's
  // card, one row per action with a line that says what it does (reference *-27).
  layout?: 'stacked' | 'rows';
  // Told when the delete confirmation opens and closes, so a screen change can wait for it.
  onConfirmingChange?: (open: boolean) => void;
};

// Sign out and Delete account, with the delete confirmation. The Account tab and the access
// screen both use this one implementation, so the student can leave or delete in every state.
export function AccountActions({ layout = 'stacked', onConfirmingChange }: AccountActionsProps) {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const account = state.status === 'authenticated' ? state.account : undefined;
  const signedIn = account !== undefined;
  const deleteButton = useRef<FocusTarget>(null);

  // A sign-out, or a different account signing in, closes the confirmation and clears its message.
  useEffect(() => {
    setConfirming(false);
    setError('');
  }, [account]);

  const open = confirming && signedIn;
  useEffect(() => {
    onConfirmingChange?.(open);
  }, [open, onConfirmingChange]);

  async function signOut() {
    setError('');
    await session.signOut();
    await forgetGoogleChoice();
  }

  async function requestDeletion() {
    setBusy(true);
    setError('');
    try {
      await session.deleteAccount(true);
      await forgetGoogleChoice();
    } catch {
      // The session explains itself on Sign in when it ended; otherwise the student can retry here.
      if (session.state.status === 'authenticated') setError(copy.deletionFailed);
      else await forgetGoogleChoice();
    } finally {
      setBusy(false);
    }
  }

  const rows = layout === 'rows';
  const signOutButton = (
    <Button
      label={copy.signOut.action}
      tone={rows ? 'secondary' : 'quiet'}
      description={rows ? { id: 'account-sign-out-help', text: copy.signOut.helper } : undefined}
      onPress={() => void signOut()}
    />
  );
  const deleteAccountButton = (
    <Button
      ref={deleteButton}
      label={copy.deleteAccount.action}
      tone="danger"
      description={rows ? { id: 'account-delete-help', text: copy.deleteAccount.helper } : undefined}
      onPress={() => setConfirming(true)}
    />
  );

  return (
    <>
      {error && !confirming ? <AlertText>{error}</AlertText> : null}
      {rows ? (
        <View testID="account-rows" style={styles.card}>
          <ActionRow title={copy.signOut.title} helper={copy.signOut.helper} helperId="account-sign-out-help">
            {signOutButton}
          </ActionRow>
          <ActionRow title={copy.deleteAccount.title} helper={copy.deleteAccount.helper} helperId="account-delete-help" danger divided>
            {deleteAccountButton}
          </ActionRow>
        </View>
      ) : (
        <>
          {signOutButton}
          {deleteAccountButton}
        </>
      )}
      <Dialog
        visible={open}
        title={copy.dialog.title}
        confirmLabel={busy ? copy.dialog.busy : copy.dialog.confirm}
        confirmTone="danger"
        onConfirm={() => void requestDeletion()}
        onCancel={() => setConfirming(false)}
        busy={busy}
        // Focus returns to Delete account, unless the session ended and this screen is going away.
        returnFocusTo={signedIn ? deleteButton : undefined}
      >
        <BodyText>{copy.dialog.body}</BodyText>
        {error ? <AlertText>{error}</AlertText> : null}
      </Dialog>
    </>
  );
}

type ActionRowProps = {
  title: string;
  // What the action does. The button is described by it (Button `description`).
  helper: string;
  helperId: string;
  danger?: boolean;
  // Draws the divider above the row.
  divided?: boolean;
  children: ReactNode;
};

// One row of the Account card: the action's name and what it does, with its button at the end. On a
// narrow screen the button wraps under the words.
function ActionRow({ title, helper, helperId, danger = false, divided = false, children }: ActionRowProps) {
  return (
    <View style={[styles.row, divided && styles.divided]}>
      <View style={styles.words}>
        <Text style={[styles.title, danger && styles.dangerTitle]}>{title}</Text>
        <Text nativeID={helperId} style={styles.helper}>{helper}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.white, borderWidth: 1, borderColor: palette.border, borderRadius: radii.medium, overflow: 'hidden' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[4], padding: spacing[6] },
  divided: { borderTopWidth: 1, borderTopColor: palette.border },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: 220, gap: spacing[1] },
  title: { ...typography.lead, color: palette.ink },
  dangerTitle: { color: palette.red },
  helper: { ...typography.body, color: palette.muted },
});
