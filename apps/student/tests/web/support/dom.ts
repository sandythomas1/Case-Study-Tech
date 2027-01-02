import axe from 'axe-core';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// Tells React these renders happen inside act(), so effects and state updates flush before assertions.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

// Renders with react-dom into jsdom, the way the web build runs, so the real DOM can be checked.
export async function renderWeb(ui: ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(ui));
  return {
    container,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
  };
}

export async function cleanupWeb() {
  for (const { root, container } of mounted.splice(0)) {
    await act(async () => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
}

// WCAG 2.2 A and AA plus axe best practices. Colour contrast is off because jsdom does not lay
// out or paint; tests/palette.test.ts checks every colour pair instead. The page-level rules are
// off because these tests render one component, not a page.
const axeOptions: axe.RunOptions = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
  rules: {
    'color-contrast': { enabled: false },
    region: { enabled: false },
    'landmark-one-main': { enabled: false },
    'page-has-heading-one': { enabled: false },
  },
};

export async function axeViolations(node: Element = document.body) {
  const results = await axe.run(node, axeOptions);
  return results.violations.map((violation) => ({
    rule: violation.id,
    nodes: violation.nodes.map((result) => result.html),
  }));
}

export async function expectNoAxeViolations(node: Element = document.body) {
  expect(await axeViolations(node)).toEqual([]);
}

const focusableSelector = 'a[href], button, input, select, textarea, [tabindex]';

function isTabbable(element: HTMLElement) {
  if (element.closest('[aria-hidden="true"]')) return false;
  if ((element as HTMLButtonElement).disabled) return false;
  const tabIndex = element.getAttribute('tabindex');
  return tabIndex === null || Number(tabIndex) >= 0;
}

// jsdom has no Tab key behaviour, so this moves focus to the next (or previous) tabbable element
// in document order, wrapping like a browser. The focus events it fires are the real ones, so
// focus traps and focus styles react as they would in a browser.
export async function tab({ shift = false } = {}) {
  const tabbable = Array.from(document.querySelectorAll<HTMLElement>(focusableSelector)).filter(isTabbable);
  if (tabbable.length === 0) throw new Error('Nothing on the page can take focus.');
  const current = tabbable.indexOf(document.activeElement as HTMLElement);
  const step = shift ? -1 : 1;
  const next = current === -1 ? (shift ? tabbable.length - 1 : 0) : (current + step + tabbable.length) % tabbable.length;
  await act(async () => tabbable[next].focus());
}

// Presses a key on the focused element. Like a browser, Enter activates a native button, or a link
// with an address, on keydown and Space a button on keyup, unless the page prevented the default.
// `repeat` is the key still held down from an earlier press.
export async function press(key: string, { repeat = false } = {}) {
  const target = (document.activeElement ?? document.body) as HTMLElement;
  const isButton = target instanceof HTMLButtonElement && !target.disabled;
  const isLink = target instanceof HTMLAnchorElement && target.hasAttribute('href');
  await act(async () => {
    const down = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
    target.dispatchEvent(down);
    if ((isButton || isLink) && key === 'Enter' && !down.defaultPrevented) target.click();
    if (repeat) return;
    const up = new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(up);
    if (isButton && key === ' ' && !down.defaultPrevented && !up.defaultPrevented) target.click();
  });
}

// React Native Web's Modal waits for its CSS animation to end before it finishes opening or
// closing. jsdom never runs animations, so end them by hand. The Modal ignores the event unless
// its own element is the target, so sending it to every element reaches exactly that one.
export async function finishModalAnimations() {
  await act(async () => {
    for (const element of Array.from(document.body.querySelectorAll('div'))) {
      element.dispatchEvent(new Event('animationend', { bubbles: true }));
    }
  });
}

// Chromium takes focus away from a button that becomes disabled and fires no blur event; jsdom leaves
// it focused. This makes jsdom do the same, until the returned function is called.
export function dropFocusWhenDisabled() {
  const silence = (event: Event) => event.stopImmediatePropagation();
  const observer = new MutationObserver(() => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLButtonElement) || !focused.disabled) return;
    for (const type of ['blur', 'focusout']) window.addEventListener(type, silence, true);
    focused.blur();
    for (const type of ['blur', 'focusout']) window.removeEventListener(type, silence, true);
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['disabled'], subtree: true });
  return () => observer.disconnect();
}

// The controls drawn with the app's focus ring, by name.
export function ringedNames() {
  return Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="link"]'))
    .filter((element) => getComputedStyle(element).outlineStyle === 'solid')
    .map((element) => element.getAttribute('aria-label') ?? element.textContent);
}

export function focusedName() {
  const element = document.activeElement as HTMLElement | null;
  return element?.getAttribute('aria-label') ?? element?.textContent ?? null;
}

const liveRegion = '[aria-live]:not([aria-live="off"]), [role="alert"], [role="status"], [role="log"]';

// Collects every change of words in every live region, in order, until `stop` is called. It reads each
// change, not the page as it ends up: several updates can land before a test looks, and a region can go
// away with its words still in it, but a screen reader is given them all the same. It doesn't catch a
// region added together with its words, such as a new alert.
export function recordSpoken() {
  const said: string[] = [];
  const hear = (text: string | null) => {
    if (text) said.push(text);
  };
  const read = (records: MutationRecord[]) =>
    records.forEach((record, index) => {
      if (!(record.target instanceof Element ? record.target : record.target.parentElement)?.closest(liveRegion)) return;
      // What a text node said after this change: what its next change replaced, or what it says now.
      const wordsOf = (node: Node) =>
        records.slice(index + 1).find((later) => later.type === 'characterData' && later.target === node)?.oldValue ?? node.textContent;
      if (record.type === 'characterData') hear(wordsOf(record.target));
      else Array.from(record.addedNodes).forEach((node) => hear(wordsOf(node)));
    });
  const observer = new MutationObserver(read);
  observer.observe(document.body, { childList: true, characterData: true, characterDataOldValue: true, subtree: true });
  return {
    said,
    stop: () => {
      read(observer.takeRecords());
      observer.disconnect();
    },
  };
}

export function buttonNamed(name: string) {
  const matches = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]'))
    .filter((element) => (element.getAttribute('aria-label') ?? element.textContent) === name);
  if (matches.length !== 1) throw new Error(`Expected one button named "${name}", found ${matches.length}.`);
  return matches[0];
}
