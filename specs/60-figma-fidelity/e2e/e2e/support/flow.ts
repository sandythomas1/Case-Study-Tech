import { expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn, type Call, type Reply } from './api';

// #60 QA helpers: the whole student journey on the deploy-style web export, every service mocked.
// Copied from the #33, #38, #41, #68 and #224 harnesses (Playwright stays out of the app, #24).
// Synthetic account "a" against a mocked accounts and session service; every other host is aborted.
// The library is the MVP's two released scenarios (crisis_risk is held back, CD-6, #183).
// Captures go to specs/60-figma-fidelity/captures (SHOTS_DIR overrides).
export const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..', '..');
export const SHOTS = process.env.SHOTS_DIR ?? join(REPO, 'specs', '60-figma-fidelity', 'captures');
mkdirSync(SHOTS, { recursive: true });

export const sizes = {
  web: { width: 1280, height: 800 },
  m390: { width: 390, height: 844 },
  m412: { width: 412, height: 915 },
} as const;
export type Size = keyof typeof sizes;

const fullLibrary = JSON.parse(readFileSync(join(__dirname, 'library.json'), 'utf8')) as { scenarios: { id: string }[] };
export const library = { scenarios: fullLibrary.scenarios.filter((s) => s.id !== 'crisis_risk') };

const fixture = (version: 'v1' | 'v2', name: string) =>
  JSON.parse(readFileSync(join(REPO, 'report', 'fixtures', version, `${name}.json`), 'utf8')) as Record<string, any>;

// A contract fixture as the live grader sends it: not synthetic, a live grader name, and no
// synthetic_example limitation. All of its words are the fixture's own synthetic text.
export function liveReport(name: string, scenarioId = 'routine_intake'): Record<string, unknown> {
  const f = fixture('v2', name);
  const report: Record<string, unknown> = { ...f, synthetic: false, modality: 'text', scenario: { ...f.scenario, id: scenarioId } };
  if (f.provenance) report.provenance = { ...f.provenance, grader: { model: 'live-grader', prompt_version: 'live-1' } };
  if (Array.isArray(f.limitations)) report.limitations = (f.limitations as string[]).filter((code) => code !== 'synthetic_example');
  return report;
}

const historyFixture = fixture('v1', 'history');
// History 1.0 entries for the released scenarios, as the accounts service sends them.
export const historyEntries = (historyFixture.entries as { scenario_id: string }[]).filter((e) => e.scenario_id !== 'crisis_risk');
export const history = (entries: unknown[]) => ({ ...historyFixture, synthetic: false, entries });

export const graded = (report: unknown): Reply => ok({ outcome: 'report', ended_by: 'student', report });
export const unscored = (reason: string): Reply => ok({ outcome: 'unscored', reason, ended_by: 'student' });
const failure = (status: number, detail: string): Reply => ({ status, body: { detail } });

export const REPLIES = ['Mostly school, I guess. Exams have been a lot.', "That's... not really fair.", 'Okay. I can try.'];
export const DEMEANING = 'You are useless';
export const THREAT = 'synthetic targeted threat';

// Half a second of 24 kHz s16le silence per unit, base64: the reply "audio" a voice turn plays.
export function silentPcm(seconds: number) {
  return Buffer.alloc(Math.round(24_000 * seconds) * 2).toString('base64');
}

type Turn = 'reply' | 'warning' | 'ended' | 'lost' | 'retryable';

// The accounts and session services, mocked. Tests set what each route answers next.
export class FlowApi {
  api = new MockApi();
  turn = 0;
  warned = false;
  scores: () => Reply = () => ok(history(historyEntries));
  end: Reply = graded(liveReport('scored-standard'));
  // What the next voice turns answer, in order; then `reply`.
  voiceScript: Turn[] = [];
  // Seconds of reply audio a voice turn returns (0: no audio, the reply shows as text).
  replyAudioSeconds = 4;
  private gates = new Map<string, (reply: Reply) => void>();
  private holds = new Set<string>();

