// Why Google sign-in can't be used. unreachable: Google didn't answer (a failed sign-in on iOS and
// Android, a script that didn't load on the web). unavailable: this build has no Google client set
// up, which the web build knows as soon as it opens.
export type GoogleProblem = 'unreachable' | 'unavailable';

// The props both platform versions of GoogleButton take, so the panel uses one shape.
export type GoogleButtonProps = {
  // nonce: this attempt's one-time value, sent with the credential (web only until Issue 248).
  onCredential(credential: string, nonce?: string): void;
  onError(problem: GoogleProblem): void;
  // The student asked to try loading Google sign-in again (web only; iOS and Android retry by
  // pressing the Google button itself).
  onRetry(): void;
  // The sign-in is finishing; the button shows it and can't be pressed.
  busy: boolean;
};
