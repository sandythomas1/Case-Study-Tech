import { expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn, type Reply } from './api';

// #68 QA helpers. Synthetic account "a" (approved) against the mocked accounts and session services.
// `/v1/sessions/end` answers whatever the test sets in `end` (a graded report, or an unscored reason).
// `holdTurns()` keeps the next turn in flight until released, so End session can be seen while a
// turn is sending (R9). Captures go to specs/068-live-grading/screenshots (override with SHOTS=<dir>).
export const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..', '..');
export const SHOTS = process.env.SHOTS ?? join(REPO, 'specs', '068-live-grading', 'screenshots');
mkdirSync(SHOTS, { recursive: true });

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

export const REPLY = 'Mostly school, I guess. Exams have been a lot.';
export const STRENGTH = "Reflects the client's stress back in the client's own words.";

// The v2 narrative_only fixture as the live grader would send it: not synthetic, a live grader name,
// and no synthetic_example limitation. All of its text is the fixture's own synthetic wording.
export function liveNarrativeReport(): Record<string, unknown> {
  const path = join(REPO, 'report', 'fixtures', 'v2', 'narrative-only.json');
  const fixture = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
  return {
    ...fixture,
    synthetic: false,
    modality: 'text',
    provenance: { ...fixture.provenance, grader: { model: 'live-grader', prompt_version: 'live-1' } },
    limitations: (fixture.limitations as string[]).filter((code) => code !== 'synthetic_example'),
  };
}

export const graded = (report: unknown): Reply => ok({ outcome: 'report', ended_by: 'student', report });
export const unscored = (reason: string): Reply => ok({ outcome: 'unscored', reason, ended_by: 'student' });

export class SessionApi {
  api = new MockApi();
  turn = 0;
  end: Reply = unscored('grading_unavailable');
  private held: ((reply: Reply) => void) | undefined;
  private holdNext = false;

  constructor() {
    this.api.setAccess('a', 'approved');
    this.api.protectedRoute.a = () => this.route();
  }

  // The next turn stays in flight until the returned release is called.
  holdTurns() {
    this.holdNext = true;
    return () => this.held?.(this.reply());
  }

  private route(): Reply | Promise<Reply> {
    const call = this.api.calls[this.api.calls.length - 1];
    if (call.path === '/v1/scenarios') return ok(library);
    if (call.path === '/v1/sessions')
      return ok({ session_id: 'synthetic-session-68', state: 'synthetic-state-0', time_limit_ms: 600_000, remaining_ms: 600_000 });
    if (call.path === '/v1/sessions/turns') {
      if (!this.holdNext) return this.reply();
      this.holdNext = false;
      return new Promise<Reply>((resolve) => (this.held = resolve));
    }
    if (call.path === '/v1/sessions/end') return this.end;
    return { status: 404, body: { detail: 'not_found' } };
  }

  private reply(): Reply {
    this.turn += 1;
    return ok({ reply: REPLY, state: `synthetic-state-${this.turn}`, remaining_ms: 600_000 - this.turn * 20_000, conduct: 'none' });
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
export async function startTextSession(page: Page, session = new SessionApi()) {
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
export const endButton = (page: Page) => page.getByRole('button', { name: 'End session', exact: true });
export const endDialog = (page: Page) => page.getByRole('dialog', { name: 'End this session?' });

export async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

// One reply on screen, then End session and its confirmation.
export async function talkThenEnd(page: Page) {
  await send(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await endButton(page).click();
  await endDialog(page).getByRole('button', { name: 'End session' }).click();
}

// What the browser stored: every key and value in local and session storage, and the URL.
export async function storedAndUrl(page: Page) {
  return page.evaluate(() => {
    const dump = (s: Storage) => Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i) ?? '')}`);
    return [location.href, ...dump(localStorage), ...dump(sessionStorage)].join('\n');
  });
}

export async function shot(page: Page, name: string, size: Size) {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), animations: 'disabled', caret: 'hide' });
}
