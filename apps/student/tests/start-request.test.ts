import { clearStartRequest, readStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';

beforeEach(clearStartRequest);

describe('the start request (R7)', () => {
  it('holds nothing until a start is requested', () => {
    expect(readStartRequest()).toBeUndefined();
  });

  it('holds the last start requested', () => {
    setStartRequest({ scenarioId: 'routine_intake', format: 'voice', optedIn: false });
    setStartRequest({ scenarioId: 'crisis_risk', format: 'text', optedIn: true });
    expect(readStartRequest()).toEqual({ scenarioId: 'crisis_risk', format: 'text', optedIn: true });
  });

  it("carries the client's name and portrait colour for the session screen (#32)", () => {
    setStartRequest({ scenarioId: 'crisis_risk', format: 'text', optedIn: true, clientName: 'Riley', avatarTone: 'amber' });
    expect(readStartRequest()).toEqual({
      scenarioId: 'crisis_risk',
      format: 'text',
      optedIn: true,
      clientName: 'Riley',
      avatarTone: 'amber',
    });
  });

  it('carries the scenario title, time limit and feedback timing for the voice side card (#43)', () => {
    setStartRequest({
      scenarioId: 'routine_intake',
      format: 'voice',
      optedIn: false,
      clientName: 'Jordan',
      avatarTone: 'sage',
      scenarioTitle: 'Routine intake',
      timeLimitMinutes: 10,
      feedbackTiming: 'Feedback after the session',
    });
    expect(readStartRequest()).toMatchObject({
      scenarioTitle: 'Routine intake',
      timeLimitMinutes: 10,
      feedbackTiming: 'Feedback after the session',
    });
  });

  it('keeps its own copy, which nothing can change afterwards', () => {
    const request: { -readonly [K in keyof StartRequest]: StartRequest[K] } = {
      scenarioId: 'crisis_risk',
      format: 'text',
      optedIn: false,
    };
    setStartRequest(request);
    request.optedIn = true;
    expect(readStartRequest()?.optedIn).toBe(false);
    expect(Object.isFrozen(readStartRequest())).toBe(true);
  });

  it('is gone once cleared', () => {
    setStartRequest({ scenarioId: 'routine_intake', format: 'text', optedIn: false });
    clearStartRequest();
    expect(readStartRequest()).toBeUndefined();
  });
});
