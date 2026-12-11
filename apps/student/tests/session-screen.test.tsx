import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { ApiError } from '../src/auth/transport';
import { preparationCopy, preparationHeading } from '../src/preparation/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, readStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { callsTo, focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi, testSession } from './support/auth';
import { resetConnectivity, setOnline } from './support/connectivity';
import { libraryItems } from './support/scenarios';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

const [routine, , crisis] = libraryItems;
const name = routine.client_name;

const started = (remaining = 600000) => ({ session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remaining });
const reply = (text: string, n: number, remaining = 500000) => ({ reply: text, state: `state-${n}`, remaining_ms: remaining, conduct: 'none' });
const ended = (by: 'student' | 'time_limit' = 'student') => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: by });

type Answer = unknown | Error | (() => Promise<unknown>);
type Script = Partial<Record<'/v1/sessions' | '/v1/sessions/turns' | '/v1/sessions/end', Answer[]>>;

// Answers each session route from its queue in order (the last answer repeats); everything else as usual.
function serve(script: Script) {
  testApi.mockImplementation(async (path) => {
    const queue = script[path as keyof Script];
    if (!queue) return respond(path);
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (typeof next === 'function') return (next as () => Promise<unknown>)();
    if (next instanceof Error) throw next;
    return next;
  });
}

// A promise the test settles later, for a turn or end that is still on its way.
function held() {
  let settle!: (value: unknown) => void;
  const promise = new Promise<unknown>((resolve) => (settle = resolve));
  return { answer: () => promise, settle };
}

const request = (overrides: Partial<StartRequest> = {}): StartRequest => ({
  scenarioId: routine.id,
  format: 'text',
  optedIn: false,
  clientName: name,
  avatarTone: 'sage',
  ...overrides,
});

async function openSession(start: StartRequest | null = request()) {
  await signInForTest('approved');
  if (start) setStartRequest(start);
  await renderRouter('./src/app', { initialUrl: '/library/session' });
}

const box = () => screen.getByLabelText(sessionCopy.composer.label);
const sendButton = () => screen.getByRole('button', { name: sessionCopy.composer.sendName });
const endButton = () => screen.getByRole('button', { name: sessionCopy.end.label });

async function waitForActive() {
  await waitFor(() => expect(box()).toBeVisible());
}

async function type(text: string) {
  await fireEvent.changeText(box(), text);
}

async function sendMessage(text: string) {
  await type(text);
  await fireEvent.press(sendButton());
}

