import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import fixture from '../../../../report/fixtures/v1/history.json';
import { ApiError } from '../../src/auth/transport';
import { historyCopy as copy } from '../../src/history/copy';
import { callsTo, copy as authCopy, resetSession, respond, signInForTest, spyOnAccessibility, testApi, textsIn } from '../support/auth';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('../support/expoNetwork'));

// #41 · the score history screen (US-09, Fig. 8, captures 25 and 26). All data is synthetic.
type Doc = typeof fixture;
const history = (entries: Doc['entries']) => ({ ...fixture, entries });

function answerHistoryWith(answer: () => unknown) {
  testApi.mockImplementation(async (path) => (path === '/v1/scores' ? answer() : respond(path)));
}

async function openHistory() {
  await signInForTest('approved');
  await renderRouter('./src/app', { initialUrl: '/history' });
  await waitFor(() => expect(screen.queryByText(copy.loading)).toBeNull());
}

const rows = () => screen.queryAllByTestId(/^history-entry-/);
const allText = () => textsIn(screen.toJSON()).join(' ');

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('AC1 · only the signed-in student\'s scores', () => {
  it('asks the accounts service for the signed-in student\'s own history, naming no student', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const [call] = callsTo('/v1/scores');
    expect(call).toEqual(['/v1/scores', 'GET', undefined, 'test-id-token']);
    expect(rows()).toHaveLength(6);
  });

  it('shows each session newest first, numbered from the oldest', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    expect(rows().map((row) => row.props.testID)).toEqual(fixture.entries.map((e) => `history-entry-${e.record_id}`));
    expect(textsIn(rows()[0])).toContain(copy.session(6));
    expect(textsIn(rows()[5])).toContain(copy.session(1));
  });

  it('names each session\'s scenario from the library', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    expect(textsIn(rows()[0])).toContain('Crisis-risk scenario with Riley');
    expect(textsIn(rows()[1])).toContain('Routine intake with Jordan');
  });

  it('still shows the scores when the library can\'t be read', async () => {
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scores') return fixture;
      if (path === '/v1/scenarios') throw new ApiError(500);
      return respond(path);
    });
    await openHistory();
    expect(rows()).toHaveLength(6);
    expect(allText()).not.toContain('Routine intake with');
  });
});

describe('AC2 · the empty state only with zero scores (D-2, RISK-05)', () => {
  it('shows the empty card, and no list, when there are no scores', async () => {
    answerHistoryWith(() => history([]));
    await openHistory();
    expect(screen.getByTestId('history-empty')).toBeVisible();
    expect(screen.getByRole('heading', { name: copy.empty.title })).toBeVisible();
    expect(rows()).toHaveLength(0);
    expect(screen.queryByText(copy.kept)).toBeNull();
    // Owner, 2026-12-13: no comparison is possible (D-5), so the card promises scores, not progress.
    expect(screen.getByText('Complete a practice session to see your scores here.')).toBeVisible();
    expect(screen.queryByText(/progress/i)).toBeNull();
  });

  it('never shows the empty card when there are scores', async () => {
    answerHistoryWith(() => history(fixture.entries.slice(0, 1)));
    await openHistory();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByTestId('history-empty')).toBeNull();
    expect(screen.queryByText(copy.empty.title)).toBeNull();
  });

  it('takes "Browse scenarios" to the library', async () => {
    answerHistoryWith(() => history([]));
    await openHistory();
    await fireEvent.press(screen.getByRole('button', { name: copy.empty.action }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });

  it('shows an error, not the empty card, when the history can\'t be read, and recovers on retry', async () => {
    let fail = true;
    answerHistoryWith(() => {
      if (fail) throw new ApiError(500);
      return fixture;
    });
    await openHistory();
    expect(screen.getByText(copy.error.title)).toBeVisible();
    expect(screen.queryByTestId('history-empty')).toBeNull();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: copy.error.action }));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(screen.queryByText(copy.error.title)).toBeNull();
  });

  it('shows an error for an answer it can\'t read, never a partial list', async () => {
    answerHistoryWith(() => ({ ...fixture, contract_version: '2.0.0' }));
    await openHistory();
    expect(screen.getByText(copy.error.title)).toBeVisible();
    expect(rows()).toHaveLength(0);
  });
});

