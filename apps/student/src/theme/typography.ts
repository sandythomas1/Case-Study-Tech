import { Platform, type TextStyle } from 'react-native';
import { palette } from './palette';
import { fontNames } from './fonts';

// The type scale from docs/design/figma-reference/tokens-assets.md (Typography). Line heights and
// tracking are in points because React Native has no `em`; both still scale with the system text
// size, because no style here turns `allowFontScaling` off.

type PlatformName = typeof Platform.OS;

// On iOS and Android a family that failed to load falls back to the system font by itself. A browser
// would fall back to its default serif, so web names a sans-serif fallback.
function stack(family: string, os: PlatformName = Platform.OS) {
  return os === 'web' ? `"${family}", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` : family;
}

export const fontStack = { body: stack(fontNames.body), heading: stack(fontNames.heading) } as const;

// Tracking given in em in the reference, converted at each size.
const em = (value: number, size: number) => Math.round(value * size * 100) / 100;
const headingTracking = -0.025;

const heading = (fontSize: number, lineHeight: number, fontWeight: TextStyle['fontWeight'] = '700'): TextStyle => ({
  fontFamily: fontStack.heading,
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing: em(headingTracking, fontSize),
});

export const typography = {
  body: { fontFamily: fontStack.body, fontSize: 16, lineHeight: 23, fontWeight: '400' },
  lead: { fontFamily: fontStack.body, fontSize: 18, lineHeight: 28, fontWeight: '400' },
  intro: { fontFamily: fontStack.body, fontSize: 17, lineHeight: 25, fontWeight: '400' },
  label: { fontFamily: fontStack.body, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  button: { fontFamily: fontStack.body, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  // Short supporting lines under a control, such as the sign-in trust line (issue 164).
  small: { fontFamily: fontStack.body, fontSize: 14, lineHeight: 20, fontWeight: '400' },
  meta: { fontFamily: fontStack.body, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  // The reference asks for 800, a weight DM Sans is not loaded in, so the 700 face draws it.
  eyebrow: {
    fontFamily: fontStack.body,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: em(0.08, 13),
    color: palette.teal,
  },
  h1: heading(30, 35),
  h2: heading(19, 24),
  pageTitle: heading(36, 41),
  featureTitle: heading(38, 44),
  cardTitle: heading(26, 31),
  recoveryTitle: heading(27, 32),
  score: { fontFamily: fontStack.heading, fontSize: 56, lineHeight: 60, fontWeight: '800', letterSpacing: em(-0.05, 56) },
  brand: { fontFamily: fontStack.heading, fontSize: 18, lineHeight: 24, fontWeight: '600', letterSpacing: em(headingTracking, 18) },
} satisfies Record<string, TextStyle>;

export type TypeRole = keyof typeof typography;

// Mobile sizes, where the reference gives one. The page title differs by platform.
function compactOverrides(os: PlatformName): Partial<Record<TypeRole, TextStyle>> {
  const pageTitle = os === 'android' ? heading(27, 32) : heading(30, 35);
  return {
    intro: { fontSize: 15, lineHeight: 22 },
    pageTitle,
    featureTitle: heading(29, 34),
    cardTitle: heading(22, 27),
    recoveryTitle: heading(23, 28),
    score: { fontSize: 42, lineHeight: 46, letterSpacing: em(-0.05, 42) },
  };
}

// The style for a role in the stacked (mobile and narrow web) layout.
export function compactTypography(role: TypeRole, os: PlatformName = Platform.OS): TextStyle {
  return { ...typography[role], ...compactOverrides(os)[role] };
}

// The style for a role in the given layout mode.
export function typeFor(role: TypeRole, mode: 'wide' | 'stacked'): TextStyle {
  return mode === 'wide' ? typography[role] : compactTypography(role);
}
