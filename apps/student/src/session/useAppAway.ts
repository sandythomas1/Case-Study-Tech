import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

const away = (state: string | null | undefined) => state === 'inactive' || state === 'background';

// True while the app isn't in front: the iOS app switcher or a system sheet (`inactive`), another
// app or the home screen (`background`), or a hidden browser tab. The session covers the
// conversation then, so the snapshot the system keeps of the screen shows none of it (DAT-1).
export function useAppAway(): boolean {
  const [isAway, setAway] = useState(() => away(AppState.currentState));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setAway(away(next)));
    // React Native Web returns nothing when the page can't report its visibility.
    return () => subscription?.remove();
  }, []);
  return isAway;
}
