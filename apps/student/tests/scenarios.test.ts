import { AccessUnavailable } from '../src/auth/session';
import { ApiError } from '../src/auth/transport';
import { loadScenarios, parseScenarioLibrary } from '../src/library/scenarios';
import { callsTo, resetSession, respond, signInForTest, testApi, testSession } from './support/auth';
import { libraryBody, libraryItems } from './support/scenarios';

beforeEach(resetSession);

describe('parseScenarioLibrary', () => {
  it('reads the three released scenarios in server order, every field typed', () => {
    expect(parseScenarioLibrary(libraryBody())).toEqual([
      {
        id: 'routine_intake',
        title: 'Routine intake',
        clientName: 'Jordan',
        summary: 'A supportive place to begin',
        learningObjective: 'Build trust through listening',
        sessionFormat: 'One-to-one simulation',
        timeLimitMinutes: 10,
        feedbackTiming: 'After completion',
        contentNotice: 'A low-intensity conversation about school stress and expectations.',
        crisis: false,
        requiresOptIn: false,
        optInStatement: null,
      },
      expect.objectContaining({ id: 'resistant_client', clientName: 'Alex' }),
      expect.objectContaining({
        id: 'crisis_risk',
        clientName: 'Riley',
        crisis: true,
        requiresOptIn: true,
        optInStatement: libraryItems[2].opt_in_statement,
      }),
    ]);
  });

  it('keeps whatever order the server sends', () => {
    const reversed = [...libraryItems].reverse();
    expect(parseScenarioLibrary(libraryBody(reversed))?.map((scenario) => scenario.id)).toEqual([
      'crisis_risk',
      'resistant_client',
      'routine_intake',
    ]);
  });

  it('accepts an empty library, which the empty state shows', () => {
    expect(parseScenarioLibrary({ scenarios: [] })).toEqual([]);
  });

  it('keeps only the known fields, so nothing extra reaches the screen', () => {
    const body = libraryBody();
    body.scenarios[0].released = true;
    body.scenarios[0].version = '1.0.0';
    const [first] = parseScenarioLibrary(body) ?? [];
    expect(Object.keys(first).sort()).toEqual([
      'clientName',
      'contentNotice',
      'crisis',
      'feedbackTiming',
      'id',
      'learningObjective',
      'optInStatement',
      'requiresOptIn',
      'sessionFormat',
      'summary',
      'timeLimitMinutes',
      'title',
    ]);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'scenarios'],
    ['a bare array', [...libraryItems]],
    ['an object without scenarios', {}],
    ['scenarios that are not a list', { scenarios: { 0: libraryItems[0] } }],
    ['scenarios that are null', { scenarios: null }],
    ['an inherited scenarios key', Object.create({ scenarios: [] })],
  ])('rejects %s', (_label, body) => {
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it.each([
    ['null', null],
    ['a string', 'routine_intake'],
    ['an array', ['routine_intake']],
  ])('rejects an item that is %s', (_label, item) => {
    expect(parseScenarioLibrary({ scenarios: [libraryItems[0], item] })).toBeUndefined();
  });

  const keys = Object.keys(libraryItems[0]);

  it.each(keys)('rejects an item missing %s', (key) => {
    const body = libraryBody();
    delete body.scenarios[1][key];
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it.each(keys)('rejects an item whose %s has the wrong type', (key) => {
    const body = libraryBody();
    body.scenarios[1][key] = typeof body.scenarios[1][key] === 'string' ? 7 : 'wrong';
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it.each(['title', 'client_name', 'summary', 'learning_objective', 'session_format', 'feedback_timing', 'content_notice'])(
    'rejects an item whose %s is blank',
    (key) => {
      const body = libraryBody();
      body.scenarios[0][key] = '  ';
      expect(parseScenarioLibrary(body)).toBeUndefined();
    },
  );

  it.each([0, -10, 2.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects a time limit of %s minutes', (minutes) => {
    const body = libraryBody();
    body.scenarios[0].time_limit_minutes = minutes;
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects a boolean sent as a string', () => {
    const body = libraryBody();
    body.scenarios[2].crisis = 'true';
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('skips a scenario this build does not know and keeps the known ones in order', () => {
    const newer = { ...libraryItems[0], id: 'family_session', client_name: 'Sam' };
    const body = libraryBody([libraryItems[0], newer, libraryItems[1], libraryItems[2]]);
    expect(parseScenarioLibrary(body)?.map((scenario) => scenario.id)).toEqual([
      'routine_intake',
      'resistant_client',
      'crisis_risk',
    ]);
  });

  it('skips an unknown scenario even when the rest of it is malformed', () => {
    expect(parseScenarioLibrary(libraryBody([{ id: 'family_session' }, libraryItems[1]]))?.map((scenario) => scenario.id)).toEqual([
      'resistant_client',
    ]);
  });

  it('gives an empty list when the only scenario is unknown', () => {
    expect(parseScenarioLibrary(libraryBody([{ ...libraryItems[0], id: 'family_session' }]))).toEqual([]);
  });

  it('treats an id that only differs in case as unknown and skips it', () => {
    const body = libraryBody();
    body.scenarios[0].id = 'Routine_Intake';
    expect(parseScenarioLibrary(body)?.map((scenario) => scenario.id)).toEqual(['resistant_client', 'crisis_risk']);
  });

  it.each([
    ['a number', 7],
    ['null', null],
    ['a list', ['routine_intake']],
  ])('rejects an id that is %s', (_label, id) => {
    const body = libraryBody();
    body.scenarios[1].id = id;
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects an item with no id', () => {
    const body = libraryBody();
    delete body.scenarios[1].id;
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects a malformed known scenario even next to an unknown one', () => {
    const body = libraryBody([{ ...libraryItems[0], id: 'family_session' }, libraryItems[1]]);
    body.scenarios[1].time_limit_minutes = '20';
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects the same scenario twice', () => {
    expect(parseScenarioLibrary(libraryBody([libraryItems[0], libraryItems[0]]))).toBeUndefined();
  });

  it('rejects an inherited key on an item', () => {
    const { title, ...rest } = libraryItems[0];
    const item = Object.assign(Object.create({ title }), rest);
    expect(parseScenarioLibrary({ scenarios: [item] })).toBeUndefined();
  });

  it('rejects a scenario that needs an opt-in but has no statement to agree to', () => {
    const body = libraryBody();
    body.scenarios[2].opt_in_statement = null;
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects a blank opt-in statement', () => {
    const body = libraryBody();
    body.scenarios[2].opt_in_statement = ' ';
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });

  it('rejects the whole list when one item is bad, rather than showing part of it', () => {
    const body = libraryBody();
    body.scenarios[2].client_name = null;
    expect(parseScenarioLibrary(body)).toBeUndefined();
  });
});

describe('loadScenarios', () => {
  it('reads the library through the approved session, with GET and the session token', async () => {
    await signInForTest('approved');
    await expect(loadScenarios(testSession)).resolves.toEqual({
      kind: 'loaded',
      scenarios: parseScenarioLibrary(libraryBody()),
    });
    expect(callsTo('/v1/scenarios')).toEqual([['/v1/scenarios', 'GET', undefined, 'test-id-token']]);
  });

  it('sends nothing unless access is approved', async () => {
    await signInForTest('pending');
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'left' });
    expect(callsTo('/v1/scenarios')).toHaveLength(0);
  });

  it('fails on a malformed body', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => (path === '/v1/scenarios' ? { scenarios: [{ id: 'routine_intake' }] } : respond(path)));
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'failed' });
  });

  it.each([
    ['a network failure', new TypeError('Network request failed')],
    ['a server error', new ApiError(500)],
    ['an unavailable service', new ApiError(503)],
    ['a 403 with no known code', new ApiError(403)],
  ])('fails on %s and keeps the student signed in and approved', async (_label, error) => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw error;
      return respond(path);
    });
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'failed' });
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'approved' });
  });

  it('hands an access refusal to the access screens instead of failing', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'pending' };
      return respond(path);
    });
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'left' });
    // The session re-read access and leaves the student on the access screen, told it changed.
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'pending', accessNotice: { kind: 'changed' } });
  });

  it('hands a deletion-pending account to the sign-in path instead of failing', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw new ApiError(403, 'account_deletion_pending');
      return respond(path);
    });
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'left' });
    expect(testSession.state.status).toBe('error');
  });

  it('hands an expired sign-in to the sign-in path instead of failing', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw new ApiError(401);
      return respond(path);
    });
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'left' });
    expect(testSession.state.status).toBe('anonymous');
  });

  it('treats a result that arrives after access ended as handed off', async () => {
    await signInForTest('approved');
    const refusal = new AccessUnavailable();
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw refusal;
      return respond(path);
    });
    await expect(loadScenarios(testSession)).resolves.toEqual({ kind: 'left' });
  });
});
