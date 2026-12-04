import { Platform } from 'react-native';
import { elevationFor, shadowTokens } from '../../src/theme/elevation';
import { layout, layoutModeFor } from '../../src/theme/layout';
import { radii } from '../../src/theme/radii';
import { spacing } from '../../src/theme/spacing';
import { compactTypography, fontStack, typography } from '../../src/theme/typography';

describe('typography (tokens-assets.md, Typography)', () => {
  it('sets body, lead, intro, meta and eyebrow text in DM Sans', () => {
    expect(typography.body).toMatchObject({ fontFamily: fontStack.body, fontSize: 16, fontWeight: '400', lineHeight: 23 });
    expect(typography.lead).toMatchObject({ fontFamily: fontStack.body, fontSize: 18, lineHeight: 28 });
    expect(typography.intro).toMatchObject({ fontFamily: fontStack.body, fontSize: 17 });
    expect(typography.meta).toMatchObject({ fontFamily: fontStack.body, fontSize: 13, fontWeight: '700' });
    expect(typography.small).toMatchObject({ fontFamily: fontStack.body, fontSize: 14, lineHeight: 20, fontWeight: '400' });
    expect(typography.eyebrow).toMatchObject({
      fontFamily: fontStack.body,
      fontSize: 13,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 1.04,
    });
  });

  it('sets headings, scores and the brand in Manrope with the reference tracking', () => {
    expect(typography.h1).toMatchObject({ fontFamily: fontStack.heading, fontSize: 30, lineHeight: 35, letterSpacing: -0.75 });
    expect(typography.h2).toMatchObject({ fontFamily: fontStack.heading, fontSize: 19, lineHeight: 24 });
    expect(typography.pageTitle).toMatchObject({ fontSize: 36 });
    expect(typography.featureTitle).toMatchObject({ fontSize: 38 });
    expect(typography.cardTitle).toMatchObject({ fontSize: 26 });
    expect(typography.recoveryTitle).toMatchObject({ fontSize: 27 });
    expect(typography.score).toMatchObject({ fontFamily: fontStack.heading, fontSize: 56, fontWeight: '800', letterSpacing: -2.8 });
    expect(typography.brand).toMatchObject({ fontFamily: fontStack.heading, fontSize: 18, fontWeight: '600' });
  });

  it('uses the smaller mobile sizes in the stacked layout', () => {
    expect(compactTypography('intro')).toMatchObject({ fontSize: 15 });
    expect(compactTypography('featureTitle')).toMatchObject({ fontSize: 29 });
    expect(compactTypography('cardTitle')).toMatchObject({ fontSize: 22 });
    expect(compactTypography('recoveryTitle')).toMatchObject({ fontSize: 23 });
    expect(compactTypography('score')).toMatchObject({ fontSize: 42, letterSpacing: -2.1 });
    expect(compactTypography('body')).toEqual(typography.body);
  });

  it.each([
    ['ios', 30],
    ['android', 27],
    ['web', 30],
  ] as const)('sizes the page title for %s at %p in the stacked layout', (os, size) => {
    expect(compactTypography('pageTitle', os)).toMatchObject({ fontSize: size });
  });

  it('never turns off system text scaling', () => {
    for (const style of Object.values(typography)) expect(style).not.toHaveProperty('allowFontScaling');
  });

  it('names the bundled families on native and adds a sans-serif fallback on web', () => {
    expect(fontStack.body).toMatch(/DM Sans/);
    expect(fontStack.heading).toMatch(/Manrope/);
    if (Platform.OS === 'web') expect(fontStack.body).toMatch(/sans-serif$/);
  });
});

describe('spacing', () => {
  it('is a 4 px scale', () => {
    expect(spacing).toEqual({ 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 10: 40, 12: 48 });
    for (const value of Object.values(spacing)) expect(value % 4).toBe(0);
  });
});

describe('radii', () => {
  it('matches the reference radii', () => {
    expect(radii).toEqual({ badge: 10, control: 12, notice: 16, medium: 20, card: 24, hero: 28, pill: 99 });
  });
});

describe('layout', () => {
  it('holds the reference page, header, control and dialog sizes', () => {
    expect(layout).toEqual({
      pageMaxWidth: 1120,
      pagePadding: { wide: { top: 48, sides: 40 }, stacked: { top: 26, sides: 18 } },
      header: { web: 72, session: { wide: 66, stacked: 62 }, mobileTopBar: 58 },
      tabBar: { ios: 78, android: 76 },
      minControl: { button: 48, option: 52, tab: 44, iconButton: { web: 42, ios: 44, android: 48 } },
      dialog: { maxWidth: 460, padding: 32 },
      focusCard: { maxWidth: 480, noteMaxWidth: 560 },
      wideBreakpoint: 700,
    });
  });

  it.each([
    ['web', 1280, 'wide'],
    ['web', 700, 'wide'],
    ['web', 699, 'stacked'],
    ['web', 390, 'stacked'],
    ['ios', 1024, 'stacked'],
    ['android', 900, 'stacked'],
  ] as const)('on %s at %p px wide uses the %s layout', (os, width, mode) => {
    expect(layoutModeFor(os, width)).toBe(mode);
  });

  it('treats an unknown width as stacked', () => {
    expect(layoutModeFor('web', Number.NaN)).toBe('stacked');
  });
});

describe('elevation', () => {
  it('records the reference shadows', () => {
    expect(shadowTokens).toEqual({
      card: { offsetY: 8, blur: 24, opacity: 0.08, tint: 'ink' },
      dialog: { offsetY: 24, blur: 80, opacity: 0.18, tint: 'black' },
      sheet: { offsetY: -10, blur: 35, opacity: 0.12, tint: 'ink' },
    });
  });

  it('draws a box shadow on web', () => {
    expect(elevationFor('card', 'web')).toEqual({ boxShadow: '0px 8px 24px #243D3914' });
    expect(elevationFor('dialog', 'web')).toEqual({ boxShadow: '0px 24px 80px #0000002E' });
  });

  it('uses the shadow properties on iOS, with half the blur as the radius', () => {
    expect(elevationFor('card', 'ios')).toEqual({
      shadowColor: '#243D39',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
    });
  });

  it('uses elevation on Android', () => {
    expect(elevationFor('card', 'android')).toEqual({ elevation: 4, shadowColor: '#243D39' });
    expect(elevationFor('dialog', 'android')).toEqual({ elevation: 12, shadowColor: '#000000' });
  });
});
