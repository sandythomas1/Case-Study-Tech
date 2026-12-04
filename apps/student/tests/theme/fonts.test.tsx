import { render, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Text } from 'react-native';
import { bundledFonts, fontLoadTimeoutMs, fontNames, loadBundledFonts, useBundledFonts, type FontLoader } from '../../src/theme/fonts';

afterEach(() => {
  jest.useRealTimers();
});

describe('bundled fonts', () => {
  it('loads DM Sans 400, 500, 600 and 700 and Manrope 600, 700 and 800 as two families', () => {
    expect(bundledFonts.map(({ fontFamily, fontDefinitions }) => [fontFamily, fontDefinitions.map(({ weight }) => weight)]))
      .toEqual([
        [fontNames.body, [400, 500, 600, 700]],
        [fontNames.heading, [600, 700, 800]],
      ]);
    expect(fontNames).toEqual({ body: 'DM Sans', heading: 'Manrope' });
  });

  it('uses only font files bundled with the app, never an address on the network', () => {
    for (const face of bundledFonts.flatMap(({ fontDefinitions }) => fontDefinitions)) {
      expect(face.path).toBeDefined();
      expect(JSON.stringify(face.path)).not.toMatch(/https?:/);
    }
  });

  it.each(['DMSans-OFL.txt', 'Manrope-OFL.txt'])('ships the SIL Open Font License next to the fonts (%s)', (file) => {
    const licence = readFileSync(join(__dirname, '..', '..', 'assets', 'fonts', file), 'utf8');
    expect(licence).toMatch(/SIL Open Font License, Version 1\.1/);
  });
});

describe('loadBundledFonts', () => {
  it('reports ready when the fonts load', async () => {
    const load: FontLoader = jest.fn(() => Promise.resolve());
    await expect(loadBundledFonts(load)).resolves.toBe('ready');
    expect(load).toHaveBeenCalledWith(bundledFonts);
  });

  it('falls back to the system fonts when loading fails', async () => {
    await expect(loadBundledFonts(() => Promise.reject(new Error('missing file')))).resolves.toBe('fallback');
  });

  it('falls back to the system fonts when loading takes too long, so the app never waits on fonts', async () => {
    jest.useFakeTimers();
    const result = loadBundledFonts(() => new Promise(() => undefined));
    jest.advanceTimersByTime(fontLoadTimeoutMs);
    await expect(result).resolves.toBe('fallback');
  });

  it('gives up within a few seconds', () => {
    expect(fontLoadTimeoutMs).toBeGreaterThan(0);
    expect(fontLoadTimeoutMs).toBeLessThanOrEqual(5000);
  });
});

function FontStatus({ load }: { load: FontLoader }) {
  return <Text>{useBundledFonts(load)}</Text>;
}

describe('useBundledFonts', () => {
  it('reports loading, then ready', async () => {
    let finish!: () => void;
    await render(<FontStatus load={() => new Promise<void>((resolve) => { finish = resolve; })} />);
    expect(screen.getByText('loading')).toBeVisible();
    await (async () => finish())();
    expect(await screen.findByText('ready')).toBeVisible();
  });

  it('reports fallback when the fonts cannot load', async () => {
    await render(<FontStatus load={() => Promise.reject(new Error('missing file'))} />);
    expect(await screen.findByText('fallback')).toBeVisible();
  });
});