  constructor() {
    this.api.setAccess('a', 'approved');
    this.api.protectedRoute.a = (call) => this.route(call!);
  }

  // The next call to `path` stays in flight until the returned release is called.
  hold(path: string) {
    this.holds.add(path);
    return (reply?: Reply) => this.gates.get(path)?.(reply ?? this.answer(this.lastCall(path)));
  }

  count(path: string) {
    return this.api.calls.filter((c) => c.path === path).length;
  }

  paths() {
    return this.api.calls.map((c) => `${c.method} ${c.path}`);
  }

  private lastCall(path: string) {
    return [...this.api.calls].reverse().find((c) => c.path === path)!;
  }

  private route(call: Call): Reply | Promise<Reply> {
    if (this.holds.has(call.path)) {
      this.holds.delete(call.path);
      return new Promise<Reply>((resolve) => this.gates.set(call.path, resolve));
    }
    return this.answer(call);
  }

  private answer(call: Call): Reply {
    switch (call.path) {
      case '/v1/scenarios':
        return ok(library);
      case '/v1/scores':
        return this.scores();
      case '/v1/sessions':
        return ok({ session_id: `synthetic-session-${this.count('/v1/sessions')}`, state: 'synthetic-state-0', time_limit_ms: 600_000, remaining_ms: 600_000 });
      case '/v1/sessions/turns':
        return this.textTurn(JSON.parse(call.body ?? '{}').text as string);
      case '/v1/sessions/voice-turns':
        return this.voiceTurn(this.voiceScript.shift() ?? 'reply');
      case '/v1/sessions/end':
        return this.end;
      default:
        return { status: 404, body: { detail: 'not_found' } };
    }
  }

  private textTurn(text: string): Reply {
    if (text.includes(THREAT)) return ok({ reply: null, state: null, remaining_ms: null, conduct: 'ended' });
    if (text.includes(DEMEANING)) {
      if (this.warned) return ok({ reply: null, state: null, remaining_ms: null, conduct: 'ended' });
      this.warned = true;
      return ok(this.reply('warning'));
    }
    return ok(this.reply('none'));
  }

  private voiceTurn(kind: Turn): Reply {
    if (kind === 'lost') return failure(503, 'persona_unavailable');
    if (kind === 'retryable') return failure(503, 'speech_unavailable');
    if (kind === 'ended') return ok({ heard: 'Synthetic words.', reply: null, state: null, remaining_ms: null, conduct: 'ended', audio: null });
    const body = this.reply(kind === 'warning' ? 'warning' : 'none');
    const audio = this.replyAudioSeconds > 0 ? silentPcm(this.replyAudioSeconds) : null;
    return ok({ heard: 'Synthetic student words.', ...body, audio });
  }

  private reply(conduct: 'none' | 'warning') {
    this.turn += 1;
    return {
      reply: REPLIES[(this.turn - 1) % REPLIES.length],
      state: `synthetic-state-${this.turn}`,
      remaining_ms: 600_000 - this.turn * 20_000,
      conduct,
    };
  }
}