const turnBodies = () => callsTo('/v1/sessions/turns').map(([, , body]) => body);
const endBodies = () => callsTo('/v1/sessions/end').map(([, , body]) => body);

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a text session from start to end (AC1)', () => {
  it('starts from preparation with the client’s name, sends, shows the reply, and ends after a confirmation', async () => {
    serve({
      '/v1/sessions': [started()],
      '/v1/sessions/turns': [reply('I guess school has been a lot lately.', 1)],
      '/v1/sessions/end': [ended()],
    });
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
    await screen.findByRole('heading', { name: preparationHeading(name) });
    await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));

    await waitForActive();
    expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(screen.getByText(sessionCopy.subtitle)).toBeVisible();
    expect(screen.getByRole('timer')).toHaveTextContent(/^10:00/);
    expect(screen.getByText(sessionCopy.thread.ready(name))).toBeVisible();
    expect(callsTo('/v1/sessions')[0][2]).toEqual({
      scenario_id: routine.id,
      crisis_opt_in: false,
      save_transcript: false,
      modality: 'text',
    });
    // The handoff is spent once the session has it.
    expect(readStartRequest()).toBeUndefined();
    // No tab bar during a session.
    expect(screen.queryByRole('button', { name: 'Library' })).toBeNull();

    await sendMessage('  Hi, what brings you in today?  ');
    expect(await screen.findByText('I guess school has been a lot lately.')).toBeVisible();
    expect(turnBodies()).toEqual([{ state: 'state-0', text: 'Hi, what brings you in today?' }]);
    expect(screen.getByText(sessionCopy.thread.student(1))).toBeVisible();
    expect(screen.getByText(sessionCopy.thread.client(name, 1))).toBeVisible();
    expect(box()).toHaveDisplayValue('');

    await fireEvent.press(endButton());
    const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
    expect(within(dialog).getByText(sessionCopy.confirmEnd.body)).toBeVisible();
    await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));

    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(endBodies()).toEqual([{ state: 'state-1' }]);
    expect(screen.getByText(sessionCopy.ended.student.body(name))).toBeVisible();
    expect(screen.getByText(sessionCopy.ended.unscored.grading_unavailable)).toBeVisible();
    // The conversation is cleared and the session controls are gone (D-5).
    expect(screen.queryByText('I guess school has been a lot lately.')).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.backToLibrary }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
  });

  it('keeps practicing when the end confirmation is cancelled', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession();
    await waitForActive();
    await fireEvent.press(endButton());
    const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
    await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.cancel }));
    await waitFor(() => expect(screen.queryByLabelText(sessionCopy.confirmEnd.title)).toBeNull());
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
    expect(box()).toBeVisible();
  });

  it('goes back to preparation to practice the scenario again', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/end': [ended()] });
    await openSession();
    await waitForActive();
    await fireEvent.press(endButton());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    await fireEvent.press(await screen.findByRole('button', { name: sessionCopy.ended.again }));
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    expect(await screen.findByRole('heading', { name: preparationHeading(name) })).toBeVisible();
  });

  it.each([
    ['grading_unavailable', 'student', sessionCopy.ended.unscored.grading_unavailable],
    ['empty_session', 'student', sessionCopy.ended.unscored.empty_session],
    ['empty_session', 'time_limit', sessionCopy.ended.unscored.empty_session],
    ['not_gradable', 'student', sessionCopy.ended.unscored.not_gradable],
    ['a_reason_from_a_newer_service', 'student', sessionCopy.ended.unscored.unknown],
  ])('explains an end with reason %s (by %s) and says no score was saved', async (reason, by, words) => {
    serve({ '/v1/sessions': [started(by === 'time_limit' ? 3000 : 600000)], '/v1/sessions/end': [{ outcome: 'unscored', reason, ended_by: by }] });
    if (by === 'time_limit') jest.useFakeTimers();
    await openSession();
    await waitForActive();
    if (by === 'time_limit') {
      await act(async () => {
        jest.advanceTimersByTime(3500);
      });
    } else {
      await fireEvent.press(endButton());
      await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    }
    const title = by === 'time_limit' ? sessionCopy.ended.timeLimit.title : sessionCopy.ended.student.title;
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    // Only the paragraph for this reason is shown.
    const others = Object.values(sessionCopy.ended.unscored).filter((text) => text !== words);
    others.forEach((text) => expect(screen.queryByText(text)).toBeNull());
  });

  it('says in every end reason that nothing was scored or saved (REC-4)', () => {
    Object.values(sessionCopy.ended.unscored).forEach((text) => {
      expect(text).toMatch(/wasn't scored|couldn't be scored|nothing to score/);
      expect(text).toMatch(/wasn't saved|Nothing from this session was saved/);
    });
  });

  it('sends the opt-in this visit gave, and falls back to "Your client" without a name', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession(request({ scenarioId: crisis.id, optedIn: true, clientName: undefined, avatarTone: undefined }));
    await waitForActive();
    expect(screen.getByRole('heading', { name: sessionCopy.fallbackName })).toBeVisible();
    expect(callsTo('/v1/sessions')[0][2]).toMatchObject({ scenario_id: crisis.id, crisis_opt_in: true });
  });
});

describe('waiting for a reply', () => {
  it('moves the message into the thread at once, clears the box and holds Send and End until the reply', async () => {
    const turn = held();
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [turn.answer] });
    await openSession();
    await waitForActive();
    await sendMessage('How are you feeling?');
    expect(screen.getByText('How are you feeling?')).toBeVisible();
    expect(screen.getByText(sessionCopy.thread.replying(name))).toBeVisible();
    expect(box()).toHaveDisplayValue('');
    expect(box()).toHaveProp('editable', false);
    expect(sendButton()).toBeBusy();
    expect(endButton()).toBeDisabled();
    await act(async () => turn.settle(reply('Tired, mostly.', 1)));
    expect(await screen.findByText('Tired, mostly.')).toBeVisible();
    expect(screen.queryByText(sessionCopy.thread.replying(name))).toBeNull();
    expect(endButton()).toBeEnabled();
  });

  it('announces each client turn once, politely, with the client’s name', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [reply('First reply.', 1), reply('Second reply.', 2)] });
    await openSession();
    await waitForActive();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined).mockClear();
    await sendMessage('One');
    await screen.findByText('First reply.');
    await sendMessage('Two');
    await screen.findByText('Second reply.');
    const said = announce.mock.calls.map(([message]) => message);
    expect(said.filter((message) => message.startsWith(`${name}:`))).toEqual([`${name}: First reply.`, `${name}: Second reply.`]);
    // The student's own turns are never read out.
    expect(said.some((message) => message.includes('One') || message.includes('Two'))).toBe(false);
  });
});

