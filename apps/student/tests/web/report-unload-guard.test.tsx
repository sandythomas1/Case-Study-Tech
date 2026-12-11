import { Text } from 'react-native';
import { useUnloadGuard } from '../../src/report/useUnloadGuard';
import { cleanupWeb, renderWeb } from './support/dom';

// REP-2 on the web: closing or reloading the tab while a report with written feedback is open asks
// the browser to confirm first, since that feedback can't be opened again. The screen turns the guard
// off as the student leaves through the app's own dialog.

afterEach(cleanupWeb);

function Probe({ active }: { active: boolean }) {
  useUnloadGuard(active);
  return <Text>Report</Text>;
}

// Whether the browser would ask before unloading the page now.
function unloadIsHeld() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useUnloadGuard on the web', () => {
  it('asks before the page unloads while active', async () => {
    await renderWeb(<Probe active />);
    expect(unloadIsHeld()).toBe(true);
  });

  it('lets the page go when inactive', async () => {
    await renderWeb(<Probe active={false} />);
    expect(unloadIsHeld()).toBe(false);
  });

  it('lets go once turned off, and after unmount', async () => {
    const view = await renderWeb(<Probe active />);
    await view.rerender(<Probe active={false} />);
    expect(unloadIsHeld()).toBe(false);
    await view.rerender(<Probe active />);
    expect(unloadIsHeld()).toBe(true);
    await cleanupWeb();
    expect(unloadIsHeld()).toBe(false);
  });
});
