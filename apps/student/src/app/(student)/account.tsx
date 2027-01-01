import { AccountActions } from '../../account/AccountActions';
import { AdminEntry } from '../../admin/AdminEntry';
import { PreviewScreen } from '../../components/PreviewScreen';

export default function Account() {
  return (
    <PreviewScreen title="Account" actions={<><AdminEntry /><AccountActions /></>}>
      You are signed in with your Google account. You can sign out on this device or ask to delete your account and saved scores.
    </PreviewScreen>
  );
}
