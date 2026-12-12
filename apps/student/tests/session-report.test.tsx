import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import * as SecureStore from 'expo-secure-store';
import scoredStandard from '../../../report/fixtures/v2/scored-standard.json';
import { reportCopy } from '../src/report/copy';
import { failureView, gradingFailedView } from '../src/report/failure';
import { clearReport, handedReport } from '../src/report/handoff';
import { readReport } from '../src/report/readReport';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { MARKERS, leaks } from './support/auditMarkers';
import { resetSession, respond, signInForTest, testApi, textsIn } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

// Every navigation call, with its arguments, from every router a screen gets.
const mockRouterCalls: unknown[][] = [];
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  const wrapped = new WeakMap<object, object>();
  const wrap = (real: Record<string, unknown>) => {
    const recorder: Record<string, unknown> = { ...real };
    ['push', 'replace', 'navigate', 'setParams', 'dismissTo', 'dismiss', 'back'].forEach((method) => {
      const call = real[method];
      if (typeof call !== 'function') return;
      recorder[method] = (...args: unknown[]) => {
        mockRouterCalls.push([method, ...args]);
        return call.apply(real, args);
      };
    });
    return recorder;
  };
  return {
    ...actual,
    useRouter: () => {
      const real = actual.useRouter();
      if (!wrapped.has(real)) wrapped.set(real, wrap(real));
      return wrapped.get(real);
    },
  };
});

// A graded end opens the report screen (#68): AC2 (a delivered report opens, a refused one shows the
// reader's failure path), the client half of AC5 (a failed grading shows the grading-failed card and
// offers a new practice), and the report travelling in app memory only (R5, REP-1).

const [routine, , crisis] = libraryItems;

const started = { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };
const reply = { reply: 'I guess school has been a lot lately.', state: 'state-1', remaining_ms: 500000, conduct: 'none' };
// The grader's report as the session service relays it: live, never synthetic.
const liveReport = (strength: string = MARKERS.reply) => ({
  ...scoredStandard,
  synthetic: false,
  provenance: { ...scoredStandard.provenance, grader: { model: 'live-grader', prompt_version: 'live-1' } },
  limitations: scoredStandard.limitations.filter((code) => code !== 'synthetic_example'),
  strengths: [{ ...scoredStandard.strengths[0], text: strength }, ...scoredStandard.strengths.slice(1)],
});
const graded = (report: unknown) => ({ outcome: 'report', ended_by: 'student', report });
const unscored = (reason: string) => ({ outcome: 'unscored', reason, ended_by: 'student' });

function serve(end: unknown) {
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started;
    if (path === '/v1/sessions/turns') return reply;
    if (path === '/v1/sessions/end') return end;
    return respond(path);
  });
}

type Scenario = (typeof libraryItems)[number];
const request = (scenario: Scenario = routine, overrides: Partial<StartRequest> = {}): StartRequest => ({
  scenarioId: scenario.id,
  format: 'text',
  optedIn: scenario.id === 'crisis_risk',
  clientName: scenario.client_name,
  avatarTone: 'sage',
  scenarioTitle: scenario.title,
  ...overrides,
});

// Opens a session, says one thing, gets the reply and ends it after the confirmation.
async function talkThenEnd(start = request()) {
  await signInForTest('approved');
  setStartRequest(start);
  const app = await renderRouter('./src/app', { initialUrl: '/library/session' });
  const box = () => screen.getByLabelText(sessionCopy.composer.label);
  await waitFor(() => expect(box()).toBeVisible());
  await fireEvent.changeText(box(), MARKERS.turn);
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
  await screen.findByText(reply.reply);
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.end.label }));
  const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
  await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
  return app;
}

const buttonNames = () =>
  screen.getAllByRole('button').map((button) => (button.props.accessibilityLabel as string | undefined) ?? textsIn(button).join(''));

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  clearReport();
  mockRouterCalls.length = 0;
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a delivered report (AC2)', () => {
  it('opens on the report screen, with the scenario names, and is read once', async () => {
    serve(graded(liveReport('Reflects the stress back in the client’s own words.')));
    await talkThenEnd();
    expect(await screen.findByRole('heading', { name: reportCopy.W2 })).toBeVisible();
    expect(screen).toHavePathname('/library/report');
    expect(screen.getByText('Reflects the stress back in the client’s own words.')).toBeVisible();
    expect(screen.getByText(routine.title, { exact: false })).toBeVisible();
    // The conversation is gone with the session screen.
    expect(screen.queryByText(reply.reply)).toBeNull();
    expect(screen.queryByText(MARKERS.turn)).toBeNull();
    expect(handedReport()).toBeUndefined();
  });

  it('goes over in app memory only: never in the route, the URL, storage or the console (REP-1)', async () => {
    const setItem = jest.spyOn(SecureStore, 'setItemAsync');
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level));
    serve(graded(liveReport()));
    const app = await talkThenEnd();
    expect(await screen.findByText(MARKERS.reply)).toBeVisible();
    expect(mockRouterCalls).toContainEqual(['replace', '/library/report']);
    expect(app.getPathnameWithParams()).toBe('/library/report');
    expect(screen).toHaveSearchParams({});
    expect(
      leaks({
        navigation: mockRouterCalls,
        url: app.getPathnameWithParams(),
        secureStore: setItem.mock.calls,
        console: consoleSpies.map((spy) => spy.mock.calls),
        handed: handedReport() ?? null,
      }),
    ).toEqual([]);
  });

  it('shows the report screen’s failure path when the reader refuses the document', async () => {
    serve(graded({ ...liveReport(), contract_version: '9.0.0' }));
    await talkThenEnd();
    expect(await screen.findByRole('heading', { name: reportCopy.W83 })).toBeVisible();
    expect(screen.getByText(reportCopy.W84)).toBeVisible();
    expect(screen.queryByText(MARKERS.reply)).toBeNull();
    expect(screen.queryByRole('heading', { name: reportCopy.W2 })).toBeNull();
    expect(buttonNames()).toEqual([reportCopy.W63]);
  });

  it.each([
    ['nothing', null],
    ['a synthetic report in a build that allows none', { ...liveReport(), synthetic: 'yes' }],
  ])('refuses %s in place of a report', async (_label, document) => {
    serve(graded(document));
    await talkThenEnd();
    expect(await screen.findByRole('heading', { name: reportCopy.W83 })).toBeVisible();
  });
});

