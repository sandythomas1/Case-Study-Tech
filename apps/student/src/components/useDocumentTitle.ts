import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

// On the web, names the page after the screen's heading, and gives the previous title back on leaving.
export function useDocumentTitle(title: string) {
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    previous.current ??= document.title;
    document.title = title;
  }, [title]);
  useEffect(
    () => () => {
      if (Platform.OS === 'web' && previous.current !== undefined) document.title = previous.current;
    },
    [],
  );
}