describe('when a message is not sent', () => {
  it('puts the text back with a banner and resends it with Try again', async () => {
    serve({
      '/v1/sessions': [started()],
      '/v1/sessions/turns': [new TypeError('Network request failed'), reply('Got it.', 1)],
    });
    await openSession();
    await waitForActive();
    await sendMessage('Can you tell me more?');
    expect(await screen.findByText(sessionCopy.turnFailed.title)).toBeVisible();
    expect(box()).toHaveDisplayValue('Can you tell me more?');
    expect(screen.queryByText(sessionCopy.thread.student(1))).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.turnFailed.action }));
    expect(await screen.findByText('Got it.')).toBeVisible();
    expect(turnBodies()).toEqual([
      { state: 'state-0', text: 'Can you tell me more?' },
      { state: 'state-0', text: 'Can you tell me more?' },
    ]);
    expect(screen.queryByText(sessionCopy.turnFailed.title)).toBeNull();
  });

  it('puts a refused message back with the field error', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [new ApiError(400)] });
    await openSession();
    await waitForActive();
    await sendMessage('Refused text');
    expect(await screen.findByText(sessionCopy.composer.rejected)).toBeVisible();
    expect(box()).toHaveDisplayValue('Refused text');
    await type('Refused text, changed');
    expect(screen.queryByText(sessionCopy.composer.rejected)).toBeNull();
  });

  it('replaces the box with a warning at the turn limit and focuses End session', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [new ApiError(409, 'turn_limit_reached')] });
    await openSession();
    await waitForActive();
    const { focus } = spyOnAccessibility();
    await sendMessage('One more');
    expect(await screen.findByText(sessionCopy.turnLimit.title)).toBeVisible();
    expect(screen.queryByLabelText(sessionCopy.composer.label)).toBeNull();
    expect(endButton()).toBeEnabled();
    expect(focusedLabels(focus)).toContain(sessionCopy.end.label);
  });

  it('shows the lost card, starts a fresh session with a notice, and keeps no earlier turn', async () => {
    serve({
      '/v1/sessions': [started()],
      '/v1/sessions/turns': [reply('Before the loss.', 1), new ApiError(503, 'persona_unavailable')],
    });
    await openSession();
    await waitForActive();
    await sendMessage('One');
    await screen.findByText('Before the loss.');
    const { focus } = spyOnAccessibility();
    await sendMessage('Two');
    expect(await screen.findByRole('heading', { name: sessionCopy.lost.title })).toBeVisible();
    expect(screen.getByText(sessionCopy.lost.eyebrow)).toBeVisible();
    expect(focusedLabels(focus)).toContain(sessionCopy.lost.title);
    expect(screen.queryByText('Before the loss.')).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.lost.restart }));
    await waitForActive();
    expect(screen.getByText(sessionCopy.newAttempt.title)).toBeVisible();
    expect(screen.getByText(sessionCopy.newAttempt.body, { exact: false })).toBeVisible();
    expect(screen.getByText(sessionCopy.thread.ready(name))).toBeVisible();
    expect(callsTo('/v1/sessions')).toHaveLength(2);
  });
});