// A stand-in microphone for the browser's live voice adapter (Issue 219), installed before the app
// loads. getUserMedia answers per window.__qa.mic: 'granted' gives a synthetic tone stream that is
// silent until __qa.speak() raises it for a moment (one spoken turn); 'denied' refuses as a browser
// does; 'fail' makes the device go away (the app's AudioContext can no longer resume). The
// permission query answers window.__qa.perm. No real microphone, speaker or audio is used.
export async function installMicrophone(page: Page, options: { mic?: 'granted' | 'denied' | 'fail'; perm?: 'prompt' | 'granted' | 'denied' } = {}) {
  await page.addInitScript(({ mic, perm }) => {
    type QA = { mic: string; perm: string; gum: number; speak(ms?: number): void };
    const qa = { mic, perm, gum: 0 } as QA;
    (window as unknown as { __qa: QA }).__qa = qa;
    const Native = window.AudioContext;
    let source: { context: AudioContext; gain: GainNode; dest: MediaStreamAudioDestinationNode } | undefined;
    const tone = () => {
      if (!source) {
        const context = new Native();
        const osc = context.createOscillator();
        osc.frequency.value = 220;
        const gain = context.createGain();
        gain.gain.value = 0;
        const dest = context.createMediaStreamDestination();
        osc.connect(gain).connect(dest);
        osc.start();
        source = { context, gain, dest };
      }
      void source.context.resume();
      return source.dest.stream.clone();
    };
    qa.speak = (ms = 900) => {
      tone();
      source!.gain.gain.value = 0.5;
      setTimeout(() => (source!.gain.gain.value = 0), ms);
    };
    // The app's own contexts: once the device is gone they report suspended and can't resume.
    class AppContext extends Native {
      get state() {
        return qa.mic === 'fail' ? ('suspended' as AudioContextState) : super.state;
      }
      resume() {
        return qa.mic === 'fail' ? Promise.reject(new DOMException('device gone', 'InvalidStateError')) : super.resume();
      }
    }
    window.AudioContext = AppContext;
    const media = navigator.mediaDevices;
    media.getUserMedia = async () => {
      qa.gum += 1;
      if (qa.mic === 'denied') throw new DOMException('Permission denied', 'NotAllowedError');
      if (qa.mic === 'fail') throw new DOMException('Device in use', 'NotReadableError');
      return tone();
    };
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (async (descriptor: PermissionDescriptor) =>
      descriptor.name === ('microphone' as PermissionName) ? ({ state: qa.perm } as PermissionStatus) : query(descriptor)) as typeof navigator.permissions.query;
  }, { mic: options.mic ?? 'granted', perm: options.perm ?? 'prompt' });
}

export const setMic = (page: Page, mic: 'granted' | 'denied' | 'fail') =>
  page.evaluate((m) => ((window as unknown as { __qa: { mic: string } }).__qa.mic = m), mic);
export const speak = (page: Page, ms = 900) =>
  page.evaluate((d) => (window as unknown as { __qa: { speak(ms: number): void } }).__qa.speak(d), ms);

export const LIBRARY_TITLE = 'What would you like to practice?';
export const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

export async function signInTo(page: Page, flow = new FlowApi(), install = true) {
  if (install) await flow.api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: LIBRARY_TITLE })).toBeVisible();
  return flow;
}

// In-app navigation (a reload would sign the synthetic student out).
export async function goInApp(page: Page, path: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

export const tab = (page: Page, name: 'Library' | 'Score history' | 'Account') =>
  page.getByRole('tab', { name }).or(page.getByRole('link', { name })).or(page.getByRole('button', { name, exact: true })).first();

export async function openPreparation(page: Page, client = 'Jordan') {
  const card = page.getByTestId('scenario-card').filter({ hasText: client });
  await card.getByRole('button', { name: /^View scenario/ }).or(card.getByRole('link', { name: /^View scenario/ })).first().click();
  await expect(page.getByRole('heading', { level: 1, name: `Prepare to meet ${client}` })).toBeVisible();
}

export const composer = (page: Page) => page.getByRole('textbox', { name: 'Your response' });
export const endButton = (page: Page) => page.getByRole('button', { name: 'End session', exact: true });
export const endDialog = (page: Page) => page.getByRole('dialog', { name: 'End this session?' });

export async function startText(page: Page) {
  await page.getByRole('button', { name: 'Start in text' }).click();
  await expect(composer(page)).toBeVisible();
}

export async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

export async function sendAndWait(page: Page, text: string, reply: string) {
  await send(page, text);
  await expect(page.getByText(reply, { exact: true }).first()).toBeVisible();
}

export async function confirmEnd(page: Page) {
  await endButton(page).first().click();
  await endDialog(page).getByRole('button', { name: 'End session' }).click();
}

export const REPORT_TITLE = 'Your feedback report';

// Every button and link a student can see and reach on the current screen, by accessible name (the
// "no dead controls" sweep). Screens a tab navigator keeps mounted behind the current one are left out:
// they sit under an aria-hidden or inert ancestor, or are drawn with no size.
export async function visibleControls(scope: Page | Locator) {
  const locator = scope.locator('button, a[href], [role="button"], [role="link"], [role="tab"], [role="checkbox"]');
  const names = await locator.evaluateAll((els) =>
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        if (el.closest('[aria-hidden="true"], [inert]')) return false;
        for (let node: Element | null = el; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        }
        return true;
      })
      .map((el) => (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().replace(/\s+/g, ' '))
      .filter((name) => name !== ''),
  );
  return [...new Set(names)];
}

