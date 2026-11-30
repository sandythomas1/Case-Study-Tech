import { View } from 'react-native';
import { Banner } from '../../src/components/Banner';
import { Button } from '../../src/components/Button';
import { Checkbox } from '../../src/components/Checkbox';
import { Dialog } from '../../src/components/Dialog';
import { BodyText } from '../../src/components/Page';
import { SessionTimer } from '../../src/components/SessionTimer';
import { TextField } from '../../src/components/TextField';
import { axeViolations, cleanupWeb, expectNoAxeViolations, finishModalAnimations, renderWeb } from './support/dom';

afterEach(cleanupWeb);

const noop = () => undefined;

describe('axe finds no WCAG 2.2 AA problems on the web build', () => {
  it.each(['primary', 'secondary', 'danger', 'quiet'] as const)('in a %s Button, available, unavailable and busy', async (tone) => {
    await renderWeb(<>
      <Button tone={tone} label="Save notes" onPress={noop} />
      <Button tone={tone} label="Save draft" disabled onPress={noop} />
      <Button tone={tone} label="Saving…" busy announceLabel onPress={noop} />
    </>);
    await expectNoAxeViolations();
  });

  it.each([
    ['plain', {}],
    ['with a hint', { hint: 'Only you can see these.' }],
    ['with an error', { error: "Notes can't be empty." }],
    ['with a hint and an error', { hint: 'Only you can see these.', error: "Notes can't be empty." }],
    ['read-only', { editable: false }],
  ])('in a TextField, %s', async (_state, props) => {
    await renderWeb(<TextField label="Session notes" value="" onChangeText={noop} {...props} />);
    await expectNoAxeViolations();
  });

  it.each([
    ['unchecked', { checked: false }],
    ['checked', { checked: true }],
    ['unavailable', { checked: false, disabled: true }],
  ])('in a Checkbox, %s', async (_state, props) => {
    await renderWeb(<Checkbox label="Show captions" onChange={noop} {...props} />);
    await expectNoAxeViolations();
  });

  it.each(['info', 'success', 'warning', 'error'] as const)('in a %s Banner', async (tone) => {
    await renderWeb(<Banner tone={tone} title="Saved.">Your notes are saved on this device.</Banner>);
    await expectNoAxeViolations();
  });

  it.each([
    ['open', false],
    ['busy', true],
  ])('in a Dialog, %s', async (_state, busy) => {
    await renderWeb(
      <Dialog visible title="Leave this session?" confirmLabel="Leave session" busy={busy} onConfirm={noop} onCancel={noop}>
        <BodyText>Your notes stay on this device.</BodyText>
      </Dialog>,
    );
    await finishModalAnimations();
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Leave this session?');
    await expectNoAxeViolations();
  });

  it('in a SessionTimer, counting and after an announcement', async () => {
    const { rerender } = await renderWeb(<SessionTimer remainingSeconds={301} />);
    await expectNoAxeViolations();
    await rerender(<SessionTimer remainingSeconds={300} />);
    await expectNoAxeViolations();
  });

  it('and still reports a problem when one is there, so a pass means something', async () => {
    await renderWeb(<View role="checkbox" aria-checked={false} />);
    expect((await axeViolations()).map(({ rule }) => rule)).toContain('aria-toggle-field-name');
  });
});
