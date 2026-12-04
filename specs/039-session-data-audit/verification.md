# Verification: Session-data minimization audit, text mode (#39)

QA run 2026-12-03 (T10) on `feature/39-session-data-audit`, uncommitted working tree after the
implementer's fix round, base origin/dev. Native Windows, uv + Python 3.12, Node 24. Firestore emulator
on 127.0.0.1:8085. All test content is synthetic (`CST-AUDIT-...` markers). Project has no coverage
tooling, so coverage is n/a.

## Acceptance criteria

| AC | Test(s) that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| A1: the automated audit finds no session content in any persistent store (text mode) | **Service logs and error bodies:** `services/session/tests/test_session_data_audit.py` (7): a scripted run with a distinct marker per field over 30 steps (start, turns, invalid, oversized, forged, foreign, query, bad bearer, persona failure, bad reply, 500, time limit, expiry, and the `grading_unavailable` / `empty_session` / `not_gradable` endings); scans stdout, stderr (capfd), caplog at DEBUG and every non-200 and end body; also no UID, bearer token or state token in them. `services/accounts/tests/test_session_data_audit.py` (1): a marker in every field, extra field, query and header the accounts routes take, plus a 500. **Firestore:** `services/session/tests/test_session_firestore_audit.py` (3, emulator): the run through `main.app_factory` on the emulator, then every document at every depth is read and scanned; read documents unchanged. `infra/rules.test.mjs` "no client can write free text to any path: approved, unapproved or signed out (#39)" (emulator). Static: `test_no_session_content_writes.py` (64 per service: no Firestore write or access call outside the listed modules, injected clients included; accounts collections pinned; no file writes, log sinks or `print`). **Client storage, URL, history:** `apps/student/tests/web/session-data-audit.test.tsx` (6), `tests/session-data-audit.test.tsx` (5), `tests/data-audit-guards.test.ts` (50: no storage API, service worker, beacon or analytics in `src`, fixed session paths with no query, no console). **Gateway / Cloud Run / Agent Platform config:** `infra/data-audit.test.mjs` (7, static) | `uv run --frozen pytest` (both services, with and without `FIRESTORE_EMULATOR_HOST`); `npm test` (apps/student); `npm test` and `npm run test:static` (infra) | PASS | session 7/7, accounts 1/1, Firestore audit 3/3 (emulator), static write scans 64/64 per service, student 61/61 across the three suites, infra 17/17 (7/7 static). Guard bites B1, B2, B4, B5, B6 below |
| A2: transient state is deleted after an ended attempt and after abandoned attempts (time-out, leaving, page hide/app close, sign-out). "After report generation" waits for #35 | `apps/student/tests/web/session-data-audit.test.tsx` (6: ends, lost, leaves, time runs out, page put away, sign-out mid-session; checks localStorage, sessionStorage, IndexedDB, cookies, Cache API, `location.href`, `history.state`, console and the start request); `tests/session-data-audit.test.tsx` (5, native: same exits, SecureStore holds only the refresh token, which goes on sign-out); `tests/conversation-audit.test.ts` (6: every final state of 2,000 random sessions holds no turn text, token, pending turn or draft, plus each terminal phase) | `npx jest tests/session-data-audit.test.tsx tests/web/session-data-audit.test.tsx tests/conversation-audit.test.ts` (also in `npm test`) | PASS (partial AC by design) | 17/17. Guard bite B2 makes all 6 web journey legs fail. Server side: the state token is never stored (A1 scans) |
| A3: crash reports and analytics contain no session content, by their absence plus a guard | `services/{session,accounts}/tests/test_no_telemetry_dependencies.py` (41 each: denylist over `pyproject.toml`, `uv.lock`, `requirements.txt`; `opentelemetry-api` allowed by name; allowed-processor list empty); `test_native_telemetry_off.py` (3 each: FastAPI's built-in telemetry off for every signal under a configured provider); `apps/student/tests/data-audit-guards.test.ts` (denylist over `package.json` and the whole `package-lock.json`, no analytics import in `src`); ESLint `no-console` and `globalThis.console` ban on `src/**` | as above, plus `npm run lint` | PASS, with finding F1 | 44/44 per service, 50/50 student guards, lint clean. Guard bites B3, B7 below. **F1:** LLM-observability SDKs are not on the Python denylist |

**Acceptance: 3/3 proven (A2 partial by design: report generation waits for #35).**

## Component checks

| Component | Command | Without emulator (as CI runs) | With emulator (127.0.0.1:8085) |
|---|---|---|---|
| services/session | `uv run --frozen pytest` | 1946 passed, 3 skipped (the Firestore audit), 8 deselected (`live`) | 1953 passed, 8 deselected |
| services/session | `ruff check .` / `mypy .` | All checks passed / no issues in 106 files | same code |
| services/accounts | `uv run --frozen pytest` | 443 passed, 18 skipped (17 pre-existing `test_store_emulator.py`, 1 pre-existing empty parameter set) | 460 passed, 1 skipped |
| services/accounts | `ruff check .` / `mypy .` | All checks passed / no issues in 21 files | same code |
| apps/student | `npm test` / `npm run lint` / `npm run typecheck` | 62 suites, 1504 passed / clean / clean | not used |
| infra | `npm run test:static` | 7/7 | not needed |
| infra | `npm test` | needs the emulator | 17/17 (10 rules tests incl. the #39 one, 7 static) |

## What CI covers and what runs only locally

- **In CI** (`.github/workflows/ci.yml`): both services' pytest, ruff and mypy without the emulator; the
  student app's lint, typecheck and jest; and the new `infra-static` job (`npm run test:static`, node
  builtins only, no install). So CI runs the session and accounts log/error-body audits, every static scan
  (Firestore write/access calls, file writes, log sinks, dependency denylists, FastAPI telemetry off,
  `--no-access-log`), all client journeys and guards, and the infra config scan.
- **Only locally with the emulator:** `services/session/tests/test_session_firestore_audit.py` (skips in CI,
  3 tests) and the Firestore rules tests in `infra/rules.test.mjs`, including the #39 free-text test. No CI
  job starts the emulator, so a Firestore regression in those is caught only by the static scans in CI.
- **What T9 can't prove from files:** settings made outside Terraform: request-response logging or
  implicit caching turned on in the console, Data Access audit configs at folder or organization level, the
  abuse-monitoring exemption (#115), and the platform's own request logs (method, URL, status, latency).
  Those need live checks (`docs/decisions/agent-platform-governance.md`).

## Guard bites (each planted temporarily, restored at once, checked byte for byte)

| ID | Plant (one line) | Guard | Result |
|---|---|---|---|
| B1 | `services/session/cst_session/lifecycle.py`, in `turn()`: `print(student.text)` | `test_session_data_audit.py`, ruff | `test_no_marker_reaches_a_log_or_an_error_body` FAILED (marker in "service logs"); ruff T201. Recorded in the GIF |
| B1b | same place: `__import__("logging").getLogger(__name__).warning("turn %s", student.text)` (passes ruff) | `test_session_data_audit.py`, `test_logging_calls.py` | 2 failed: the audit and `test_content_modules_log_only_through_the_helper[cst_session/lifecycle.py]` (first round) |
| B2 | `apps/student/src/session/SessionScreen.tsx`, in `send()`: `sessionStorage.setItem('draft', text);` | `data-audit-guards.test.ts`, web journey | 7 failed / 56: "uses sessionStorage only where it is allowed" and all 6 web journey legs |
| B3 | `services/session/requirements.txt`: `sentry-sdk==2.19.0`; `apps/student/package.json`: `"@sentry/react-native": "6.0.0"` | dependency denylists | `test_no_telemetry_sdk_is_a_dependency[requirements.txt-...]` FAILED (`['sentry-sdk']`); student "is in package.json" FAILED (first round) |
| B4 | session, injected client in `lifecycle.py` `turn()`: `self._db.collection("transcripts").add({"text": student.text})` | `test_no_session_content_writes.py` | `test_only_the_listed_modules_use_firestore_and_the_session_never_writes` FAILED |
| B5 | accounts `store.py`: `self.client.collection("transcripts").add({"text": "x"})` | `test_no_session_content_writes.py` | FAILED: `cst_accounts/store.py:85 collection 'transcripts'` |
| B6 | `infra/session-grading/main.tf`: a `google_logging_project_sink` resource | `data-audit.test.mjs` | "no Terraform sets body logging, audit logs, a log sink ..." FAILED (first round) |
| B7 | `SessionScreen.tsx`: `globalThis.console.log(text);` | ESLint | `no-restricted-properties` error |
| B8 | `services/session/requirements.txt`: `langfuse==2.60.0` | `test_no_telemetry_dependencies.py` | **Not caught: 41 passed.** See F1 |

After every bite, `git diff` matched the pre-run snapshot. No production file was changed by QA.

## Findings

- **F1 (MEDIUM, A3 guard gap):** the Python denylist (`services/{session,accounts}/tests/test_no_telemetry_dependencies.py:33-40`)
  has no LLM-observability tracers: `langfuse`, `helicone`, `arize` / `arize-phoenix`, `traceloop-sdk`
  (OpenLLMetry), `agentops`, `lunary`. These record prompts and completions, which here are student turns
  and persona replies. Planting `langfuse==2.60.0` passed the guard (B8). Add them, with catch cases, in
  both copies, and consider the same for the JS list in `apps/student/tests/data-audit-guards.test.ts:37-67`.
  The langfuse/helicone/arize failure the implementer saw did not come from a QA probe: QA's dependency
  probes were `sentry-sdk`, `@sentry/react-native` and `langfuse` (this one after their fix round), and the
  current file has none of those three names.
- **Note:** `.github/workflows/ci.yml` changed during this run (the `infra-static` job dropped `npm ci` and
  its cache). Not a QA edit.

## Deferred (Issue #39 stays open)

- Voice audio (no live speech yet: #43 / the #20 ADR).
- Deletion after report generation (no grader yet: #35). A2 covers ended and abandoned attempts only.
- S16: the iOS app-switcher snapshot against `PrivacyCover` needs a manual device check.
- Spellcheck/keyboard learning is an accepted risk in POLICY §10 (owner, 2026-12-03).

## Demo

`specs/039-session-data-audit/demo/039-session-data-audit.gif` (17.4 s, 6.3 MB, 1280 px, 10 fps) and the
full-quality `.webm` beside it. Recorded by `specs/039-session-data-audit/demo-recording.py`, which runs the
real commands, asserts them, and replays their output: A1 (session audit + Firestore emulator audit,
accounts audit, infra rules), A2 (17 client tests by name), A3 (denylists + telemetry off in both services,
student guards), then B1 caught by the audit and ruff and restored. Not published to `pr-media`.

## Lead follow-up after QA (2026-12-03)

- **F1 closed.** The Python denylist (both byte-identical copies) and the student list now catch LLM tracing SDKs: langfuse, helicone, arize/arize-phoenix, traceloop, agentops, lunary and phoenix. Each has a catch case.
- **Security re-check LOWs closed.** `READING_SERVICES` pins the session's read collections (`access`, `account_deletions`), so an allow-listed module can't name `transcripts`; reading-service tests added. `infra-static` installs nothing, and `npm run test:static` passes 7/7 with no `node_modules`.
- **Re-run after these edits:** session 1957 passed, 3 skipped, 8 deselected; accounts 450 passed, 18 skipped; ruff and mypy clean in both; student `data-audit-guards` 53/53, lint and typecheck clean.
