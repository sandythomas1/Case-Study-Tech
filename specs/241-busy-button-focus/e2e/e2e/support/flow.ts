import { expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, type Account, type Reply } from './api';

// #45 QA helpers: the whole core flow against mocked accounts and session services (copied from the
// #33, #68, #41 and #224 harnesses; same contracts, nothing new). Synthetic account "a" is approved
// unless a test says otherwise. Every other host is aborted by MockApi. All data is synthetic:
// the graded report is the contract's v2 narrative_only fixture sent as a live grader would (as
// #68 does), and the history is the contract's v1 history fixture (as #41 and #224 do).
// REPO is five folders up, so a copy outside the repository keeps the repository's layout.
export const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..', '..');
export const SHOTS = process.env.SHOTS_DIR ?? join(__dirname, '..', '..', '..', 'screenshots');
export const RESULTS = process.env.RESULTS_DIR ?? join(__dirname, '..', '..', 'results');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(RESULTS, { recursive: true });

export const sizes = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
} as const;
export type Size = keyof typeof sizes;

export const LIBRARY_TITLE = 'What would you like to practice?';
export const REPLY = 'Mostly school, I guess. Exams have been a lot.';
export const DEMEANING = 'You are useless';

// The two shipped scenarios (crisis is out of scope for #45; it is re-audited under #34).
export const library = {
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
    {
      id: 'resistant_client',
      title: 'Resistant client',
      client_name: 'Alex',
      summary: 'Practice collaboration',
      learning_objective: 'Meet hesitation with curiosity',
      session_format: 'One-to-one simulation',
      time_limit_minutes: 10,
      feedback_timing: 'After completion',
      content_notice: 'This client may be hesitant, guarded, or unsure about participating.',
      crisis: false,
      requires_opt_in: false,
      opt_in_statement: null,
    },
  ],
};

const readJson = (...parts: string[]) => JSON.parse(readFileSync(join(REPO, ...parts), 'utf8')) as Record<string, any>;

// The v2 narrative_only fixture as the live grader sends it (#68's liveNarrativeReport).
export function liveNarrativeReport(): Record<string, unknown> {
  const fixture = readJson('report', 'fixtures', 'v2', 'narrative-only.json');
  return {
    ...fixture,
    synthetic: false,
    modality: 'text',
    provenance: { ...fixture.provenance, grader: { model: 'live-grader', prompt_version: 'live-1' } },
    limitations: (fixture.limitations as string[]).filter((code) => code !== 'synthetic_example'),
  };
}

// The contract's history fixture as the accounts service sends it (#41, #224), without crisis rows.
export function historyWith(populated: boolean) {
  const fixture = readJson('report', 'fixtures', 'v1', 'history.json');
  const entries = populated
    ? (fixture.entries as { scenario_id?: string }[]).filter((entry) => entry.scenario_id !== 'crisis_risk')
    : [];
  return { ...fixture, synthetic: false, entries };
}

export const graded = (report: unknown): Reply => ok({ outcome: 'report', ended_by: 'student', report });
export const unscored = (reason: string, endedBy = 'student'): Reply => ok({ outcome: 'unscored', reason, ended_by: endedBy });
export const started = (remainingMs = 600_000): Reply =>
  ok({ session_id: 'synthetic-session-45', state: 'synthetic-state-0', time_limit_ms: 600_000, remaining_ms: remainingMs });

// The accounts and session services for the whole flow. Tests change the fields as they go.
export class FlowApi {
  api = new MockApi();
  turn = 0;
  warned = false;
  start: Reply = started();
  end: Reply = graded(liveNarrativeReport());
  // The grader never answers, so the waiting screen stays up (#228).
  endHeld = false;
  scores: () => Reply = () => ok(historyWith(false));
  scenarios: () => Reply = () => ok(library);
  turnOverride: Reply | undefined;

  constructor(access: string = 'approved') {
    for (const account of ['a', 'b', 'c'] as Account[]) {
      this.api.setAccess(account, access);
      this.api.protectedRoute[account] = (call) => this.route(call!.path, call!.body);
    }
  }

