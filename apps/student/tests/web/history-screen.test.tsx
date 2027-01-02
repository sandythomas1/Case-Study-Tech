import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import fixture from '../../../../report/fixtures/v1/history.json';
import { HistoryScreen } from '../../src/history/HistoryScreen';
import { respond, resetSession, signInForTest, testApi } from '../support/auth';
import { buttonNamed, cleanupWeb, dropFocusWhenDisabled, expectNoAxeViolations, focusedName, press, renderWeb, ringedNames } from './support/dom';
import { historyCopy } from '../../src/history/copy';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: jest.fn() }) }));

// #45 · the score history screen on the web: its landmark, focus ring and category list. All data
// is synthetic (report/fixtures/v1/history.json).

const metrics = { frame: { x: 0, y: 0, width: 1280, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function openHistory() {
  testApi.mockImplementation(async (path) => (path === '/v1/scores' ? fixture : respond(path)));
  await act(async () => {
    await signInForTest('approved');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <HistoryScreen />
    </SafeAreaProvider>,
  );
  await settle();
}

const rowButtons = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="history-entry-"] [role="button"], [data-testid^="history-entry-"] button'));

beforeEach(async () => {
  await resetSession();
});

afterEach(cleanupWeb);

describe('the score history screen on the web (#45)', () => {
  it('puts its content in one main landmark (B2)', async () => {
    await openHistory();
    const mains = document.querySelectorAll('main, [role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].contains(document.querySelector('[data-testid="history-list"]'))).toBe(true);
  });

  it('shows the app\'s focus ring on a session row, drawn inside the row so it is not clipped (B1)', async () => {
    await openHistory();
    const row = rowButtons()[0];
    expect(getComputedStyle(row).outlineWidth).not.toBe('3px');
    await act(async () => row.focus());
    const focused = getComputedStyle(rowButtons()[0]);
    expect(focused.outlineWidth).toBe('3px');
    expect(focused.outlineStyle).toBe('solid');
    expect(Number.parseFloat(focused.outlineOffset)).toBeLessThan(0);
    await act(async () => rowButtons()[0].blur());
    expect(getComputedStyle(rowButtons()[0]).outlineWidth).not.toBe('3px');
  });

  it('lists the open session\'s categories as list items that keep their spoken names (B3)', async () => {
    await openHistory();
    const categories = document.querySelector('[data-testid="history-categories"]');
    expect(categories?.getAttribute('role') ?? categories?.tagName.toLowerCase()).toMatch(/^(list|ul)$/);
    const items = Array.from(categories?.children ?? []);
    expect(items).toHaveLength(6);
    for (const item of items) expect(item.getAttribute('role') ?? item.tagName.toLowerCase()).toMatch(/^(listitem|li)$/);
    expect(items[0].getAttribute('aria-label')).toBe('Empathic engagement, 4 out of 5');
    await expectNoAxeViolations();
  });
});

describe('Try again after the score history fails to load (#241)', () => {
  let stop: () => void = () => undefined;
  let scores: () => Promise<unknown>;
  beforeEach(async () => {
    stop = dropFocusWhenDisabled();
    scores = async () => {
      throw new Error('synthetic outage');
    };
    testApi.mockImplementation(async (path) => (path === '/v1/scores' ? scores() : respond(path)));
    await act(async () => {
      await signInForTest('approved');
    });
    await renderWeb(
      <SafeAreaProvider initialMetrics={metrics}>
        <button>Somewhere else</button>
        <HistoryScreen />
      </SafeAreaProvider>,
    );
    await settle();
  });
  afterEach(() => stop());

  const retry = async () => {
    await act(async () => buttonNamed(historyCopy.error.action).focus());
    await press('Enter');
  };

  it('keeps focus on Try again when it fails again', async () => {
    await retry();
    await settle();
    expect(focusedName()).toBe(historyCopy.error.action);
    expect(ringedNames()).toEqual([historyCopy.error.action]);
  });

  it('moves focus to the heading when the scores load, because the button is gone', async () => {
    scores = async () => fixture;
    await retry();
    await settle();
    expect(focusedName()).toBe(historyCopy.title);
  });

  it.each(['fails again', 'loads'])('leaves a reader who moved on where they are when it %s', async (result) => {
    let answer: () => void = () => undefined;
    scores = () =>
      new Promise((resolve, reject) => {
        answer = () => (result === 'loads' ? resolve(fixture) : reject(new Error('synthetic outage')));
      });
    await retry();
    await settle();
    await act(async () => buttonNamed('Somewhere else').focus());
    await act(async () => answer());
    await settle();
    expect(focusedName()).toBe('Somewhere else');
  });
});
