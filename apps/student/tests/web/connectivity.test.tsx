import { act } from 'react';
import { Pressable, Text } from 'react-native';
import { DeviceConnectivity, useConnectivity } from '../../src/preparation/connectivity';
import { cleanupWeb, renderWeb } from './support/dom';

// What the browser says about its connection; the tests change it.
let browserOnline = true;

beforeAll(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => browserOnline });
});

beforeEach(() => {
  browserOnline = true;
});

afterEach(cleanupWeb);

function Probe() {
  const { online, recheck } = useConnectivity();
  return (
    <>
      <Text testID="online">{String(online)}</Text>
      <Pressable accessibilityRole="button" onPress={recheck}>
        <Text>Check</Text>
      </Pressable>
    </>
  );
}

const shown = () => document.querySelector('[data-testid="online"]')?.textContent;

async function open() {
  await renderWeb(
    <DeviceConnectivity>
      <Probe />
    </DeviceConnectivity>,
  );
}

async function browserGoes(online: boolean) {
  browserOnline = online;
  await act(async () => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

describe('the device connection on the web (R8)', () => {
  it.each([
    [true, 'true'],
    [false, 'false'],
  ])('starts from the browser state (online %s)', async (online, expected) => {
    browserOnline = online;
    await open();
    expect(shown()).toBe(expected);
  });

  it('follows the browser offline and online events', async () => {
    await open();
    await browserGoes(false);
    expect(shown()).toBe('false');
    await browserGoes(true);
    expect(shown()).toBe('true');
  });

  it('reads the browser again on recheck', async () => {
    await open();
    browserOnline = false;
    expect(shown()).toBe('true');
    await act(async () => (document.querySelector('[role="button"]') as HTMLElement).click());
    expect(shown()).toBe('false');
  });

  it('stops listening once closed', async () => {
    const remove = jest.spyOn(window, 'removeEventListener');
    await open();
    await cleanupWeb();
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['online', 'offline']));
    remove.mockRestore();
  });
});
