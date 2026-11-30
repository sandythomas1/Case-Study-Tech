import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { signOutGoogle } from '../../auth/GoogleButton';
import { session } from '../../auth/runtime';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { AlertText, BodyText, type FocusTarget } from '../../components/Page';
import { PreviewScreen } from '../../components/PreviewScreen';

const dialogTitle = 'Delete your account?';
const deletionFailed = "We couldn't confirm your deletion request. Check your connection and try again.";

async function forgetGoogleChoice() {
  try {
    await signOutGoogle();
  } catch {
    // Local credentials are already cleared, so protected screens stay closed.
  }
}

export default function Account() {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signedIn = state.status === 'authenticated';
  const deleteButton = useRef<FocusTarget>(null);

  useEffect(() => {
    if (!signedIn) setConfirming(false);
  }, [signedIn]);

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
      if (session.state.status === 'authenticated') setError(deletionFailed);
      else await forgetGoogleChoice();
    } finally {
      setBusy(false);
    }
  }

  const confirmation = (
    <Dialog
      visible={confirming && signedIn}
      title={dialogTitle}
      confirmLabel={busy ? 'Requesting deletion…' : 'Delete my account'}
      confirmTone="danger"
      onConfirm={() => void requestDeletion()}
      onCancel={() => setConfirming(false)}
      busy={busy}
      // Focus returns to Delete account, unless the session ended and this screen is going away.
      returnFocusTo={signedIn ? deleteButton : undefined}
    >
      <BodyText>
        Your account and saved scores will be permanently deleted within 30 days. This can&apos;t be undone.
        You&apos;ll be signed out right away.
      </BodyText>
      {error ? <AlertText>{error}</AlertText> : null}
    </Dialog>
  );

  return (
    <PreviewScreen title="Account" actions={<>
      {error && !confirming ? <AlertText>{error}</AlertText> : null}
      <Button label="Sign out" tone="quiet" onPress={() => void signOut()} />
      <Button ref={deleteButton} label="Delete account" tone="danger" onPress={() => setConfirming(true)} />
      {confirmation}
    </>}>
      You are signed in with your Google account. You can sign out on this device or ask to delete your account and saved scores.
    </PreviewScreen>
  );
}
