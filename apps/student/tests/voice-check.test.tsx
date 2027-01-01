import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { preparationCopy } from '../src/preparation/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { checkRows, voiceCheckState, type CheckInput } from '../src/session/voiceState';
import { createFakeVoice, type FakeVoice, type FakeVoiceScript } from '../src/voice/fakeVoice';
import type { MicrophoneAccess } from '../src/voice/port';
import { callsTo, focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi } from './support/auth';
import { recheck, resetConnectivity, setOnline } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// The voice check (row 08, R1, S1) and the microphone-denied card (row 09, R2, S2 = Issue AC2, SES-6).

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

let mockVoicePort: FakeVoice | null = null;
jest.mock('../src/voice/runtime', () => ({
  get voicePort() {
    return mockVoicePort;
  },
}));

const copy = sessionCopy.voice;
const [routine] = libraryItems;
const name = routine.client_name;
const started = { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };
const request: StartRequest = { scenarioId: routine.id, format: 'voice', optedIn: false, clientName: name, avatarTone: 'sage' };

function voice(script: Partial<FakeVoiceScript> = {}) {
  mockVoicePort = createFakeVoice({ send: async () => ({ kind: 'retryable' }), ...script });
  return mockVoicePort;
}

async function openCheck() {
  await signInForTest('approved');
  setStartRequest(request);
  await renderRouter('./src/app', { initialUrl: '/library/session' });
}

const row = (label: string, words: string) => screen.queryByLabelText(copy.check.row(label, words));
const connectionRow = (words: string) => row(copy.check.connection.label, words);
const microphoneRow = (words: string) => row(copy.check.microphone.label, words);
const button = (label: string) => screen.queryByRole('button', { name: label });
const sessionStarts = () => callsTo('/v1/sessions');

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  testApi.mockImplementation(async (path) => (path === '/v1/sessions' ? started : respond(path)));
  mockVoicePort = null;
});

afterEach(() => jest.restoreAllMocks());

describe('voiceCheckState', () => {
  const input = (overrides: Partial<CheckInput>): CheckInput => ({
    online: true,
    connection: 'ready',
    microphone: 'granted',
    retries: 0,
    ...overrides,
  });

  it.each<[Partial<CheckInput>, ReturnType<typeof voiceCheckState>]>([
    [{}, 'ready'],
    [{ connection: 'checking', microphone: 'not-asked' }, 'checking'],
    [{ microphone: 'not-asked' }, 'checking'],
    [{ microphone: 'unknown' }, 'checking'],
    [{ microphone: 'prompting' }, 'prompting'],
    [{ online: 'unknown', microphone: 'granted' }, 'checking'],
    [{ online: false, microphone: 'not-asked' }, 'offline'],
    [{ online: false, microphone: 'granted' }, 'offline'],
    [{ connection: 'unavailable', microphone: 'not-asked' }, 'unreachable'],
    [{ microphone: 'denied' }, 'denied'],
    [{ microphone: 'denied', retries: 1 }, 'denied-again'],
    [{ microphone: 'unusable' }, 'unusable'],
    [{ microphone: 'denied', online: false }, 'denied'],
  ])('%p is %s', (overrides, state) => {
    expect(voiceCheckState(input(overrides))).toBe(state);
  });

  it('shows "Begin session" only when both rows are ready', () => {
    const ready = checkRows('ready', 'ready', 'granted');
    expect([ready.connection.ready, ready.microphone.ready]).toEqual([true, true]);
    const checking = checkRows('checking', 'checking', 'not-asked');
    expect([checking.connection.words, checking.microphone.words]).toEqual([copy.check.connection.checking, copy.check.microphone.checking]);
    const offline = checkRows('offline', 'checking', 'not-asked');
    expect([offline.connection.words, offline.microphone.words]).toEqual([copy.check.connection.offline, copy.check.microphone.notChecked]);
    const unreachable = checkRows('unreachable', 'unavailable', 'not-asked');
    expect([unreachable.connection.words, unreachable.microphone.words]).toEqual([
      copy.check.connection.unreachable,
      copy.check.microphone.notChecked,
    ]);
    const prompting = checkRows('prompting', 'ready', 'prompting');
    expect([prompting.connection.words, prompting.microphone.words]).toEqual([copy.check.connection.ready, copy.check.microphone.prompting]);
  });
});