describe('the character limit', () => {
  it('shows no count below 1,800, a quiet count from 1,800 with one announcement, and an error over 2,000', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession();
    await waitForActive();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined).mockClear();
    await type('a'.repeat(1799));
    expect(screen.queryByText(/of 2,000 characters/)).toBeNull();
    await type('a'.repeat(1850));
    expect(screen.getByText('1,850 of 2,000 characters')).toBeVisible();
    await type('a'.repeat(1860));
    expect(announce.mock.calls.map(([message]) => message)).toEqual(['150 characters left.']);
    expect(sendButton()).toBeEnabled();
    await type('a'.repeat(2001));
    expect(screen.getByText('Your message is 1 character over the 2,000-character limit. Shorten it to send.')).toBeVisible();
    expect(sendButton()).toBeDisabled();
    // The text is never cut.
    expect(box()).toHaveDisplayValue('a'.repeat(2001));
  });

  it('keeps Send disabled with no error for a blank message', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession();
    await waitForActive();
    expect(sendButton()).toBeDisabled();
    await type('   \n ');
    expect(sendButton()).toBeDisabled();
    expect(screen.queryByText(/over the 2,000-character limit/)).toBeNull();
  });
});

describe('the time limit (AC2)', () => {
  it('closes the box at zero, ends the session itself and shows "Time’s up"', async () => {
    jest.useFakeTimers();
    serve({ '/v1/sessions': [started(3000)], '/v1/sessions/end': [ended('time_limit')] });
    await openSession();
    await waitForActive();
    expect(screen.getByRole('timer')).toHaveTextContent(/^00:03/);
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.timeLimit.title })).toBeVisible();
    expect(endBodies()).toEqual([{ state: 'state-0' }]);
    expect(screen.getByText(sessionCopy.ended.timeLimit.body(name))).toBeVisible();
    expect(screen.queryByLabelText(sessionCopy.composer.label)).toBeNull();
  });

  it('never shows a reply that arrives after the time, and ends with its state', async () => {
    jest.useFakeTimers();
    const turn = held();
    const end = held();
    serve({ '/v1/sessions': [started(3000)], '/v1/sessions/turns': [turn.answer], '/v1/sessions/end': [end.answer] });
    await openSession();
    await waitForActive();
    await sendMessage('Last words');
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(screen.getByText(sessionCopy.timeUpClosed)).toBeVisible();
    expect(screen.queryByLabelText(sessionCopy.composer.label)).toBeNull();
    expect(screen.getByRole('timer')).toHaveTextContent(/^00:00/);
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
    await act(async () => turn.settle(reply('Too late to show.', 1)));
    await waitFor(() => expect(endBodies()).toEqual([{ state: 'state-1' }]));
    expect(screen.queryByText('Too late to show.')).toBeNull();
    await act(async () => end.settle(ended('time_limit')));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.timeLimit.title })).toBeVisible();
    expect(screen.queryByText('Too late to show.')).toBeNull();
  });

  it('closes the end confirmation when the time runs out', async () => {
    jest.useFakeTimers();
    serve({ '/v1/sessions': [started(3000)], '/v1/sessions/end': [ended('time_limit')] });
    await openSession();
    await waitForActive();
    await fireEvent.press(endButton());
    expect(await screen.findByLabelText(sessionCopy.confirmEnd.title)).toBeVisible();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.timeLimit.title })).toBeVisible();
    expect(screen.queryByLabelText(sessionCopy.confirmEnd.title)).toBeNull();
  });
});

describe('when the session can’t end', () => {
  it('keeps the conversation after a failed student end and tries again from the banner', async () => {
    serve({
      '/v1/sessions': [started()],
      '/v1/sessions/turns': [reply('Still here.', 1)],
      '/v1/sessions/end': [new TypeError('Network request failed'), ended()],
    });
    await openSession();
    await waitForActive();
    await sendMessage('Hello');
    await screen.findByText('Still here.');
    await fireEvent.press(endButton());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.getByText('Still here.')).toBeVisible();
    expect(endButton()).toBeEnabled();
    expect(box()).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.endFailed.action }));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(endBodies()).toEqual([{ state: 'state-1' }, { state: 'state-1' }]);
  });

  it('shows the lost card when the end finds the state unusable', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/end': [new ApiError(409, 'state_invalid')] });
    await openSession();
    await waitForActive();
    await fireEvent.press(endButton());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    expect(await screen.findByRole('heading', { name: sessionCopy.lost.title })).toBeVisible();
  });
});

