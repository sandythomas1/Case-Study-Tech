import { Banner } from '../../src/components/Banner';
import { Button } from '../../src/components/Button';
import { SessionTimer } from '../../src/components/SessionTimer';
import { Brand } from '../../src/components/presentation/Brand';
import { HeaderTabs } from '../../src/components/presentation/Navigation';
import { Notice } from '../../src/components/presentation/Notice';
import { PageHeader } from '../../src/components/presentation/PageHeader';
import { ScenarioCard } from '../../src/components/presentation/ScenarioCard';
import { SessionHeader } from '../../src/components/presentation/SessionHeader';
import { CategoryRow } from '../../src/components/report/CategoryRow';
import { ReportStatePanel } from '../../src/components/report/ReportStatePanel';
import { ScoreHero } from '../../src/components/report/ScoreHero';
import { ScoreRing } from '../../src/components/report/ScoreRing';
import { fixtures, primaryOverall } from '../presentation/fixtures';
import { cleanupWeb, expectNoAxeViolations, press, renderWeb, tab } from './support/dom';

afterEach(cleanupWeb);

const noop = () => undefined;
const scored = fixtures.scoredStandard;

describe('axe finds no WCAG 2.2 AA problems in the presentation components on the web build', () => {
  it('in a Brand above a PageHeader', async () => {
    await renderWeb(<>
      <Brand name="Supplied name" />
      <PageHeader eyebrow="Supplied eyebrow" title="Supplied title" intro="Supplied introduction." />
    </>);
    expect(document.querySelector('h1')?.textContent).toBe('Supplied title');
    await expectNoAxeViolations();
  });

  it('in a neutral Notice: polite, with no success tick', async () => {
    await renderWeb(<Notice kind="neutral" title="Supplied title.">Supplied sentence.</Notice>);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Supplied title. Supplied sentence.');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    const marks = Array.from(document.querySelectorAll('path')).map((path) => path.getAttribute('d'));
    expect(marks).not.toContain('m5 12.5 4.2 4.2L19 7');
    await expectNoAxeViolations();
  });

  it.each(['standard', 'content'] as const)('in a %s Notice', async (kind) => {
    await renderWeb(<Notice kind={kind} title="Supplied title.">Supplied sentence.</Notice>);
    expect(document.querySelector('[role="status"]')).not.toBeNull();
    await expectNoAxeViolations();
  });

  it('in a Banner that looks like another tone and has its own icon', async () => {
    await renderWeb(<Banner tone="info" appearance="warning" icon="wifi" title="Supplied title." />);
    expect(document.querySelectorAll('svg[aria-hidden="true"], [aria-hidden="true"] svg').length).toBeGreaterThan(0);
    await expectNoAxeViolations();
  });

  it('in a Button with an icon', async () => {
    await renderWeb(<Button tone="quiet" label="Supplied action" icon="chevron" iconPosition="trailing" onPress={noop} />);
    expect(document.querySelector('[role="button"]')?.textContent).toBe('Supplied action');
    await expectNoAxeViolations();
  });

  it('in a SessionHeader with a timer and an end action', async () => {
    await renderWeb(
      <SessionHeader
        title="Supplied client"
        avatarTone="sage"
        timer={<SessionTimer remainingSeconds={600} />}
        endAction={<Button tone="danger" label="Supplied end" onPress={noop} />}
      />,
    );
    await expectNoAxeViolations();
  });

  it.each(['sage', 'lavender', 'amber'] as const)('in a %s ScenarioCard', async (tone) => {
    await renderWeb(
      <ScenarioCard
        tone={tone}
        eyebrow="Supplied eyebrow"
        clientName="Supplied client"
        objective="Supplied objective."
        badge="Supplied badge"
        actionLabel="Supplied action"
        onAction={noop}
      />,
    );
    expect(document.querySelector('h2')?.textContent).toBe('Supplied client');
    await expectNoAxeViolations();
  });

  it('in a ScenarioCard with a fuller action name and a middle dot in its badge', async () => {
    await renderWeb(
      <ScenarioCard
        tone="amber"
        eyebrow="Supplied eyebrow"
        clientName="Supplied client"
        objective="Supplied objective."
        badge="First part · second part"
        actionLabel="Supplied action"
        actionAccessibilityLabel="Supplied action: Supplied client, Supplied eyebrow"
        onAction={noop}
      />,
    );
    const action = document.querySelector('[role="button"]');
    expect(action?.getAttribute('aria-label')).toBe('Supplied action: Supplied client, Supplied eyebrow');
    expect(action?.textContent).toBe('Supplied action');
    // The dot is drawn but hidden from screen readers; an unseen comma is read in its place.
    const dot = Array.from(document.querySelectorAll('[aria-hidden="true"]')).find((node) => node.textContent === ' · ');
    expect(dot).toBeDefined();
    const spoken = (node: Node): string =>
      node.nodeType === Node.TEXT_NODE
        ? node.textContent ?? ''
        : (node as Element).getAttribute('aria-hidden') === 'true'
          ? ''
          : Array.from(node.childNodes).map(spoken).join('');
    expect(spoken(dot!.parentElement!)).toBe('First part, second part');
    await expectNoAxeViolations();
  });

  it('in HeaderTabs, with the current page exposed (D-23)', async () => {
    await renderWeb(
      <HeaderTabs
        label="Supplied landmark"
        items={[
          { key: 'a', label: 'First', href: '/first', current: true, onPress: noop },
          { key: 'b', label: 'Second', href: '/second', current: false, onPress: noop },
        ]}
      />,
    );
    const nav = document.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Supplied landmark');
    const links = [...document.querySelectorAll('[role="link"]')];
    expect(links.map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
      ['First', 'page'],
      ['Second', null],
    ]);
    expect(links.some((link) => link.hasAttribute('aria-selected'))).toBe(false);
    await expectNoAxeViolations();
  });

  it('in HeaderTabs, where Enter opens the tab inside the app, without the browser following it (#240)', async () => {
    const onPress = jest.fn();
    let click: Event | undefined;
    // Caught on the way down, because the press handler stops the click on its way up.
    const watch = (event: Event) => { click = event; };
    document.addEventListener('click', watch, true);
    await renderWeb(<HeaderTabs label="Supplied landmark" items={[{ key: 'a', label: 'First', href: '/first', current: false, onPress }]} />);
    await tab();
    await press('Enter');
    document.removeEventListener('click', watch, true);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(click?.defaultPrevented).toBe(true);
  });

  it('in a ScoreHero and a labelled ScoreRing, with no percent anywhere', async () => {
    await renderWeb(<>
      <ScoreHero label="Supplied label" overall={primaryOverall(scored)} scale={scored.scale!} spokenScore="Supplied spoken score" />
      <ScoreRing value={scored.overall!.value} max={scored.scale!.max} display={scored.overall!.display} label="Supplied ring" />
    </>);
    expect(document.body.textContent).not.toContain('%');
    expect(document.querySelectorAll('[role="img"]')).toHaveLength(1);
    await expectNoAxeViolations();
  });

  it('in an unavailable ScoreHero', async () => {
    await renderWeb(<ScoreHero label="Supplied label" unavailableMessage="Supplied sentence." />);
    await expectNoAxeViolations();
  });

  it('in rated and unrated CategoryRows', async () => {
    const abstained = fixtures.insufficientEvidence.categories!.find((category) => category.outcome === 'abstained')!;
    await renderWeb(<>
      <CategoryRow letter="A" category={scored.categories![0]} scale={scored.scale!} unratedLabel="Supplied unrated" />
      <CategoryRow letter="B" category={abstained} scale={scored.scale!} unratedLabel="Supplied unrated" reasonText="Supplied reason." />
    </>);
    await expectNoAxeViolations();
  });

  it.each([
    ['loading', <ReportStatePanel key="l" state="loading" message="Supplied message." />],
    ['failure', <ReportStatePanel key="f" state="failure" title="Supplied title." message="Supplied sentence." actions={<Button label="Supplied action" onPress={noop} />} />],
    ['unavailable', <ReportStatePanel key="u" state="unavailable" title="Supplied title." />],
  ])('in a %s ReportStatePanel', async (_state, ui) => {
    await renderWeb(ui);
    await expectNoAxeViolations();
  });
});
