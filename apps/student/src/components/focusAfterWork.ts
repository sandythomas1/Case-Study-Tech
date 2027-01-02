import { Platform } from 'react-native';

// Where the reader was when they pressed a control that then waits for an answer. They may have gone
// elsewhere by the time it comes, and a control that is gone by then drops its focus to the page.
export type PressedFrom = { element: Element | null };

export const pressedFrom = (): PressedFrom => ({ element: Platform.OS === 'web' ? document.activeElement : null });

// Whether focus may move once the answer is in: only if the reader is still where they pressed, or
// nothing has focus. iOS and Android can't say where the reader is, so there it always may.
export function readerStayed({ element }: PressedFrom): boolean {
  if (Platform.OS !== 'web') return true;
  const now = document.activeElement;
  return now === null || now === document.body || now === element;
}