// The ring's number and caption sit centred in the ring (RISK-05; copied from #38).
export async function ringAlignment(page: Page, display: string) {
  return page.evaluate((shown) => {
    const svg = document.querySelector('[data-testid="score-ring"]') as SVGElement | null;
    if (!svg) return null;
    const ring = svg.getBoundingClientRect();
    const inside = (r: DOMRect) => r.left >= ring.left && r.right <= ring.right && r.top >= ring.top && r.bottom <= ring.bottom;
    const leaves = [...document.querySelectorAll('div')].filter((el) => el.children.length === 0);
    const number = leaves.find((el) => el.textContent?.trim() === shown && inside(el.getBoundingClientRect()));
    const caption = leaves.find((el) => /^of \d$/.test(el.textContent?.trim() ?? '') && inside(el.getBoundingClientRect()));
    if (!number) return { found: false, ringText: svg.parentElement?.parentElement?.textContent ?? '' };
    const range = document.createRange();
    range.selectNodeContents(number);
    const glyphs = range.getBoundingClientRect();
    const n = number.getBoundingClientRect();
    const c = caption?.getBoundingClientRect();
    return {
      found: true,
      glyphDx: Math.round((glyphs.left + glyphs.width / 2 - (ring.left + ring.width / 2)) * 10) / 10,
      captionDx: c ? Math.round((c.left + c.width / 2 - (ring.left + ring.width / 2)) * 10) / 10 : null,
      blockDy: Math.round(((n.top + (c ? c.bottom : n.bottom)) / 2 - (ring.top + ring.height / 2)) * 10) / 10,
      caption: caption?.textContent ?? null,
      ringText: svg.parentElement?.parentElement?.textContent ?? '',
    };
  }, display);
}

// One capture. `full` grows the viewport to the tallest inner scroll area, so one image shows the
// whole screen as the reference's "Full" captures do (the app scrolls inside a ScrollView).
export async function shot(page: Page, file: string, size: Size, full = true) {
  await page.mouse.move(0, 0);
  const base = sizes[size];
  const extra = full
    ? await page.evaluate(() => {
        let most = 0;
        for (const el of document.querySelectorAll('div')) {
          const style = getComputedStyle(el);
          if (!/(auto|scroll)/.test(style.overflowY) || (el as HTMLElement).offsetParent === null) continue;
          most = Math.max(most, el.scrollHeight - el.clientHeight);
        }
        return most;
      })
    : 0;
  if (extra > 0) await page.setViewportSize({ width: base.width, height: base.height + extra });
  await page.screenshot({ path: join(SHOTS, `impl-${size}-${file}.png`), animations: 'disabled', caret: 'hide' });
  if (extra > 0) await page.setViewportSize(base);
}

// The app prints the report from a hidden frame; the test keeps each page it hands that frame
// (copied from #42) without changing what the app does.
export async function recordExports(page: Page) {
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
      ...property,
      set(this: HTMLIFrameElement, value: string) {
        const store = window as unknown as { __exports?: string[] };
        store.__exports = [...(store.__exports ?? []), value];
        property.set!.call(this, value);
      },
    });
  });
}

export const exported = (page: Page) => page.evaluate(() => (window as unknown as { __exports?: string[] }).__exports ?? []);
