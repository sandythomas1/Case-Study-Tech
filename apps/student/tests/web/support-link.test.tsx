import { act } from 'react';
import { Linking } from 'react-native';
import { reportCopy } from '../../src/report/copy';
import { SupportResources } from '../../src/report/ReportBody';
import { cleanupWeb, expectNoAxeViolations, focusedName, press, renderWeb, tab } from './support/dom';

// #240: the 988 link is the one safety link in the report. On the web a browser follows Enter only on
// a link that has an address, so a press handler alone leaves keyboard users with a dead link.

const { link: name, href } = reportCopy.W45;

// The links the browser would follow, as [address, where it opens]. jsdom can't open a tab, so this
// records each click that reached the page with its default action intact, then stops it.
let followed: [string | null, string | null][];
const follow = (event: MouseEvent) => {
  const anchor = (event.target as Element).closest('a[href]');
  if (anchor && !event.defaultPrevented) followed.push([anchor.getAttribute('href'), anchor.getAttribute('target')]);
  event.preventDefault();
};

beforeEach(() => {
  followed = [];
  window.addEventListener('click', follow);
});

afterEach(async () => {
  window.removeEventListener('click', follow);
  jest.restoreAllMocks();
  await cleanupWeb();
});

const supportLink = () => document.querySelector<HTMLElement>('[role="link"]')!;

describe('the 988 link on the web', () => {
  it('opens in a new tab when it has focus and Enter is pressed', async () => {
    await renderWeb(<SupportResources />);
    await tab();
    expect(focusedName()).toBe(name);
    await press('Enter');
    expect(followed).toEqual([[href, '_blank']]);
  });

  it('opens once on a click, not once for the address and again for the app', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderWeb(<SupportResources />);
    await act(async () => supportLink().click());
    expect(followed).toEqual([[href, '_blank']]);
    expect(open).not.toHaveBeenCalled();
  });

  it('gives the 988 site no handle on the report tab and does not say where the student came from', async () => {
    await renderWeb(<SupportResources />);
    expect(supportLink().getAttribute('rel')?.split(' ').sort()).toEqual(['noopener', 'noreferrer']);
  });

  it('has no axe violations', async () => {
    await renderWeb(<SupportResources />);
    await expectNoAxeViolations();
  });
});
