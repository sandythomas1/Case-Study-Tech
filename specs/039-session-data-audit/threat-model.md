# Threat model: session-data minimization audit, text mode (#39)

> Mode: threat-model · Author: security-reviewer · Date: 2026-12-03 · Branch: feature/39-session-data-audit
> Scope: text sessions only (voice, grading and report deletion are out of scope per spec Non-Goals).
> Rule in force: SDD v1.0 RC-03 / POLICY DAT-1, DAT-5, DAT-7 / ARCHITECTURE §7–§8. The transcript-storage
> decision is NOT in effect, so the allowed-store list is empty.

## 1. Assets
- A1 Student turn text (free text, up to 2,000 chars; may contain real distress or third-party names).
- A2 Persona reply text (model output; may echo A1).
- A3 Signed state token `v1.<payload>.<tag>`: signed, NOT encrypted. Carries the full transcript (A1+A2)
  and the Firebase UID (`services/session/cst_session/state.py:22,126-138`).
- A4 Draft and pending text in the composer (client memory only).
- A5 Start request (scenario id, opt-in, client name): configuration only, not session content.

## 2. Trust boundaries and entry points
- Device/browser (untrusted) → API gateway → Cloud Run `session` (`POST /v1/sessions`, `/turns`, `/end`).
- `session` → Agent Platform `generateContent` (us multi-region) with A1/A2 history (processor under DAT-4).
- `session` → Firestore (point reads of `access`, `account_deletions` only).
- `session` / `accounts` stdout → Cloud Logging. Gateway and Cloud Run request logs → Cloud Logging.
- Client → OS (app-switcher snapshot, keyboard learning), browser (bfcache, spellcheck, history).

## 3. Sink inventory (what the audit must observe)

