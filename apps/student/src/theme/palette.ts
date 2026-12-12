// Colour tokens from the Figma Make reference (#57), plus `inputBorder`, a darker edge for text
// fields and checkboxes, and the two neutrals of Google's sign-in button branding (issue 164).
// `border` is 1.4:1 on ivory, so it is decorative only and never marks the edge of a control.
// Every other colour in the app comes from this file.
export const palette = {
  ivory: '#F7F7F2',
  white: '#FFFFFF',
  ink: '#243D39',
  muted: '#52645F',
  teal: '#216653',
  tealDark: '#194F41',
  sage: '#E4EDE6',
  lavender: '#EDE9F5',
  purple: '#655384',
  border: '#CBD6CE',
  inputBorder: '#6F817A',
  amber: '#FAEDCF',
  amberInk: '#75551B',
  rose: '#F9E7E3',
  red: '#8C3B34',
  disabled: '#E2E7E2',
  // Google's neutral sign-in button: the label and the 1 px edge.
  googleInk: '#1F1F1F',
  googleEdge: '#747775',
} as const;

export type PaletteToken = keyof typeof palette;

// The translucent layer behind a dialog. It carries no text, so it has no contrast pair.
export const scrim = '#00000077';

// Shadow tints. Shadows carry no text or meaning, so they have no contrast pair.
export const shadowTints = { ink: palette.ink, black: '#000000' } as const;

// The client avatar's colours (tokens-assets.md, Avatars). The art is decorative and carries no
// text, so these have no contrast pairs. One colourway per scenario card tone.
export const avatarColours = {
  shared: {
    ring: palette.sage,
    skin: '#D99B77',
    neck: '#C98D6B',
    eyes: palette.ink,
    mouth: '#794B3A',
    badge: palette.teal,
    badgeMark: palette.white,
    dot: palette.lavender,
  },
  sage: { background: '#CFE3D5', clothing: '#655384', hair: '#8C5D45' },
  lavender: { background: '#D6CDE6', clothing: '#7A658D', hair: '#A97856' },
  amber: { background: '#F5DDB6', clothing: '#526B61', hair: '#704A35' },
} as const;

// The four colours of Google's G mark on the sign-in button. The mark is a logo and carries no text,
// so these have no contrast pairs; the button's label names it.
export const googleMarkColours = {
  red: '#EA4335',
  blue: '#4285F4',
  yellow: '#FBBC05',
  green: '#34A853',
} as const;

// A #RRGGBB colour with an alpha channel, as #RRGGBBAA. Alpha is 0 to 1.
export function withAlpha(hex: string, alpha: number) {
  const clamped = Math.min(1, Math.max(0, alpha));
  const channel = Math.round(clamped * 255).toString(16).toUpperCase().padStart(2, '0');
  return `${hex.slice(0, 7)}${channel}`;
}

// WCAG 2.2 AA: 1.4.3 for text, 1.4.11 for control boundaries and focus indicators.
export const contrastThresholds = { text: 4.5, ui: 3 } as const;

export type ContrastPair = {
  foreground: PaletteToken;
  background: PaletteToken;
  kind: keyof typeof contrastThresholds;
  use: string;
};

// Every foreground/background pair the components draw. tests/palette.test.ts fails the build
// when any pair falls below its threshold, so add a pair here whenever a component adds one.
export const contrastPairs: readonly ContrastPair[] = [
  { foreground: 'ink', background: 'ivory', kind: 'text', use: 'headings, field and checkbox labels, timer' },
  { foreground: 'muted', background: 'ivory', kind: 'text', use: 'body text, hints, timer label' },
  { foreground: 'ink', background: 'white', kind: 'text', use: 'dialog title, text typed into a field' },
  { foreground: 'muted', background: 'white', kind: 'text', use: 'dialog body, tab labels, placeholder text in a field' },
  { foreground: 'white', background: 'teal', kind: 'text', use: 'primary button and link labels' },
  { foreground: 'white', background: 'tealDark', kind: 'text', use: 'pressed primary button and link labels' },
  { foreground: 'white', background: 'red', kind: 'text', use: 'danger button label' },
  { foreground: 'white', background: 'ink', kind: 'text', use: 'pressed danger button label' },
  { foreground: 'teal', background: 'white', kind: 'text', use: 'quiet button label, score label pill' },
  { foreground: 'teal', background: 'sage', kind: 'text', use: 'pressed quiet button label, success banner label and icon, focus ring on the selected tab, sage scenario card eyebrow' },
  { foreground: 'tealDark', background: 'sage', kind: 'text', use: 'secondary button label, selected tab label, category letter badge' },
  { foreground: 'tealDark', background: 'border', kind: 'text', use: 'pressed secondary button label' },
  { foreground: 'muted', background: 'disabled', kind: 'text', use: 'unavailable button label' },
  { foreground: 'red', background: 'ivory', kind: 'text', use: 'error messages, field error edge' },
  { foreground: 'red', background: 'white', kind: 'text', use: 'error messages inside a dialog' },
  { foreground: 'ink', background: 'sage', kind: 'text', use: 'notices, preview title, success banner, timer, scenario card, score hero' },
  { foreground: 'muted', background: 'sage', kind: 'text', use: 'preview notice body, timer label, score maximum' },
  { foreground: 'ink', background: 'lavender', kind: 'text', use: 'information banner, lavender scenario card' },
  { foreground: 'purple', background: 'lavender', kind: 'text', use: 'information banner label and icon, lavender scenario card eyebrow' },
  { foreground: 'ink', background: 'amber', kind: 'text', use: 'warning banner, content notice, amber scenario card' },
  { foreground: 'amberInk', background: 'amber', kind: 'text', use: 'warning banner label and icon, amber scenario card eyebrow' },
  { foreground: 'ink', background: 'rose', kind: 'text', use: 'error banner' },
  { foreground: 'red', background: 'rose', kind: 'text', use: 'error banner label' },
  { foreground: 'teal', background: 'ivory', kind: 'ui', use: 'focus ring, button edges, checked checkbox' },
  { foreground: 'teal', background: 'white', kind: 'ui', use: 'focus ring and button edges inside a dialog and on the tab bar' },
  { foreground: 'inputBorder', background: 'ivory', kind: 'ui', use: 'text field and checkbox edges' },
  { foreground: 'inputBorder', background: 'white', kind: 'ui', use: 'text field edge against its own fill' },
  { foreground: 'white', background: 'teal', kind: 'ui', use: 'check mark on a checked checkbox' },
  { foreground: 'teal', background: 'lavender', kind: 'ui', use: 'quiet button edge and focus ring on a lavender scenario card' },
  { foreground: 'teal', background: 'amber', kind: 'ui', use: 'quiet button edge and focus ring on an amber scenario card' },
  { foreground: 'white', background: 'ink', kind: 'ui', use: 'focus ring on the keep-your-report card (#38)' },
  { foreground: 'muted', background: 'lavender', kind: 'text', use: 'evidence quotes on the next-steps card (#38)' },
  { foreground: 'red', background: 'white', kind: 'ui', use: 'shield on the support resources card (#38)' },
  { foreground: 'teal', background: 'rose', kind: 'ui', use: 'focus ring near the safety banner (#38)' },
  { foreground: 'ink', background: 'white', kind: 'ui', use: 'shield on the no-safety-result card (#38)' },
  { foreground: 'googleInk', background: 'white', kind: 'text', use: 'Sign in with Google label' },
  { foreground: 'googleInk', background: 'ivory', kind: 'text', use: 'pressed Sign in with Google label' },
  { foreground: 'googleEdge', background: 'white', kind: 'ui', use: 'Sign in with Google edge' },
];
