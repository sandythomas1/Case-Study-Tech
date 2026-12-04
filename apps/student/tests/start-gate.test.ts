import { startGate, type Online } from '../src/preparation/startGate';

// Every combination of the three inputs and what the gate says (R5, SES-2, SES-3).
const cases: [Online, boolean, boolean, ReturnType<typeof startGate>][] = [
  [true, false, false, null],
  [true, false, true, null],
  [true, true, false, 'opt-in'],
  [true, true, true, null],
  [false, false, false, 'offline'],
  [false, false, true, 'offline'],
  [false, true, false, 'offline'],
  [false, true, true, 'offline'],
  ['unknown', false, false, 'offline'],
  ['unknown', false, true, 'offline'],
  ['unknown', true, false, 'offline'],
  ['unknown', true, true, 'offline'],
];

describe('the start gate', () => {
  it.each(cases)('online %s, needs opt-in %s, opted in %s → %s', (online, requiresOptIn, optedIn, expected) => {
    expect(startGate({ online, requiresOptIn, optedIn })).toBe(expected);
  });

  it('reports offline before a missing opt-in, so the student fixes the connection first', () => {
    expect(startGate({ online: false, requiresOptIn: true, optedIn: false })).toBe('offline');
  });

  it('stays closed while the connection is not yet known', () => {
    expect(startGate({ online: 'unknown', requiresOptIn: false, optedIn: false })).not.toBeNull();
  });
});