describe('starting', () => {
  it('shows the client’s name and a polite status, with no timer or End session, while it starts', async () => {
    const start = held();
    serve({ '/v1/sessions': [start.answer] });
    const { announce, focus } = spyOnAccessibility();
    await openSession();
    expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(screen.getByText(sessionCopy.starting(name))).toBeVisible();
    expect(announce).toHaveBeenCalledWith(sessionCopy.starting(name));
    expect(focusedLabels(focus)).toContain(name);
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();
    await act(async () => start.settle(started()));
    await waitForActive();
  });

  it('offers Try again after a failed start, busy while it retries', async () => {
    const retry = held();
    serve({ '/v1/sessions': [new TypeError('Network request failed'), retry.answer] });
    await openSession();
    expect(await screen.findByRole('heading', { name: sessionCopy.startFailed.title })).toBeVisible();
    expect(screen.getByText(sessionCopy.startFailed.body)).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.startFailed.action }));
    expect(screen.getByRole('heading', { name: sessionCopy.startFailed.title })).toBeVisible();
    expect(screen.getByRole('button', { name: sessionCopy.startFailed.busy })).toBeBusy();
    await act(async () => retry.settle(started()));
    await waitForActive();
  });

  it.each([
    ['unavailable', new ApiError(404, 'scenario_unavailable'), sessionCopy.unavailable, sessionCopy.backToLibrary, '/library'],
    ['opt-in', new ApiError(403, 'opt_in_required'), sessionCopy.optIn, sessionCopy.backToPreparation, '/library/preparation'],
  ])('explains a refused start (%s) and offers the way back', async (_, error, words, back, path) => {
    serve({ '/v1/sessions': [error] });
    const { focus } = spyOnAccessibility();
    await openSession();
    expect(await screen.findByRole('heading', { name: words.title })).toBeVisible();
    expect(screen.getByText(words.body)).toBeVisible();
    expect(focusedLabels(focus)).toContain(words.title);
    await fireEvent.press(screen.getByRole('button', { name: back }));
    await waitFor(() => expect(screen).toHavePathname(path));
  });

  it('says no session is open after a reload or deep link, and starts nothing', async () => {
    await openSession(null);
    expect(screen.getByRole('heading', { name: sessionCopy.noSession.title })).toBeVisible();
    expect(screen.getByText(sessionCopy.noSession.body)).toBeVisible();
    expect(callsTo('/v1/sessions')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.backToLibrary }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });

  it('says voice practice is not available yet, and starts nothing', async () => {
    await openSession(request({ format: 'voice' }));
    expect(screen.getByRole('heading', { name: sessionCopy.voice.title })).toBeVisible();
    expect(callsTo('/v1/sessions')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.backToPreparation }));
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
  });
});

describe('leaving and connection', () => {
  it('asks before leaving a held conversation, and keeps it on "Keep practicing"', async () => {
    serve({ '/v1/sessions': [started()] });
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
    await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
    await waitForActive();
    await type('A draft');
    await act(async () => router.back());
    const dialog = await screen.findByLabelText(sessionCopy.leave.title);
    expect(within(dialog).getByText(sessionCopy.leave.body)).toBeVisible();
    await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.leave.cancel }));
    expect(screen).toHavePathname('/library/session');
    expect(box()).toHaveDisplayValue('A draft');

    await act(async () => router.back());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.leave.title)).getByRole('button', { name: sessionCopy.leave.confirm }));
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
  });

  it('still reaches Sign in when the student is signed out mid-session', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession();
    await waitForActive();
    await act(async () => testSession.signOut());
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  });

  it('warns while the device is offline and holds Send', async () => {
    serve({ '/v1/sessions': [started()] });
    await openSession();
    await waitForActive();
    await type('Hello');
    await act(async () => setOnline(false));
    expect(screen.getByText(sessionCopy.offline.title)).toBeVisible();
    expect(sendButton()).toBeDisabled();
    await act(async () => setOnline(true));
    expect(screen.queryByText(sessionCopy.offline.title)).toBeNull();
    expect(sendButton()).toBeEnabled();
  });
});

// Captures the app-state listeners so a test can send the app to the background and back.
function fakeAppState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener as (state: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  return { move: (state: AppStateStatus) => act(async () => listeners.forEach((listener) => listener(state))) };
}