  private route(path: string, body: string | null): Reply | Promise<Reply> {
    if (path === '/v1/scenarios') return this.scenarios();
    if (path === '/v1/scores') return this.scores();
    if (path === '/v1/sessions') return this.start;
    if (path === '/v1/sessions/turns') return this.turnOverride ?? this.turnReply(JSON.parse(body ?? '{}').text as string);
    if (path === '/v1/sessions/voice-turns') return this.voiceReply();
    if (path === '/v1/sessions/end') return this.endHeld ? new Promise<Reply>(() => undefined) : this.end;
    return { status: 404, body: { detail: 'not_found' } };
  }

  // A spoken turn: a reply with no audio, which the app shows as text.
  private voiceReply(): Reply {
    const { body } = this.reply('none');
    return ok({ heard: 'What brings you in today?', ...(body as object), audio: null });
  }

  // A turn containing DEMEANING draws a conduct warning the first time and ends the session the next (#33).
  private turnReply(text: string): Reply {
    if (text.includes(DEMEANING)) {
      if (this.warned) return ok({ reply: null, state: null, remaining_ms: null, conduct: 'ended' });
      this.warned = true;
      return this.reply('warning');
    }
    return this.reply('none');
  }

  private reply(conduct: 'none' | 'warning'): Reply {
    this.turn += 1;
    return ok({ reply: REPLY, state: `synthetic-state-${this.turn}`, remaining_ms: 600_000 - this.turn * 20_000, conduct });
  }

  count(path: string) {
    return this.api.calls.filter((c) => c.path === path).length;
  }
}

export const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
// The screen showing: a visible level-1 heading with this text. React Navigation keeps inactive tab
// screens mounted (inert) and dialogs add their own level-1 heading, so `h1` alone can match several.
export const screenTitle = (page: Page, title: string | RegExp) =>
  page.locator('h1:not([inert] *), [role="heading"][aria-level="1"]:not([inert] *)').filter({ hasText: title }).first();
export async function expectScreen(page: Page, title: string | RegExp) {
  await expect(screenTitle(page, title)).toBeVisible({ timeout: 15_000 });
}
export const composer = (page: Page) => page.getByRole('textbox', { name: 'Your response' });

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

// Says one turn into the stand-in microphone.
export const speak = (page: Page, ms = 900) =>
  page.evaluate((d) => (window as unknown as { __qa: { speak(ms: number): void } }).__qa.speak(d), ms);

// In-app navigation (a reload would sign the synthetic student out).
export async function goInApp(page: Page, path: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

export async function install(page: Page, flow = new FlowApi()) {
  await flow.api.install(page);
  return flow;
}

export async function setAccount(page: Page, account: Account = 'a') {
  await page.evaluate((a) => ((window as unknown as { __qaAccount: string }).__qaAccount = a), account);
}

// ---------------------------------------------------------------------------------------------
// Keyboard helpers. Only page.keyboard moves focus or activates a control in the keyboard specs.

export type FocusStop = {
  tag: string;
  role: string | null;
  name: string;
  // The focus indicator drawn on the element: outline style and width, colour, and its contrast
  // against the colour behind the element (WCAG 1.4.11 asks 3:1 for the indicator).
  outline: string;
  ringContrast: number | null;
  // WCAG 2.4.11: the focused element is at least partly in the viewport and not hidden by other content.
  inViewport: boolean;
  obscured: boolean;
  width: number;
  height: number;
  inDialog: boolean;
};

export async function focused(page: Page): Promise<FocusStop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return null;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = '1'] = m[1].split(',').map((x) => x.trim());
      return { r: +r, g: +g, b: +b, a: +a };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    // The colour behind the ring: the first opaque background of an ancestor (the ring is drawn outside the element).
    let behind: { r: number; g: number; b: number } = { r: 255, g: 255, b: 255 };
    for (let node = el.parentElement; node; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg && bg.a > 0.9) {
        behind = bg;
        break;
      }
    }
    const ring = parse(style.outlineColor);
    // Chromium's own :focus-visible ring (outline-style auto) counts as visible; it is reported as
    // `auto` so the review can tell it apart from the app's 3 px teal ring.
    const hasRing = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1 && ring !== null && ring.a > 0;
    let ringContrast: number | null = null;
    if (hasRing && ring) {
      const [hi, lo] = [lum(ring), lum(behind)].sort((x, y) => y - x);
      ringContrast = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    }
    const inViewport = rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth && rect.width > 0;
    // Obscured: none of five sample points inside the element hit the element (or a descendant).
    const xs = [rect.left + rect.width / 2, rect.left + 4, rect.right - 4];
    const ys = [rect.top + rect.height / 2, rect.top + 4, rect.bottom - 4];
    const points = [[xs[0], ys[0]], [xs[1], ys[1]], [xs[2], ys[1]], [xs[1], ys[2]], [xs[2], ys[2]]];
    const hit = points.some(([x, y]) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const at = document.elementFromPoint(x, y);
      return !!at && (at === el || el.contains(at) || at.contains(el));
    });
    const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ');
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      name: name.slice(0, 90),
      outline: hasRing ? `${style.outlineStyle === 'auto' ? 'browser-default auto' : style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} offset ${style.outlineOffset}` : 'none',
      ringContrast,
      inViewport,
      obscured: inViewport && !hit,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      inDialog: !!el.closest('[role="dialog"], [aria-modal="true"]'),
    };
  });
}