describe('a failed grading (AC5, client half)', () => {
  it('shows the grading-failed card, says no score was saved and offers a new practice', async () => {
    serve(unscored('grading_failed'));
    await talkThenEnd();
    expect(await screen.findByRole('heading', { name: reportCopy.W67 })).toBeVisible();
    expect(screen).toHavePathname('/library/report');
    expect(screen.getByText(reportCopy.W64)).toBeVisible();
    [reportCopy.W75, reportCopy.W79].forEach((line) => expect(screen.getByText(line)).toBeVisible());
    expect(buttonNames()).toEqual([reportCopy.W63]);
    expect(screen.queryByRole('heading', { name: reportCopy.W44 })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: reportCopy.W63 }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });

  it('shows the support resources for a crisis attempt, as a crisis failure report does', async () => {
    serve(unscored('grading_failed'));
    await talkThenEnd(request(crisis));
    expect(await screen.findByRole('heading', { name: reportCopy.W67 })).toBeVisible();
    expect(screen.getByRole('heading', { name: reportCopy.W44 })).toBeVisible();
  });

  it('draws the same card as the grader’s own failure report', () => {
    // services/grading/cst_grading/reporting.py failure_report, as the session service relays it.
    const failureReport = {
      contract: 'cst.report',
      contract_version: '2.0.0',
      synthetic: false,
      scenario: { id: 'routine_intake', version: '1.0.0' },
      modality: 'text',
      state: 'failed',
      score_record_saved: false,
      actions: ['new_practice'],
      failure: { reason: 'grading', conversation_available: false },
    };
    const reading = readReport(failureReport, { allowSynthetic: false });
    expect(reading.kind).toBe('report');
    if (reading.kind !== 'report' || reading.report.state !== 'failed') throw new Error('not a failed report');
    expect(gradingFailedView).toEqual(failureView(reading.report));
  });
});

describe('the unscored ends that stay on the session screen', () => {
  it('tells a session that had already ended in the not-gradable words, not as lost', async () => {
    serve(unscored('already_ended'));
    await talkThenEnd();
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(screen.getByText(sessionCopy.ended.unscored.not_gradable)).toBeVisible();
    expect(screen.queryByText(sessionCopy.lost.title)).toBeNull();
    expect(screen).toHavePathname('/library/session');
    expect(handedReport()).toBeUndefined();
  });

  it('keeps today’s words while grading is not configured (R10)', async () => {
    serve(unscored('grading_unavailable'));
    await talkThenEnd();
    expect(await screen.findByText(sessionCopy.ended.unscored.grading_unavailable)).toBeVisible();
    expect(screen).toHavePathname('/library/session');
  });
});

describe('End session while a turn is on its way (R9)', () => {
  it('stays disabled until the reply lands, so no end is sent', async () => {
    let settle!: (value: unknown) => void;
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/sessions') return started;
      if (path === '/v1/sessions/turns') return new Promise((resolve) => (settle = resolve));
      return respond(path);
    });
    await signInForTest('approved');
    setStartRequest(request());
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    const box = () => screen.getByLabelText(sessionCopy.composer.label);
    await waitFor(() => expect(box()).toBeVisible());
    await fireEvent.changeText(box(), 'Hello');
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
    const end = screen.getByRole('button', { name: sessionCopy.end.label });
    expect(end).toBeDisabled();
    await fireEvent.press(end);
    expect(screen.queryByLabelText(sessionCopy.confirmEnd.title)).toBeNull();
    expect(testApi.mock.calls.filter(([path]) => path === '/v1/sessions/end')).toHaveLength(0);
    await act(async () => settle(reply));
    await waitFor(() => expect(screen.getByRole('button', { name: sessionCopy.end.label })).toBeEnabled());
  });
});

describe('the session screen source', () => {
  it('opens the report screen with no route parameters', () => {
    const source = readFileSync(resolve(__dirname, '../src/session/useConversation.ts'), 'utf8');
    expect(source.match(/router\.\w+\([^)]*\)/g)).toEqual(["router.replace('/library/report')"]);
  });
});
