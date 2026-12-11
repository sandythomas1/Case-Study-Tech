import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';
import { preparationCopy } from '../src/preparation/copy';
import { reportCopy } from '../src/report/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { createFakeVoice, type FakeVoice } from '../src/voice/fakeVoice';
import { callsTo, focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// The conduct safeguards on the practice screen (#33, R5): the warning strip under the session
// header, and the conduct-ended card that offers no way to end or grade the attempt (D-5).

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

let mockVoicePort: FakeVoice | null = null;
jest.mock('../src/voice/runtime', () => ({
  get voicePort() {
    return mockVoicePort;
  },
}));

const [routine] = libraryItems;
const name = routine.client_name;
const warning = sessionCopy.conductWarning;
const endedCopy = sessionCopy.conductEnded;

const started = () => ({ session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 });
const reply = (text: string, n: number, conduct: 'none' | 'warning' = 'none') => ({
  reply: text,
  state: `state-${n}`,
  remaining_ms: 500000 - n,
  conduct,
});
const conductEnded = { reply: null, state: null, remaining_ms: null, conduct: 'ended' };

// Answers each turn from `turns` in order; every other route as usual.
function serve(turns: unknown[]) {
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started();
    if (path === '/v1/sessions/turns') return turns.shift();
    if (path === '/v1/sessions/end') return { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };
    return respond(path);
  });
}

const request = (overrides: Partial<StartRequest> = {}): StartRequest => ({
  scenarioId: routine.id,
  format: 'text',
  optedIn: false,
  clientName: name,
  avatarTone: 'sage',
  ...overrides,
});

const box = () => screen.getByLabelText(sessionCopy.composer.label);

async function openTextSession(turns: unknown[]) {
  serve(turns);
  await signInForTest('approved');
  setStartRequest(request());
  await renderRouter('./src/app', { initialUrl: '/library/session' });
  await waitFor(() => expect(box()).toBeVisible());
}

async function sendMessage(text: string) {
  await fireEvent.changeText(box(), text);
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
}

const strip = () => screen.queryByTestId('conduct-warning');
const warningSaid = `${warning.title} ${warning.body}`;

// Everything iOS and Android were told to read out, in order.
const spyOnAnnouncements = () =>
  jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined).mockClear();
const said = (announce: jest.SpyInstance) => announce.mock.calls.map(([message]) => message as string);
const endButton = () => screen.queryByRole('button', { name: sessionCopy.end.label });

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  mockVoicePort = null;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the conduct warning (SAF-2, capture *-15)', () => {
  it('shows no strip until a turn draws the warning', async () => {
    await openTextSession([reply('Okay.', 1)]);
    expect(strip()).toBeNull();
    await sendMessage('How has your week been?');
    expect(await screen.findByText('Okay.')).toBeVisible();
    expect(strip()).toBeNull();
  });

  it('shows the strip as an alert, and the session carries on with its usual controls', async () => {
    await openTextSession([reply('That hurt to hear.', 1, 'warning'), reply('Alright.', 2)]);
    await sendMessage('First message');
    expect(await screen.findByText('That hurt to hear.')).toBeVisible();

    const shown = strip();
    expect(shown).not.toBeNull();
    expect(shown).toHaveTextContent(`${warning.title} ${warning.body}`);
    expect(screen.getByRole('alert', { name: `${warning.title} ${warning.body}` })).toBeVisible();
    expect(warning).toEqual({ title: 'Please keep language respectful.', body: 'Repeating this will end the session.' });
    // On a phone the strip keeps its inset from the screen's edges.
    expect(shown).toHaveStyle({ paddingHorizontal: 16 });
    // The box, End session and the timer all stay.
    expect(box()).toBeVisible();
    expect(box()).toHaveProp('editable', true);
    expect(endButton()).toBeVisible();
    expect(screen.getByRole('timer')).toBeVisible();

    // A later turn goes out with the new state, and the strip stays: the same one, so it isn't read out again.
    await sendMessage('Second message');
    expect(await screen.findByText('Alright.')).toBeVisible();
    expect(callsTo('/v1/sessions/turns').map(([, , body]) => body)).toEqual([
      { state: 'state-0', text: 'First message' },
      { state: 'state-1', text: 'Second message' },
    ]);
    expect(strip()).toBe(shown);
    expect(screen.getAllByRole('alert', { name: `${warning.title} ${warning.body}` })).toHaveLength(1);
  });

  it('tells iOS and Android once, queued after the client\'s reply, and never again for later turns', async () => {
    await openTextSession([reply('That hurt to hear.', 1, 'warning'), reply('Alright.', 2), reply('Go on.', 3)]);
    const announce = spyOnAnnouncements();
    await sendMessage('First message');
    expect(await screen.findByText('That hurt to hear.')).toBeVisible();
    await waitFor(() => expect(said(announce)).toContain(warningSaid));
    const heard = said(announce);
    expect(heard.indexOf(warningSaid)).toBeGreaterThan(heard.indexOf(`${name}: That hurt to hear.`));
    expect(heard.indexOf(`${name}: That hurt to hear.`)).toBeGreaterThanOrEqual(0);
    expect(announce).toHaveBeenCalledWith(warningSaid, { queue: true });

    await sendMessage('Second message');
    expect(await screen.findByText('Alright.')).toBeVisible();
    await sendMessage('Third message');
    expect(await screen.findByText('Go on.')).toBeVisible();
    expect(said(announce).filter((message) => message === warningSaid)).toHaveLength(1);
  });

  it('says nothing about the warning while no turn has drawn it', async () => {
    await openTextSession([reply('Okay.', 1)]);
    const announce = spyOnAnnouncements();
    await sendMessage('How has your week been?');
    expect(await screen.findByText('Okay.')).toBeVisible();
    expect(said(announce)).not.toContain(warningSaid);
  });
});