export const describeStop = (s: FocusStop | null) => (s ? `${s.role ?? s.tag} "${s.name}"` : '(body)');

// Controls that only take focus from code (headings, tabIndex -1) are not Tab stops.
const isControl = (s: FocusStop) => s.tag !== 'h1' && s.role !== 'heading' && !(s.role === null && s.tag === 'div' && s.name === '');

export type TabLog = { screen: string; stops: FocusStop[] };
export const tabLogs: TabLog[] = [];

// Presses Tab (or Shift+Tab) until the focused control's name matches `target`, checking every
// stop on the way has a visible, unobscured focus indicator. Fails after `max` presses.
export async function tabTo(page: Page, target: RegExp, screen: string, { max = 40, back = false } = {}) {
  const stops: FocusStop[] = [];
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    const stop = await focused(page);
    if (!stop) continue;
    stops.push(stop);
    // The Google button is the harness's stand-in for Google's own iframe button, so it isn't judged.
    if (isControl(stop) && !/test stub/.test(stop.name)) expectVisibleFocus(stop, screen);
    if (target.test(stop.name)) {
      tabLogs.push({ screen, stops });
      return stop;
    }
  }
  tabLogs.push({ screen, stops });
  throw new Error(`${screen}: ${target} not reached in ${max} ${back ? 'Shift+Tab' : 'Tab'} presses. Stops: ${stops.map(describeStop).join(' > ')}`);
}

// The whole Tab cycle of the screen from where focus is now, until it comes back round (or `max`).
export async function tabCycle(page: Page, screen: string, max = 60) {
  const stops: FocusStop[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await focused(page);
    if (!stop) {
      stops.push({ tag: 'body', role: null, name: '(browser chrome / body)', outline: 'none', ringContrast: null, inViewport: true, obscured: false, width: 0, height: 0, inDialog: false });
      continue;
    }
    const key = `${stop.role}|${stop.tag}|${stop.name}`;
    if (seen.has(key)) break;
    seen.add(key);
    stops.push(stop);
  }
  tabLogs.push({ screen, stops });
  return stops;
}

export function expectVisibleFocus(stop: FocusStop, screen: string) {
  expect.soft(stop.outline, `${screen}: ${describeStop(stop)} has a visible focus indicator (2.4.7)`).not.toBe('none');
  if (stop.ringContrast !== null)
    expect.soft(stop.ringContrast, `${screen}: ${describeStop(stop)} focus ring contrast >= 3:1 (1.4.11)`).toBeGreaterThanOrEqual(3);
  expect.soft(stop.inViewport && !stop.obscured, `${screen}: ${describeStop(stop)} focus not obscured (2.4.11)`).toBe(true);
}