| # | Sink | Exists? Evidence | Current guard | Gap | Audit check (type) |
|---|---|---|---|---|---|
| S1 | Session service stdout/stderr logs | Yes. `content_free_log.py` is the only writer; `lifecycle.py:179,220,248,262,335,350` | Allow-listed fields + shape regex; `ContentFreeErrors` (no traceback); vendor loggers silenced (`main.py:88-99`); ruff `T20` bans print (`pyproject.toml`); canary test `tests/test_session_no_content.py` | Canary covers logs + error bodies, not the handoff-rejected path end-to-end or the marker inside the state token | Extend canary to a scripted run with distinct markers per field (turn, reply, draft-like invalid turns, state) incl. `not_gradable` end; assert no marker in captured stdout/stderr/caplog (unit/integration) |
| S2 | HTTP error bodies (session) | Yes. All handlers return fixed codes (`api.py:259-313`); validation input hidden (`api.py:52`) | Same canary test | 200 bodies legitimately carry A2/A3 | Keep: assert marker only in 200 bodies of start/turn; never in 4xx/5xx (integration) |
| S3 | FastAPI native OpenTelemetry (tracing/metrics/**logs incl. exception messages and validation failures**) | Yes, latent. FastAPI 0.165 enables it by default (`.venv/.../fastapi/applications.py:1040-1051`); `create_app` passes no `telemetry=` (`session/api.py:235`, `accounts/api.py:60`) | No-op today: only `opentelemetry-api` is installed (`session/requirements.txt:607`), so providers are proxies | Becomes a content sink if any OTel SDK/provider appears (transitive dep, sidecar, `FASTAPI_OTEL_AUTO_CONFIGURE`) | See T1 (unit: `app._native_telemetry.enabled() is False`; static: lockfile denylist) |
| S4 | uvicorn access log | No. `--no-access-log` in both Dockerfiles (`services/session/Dockerfile` CMD; `services/accounts/Dockerfile:8`) | None automated | A Dockerfile edit re-enables it silently | Static test: both Dockerfile CMDs contain `--no-access-log` |
| S5 | Cloud Run / gateway request logs | Platform logs URL, status, latency; body logging must stay off (plan IR-5) | `RequestLimits` refuses any query string (`api.py:157`), but Cloud Run still records the refused URL; client never builds query strings (`auth/transport.ts:56-62`, constant paths) | **UNVERIFIED**: `infra/gateway.yaml.template`, `infra/session-grading/main.tf` not read for body-logging/Data Access log settings | Static test over Terraform + gateway template: no request/response body logging, no Data Access logs on Agent Platform content; client source guard: session paths are literals with no `?` |
| S6 | Agent Platform request (third party) | Yes. `persona/agent_platform.py:139-181`: 3-key request, no `store`/cache/tools; failed bodies unread | Typed request model; `trust_env=False`, closed host map | Retention/abuse-logging settings **UNVERIFIED** (`infra/session-grading/agent_platform_governance.py` and its tests not read) | Static: request model has exactly 3 keys (exists in `test_agent_platform.py`, confirm); governance test asserts zero-data-retention setting. Out of #39 test reach: written terms (DAT-4) |
| S7 | Firestore (server writes) | No writes from session: `identity/store.py:46-63` reads only | Docstring only | No test proves the session package never writes | Static: AST scan of `cst_session/` forbids `.set/.add/.update/.create/.delete/.batch/.transaction` on Firestore objects; Emulator: run scripted session against `FirestoreAccess` on emulator, then enumerate **all** collections recursively (admin) and assert no marker |
| S8 | Firestore (client writes) | No client SDK in app (`apps/student/package.json`); rules catch-all deny (`infra/firestore.rules:28`) | `rules.test.mjs` covers `scores`, `access`, `account_deletions` | No test that an approved owner cannot write free text to an arbitrary path (`students/a`, `students/a/transcripts/x`, `sessions/x`) | Emulator rules test: approved, unapproved, unauthenticated each `assertFails(setDoc(...{text: MARKER}))` on those paths |
| S9 | Accounts service | No session data reaches it: routes `/v1/auth/*`, `/v1/me`, `/v1/access*`, `/v1/scores`, `/v1/account/deletion` (`accounts/api.py:166-218`); bodies carry tokens/`DELETE` only | Own canary/logging tests | None found | Include accounts stdout in the audit scan (it shares the logging helper); static: accounts package imports nothing from `cst_session` |
| S10 | Client storage (SecureStore, web storage, IndexedDB, cookies, Cache API) | Only refresh token: `auth/tokenStore.ts` (native), memory on web (`tokenStore.web.ts`) | `tests/session-privacy.test.tsx` spies SecureStore + token store | Jest test does not inspect `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `caches` in the jsdom web run | Web (jsdom) journey: after each exit, assert those stores are empty of markers; static source guard: no `localStorage|sessionStorage|indexedDB|AsyncStorage|document.cookie|caches.` outside allow-listed files |
| S11 | URL, history, expo-router params | Only `scenario` id in params (`LibraryScreen.tsx:171`, `SessionScreen.tsx:96`); start request in module memory (`startRequest.ts:20`) | Router-call recorder + `getPathnameWithParams` (`session-privacy.test.tsx:75-86`) | `window.history.state` and `location.href` not checked on web | Web journey: assert no marker in `location.href` / `history.state` after each step |
| S12 | Console (client) | No `console.*` in `src/` outside bench (grep) | Console spies in privacy test; `no-console` only for `src/bench/**` (`eslint.config.mjs`) | Lint does not stop a future `console.log(turn)` in session code | Static: `no-console: error` for all `src/**` (lint) |
| S13 | Service worker / web cache | None: `app.json` web `output: single`; no SW in `dist/web` | None | A future PWA plugin would add one | Static: no `serviceWorker.register` / workbox in `src` or config |
| S14 | Crash/analytics/telemetry SDKs | Absent. JS lockfile: only `expo-updates-interface` (no network); Python: only `opentelemetry-api` (via fastapi, google-api-core) | None | No guard | See T2 (static denylist over `package.json`, `package-lock.json`, `pyproject.toml`, `uv.lock`, `requirements.txt`) |
| S15 | Client transient state | Reducer clears `turns/token/pending/draft` on ended, lost, left, abandon (`conversation.ts:165,219-221,236-239`); pagehide abandons (`usePageHide.web.ts`); sign-out unmounts `(student)` via `Stack.Protected` (`app/_layout.tsx`) and clears start request (`auth/session.ts:468`); start request spent on read (`library/session.tsx:10-11`); tab bar hidden in session | Reducer unit tests; web pagehide test (`tests/web/session-screen.test.tsx:190`); privacy journey covers end, lost, leave | Time-up auto-end and sign-out mid-session are not in the privacy journey; native close relies on process death | Add reducer property test: every terminal phase has `turns=[]`, `token/pending=undefined`, `draft=''`; add journey legs for time-up and sign-out mid-session asserting the screen tree holds no marker |
| S16 | OS app-switcher snapshot (native) | `PrivacyCover` on `inactive`/`background` (`SessionScreen.tsx:332,383`; `useAppAway.ts`) | Existing test for cover render (assumed; not checked) | Whether the cover renders before iOS takes the snapshot is **UNVERIFIED** (render timing) | Unit: cover present when AppState is `inactive`; device check is manual, record in PR |
| S17 | Browser/keyboard processing of typed text | Composer `TextInput` sets no `spellCheck`/`autoCorrect` (`Composer.tsx:76-87`, `TextField.tsx:59`) | None | See T3 | Static, after the owner decides |
| S18 | Speech bench routes, `scripts/make_bench_clips.py:202`, `harness/run.py` | Dev-only (bench refused outside dev project, `main.py:118-121`; build flag on client) | Bench guards from #20 | Content persistence **UNVERIFIED** (not read) | Out of text-mode scope; note in PR, cover with voice slice |

## 4. Threats (STRIDE, ranked by likelihood × impact)

**T1 MEDIUM (Information disclosure, latent).** FastAPI native telemetry is on by default in both services and,
once any OTel SDK or provider is present, records validation failures and unhandled exception messages,
which can carry turn text, to an exporter outside the content-free helper. Today it is a no-op.
Mitigation (product code, two lines per service): `FastAPI(..., telemetry={"tracing": False, "metrics": False,
"logs": False, "operation_spans": False, "auto_configure": False})`. Audit check (test-only, can land without
the fix): assert `app._native_telemetry.enabled() is False` under a test that installs a non-proxy provider,
and the T2 denylist. Product change needs the owner's OK per project "Stop and ask: logging of user data".

**T2 MEDIUM (Information disclosure, future regression).** A crash-reporting, analytics or telemetry
dependency is added (directly or transitively) and captures state or exceptions. No guard exists today.
Mitigation: a static test per component that fails on any lockfile package matching a denylist
(`sentry`, `bugsnag`, `crashlytics`, `@firebase/analytics`, `firebase` client SDK, `datadog`, `newrelic`,
`posthog`, `amplitude`, `segment`, `mixpanel`, `instabug`, `expo-insights`, `expo-updates`,
`opentelemetry-sdk`, `opentelemetry-exporter-*`, `opentelemetry-instrumentation*`, `google-cloud-logging`,
`google-cloud-error-reporting`, `google-cloud-trace`, `@opentelemetry/*`) unless named in an explicit
allowed-processor list that is empty today. `opentelemetry-api` is allowed by name with a comment (no-op).

**T3 MEDIUM (Information disclosure to a third party).** On the web, the composer textarea has spellcheck on
by default. With Chrome "Enhanced spell check" or Edge "Microsoft Editor", the browser sends typed student
turns to the vendor. Native keyboards may learn typed words. This is outside DAT-4 terms. Mitigation: owner
decision. Either set `spellCheck={false}` and `autoCorrect={false}` on the session composer (a UX cost for
students), or record it as an accepted risk in POLICY §10. Needs product code and a UX decision, so it is
not a test-only change.

**T4 MEDIUM (Information disclosure via platform logs).** The gateway or Cloud Run is configured to log
request bodies, or Data Access audit logs capture Agent Platform payloads. Because A3 is plaintext-signed,
any body capture holds the whole transcript plus the UID. Config not verified here. Mitigation: a static
Terraform/gateway test as in S5, plus confirming the Agent Platform zero-retention setting in
`infra/session-grading`.

**T5 MEDIUM (Information disclosure, coverage gap).** The audit misses a store, so A1 says "no leak"
while one exists (for example a new Firestore write in session code, or a web storage call). Mitigation:
the S7 static scan plus the emulator full-collection sweep, the S10 web-store sweep, and an R5
allowed-store manifest (empty) that every scan imports. Adding a store must fail the scan until the store
is named there.

LOW (one line each):
- L1 S8: no rules test for free-text writes to arbitrary paths; the catch-all deny covers it (test-only).
- L2 S4: `--no-access-log` is not pinned by a test (test-only).
- L3 S12: `no-console` is enforced only in `src/bench` (lint-config change, test-only scope).
- L4 S15: the privacy journey lacks time-up and mid-session sign-out legs (test-only).
- L5 S16: the iOS snapshot race against `PrivacyCover` is unverifiable in Jest. Manual device check.
- L6 A3: the token carries the UID in readable form to the device. This is accepted by design (`state.py:22`).
  Note it in the audit doc.
- L7 S5: a client-supplied query string is refused, but Cloud Run still logs the URL. The client never
  sends one, and the S5 source guard keeps it that way.

## 5. Required audit checks, priority order
1. Shared marker set plus an empty allowed-store manifest (R1, R5) that every check below imports.
2. Session integration canary run with per-field markers over start, turns, invalid and oversized input,
   persona failure, 500, time-up, expiry, `empty_session`, `not_gradable` and `grading_unavailable`
   ends. Scan stdout, stderr, caplog and every non-200 body (S1, S2).
3. Dependency denylist guard over all lockfiles and manifests (T2, S14).
4. FastAPI telemetry-disabled assertion for both apps (T1, S3). Ship the product fix only after the owner's OK.
5. Firestore emulator: a scripted session against the emulator, then a recursive enumeration of every
   collection for markers. Add rules tests for free-text writes to arbitrary paths (S7, S8).
6. Static Python scan: no Firestore write calls and no `open`, `write_text` or `tempfile` in `cst_session/`
   outside the allow-listed files (`handoff/export.py`, bench). `--no-access-log` pinned in both
   Dockerfiles (S4, S7).
7. Client web journey: after end, lost, leave, time-up, pagehide and sign-out, assert no marker in
   `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `caches`, `location.href`,
   `history.state`, console, SecureStore or the rendered tree. Add a reducer terminal-phase
   property test (S10, S11, S15).
8. Client static guards: `no-console` across `src/**`, no storage APIs or `serviceWorker` in `src`,
   and session API paths as literals with no `?` (S5, S12, S13).
9. Infra static test: no body logging at the gateway or Cloud Run, and Agent Platform retention set
   (T4, S5, S6). This needs a read of `infra/` first, because it is UNVERIFIED here.
10. Owner decision on T3 (spellcheck/autocorrect). Manual native check of the S16 snapshot.

## 6. Out of scope (stays open on #39)
Voice audio (#43/#20), grader handoff and deletion after the report (#35/#68), bench and harness
persistence (S18), and vendor written terms (DAT-4, release gate PA-3).
