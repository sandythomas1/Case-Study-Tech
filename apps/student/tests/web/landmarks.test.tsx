import axe from 'axe-core';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BodyText, PageFrame } from '../../src/components/Page';
import { cleanupWeb, renderWeb } from './support/dom';

afterEach(cleanupWeb);

const metrics = { frame: { x: 0, y: 0, width: 1280, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

// #45 B2: the page-level landmark rules the component tests leave off. A screen built on PageFrame
// (the account screen) has one main landmark that holds all of its content.
async function landmarkViolations() {
  const results = await axe.run(document.body, {
    runOnly: { type: 'rule', values: ['region', 'landmark-one-main', 'landmark-no-duplicate-main'] },
  });
  return results.violations.map((violation) => violation.id);
}

describe('screen landmarks on the web', () => {
  it('give a PageFrame screen one main landmark holding all its content', async () => {
    await renderWeb(
      <SafeAreaProvider initialMetrics={metrics}>
        <PageFrame title="Account">
          <BodyText>You are signed in.</BodyText>
        </PageFrame>
      </SafeAreaProvider>,
    );
    const mains = document.querySelectorAll('main, [role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].textContent).toContain('Account');
    expect(mains[0].textContent).toContain('You are signed in.');
    expect(await landmarkViolations()).toEqual([]);
  });
});
