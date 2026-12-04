import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { FontDisplay, loadAsync, type FontFamilyDefinition } from 'expo-font';
import { useEffect, useState } from 'react';

// The two typefaces from the Figma reference, bundled with the app from the Expo Google Fonts
// packages (SIL Open Font License 1.1, copies in assets/fonts). The files load from the app bundle,
// so no screen ever asks Google for a font. Each weight is imported on its own so only these seven
// faces are bundled.
export const fontNames = { body: 'DM Sans', heading: 'Manrope' } as const;

// One family per typeface, so `fontWeight` picks the face. On web, text shows in the fallback font
// until a face arrives instead of staying invisible.
const display = FontDisplay.SWAP;
export const bundledFonts: FontFamilyDefinition[] = [
  {
    fontFamily: fontNames.body,
    fontDefinitions: [
      { path: DMSans_400Regular, weight: 400, display },
      { path: DMSans_500Medium, weight: 500, display },
      { path: DMSans_600SemiBold, weight: 600, display },
      { path: DMSans_700Bold, weight: 700, display },
    ],
  },
  {
    fontFamily: fontNames.heading,
    fontDefinitions: [
      { path: Manrope_600SemiBold, weight: 600, display },
      { path: Manrope_700Bold, weight: 700, display },
      { path: Manrope_800ExtraBold, weight: 800, display },
    ],
  },
];

export type FontLoader = (fonts: FontFamilyDefinition[]) => Promise<void>;
export type FontStatus = 'loading' | 'ready' | 'fallback';

// Fonts are local, so they normally load at once. If they don't, the app opens in the system fonts.
export const fontLoadTimeoutMs = 3000;

// Never rejects: a missing or slow font file means system fonts, not a stuck or broken app.
export function loadBundledFonts(load: FontLoader = loadAsync, timeoutMs = fontLoadTimeoutMs): Promise<Exclude<FontStatus, 'loading'>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('fallback'), timeoutMs);
    load(bundledFonts)
      .then(() => 'ready' as const, () => 'fallback' as const)
      .then((status) => {
        clearTimeout(timer);
        resolve(status);
      });
  });
}

export function useBundledFonts(load: FontLoader = loadAsync): FontStatus {
  const [status, setStatus] = useState<FontStatus>('loading');
  useEffect(() => {
    let active = true;
    loadBundledFonts(load).then((result) => {
      if (active) setStatus(result);
    });
    return () => {
      active = false;
    };
  }, [load]);
  return status;
}
