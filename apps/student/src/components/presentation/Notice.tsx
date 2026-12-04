import { Banner } from '../Banner';

export type NoticeKind = 'standard' | 'neutral' | 'content';

type NoticeProps = {
  // standard: guidance or a confirmation on sage, with a tick. neutral: the same sage without the
  // tick, for news that is not a success, such as "Still waiting for approval." content: a notice
  // about what a scenario contains (the crisis scenario), drawn in amber so it stands out. All three
  // are information, never an interruption.
  kind: NoticeKind;
  title: string;
  children?: string;
};

// A notice is a Banner with the information role, so it is announced politely like every other
// status. Only the colours and icon differ.
export function Notice({ kind, title, children }: NoticeProps) {
  return (
    <Banner
      tone="info"
      appearance={kind === 'content' ? 'warning' : 'success'}
      icon={kind === 'neutral' ? 'sparkle' : undefined}
      title={title}
    >
      {children}
    </Banner>
  );
}
