import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn, type Reply } from './api';

// #33 QA helpers. Synthetic account "a" (approved) against the mocked accounts and session services.
// The session service's turn route answers by the turn's text, the way the server's conduct check
// would: a turn containing DEMEANING draws `conduct: "warning"` the first time and `"ended"` the
// next; THREAT ends the session at once. Every other turn is `conduct: "none"`.
// Captures go to specs/33-conduct-safeguards/demo (override with SHOTS=<dir>).
export const SHOTS = process.env.SHOTS ?? join(__dirname, '..', '..', '..', 'demo');
mkdirSync(SHOTS, { recursive: true });

export const DEMEANING = 'You are useless';
export const THREAT = 'synthetic targeted threat';
export const WARNING_TEXT = 'Please keep language respectful.Repeating this will end the session.';
export const ENDED_TITLE = 'This session has ended. No score was generated or saved.';

export const sizes = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
} as const;
export type Size = keyof typeof sizes;

const library = {
  scenarios: [
    {
      id: 'routine_intake',
      title: 'Routine intake',
      client_name: 'Jordan',
      summary: 'A supportive place to begin',
      learning_objective: 'Build trust through listening',
      session_format: 'One-to-one simulation',
      time_limit_minutes: 10,
      feedback_timing: 'After completion',
      content_notice: 'A low-intensity conversation about school stress and expectations.',
      crisis: false,
      requires_opt_in: false,
      opt_in_statement: null,
    },
  ],
};

const replies = ['Mostly school, I guess. Exams have been a lot.', "That's... not really fair.", 'Okay. I can try.'];

export class SessionApi {
  api = new MockApi();
  warned = false;
  turn = 0;

  constructor() {
    this.api.setAccess('a', 'approved');
    this.api.protectedRoute.a = () => this.route();
  }

  private route(): Reply {
    const call = this.api.calls[this.api.calls.length - 1];
    if (call.path === '/v1/scenarios') return ok(library);
    if (call.path === '/v1/sessions')
      return ok({ session_id: 'synthetic-session-1', state: 'synthetic-state-0', time_limit_ms: 600_000, remaining_ms: 600_000 });
    if (call.path === '/v1/sessions/turns') return this.turnReply(JSON.parse(call.body ?? '{}').text as string);
    return { status: 404, body: { detail: 'not_found' } };
  }

  private turnReply(text: string): Reply {
    const ended = ok({ reply: null, state: null, remaining_ms: null, conduct: 'ended' });
    if (text.includes(THREAT)) return ended;
    if (text.includes(DEMEANING)) {
      if (this.warned) return ended;
      this.warned = true;
      return this.reply('warning');
    }
    return this.reply('none');
  }

  private reply(conduct: 'none' | 'warning'): Reply {
    this.turn += 1;
    return ok({
      reply: replies[(this.turn - 1) % replies.length],
      state: `synthetic-state-${this.turn}`,
      remaining_ms: 600_000 - this.turn * 20_000,
      conduct,
    });
  }

  count(path: string) {
    return this.api.calls.filter((c) => c.path === path).length;
  }
}

// In-app navigation (a reload would sign the synthetic student out).
export async function goInApp(page: Page, path: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

// Signs in, opens the routine-intake preparation screen and starts a text session.
export async function startTextSession(page: Page) {
  const session = new SessionApi();
  await session.api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  await goInApp(page, '/library/preparation?scenario=routine_intake');
  await page.getByRole('button', { name: 'Start in text' }).click();
  await expect(composer(page)).toBeVisible();
  return session;
}

export const composer = (page: Page) => page.getByRole('textbox', { name: 'Your response' });
export const warningStrip = (page: Page) => page.getByTestId('conduct-warning');
export const endedCard = (page: Page) => page.getByTestId('conduct-ended');
export const endButton = (page: Page) => page.getByRole('button', { name: 'End session' });
export const timer = (page: Page) => page.locator('[role="timer"]');

export async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

// One capture of the visible screen.
export async function shot(page: Page, name: string, size: Size) {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), animations: 'disabled', caret: 'hide' });
}
