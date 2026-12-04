import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { colors } from '../src/components/Page';
import { contrastPairs, contrastThresholds, googleMarkColours, palette, scrim, type PaletteToken } from '../src/theme/palette';
import { contrastRatio } from './support/contrast';

const tokens = Object.keys(palette) as PaletteToken[];

describe('contrastRatio (WCAG 2.x relative luminance)', () => {
  it('gives 21:1 for black on white, in either order', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
  });

  it('gives 1:1 for equal colours', () => {
    expect(contrastRatio('#216653', '#216653')).toBe(1);
  });

  it('matches a published reference value: #767676 on white is 4.54:1', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(['216653', '#2166', '#21665G', '', 'teal'])('rejects %p, which is not a #RRGGBB colour', (value) => {
    expect(() => contrastRatio(value, '#FFFFFF')).toThrow(/#RRGGBB/);
  });
});

describe('palette', () => {
  it('holds the Figma tokens plus the darker input border and the Google button neutrals', () => {
    expect(palette).toEqual({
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
      googleInk: '#1F1F1F',
      googleEdge: '#747775',
    });
  });

  it.each(contrastPairs.map((pair) => [
    `${pair.foreground} on ${pair.background} (${pair.use})`,
    pair,
  ] as const))('%s meets its AA threshold', (_name, pair) => {
    expect(contrastRatio(palette[pair.foreground], palette[pair.background]))
      .toBeGreaterThanOrEqual(contrastThresholds[pair.kind]);
  });

  it('uses the AA thresholds: 4.5:1 for text, 3:1 for boundaries and focus indicators', () => {
    expect(contrastThresholds).toEqual({ text: 4.5, ui: 3 });
  });

  it('lists each pair once', () => {
    const keys = contrastPairs.map((pair) => `${pair.foreground}/${pair.background}/${pair.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps the decorative border token out of every text or boundary pair', () => {
    expect(contrastPairs.filter((pair) => pair.foreground === 'border')).toEqual([]);
  });

  it('would catch the decorative border if it were used as a field edge', () => {
    expect(contrastRatio(palette.border, palette.ivory)).toBeLessThan(contrastThresholds.ui);
  });

  it('checks every foreground token the components draw with', () => {
    const drawn = new Set(contrastPairs.map((pair) => pair.foreground));
    const backgrounds = new Set<PaletteToken>(['ivory', 'white', 'sage', 'lavender', 'amber', 'rose', 'disabled', 'border']);
    const unchecked = tokens.filter((token) => !drawn.has(token) && !backgrounds.has(token));
    expect(unchecked).toEqual([]);
  });
});

describe('contrast pairs for fix round 1', () => {
  const has = (foreground: PaletteToken, background: PaletteToken) =>
    contrastPairs.some((pair) => pair.foreground === foreground && pair.background === background);

  it('covers placeholder text on a field (D-26)', () => {
    expect(has('muted', 'white')).toBe(true);
  });

  it('covers the focus ring against every surface it sits on: page, dialog and selected tab', () => {
    expect([has('teal', 'ivory'), has('teal', 'white'), has('teal', 'sage')]).toEqual([true, true, true]);
  });
});

describe('Google sign-in button colours (issue 164)', () => {
  const pair = (foreground: PaletteToken, background: PaletteToken) =>
    contrastPairs.find((entry) => entry.foreground === foreground && entry.background === background);

  it('checks the label as text and the edge as a control boundary on the white card', () => {
    expect(pair('googleInk', 'white')?.kind).toBe('text');
    expect(pair('googleEdge', 'white')?.kind).toBe('ui');
  });

  it('keeps the G mark to the four brand colours', () => {
    expect(googleMarkColours).toEqual({ red: '#EA4335', blue: '#4285F4', yellow: '#FBBC05', green: '#34A853' });
  });
});

describe('screen colours', () => {
  it('maps every existing colour key onto a palette token', () => {
    const values = new Set<string>(Object.values(palette));
    expect(Object.keys(colors).sort()).toEqual([
      'accent', 'accentPressed', 'background', 'body', 'danger', 'dangerPressed', 'heading',
      'noticeBackground', 'noticeBorder', 'surface',
    ]);
    for (const value of Object.values(colors)) expect(values).toContain(value);
  });

  it('keeps every hex colour in src inside the palette file', () => {
    const root = join(__dirname, '..', 'src');
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
      });
    })(root);
    const offenders = files
      .filter((file) => /\.tsx?$/.test(file) && relative(root, file) !== join('theme', 'palette.ts'))
      .filter((file) => /#[0-9a-fA-F]{3,8}\b/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });

  it('keeps the dialog scrim translucent so the screen behind stays visible', () => {
    expect(scrim).toMatch(/^#000000[0-9A-Fa-f]{2}$/);
  });
});