describe('the voice check (S1)', () => {
  it('checks the connection, then the microphone, and offers "Begin session" only once both are ready', async () => {
    let grant: (access: MicrophoneAccess) => void = () => undefined;
    const port = voice();
    const request = jest.spyOn(port, 'requestMicrophone').mockImplementation(() => new Promise((resolve) => (grant = resolve)));
    const { focus } = spyOnAccessibility();
    await openCheck();
    expect(screen.getByRole('heading', { name: copy.check.title })).toBeVisible();
    expect(screen.getByText(copy.check.eyebrow(name))).toBeVisible();
    expect(focusedLabels(focus)).toContain(copy.check.title);
    await waitFor(() => expect(microphoneRow(copy.check.microphone.prompting)).not.toBeNull());
    expect(connectionRow(copy.check.connection.ready)).not.toBeNull();
    expect(button(copy.check.begin)).toBeNull();
    expect(button(copy.useText)).toBeEnabled();

    await act(async () => grant('granted'));
    await waitFor(() => expect(microphoneRow(copy.check.microphone.ready)).not.toBeNull());
    expect(screen.getByText(copy.check.ready)).toBeVisible();
    expect(button(copy.check.begin)).toBeEnabled();
    // Nothing started, and nothing listened, during the check.
    expect(sessionStarts()).toHaveLength(0);
    expect(port.calls).toEqual(['checkConnection', 'checkMicrophone']);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('stacks each row’s label above its status on a phone, the same in both rows (F6)', async () => {
    voice({ microphone: 'granted' });
    await openCheck();
    await screen.findByRole('button', { name: copy.check.begin });
    const rows = screen.getAllByTestId('voice-check-row');
    expect(rows).toHaveLength(2);
    rows.forEach((checkRow) => expect(checkRow).toHaveStyle({ flexDirection: 'column', alignItems: 'flex-start' }));
  });

  it('skips the prompt when the microphone is already allowed', async () => {
    const port = voice({ microphone: 'granted' });
    await openCheck();
    await screen.findByRole('button', { name: copy.check.begin });
    expect(port.calls).toEqual(['checkConnection', 'checkMicrophone']);
  });

  it('shows "Checking…" on both rows while it checks', async () => {
    const port = voice();
    jest.spyOn(port, 'checkConnection').mockImplementation(() => new Promise(() => undefined));
    await openCheck();
    expect(connectionRow(copy.check.connection.checking)).not.toBeNull();
    expect(microphoneRow(copy.check.microphone.checking)).not.toBeNull();
    expect(screen.getByText(copy.check.checking)).toBeVisible();
    expect(button(copy.check.begin)).toBeNull();
  });

  it('begins the voice session from the check, and only then starts the session', async () => {
    voice({ microphone: 'granted' });
    await openCheck();
    await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
    await waitFor(() => expect(sessionStarts()).toHaveLength(1));
    expect(sessionStarts()[0][2]).toMatchObject({ modality: 'text', scenario_id: routine.id });
    expect(await screen.findByRole('button', { name: copy.mute })).toBeVisible();
  });

  it('opens the text session for the same request with "Use text instead", and never listens', async () => {
    const port = voice();
    await openCheck();
    await fireEvent.press(await screen.findByRole('button', { name: copy.useText }));
    await waitFor(() => expect(screen.getByLabelText(sessionCopy.composer.label)).toBeVisible());
    expect(sessionStarts()).toHaveLength(1);
    expect(port.calls).not.toContain('takeTurn');
    expect(screen.queryByText(copy.continued.title)).toBeNull();
  });

  it('says the connection is not there while offline, asks for no microphone and holds text (SES-3)', async () => {
    resetConnectivity(false);
    const port = voice();
    await openCheck();
    expect(connectionRow(copy.check.connection.offline)).not.toBeNull();
    expect(microphoneRow(copy.check.microphone.notChecked)).not.toBeNull();
    expect(screen.getByText(preparationCopy.offline.title)).toBeVisible();
    expect(button(copy.check.begin)).toBeNull();
    expect(button(copy.useText)).toBeDisabled();
    expect(button(sessionCopy.backToPreparation)).toBeEnabled();
    expect(port.calls).toEqual([]);

    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.offline.action }));
    expect(recheck).toHaveBeenCalled();
    await act(async () => setOnline(true));
    await screen.findByRole('button', { name: copy.check.begin });
    expect(port.calls).toEqual(['checkConnection', 'checkMicrophone', 'requestMicrophone']);
  });

  it('says voice isn’t responding when it can’t run, offers to retry, and still offers text (F1)', async () => {
    const port = voice({ connection: 'unavailable' });
    await openCheck();
    await waitFor(() => expect(connectionRow(copy.check.connection.unreachable)).not.toBeNull());
    expect(connectionRow(copy.check.connection.offline)).toBeNull();
    expect(microphoneRow(copy.check.microphone.notChecked)).not.toBeNull();
    expect(screen.getByText(copy.check.unreachable)).toBeVisible();
    expect(screen.queryByText(copy.check.checking)).toBeNull();
    expect(screen.queryByText(preparationCopy.offline.title)).toBeNull();
    expect(button(copy.check.begin)).toBeNull();
    expect(button(copy.useText)).toBeEnabled();
    expect(button(preparationCopy.offline.action)).toBeEnabled();
    expect(button(sessionCopy.backToPreparation)).toBeEnabled();
    expect(port.calls).toEqual(['checkConnection']);
  });

  it('announces that voice isn’t responding, politely', async () => {
    voice({ connection: 'unavailable' });
    const { announce } = spyOnAccessibility();
    await openCheck();
    await screen.findByText(copy.check.unreachable);
    expect(announce).toHaveBeenCalledWith(copy.check.unreachable);
  });

  it('checks again with "Retry connection" when voice wasn’t responding', async () => {
    const port = voice({ connection: 'unavailable', microphone: 'granted' });
    await openCheck();
    await screen.findByText(copy.check.unreachable);
    jest.spyOn(port, 'checkConnection').mockResolvedValue('ready');
    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.offline.action }));
    expect(await screen.findByRole('button', { name: copy.check.begin })).toBeEnabled();
  });
});

