import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import appConfig from '../app.json';
import { productName } from '../src/access/copy';
import { preparationCopy, preparationHeading } from '../src/preparation/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { createFakeVoice, type FakeVoice } from '../src/voice/fakeVoice';
import { callsTo, resetSession, respond, signInForTest, testApi } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// Voice availability (#43, S7, R8): a build without a voice adapter says so plainly before asking for
// anything and offers text; a build with one opens the voice check, which starts nothing.

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

// The build's voice adapter: none, as in a default build, unless a test gives one.
let mockVoicePort: FakeVoice | null = null;
jest.mock('../src/voice/runtime', () => ({
  get voicePort() {
    return mockVoicePort;
  },
}));

// Records each start request the preparation screen hands over, and still hands it over.
const mockHandedOver: unknown[] = [];
jest.mock('../src/session/startRequest', () => {
  const actual = jest.requireActual('../src/session/startRequest');
  return {
    ...actual,
    setStartRequest: (request: unknown) => {
      mockHandedOver.push(request);
      actual.setStartRequest(request);
    },
  };
});

const [routine] = libraryItems;
const name = routine.client_name;
const started = { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };

const voiceRequest: StartRequest = { scenarioId: routine.id, format: 'voice', optedIn: false, clientName: name, avatarTone: 'sage' };

async function openSession(request: StartRequest = voiceRequest) {
  await signInForTest('approved');
  setStartRequest(request);
  await renderRouter('./src/app', { initialUrl: '/library/session' });
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  testApi.mockImplementation(async (path) => (path === '/v1/sessions' ? started : respond(path)));
  mockVoicePort = null;
  mockHandedOver.length = 0;
});

afterEach(() => jest.restoreAllMocks());

describe('a build without a voice adapter (S7)', () => {
  it('says voice isn’t available yet, with "Continue in text" first and the way back after it', async () => {
    await openSession();
    expect(screen.getByRole('heading', { name: sessionCopy.voice.title })).toBeVisible();
    expect(screen.getByText(sessionCopy.voice.body)).toBeVisible();
    const [first, second, ...rest] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName(sessionCopy.voice.continueInText);
    expect(second).toHaveAccessibleName(sessionCopy.backToPreparation);
    expect(rest).toEqual([]);
    expect(screen.queryByRole('heading', { name: sessionCopy.voice.check.title })).toBeNull();
    expect(callsTo('/v1/sessions')).toHaveLength(0);
  });

  it('continues in text with the same start request, as a text session', async () => {
    await openSession({ ...voiceRequest, optedIn: true });
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.voice.continueInText }));
    await waitFor(() => expect(screen.getByLabelText(sessionCopy.composer.label)).toBeVisible());
    expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(callsTo('/v1/sessions')).toHaveLength(1);
    expect(callsTo('/v1/sessions')[0][2]).toEqual({
      scenario_id: routine.id,
      crisis_opt_in: true,
      save_transcript: false,
      modality: 'text',
    });
    // Text mode has no voice controls.
    expect(screen.queryByRole('button', { name: sessionCopy.voice.mute })).toBeNull();
    expect(screen.queryByRole('button', { name: sessionCopy.voice.useText })).toBeNull();
  });

  it('starts text as before when the student chose text', async () => {
    await openSession({ ...voiceRequest, format: 'text' });
    await waitFor(() => expect(screen.getByLabelText(sessionCopy.composer.label)).toBeVisible());
    expect(screen.queryByText(sessionCopy.voice.title)).toBeNull();
  });
});

describe('a build with a voice adapter', () => {
  it('opens the voice check for a voice start, and starts nothing during it', async () => {
    mockVoicePort = createFakeVoice({ send: async () => ({ kind: 'retryable' }) });
    await openSession();
    expect(await screen.findByRole('heading', { name: sessionCopy.voice.check.title })).toBeVisible();
    expect(screen.queryByText(sessionCopy.voice.title)).toBeNull();
    await screen.findByRole('button', { name: sessionCopy.voice.check.begin });
    expect(callsTo('/v1/sessions')).toHaveLength(0);
    expect(mockVoicePort.calls).not.toContain('takeTurn');
  });

  it('never uses the adapter for a text start', async () => {
    mockVoicePort = createFakeVoice({ send: async () => ({ kind: 'retryable' }) });
    await openSession({ ...voiceRequest, format: 'text' });
    await waitFor(() => expect(screen.getByLabelText(sessionCopy.composer.label)).toBeVisible());
    expect(mockVoicePort.calls.filter((call) => call !== 'release')).toEqual([]);
  });
});

describe('the start request from preparation (#43, side card)', () => {
  it.each([preparationCopy.start.voice, preparationCopy.start.text])(
    '"%s" hands over the scenario title, length and feedback timing in memory',
    async (start) => {
      await signInForTest('approved');
      await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
      await screen.findByRole('heading', { name: preparationHeading(name) });
      await waitFor(() => expect(screen.getByRole('button', { name: start })).toBeEnabled());
      await fireEvent.press(screen.getByRole('button', { name: start }));
      await waitFor(() => expect(screen).toHavePathname('/library/session'));
      expect(screen).toHaveSearchParams({});
      expect(mockHandedOver.at(-1)).toMatchObject({
        scenarioTitle: routine.title,
        timeLimitMinutes: routine.time_limit_minutes,
        feedbackTiming: routine.feedback_timing,
      });
    },
  );
});

describe('the voice words (owner-approved, ui.md)', () => {
  it('keeps every word voice adds in the one voice block', () => {
    expect(Object.keys(sessionCopy.voice).sort()).toEqual(
      [
        'title',
        'body',
        'continueInText',
        'useText',
        'check',
        'denied',
        'unusable',
        'pill',
        'announce',
        'mute',
        'unmute',
        'cantHear',
        'replyLabel',
        'confirmEndBody',
        'continued',
        'demo',
        'side',
        'turnFailed',
        'interrupted',
        'offline',
      ].sort(),
    );
  });

  it('names the app as the app does everywhere in the native Settings line (F3)', () => {
    expect(sessionCopy.voice.denied.againNative).toContain(productName);
    // Device Settings lists the app by app.json's expo.name, so the two must stay the same (owner, issue 164).
    expect(appConfig.expo.name).toBe(productName);
  });

  it('says "{name} is speaking", not "Client is speaking" (owner, 2026-12-03)', () => {
    expect(sessionCopy.voice.pill.speaking(name)).toContain(name);
    expect(sessionCopy.voice.pill.speaking(name)).not.toMatch(/^Client/);
  });
});
