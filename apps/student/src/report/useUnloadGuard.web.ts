import { useEffect } from 'react';

// While `active`, closing, reloading or leaving the tab for another site makes the browser ask first
// (REP-2): the report's written feedback can't be opened again. The browser shows its own words; the
// page can't set them. Removed when inactive or unmounted, so leaving through the app's own dialog
// never asks twice.
export function useUnloadGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const hold = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers ask only when returnValue is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  }, [active]);
}