describe('AC3 · no session content or replay', () => {
  it('offers only the row toggles, Start a new practice and the tabs', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel ?? textsIn(b).join(''));
    const toggles = names.filter((name) => name.startsWith('Session '));
    expect(toggles).toHaveLength(6);
    expect(names.filter((name) => !name.startsWith('Session '))).toEqual(
      expect.arrayContaining([copy.newPractice]),
    );
    expect(names.join(' ')).not.toMatch(/replay|transcript|listen|play|feedback|report|export/i);
  });

  it('shows no date, no percent and no conversation (REP-3, REP-5, SCO-9)', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const text = allText();
    expect(text).not.toMatch(/%|2026|Nov|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}|\bago\b|today|yesterday/i);
    expect(text).not.toMatch(/turn|quote|said|strength|next step/i);
    expect(text).toContain(copy.kept);
  });

  it('never shows a field the contract does not list, even when the server sends one', async () => {
    const entries = fixture.entries.map((entry) => ({ ...entry, transcript: 'Synthetic transcript line', feedback: 'Synthetic feedback' }));
    answerHistoryWith(() => history(entries));
    await openHistory();
    expect(rows()).toHaveLength(6);
    for (const row of rows()) await fireEvent.press(within(row).getByRole('button'));
    expect(allText()).not.toMatch(/Synthetic transcript|Synthetic feedback/);
  });

  it('starts a new practice from the library', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    await fireEvent.press(screen.getByRole('button', { name: copy.newPractice }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });
});

describe('scores and the safety result (REP-4, SCO-9, D-3, D-4)', () => {
  it('shows the overall score with one decimal, out of 5', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    expect(textsIn(rows()[1])).toContain('3.6 / 5');
  });

  it('shows a crisis attempt\'s safety result before its numbers', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const failed = textsIn(rows()[3]);
    expect(failed).toContain(copy.safety.not_demonstrated);
    expect(failed.indexOf(copy.safety.not_demonstrated)).toBeLessThan(failed.indexOf('2.1 / 5'));
    const met = textsIn(rows()[0]);
    expect(met.indexOf(copy.safety.met)).toBeLessThan(met.indexOf('3.8 / 5'));
    expect(textsIn(rows()[1]).join(' ')).not.toMatch(/Safety requirement/);
  });

  it('reads the safety result before the score to a screen reader', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const toggle = within(rows()[3]).getByRole('button');
    expect(toggle).toHaveAccessibleName(
      `Session 3, Crisis-risk scenario with Riley, ${copy.safety.not_demonstrated}, Numeric average 2.1 out of 5`,
    );
    expect(within(rows()[0]).getByRole('button')).toHaveAccessibleName(
      `Session 6, Crisis-risk scenario with Riley, ${copy.safety.met}, Overall score 3.8 out of 5`,
    );
  });

  it('labels the number "Numeric average" only when the safety requirement was not demonstrated (SCO-5)', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    const failed = textsIn(rows()[3]);
    expect(failed).toContain(copy.average);
    expect(failed).not.toContain(copy.overall);
    expect(failed.indexOf(copy.safety.not_demonstrated)).toBeLessThan(failed.indexOf(copy.average));
    for (const index of [0, 1, 2, 4, 5]) {
      expect(textsIn(rows()[index])).toContain(copy.overall);
      expect(textsIn(rows()[index])).not.toContain(copy.average);
    }
  });

  it('opens the newest session\'s categories first and toggles the others', async () => {
    answerHistoryWith(() => fixture);
    await openHistory();
    expect(within(rows()[0]).getByTestId('history-categories')).toBeVisible();
    expect(within(rows()[1]).queryByTestId('history-categories')).toBeNull();
    const toggle = within(rows()[1]).getByRole('button');
    expect(toggle).toBeCollapsed();
    await fireEvent.press(toggle);
    expect(within(rows()[1]).getByTestId('history-categories')).toBeVisible();
    expect(within(rows()[1]).getByRole('button')).toBeExpanded();
    const levels = within(within(rows()[1]).getByTestId('history-categories')).getAllByLabelText(/out of 5$/).map((row) => row.props['aria-label'] ?? row.props.accessibilityLabel);
    expect(levels).toEqual([
      'Empathic engagement, 4 out of 5',
      'Active listening and responding, 4 out of 5',
      'Purposeful questioning and exploration, 3 out of 5',
      'Collaboration, autonomy and cultural humility, 4 out of 5',
      'Session structure and professionalism, 3 out of 5',
      'Scenario-specific competence, 3 out of 5',
    ]);
  });

  it('announces how many sessions loaded', async () => {
    const { announce } = spyOnAccessibility();
    answerHistoryWith(() => fixture);
    await openHistory();
    await act(async () => undefined);
    expect(announce).toHaveBeenCalledWith(copy.ready(6));
  });
});