describe('a session ended for conduct (SAF-1, SAF-2, capture *-16, D-5)', () => {
  it('replaces the conversation with the conduct card, hides End session and moves focus to its heading', async () => {
    await openTextSession([conductEnded]);
    const { focus } = spyOnAccessibility();
    await sendMessage('A message the safeguards end the session on');

    const heading = await screen.findByRole('heading', { name: endedCopy.title });
    expect(heading).toBeVisible();
    expect(screen.getByText(endedCopy.eyebrow)).toBeVisible();
    expect(screen.getByText("Your conversation has been cleared and wasn't saved.")).toBeVisible();
    expect(endedCopy).toEqual({
      eyebrow: 'Session ended',
      title: 'This session has ended. No score was generated or saved.',
      body: "Your conversation has been cleared and wasn't saved.",
      action: 'Return to scenarios',
    });
    // The report's conduct card reads the same words (W65, W76, W79).
    expect(reportCopy.W65).toBe(endedCopy.eyebrow);
    expect(reportCopy.W76).toBe(endedCopy.title);
    expect(reportCopy.W79).toBe(endedCopy.body);
    await waitFor(() => expect(focusedLabels(focus)).toContain(endedCopy.title));

    // Nothing of the session is left to use: no End session, no timer, no box, no turns.
    expect(endButton()).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByLabelText(sessionCopy.composer.label)).toBeNull();
    expect(screen.queryByText('A message the safeguards end the session on')).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.props.accessibilityLabel ?? '')).not.toContain(sessionCopy.end.label);
    expect(screen.getByRole('button', { name: endedCopy.action })).toBeVisible();
    expect(screen.queryByText(/score:|\/ 5/i)).toBeNull();
  });

  it('never sends the end, even after the time limit passes', async () => {
    await openTextSession([conductEnded]);
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    await sendMessage('Ended here');
    await screen.findByRole('heading', { name: endedCopy.title });
    await act(async () => {
      jest.advanceTimersByTime(11 * 60 * 1000);
    });
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
    expect(callsTo('/v1/sessions/turns')).toHaveLength(1);
  });

  it('takes the student back to the library with Return to scenarios', async () => {
    await openTextSession([conductEnded]);
    await sendMessage('Ended here');
    await fireEvent.press(await screen.findByRole('button', { name: endedCopy.action }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
  });

  it('lets the student go back without the leave dialog, since nothing is held', async () => {
    serve([conductEnded]);
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
    await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
    await waitFor(() => expect(box()).toBeVisible());
    await sendMessage('Ended here');
    await screen.findByRole('heading', { name: endedCopy.title });
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    expect(screen.queryByLabelText(sessionCopy.leave.title)).toBeNull();
  });

  it('ends after a warning: the strip goes with the conversation', async () => {
    await openTextSession([reply('Please don’t.', 1, 'warning'), conductEnded]);
    await sendMessage('First');
    expect(await screen.findByText('Please don’t.')).toBeVisible();
    expect(strip()).not.toBeNull();
    await sendMessage('Second');
    await screen.findByRole('heading', { name: endedCopy.title });
    expect(strip()).toBeNull();
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
  });
});

describe('a voice session and the safeguards', () => {
  async function openVoiceSession(turns: unknown[]) {
    const { session } = jest.requireMock('../src/auth/runtime') as typeof import('../src/auth/runtime');
    const { sendTurn } = jest.requireActual('../src/session/sessionApi') as typeof import('../src/session/sessionApi');
    const port = createFakeVoice({
      microphone: 'granted',
      turns: [{ heard: 'First spoken line.', synthesis: 'unavailable' }, { heard: 'Second spoken line.' }],
      send: (state, text) => sendTurn(session, state, text),
    });
    mockVoicePort = port;
    serve(turns);
    await signInForTest('approved');
    setStartRequest(request({ format: 'voice' }));
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await fireEvent.press(await screen.findByRole('button', { name: sessionCopy.voice.check.begin }));
    await waitFor(() => expect(port.listening).toBe(true));
    return port;
  }

  it('shows the warning in voice and keeps it after a switch to text, told once', async () => {
    const port = await openVoiceSession([reply('I hear you.', 1, 'warning')]);
    const announce = spyOnAnnouncements();
    await act(async () => port.hear());
    expect(await screen.findByText('I hear you.')).toBeVisible();
    expect(strip()).toHaveTextContent(`${warning.title} ${warning.body}`);
    await waitFor(() => expect(said(announce)).toContain(warningSaid));
    const shown = strip();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.voice.useText }));
    await waitFor(() => expect(box()).toBeVisible());
    expect(strip()).toBe(shown);
    expect(said(announce).filter((message) => message === warningSaid)).toHaveLength(1);
  });

  it('stops listening and shows the conduct card with no End session when a spoken turn ends the session', async () => {
    const port = await openVoiceSession([conductEnded]);
    const releasesBefore = port.releases;
    await act(async () => port.hear());
    await screen.findByRole('heading', { name: endedCopy.title });
    expect(port.releases).toBeGreaterThan(releasesBefore);
    expect(port.listening).toBe(false);
    expect(endButton()).toBeNull();
    expect(screen.queryByRole('button', { name: sessionCopy.voice.useText })).toBeNull();
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
  });
});
