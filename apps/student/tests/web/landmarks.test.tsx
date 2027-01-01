import axe from 'axe-core';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { accountCopy } from '../../src/account/copy';
import { AccountScreen } from '../../src/account/AccountScreen';
import { cleanupWeb, renderWeb } from './support/dom';

jest.mock('../../src/auth/runtime', () => {
  const { Session } = jest.requireActual('../../src/auth/session');
  const store = { read: async () => null, write: async () => undefined, clear: async () => undefined };
  return { session: new Session(jest.fn(), store) };
});
jest.mock('expo-router', () => ({ Link: () => null }));

afterEach(cleanupWeb);

const metrics = { frame: { x: 0, y: 0, width: 1280, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

// #45 B2: the page-level landmark rules the component tests leave off. The Account screen has one main
// landmark that holds all of its content.
async function landmarkViolations() {
  const results = await axe.run(document.body, {
    runOnly: { type: 'rule', values: ['region', 'landmark-one-main', 'landmark-no-duplicate-main'] },
  });
  return results.violations.map((violation) => violation.id);
}

describe('screen landmarks on the web', () => {
  it('give the Account screen one main landmark holding all its content', async () => {
    await renderWeb(
      <SafeAreaProvider initialMetrics={metrics}>
        <AccountScreen />
      </SafeAreaProvider>,
    );
    const mains = document.querySelectorAll('main, [role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].textContent).toContain(accountCopy.title);
    expect(mains[0].textContent).toContain(accountCopy.deleteAccount.helper);
    expect(await landmarkViolations()).toEqual([]);
  });
});
