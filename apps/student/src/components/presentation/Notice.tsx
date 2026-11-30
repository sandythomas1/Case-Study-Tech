import { Banner } from '../Banner';

export type NoticeKind = 'standard' | 'content';

type NoticeProps = {
  // standard: neutral guidance on sage. content: a notice about what a scenario contains (the
  // crisis scenario), drawn in amber so it stands out. Both are information, never an interruption.
  kind: NoticeKind;
  title: string;
  children?: string;
};

// A notice is a Banner with the information role, so it is announced politely like every other
// status. Only the colours and icon differ.
export function Notice({ kind, title, children }: NoticeProps) {
  return (
    <Banner tone="info" appearance={kind === 'content' ? 'warning' : 'success'} title={title}>
      {children}
    </Banner>
  );
}