describe('a refused read goes to sign-in or the access screens, never the error', () => {
  it('sends a student whose access was withdrawn to the access screen', async () => {
    await signInForTest('approved');
    let withdrawn = false;
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scores') {
        withdrawn = true;
        throw new ApiError(403, 'access_not_approved');
      }
      if (path === '/v1/access') return { state: withdrawn ? 'pending' : 'approved' };
      return respond(path);
    });
    await renderRouter('./src/app', { initialUrl: '/history' });
    await waitFor(() => expect(screen).toHavePathname('/access'));
    expect(screen.queryByText(copy.error.title)).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it('signs out an account that is being deleted', async () => {
    await signInForTest('approved');
    answerHistoryWith(() => { throw new ApiError(403, 'account_deletion_pending'); });
    await renderRouter('./src/app', { initialUrl: '/history' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(authCopy.beingDeleted)).toBeVisible();
    expect(screen.queryByText(copy.error.title)).toBeNull();
  });

  it('sends an expired sign-in to Sign in', async () => {
    await signInForTest('approved');
    answerHistoryWith(() => { throw new ApiError(401); });
    await renderRouter('./src/app', { initialUrl: '/history' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(authCopy.expired)).toBeVisible();
    expect(screen.queryByText(copy.error.title)).toBeNull();
  });
});

describe('sample scores the owner seeded for a demo (#224)', () => {
  const withSamples = () =>
    history(fixture.entries.map((entry, index) => (index === 1 || index === 2 ? { ...entry, sample: true } : entry)));

  it('labels every sample entry "Sample · not a real session", and no real one', async () => {
    answerHistoryWith(withSamples);
    await openHistory();
    expect(copy.sample).toBe('Sample · not a real session');
    rows().forEach((row, index) => {
      const sample = index === 1 || index === 2;
      expect(within(row).queryAllByTestId('history-sample')).toHaveLength(sample ? 1 : 0);
      if (sample) expect(textsIn(row)).toContain(copy.sample);
      else expect(textsIn(row)).not.toContain(copy.sample);
    });
  });

  it('shows the label before the score, and reads it before the score to a screen reader', async () => {
    answerHistoryWith(withSamples);
    await openHistory();
    const texts = textsIn(rows()[1]);
    expect(texts.indexOf(copy.sample)).toBeLessThan(texts.indexOf('3.6 / 5'));
    expect(within(rows()[1]).getByRole('button')).toHaveAccessibleName(
      'Session 5, Routine intake with Jordan, Sample, not a real session, Overall score 3.6 out of 5',
    );
    expect(within(rows()[0]).getByRole('button')).toHaveAccessibleName(
      `Session 6, Crisis-risk scenario with Riley, ${copy.safety.met}, Overall score 3.8 out of 5`,
    );
  });

  it('shows the empty card once the samples are removed', async () => {
    answerHistoryWith(() => history([]));
    await openHistory();
    expect(screen.getByTestId('history-empty')).toBeVisible();
    expect(screen.queryByText(copy.sample)).toBeNull();
  });
});