describe('the app-switcher snapshot (DAT-1)', () => {
  const cover = () => screen.queryByTestId('privacy-cover', { includeHiddenElements: true });

  it.each(['inactive', 'background'] as const)(
    'covers the thread and the message box while the app is %s, and uncovers them when it returns',
    async (state) => {
      const appState = fakeAppState();
      serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [reply('Something private.', 1)] });
      await openSession();
      await waitForActive();
      await sendMessage('Said in confidence');
      await screen.findByText('Something private.');
      await type('A draft');
      expect(cover()).toBeNull();

      await appState.move(state);
      const shown = cover();
      expect(shown).not.toBeNull();
      // Only the cover's own words, kept from screen readers; nothing from the conversation.
      expect(shown).toHaveTextContent(`${sessionCopy.hidden.title}${sessionCopy.hidden.body}`);
      expect(shown).not.toHaveTextContent(/Something private|Said in confidence|A draft|paused/i);
      expect(shown).not.toBeVisible();
      expect(shown).toHaveStyle({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });

      await appState.move('active');
      expect(cover()).toBeNull();
      // Nothing was lost while it was covered.
      expect(screen.getByText('Something private.')).toBeVisible();
      expect(box()).toHaveDisplayValue('A draft');
    },
  );

  it('covers a conversation that is ending or out of time too, but nothing once it has ended', async () => {
    const appState = fakeAppState();
    const end = held();
    serve({ '/v1/sessions': [started()], '/v1/sessions/end': [end.answer] });
    await openSession();
    await waitForActive();
    await fireEvent.press(endButton());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    await appState.move('background');
    expect(cover()).not.toBeNull();
    await act(async () => end.settle(ended()));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(cover()).toBeNull();
  });
});

// Every module the source can load: `from '…'` or `from "…"` (imports and re-exports), a bare
// `import '…'`, `require(…)` and `import(…)`.
const loadedModules = (source: string) =>
  [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g)].map(([, , from]) => from);

describe('what the session never shows or uses (AC3, AC4)', () => {
  const read = (path: string) => [path, readFileSync(resolve(__dirname, '../src', path), 'utf8')] as const;
  const sources = [
    ...[
      'SessionScreen.tsx',
      'Thread.tsx',
      'Composer.tsx',
      'SessionCard.tsx',
      'copy.ts',
      'useNow.ts',
      'useAppAway.ts',
      'usePageHide.ts',
      'usePageHide.web.ts',
      'conversation.ts',
    ].map((file) => read(`session/${file}`)),
    // The shared pieces the conversation passes through on its way to the screen.
    ...['components/TextField.tsx', 'components/Dialog.tsx', 'components/Banner.tsx', 'auth/session.ts', 'auth/transport.ts'].map(read),
    read('app/(student)/library/session.tsx'),
  ];

  it('finds every way a module is loaded', () => {
    const sample = [
      "import { a } from 'single-quoted';",
      'import { b } from "double-quoted";',
      "export { c } from './re-exported';",
      "import 'side-effect-only';",
      'const d = require("required");',
      "const e = require( 'spaced' );",
      'const f = await import("dynamic");',
      'const g = import(`template`);',
    ].join('\n');
    expect(loadedModules(sample)).toEqual([
      'single-quoted',
      'double-quoted',
      './re-exported',
      'side-effect-only',
      'required',
      'spaced',
      'dynamic',
      'template',
    ]);
  });

  it.each(sources)('%s loads no audio, microphone, storage, linking or analytics module', (_, source) => {
    loadedModules(source).forEach((from) => expect(from).not.toMatch(/expo-av|audio|speech|linking|storage|store|analytics/i));
    expect(source).not.toMatch(/getUserMedia|MediaRecorder|requestPermissionsAsync|new Audio\(/i);
    expect(source).not.toMatch(/SecureStore|AsyncStorage|localStorage|sessionStorage|indexedDB/i);
    expect(source).not.toMatch(/console\.|Linking\.|setParams|history\.(push|replace)State/i);
  });

  it('shows no score, rating, hint or microphone control during a session', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [reply('Okay.', 1)] });
    await openSession();
    await waitForActive();
    await sendMessage('Hello');
    await screen.findByText('Okay.');
    expect(screen.queryByText(/score|rating|hint|well done|great job|suggest/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /voice|mic|speak|record/i })).toBeNull();
  });
});
