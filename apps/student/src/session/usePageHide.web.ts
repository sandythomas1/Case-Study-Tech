import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

// Runs `onHide` when the browser hides the page to go somewhere else, and renders its result at
// once. A browser may keep the page in its back-forward cache and show it again on Back, so the
// page must already be without the conversation when it is put away: a render left for later
// would only run after the page came back, and the old one could be seen first.
export function usePageHide(onHide: () => void): void {
  const latest = useRef(onHide);
  latest.current = onHide;
  useEffect(() => {
    const hide = () => flushSync(() => latest.current());
    window.addEventListener('pagehide', hide);
    return () => window.removeEventListener('pagehide', hide);
  }, []);
}