describe('a denied microphone (S2 = Issue AC2, SES-6)', () => {
  it('shows the denied card with "Continue in text", focuses its heading, and never starts voice', async () => {
    const port = voice({ requests: ['denied'] });
    const { focus } = spyOnAccessibility();
    await openCheck();
    expect(await screen.findByRole('heading', { name: copy.denied.title })).toBeVisible();
    expect(screen.getByText(copy.denied.eyebrow)).toBeVisible();
    expect(screen.getByText(copy.denied.body)).toBeVisible();
    expect(focusedLabels(focus)).toContain(copy.denied.title);
    expect(button(copy.check.begin)).toBeNull();
    expect(button(copy.continueInText)).toBeEnabled();
    expect(button(copy.denied.retry)).toBeEnabled();
    expect(sessionStarts()).toHaveLength(0);
    expect(port.calls).not.toContain('takeTurn');

    await fireEvent.press(screen.getByRole('button', { name: copy.continueInText }));
    await waitFor(() => expect(screen.getByLabelText(sessionCopy.composer.label)).toBeVisible());
    expect(sessionStarts()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: copy.mute })).toBeNull();
    expect(port.calls).not.toContain('takeTurn');
  });

  it('shows the denied card at once when the microphone was already blocked', async () => {
    const port = voice({ microphone: 'denied' });
    await openCheck();
    expect(await screen.findByRole('heading', { name: copy.denied.title })).toBeVisible();
    expect(port.calls).not.toContain('requestMicrophone');
  });

  it.each([
    ['ios', copy.denied.againNative],
    ['android', copy.denied.againNative],
  ] as const)('asks again on Retry, and after a second denial says where to change it (%s)', async (os, line) => {
    jest.replaceProperty(Platform, 'OS', os);
    const port = voice({ requests: ['denied'] });
    await openCheck();
    await screen.findByRole('heading', { name: copy.denied.title });
    const { focus, announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: copy.denied.retry }));
    expect(await screen.findByText(line)).toBeVisible();
    expect(announce).toHaveBeenCalledWith(line);
    expect(focusedLabels(focus).at(-1)).toBe(copy.denied.retry);
    expect(port.calls.filter((call) => call === 'requestMicrophone')).toHaveLength(2);
    expect(sessionStarts()).toHaveLength(0);
    expect(port.calls).not.toContain('takeTurn');
  });

  it('goes on to the ready check when Retry is allowed', async () => {
    voice({ requests: ['denied', 'granted'] });
    await openCheck();
    await fireEvent.press(await screen.findByRole('button', { name: copy.denied.retry }));
    expect(await screen.findByRole('button', { name: copy.check.begin })).toBeEnabled();
    expect(sessionStarts()).toHaveLength(0);
  });

  it('says the microphone can’t be used when it is missing or busy, with the same ways on', async () => {
    voice({ requests: ['unusable'] });
    await openCheck();
    expect(await screen.findByRole('heading', { name: copy.unusable.title })).toBeVisible();
    expect(screen.getByText(copy.unusable.body)).toBeVisible();
    expect(button(copy.continueInText)).toBeEnabled();
    expect(button(copy.denied.retry)).toBeEnabled();
    expect(sessionStarts()).toHaveLength(0);
  });
});

describe('the microphone after a switch to text', () => {
  it.each([
    ['a passed check', 'granted', copy.useText],
    ['a refused microphone', 'denied', copy.continueInText],
  ] as const)('is released after %s', async (_, microphone, action) => {
    const port = voice({ requests: [microphone] });
    await openCheck();
    await waitFor(() => expect(button(action)).toBeEnabled());
    expect(port.releases).toBe(0);
    await fireEvent.press(screen.getByRole('button', { name: action }));
    expect(await screen.findByLabelText(sessionCopy.composer.label)).toBeVisible();
    expect(port.releases).toBeGreaterThanOrEqual(1);
  });

  it('is released while the device is still asking', async () => {
    const port = voice();
    let grant: (access: MicrophoneAccess) => void = () => undefined;
    jest.spyOn(port, 'requestMicrophone').mockImplementation(() => new Promise((resolve) => (grant = resolve)));
    await openCheck();
    await waitFor(() => expect(microphoneRow(copy.check.microphone.prompting)).toBeVisible());
    await fireEvent.press(screen.getByRole('button', { name: copy.useText }));
    expect(port.releases).toBeGreaterThanOrEqual(1);
    await act(async () => grant('granted'));
    expect(await screen.findByLabelText(sessionCopy.composer.label)).toBeVisible();
  });
});