export function writeTabLog(name: string) {
  const lines = tabLogs.map(({ screen, stops }) =>
    [`## ${screen}`, ...stops.map((s, i) => `${i + 1}. ${describeStop(s)} | ${s.width}x${s.height} | ring: ${s.outline} | contrast ${s.ringContrast ?? '-'} | ${s.obscured ? 'OBSCURED' : s.inViewport ? 'visible' : 'off-screen'}${s.inDialog ? ' | in dialog' : ''}`)].join('\n'),
  );
  writeFileSync(join(RESULTS, name), lines.join('\n\n') + '\n');
  tabLogs.length = 0;
}

// Focus sits on the element whose text or name matches (headings moved to by the app).
export async function expectFocusOn(page: Page, name: RegExp, what: string) {
  await expect.poll(async () => (await focused(page))?.name ?? '', { message: `focus moves to ${what}` }).toMatch(name);
}

// ---------------------------------------------------------------------------------------------
// Announcement helpers.

// The live-region ancestry of the first element whose text matches: "alert", "status", "polite" ...
export async function liveContainer(page: Page, text: string | RegExp) {
  const locator = page.getByText(text).first();
  await expect(locator).toBeAttached();
  return locator.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const role = node.getAttribute('role');
      const live = node.getAttribute('aria-live');
      if (role === 'alert' || role === 'status' || role === 'log' || (live && live !== 'off')) return `${role ?? ''}|${live ?? ''}`;
    }
    return 'none';
  });
}

// Everything in a live region right now (role alert/status/log or aria-live), as a screen reader's
// live-region buffer would hold it. Records insertions so a short-lived message is still caught.
export async function recordAnnouncements(page: Page) {
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { __said: string[] }).__said = said;
    // A live region is role alert, status or log, or aria-live other than off (an explicit
    // aria-live="off" silences even a log).
    // Only rendered regions count: a screen behind the current one (display none, inert or
    // aria-hidden) is not in the accessibility tree and is never read.
    const rendered = (el: Element) =>
      !el.closest('[inert], [aria-hidden="true"]') && (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) !== false;
    const isLive = (el: Element) => {
      const role = el.getAttribute('role');
      const live = el.getAttribute('aria-live');
      if (live === 'off') return false;
      return role === 'alert' || role === 'status' || role === 'log' || !!live;
    };
    const liveOf = (node: Node | null): Element | null => {
      for (let el = node instanceof Element ? node : node?.parentElement ?? null; el; el = el.parentElement) if (isLive(el)) return el;
      return null;
    };
    const tag = (region: Element) => `[${region.getAttribute('role') ?? ''}|${region.getAttribute('aria-live') ?? ''}]`;
    const start = () =>
      new MutationObserver((records) => {
        for (const r of records) {
          const targets = r.type === 'characterData' ? [r.target] : [...r.addedNodes];
          for (const t of targets) {
            const region = liveOf(t);
            const text = (t.textContent ?? '').trim();
            // New words inside a region that was already there are read (polite, assertive, status).
            if (region && region !== t && text) {
              if (rendered(region)) said.push(`${tag(region)} ${text}`);
              continue;
            }
            // A region inserted together with its words is read only when it is an alert.
            const inserted = t instanceof Element ? [t, ...t.querySelectorAll('[role="alert"]')] : [];
            for (const inner of inserted) {
              const words = (inner.textContent ?? '').trim();
              if (inner.getAttribute('role') === 'alert' && words && rendered(inner)) said.push(`${tag(inner)} ${words}`);
            }
          }
        }
      }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    if (document.documentElement) start();
    else document.addEventListener('DOMContentLoaded', start);
  });
}

export const announcements = (page: Page) => page.evaluate(() => (window as unknown as { __said?: string[] }).__said ?? []);

export async function expectAnnounced(page: Page, text: RegExp, what: string) {
  await expect.poll(async () => (await announcements(page)).some((line) => text.test(line)), { message: `${what} is announced`, timeout: 15_000 }).toBe(true);
}

// ---------------------------------------------------------------------------------------------
// Captures.

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled', caret: 'hide' });
}

export async function ariaTree(page: Page) {
  return page.locator('body').ariaSnapshot();
}
