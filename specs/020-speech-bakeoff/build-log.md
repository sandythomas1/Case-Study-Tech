# Build log: 020-speech-bakeoff (#20)

## Phase 0: Intake (2026-12-01)
- Input: `/build continue finishing milestone 2`. #32 merged (PR #154) and set to Done in Dev. Nothing in M2 could start.
- Owner decision, verbatim: "Google + Deepgram, park Azure (Recommended)". #20 retitled and its scope rewritten, #102 removed as a blocker, HR reset to Pending.
- Owner instruction, verbatim: "set to reviewed". #20 HR → Reviewed, quoted on the Issue.
- Owner created `deepgram-api-key` in Secret Manager. Verified: v1 enabled, accessor `cst-session` only. Recorded on #101.
- Owner: "Start /build 20 now (Recommended)".
- Start gates: config current (no CLAUDE.md/.claude diff vs origin/dev); HR Reviewed; Status Ready; blockers #64 closed, #101 Agent Review. PASS.
- Base: origin/dev (f548cba). Branch: `feature/20-speech-bakeoff`.

## Phase 1: Frame and route
- Change surfaces: architecture (a new adapter, possibly a new voice-turn route and transport, which settles OQ-01), security/data (IAM for Speech APIs, secret import, a new egress, a dependency), infra (Terraform: APIs, IAM, secret import), client (a benchmark harness on a device and web). Domain: none. User-visible: none (dev harness only).
- Roster:
  - architect (plan): it should reduce the biggest uncertainty. How do a device and web client measure end-of-speech → first-audio without building #43? That needs a transport and route shape (OQ-01), a Google client library choice (gRPC SDK vs REST) and the Terraform delta.
  - security-reviewer (threat-model): new IAM grants for Speech APIs, secret import, a new egress, and possibly a new gateway route that carries audio. Mandatory for auth/secrets/network exposure.
  - Skipped: product-owner (the ACs are explicit), domain-expert (no domain rules), ux (no user-visible change), critic (only if the transport choice is contested).

## Phase 2: Consult (dispatch)
- DONE architect (plan): plan.md (254 lines) and tasks.md (draft, written before the threat model). Recommends Google REST over httpx plus ADC (no new dep); one POST per turn through the gateway; a dev-only bench route wrapping Sessions.turn; a factory for provider selection; a custom recognize role; the secret import with prevent_destroy; two PRs (A: code, infra, ADR skeleton; B: results). L2: D-1 client, D-2 transport, D-3 bench route, D-4 native PCM playback, D-5 TTS endpoint, D-6 voices.
- DONE security-reviewer (threat-model): threat-model.md, T1–T13. Blocking design requirements: no vendor key, host or SDK in the client (T1); the dev route is gated to the dev project and removed before main (T2); synthetic-only enforced by a manifest of fixture hashes and no mic capture (T3); one POST per turn through the gateway, with WebSocket an owner decision (T4); cost caps (T5); new log sinks silenced (T6); the secret import with prevent_destroy and 0 replace (T7); a custom recognize-only role (T8); us pinned and no BatchRecognize (T9); the harness kept out of production routes (T12); no crisis scenario (T13). Owner items: apply, POST vs WS, REST vs SDK, TTS region, Deepgram key scope and budget.

## Phase 3: Synthesize
- D-2 and D-3 are batched as one question (the transport and the bench route come together), and so are D-5 and D-6 (TTS region and voices). One DECISION NEEDED with 4 questions sent to the owner. Waiting on the answers before the architect's tasks fold-in.
- Owner answers (verbatim), round 1:
  - D-4 playback: "react-native-audio-api (Recommended)". SETTLED.
  - D-5/D-6 TTS: "lets test with 1" = US endpoint (us-texttospeech) + a Chirp 3 HD persona voice. SETTLED (adds a TTS line to the §6 us exception).
  - D-1 client: "whats the tradeoff and best architectural practice". Open, explanation sent.
  - D-2 transport: "isnt 2 a better option". Open. Verified that Google API Gateway has no WebSocket support (issuetracker 176472002: no plans) and Cloud Run supports WS natively. Re-asked with a "measure both" option, with D-1 coupled to D-2.
- Owner answers (verbatim), round 2:
  - D-2 transport: "POST now, stream if it misses (Recommended)". One POST per turn through the gateway. The ADR uses the per-stage timings to estimate the streaming saving. If PA-2 misses, a WebSocket decision goes to the owner with numbers.
  - D-1 client: "Follow the transport (Recommended)". REST over httpx now. The Google SDK only if a streaming path is ever approved.
  - D-3 bench route: settled by the D-2 answer plus threat-model T2. A dev-only `/v1/sessions/speech-bench/*` wrapping Sessions.turn, gated to the dev project.
- All L2 decisions resolved. Next: architect (tasks mode) folds threat-model.md and D-1–D-6 into plan.md and tasks.md.
- DONE architect (tasks): plan.md (275 lines, validated) and tasks.md: implementer 14, devops 3, qa 3, owner 9. T3 reconciled: the owner generates the clips once (about 4 MB of PCM plus a SHA-256 manifest, committed in the service image). The turns route refuses any non-manifest hash before a provider call. New STOP: a Chirp 3 HD voice not served on us-texttospeech means no global fallback.
- Lead review: the 4 MB of synthetic binary in git is accepted (L1). It makes T3 enforceable and gives every provider and client identical input. A `.github/` allow-list entry makes PR-A owner-reviewed, which is already planned as O4.

## Phase 4: Implement (dispatch plan)
Files are disjoint, so the batches run concurrently in the one checkout. No agent runs git write commands.
- PENDING implementer, Batch A (server: services/session, A1–A9): the largest uncertainty is whether the Google adapter, the bench routes and the T2–T6/T13 guards pass the contract tests offline. Frontier, because it's security-sensitive.
- PENDING implementer, Batch B (client: apps/student, B1–B3): whether the bench harness and react-native-audio-api players work offline, plus the T12 export test.
- PENDING devops, D1–D3 (infra Terraform plus tftest, gateway conditional, client vendor-free CI check): whether the IAM, API, import and flag changes validate with 0 destroy by design.
- PENDING implementer, Batch C (docs: C1 ADR skeleton, C2 the ARCHITECTURE/zero-retention/implementation-plan edits): stale provider wording and the §6 exception.
- DONE implementer Batch C (docs): ADR skeleton `docs/decisions/speech-provider.md` (Proposed, placeholders, no numbers); ARCHITECTURE §3/§6 (three `us` exceptions, TTS on us-texttospeech only)/§10; zero-retention settings 10–12, OpenAI row, decision log; implementation-plan 204/238. Lead also retitled the #20 row in the mapping table (line 709). backlog-proposal.md is left as historical. C1/C2 ticked.
- DONE devops D1–D3, in 3 rounds (hit maxTurns twice; continued via SendMessage). Terraform: APIs, custom role, secret import with prevent_destroy, flags default false. The gateway bench block is on only through development.json; the bootstrap pins it to "". A client vendor-free CI check is added. Checks: tf fmt/validate, tf test 10/10, scripts/ci 217 OK, session-grading py 40 OK, vendor check clean. Out-of-scope files are justified: accounts/main.tf needs the templatefile var, and development.json is the per-env switch. Runbook written. Speech quota goes to the owner console (provider 7.46.2 has no override resource). .github/ edits (ci.yml, deploy.yml) are owner-review.
- Env contract forwarded to Batch A: CST_SPEECH_LOCATION/STT_HOST/TTS_HOST always; CST_SPEECH_BENCH=enabled plus CST_SPEECH_BENCH_PROVIDERS JSON when the bench is on; CST_DEEPGRAM_API_KEY via secret ref; bench paths 404 when unset.
- DONE implementer Batch A round 2: A1–A5 green (pytest 1730 passed, ruff and mypy clean, uv.lock unchanged). Lead dispositions:
  - Logger silencing uses CPython internals (logging._lock, Manager._clear_cache, an immutable logger class). Rejected as too clever (readability/maintainability). We call Google over REST via httpx, so the SDK log sinks T6 worries about aren't loaded. Simplify to the existing websockets pattern (level, propagate=False, NullHandler on google/google.auth/urllib3/grpc) plus the env-var refusal.
  - The plan to put the provider in the event name to avoid a `provider` field: rejected. Provider keys come from config, not code literals, so a `provider` field carrying the configured key is fine and keeps event names stable.
  - Carry-over test: the lazy factory import at startup is accepted. The #64 intent (no vendor SDK in session code) still holds.
- PENDING implementer Batch A round 3: A6 and A7 plus the two simplifications above. A8/A9 go in round 4 to stay under maxTurns.
- DONE implementer Batch B (2 rounds): the bench harness, react-native-audio-api players and the flag-gated layout. npm test passes 58/58 suites (1,435 tests), lint and typecheck clean. T12 export test (flag unset/0/1) and T3 introspect plus source-guard tests are in. Device tone check is an owner step.
- Lead disposition, script parity (B note 2): the client had a duplicate 32-line script.ts mirroring a server script.py that doesn't exist yet. Two copies drift and break WER. Decision (L0, implementation detail): the server's `cst_session/bench/script.py` is the single source. The clips route returns `{audio, text}` (synthetic reference line) instead of `{audio, words}`, and the client drops script.ts and scores WER against the returned text. Sent to both A (round 3) and B (fix round).
- Accepted: failure codes appear as http_422/503/504 on the bench (the reviewed errors.ts allow-list stays unchanged); T12's flag="0" case kept.
- DONE implementer Batch A round 3: both dispositions applied (simple logger silencing; `provider` field with stable event names), A6 + A7 done. session pytest 1797 passed, accounts 334 passed / 18 skipped; ruff, format, mypy clean; content_free_log copies byte-identical; uv.lock unchanged. Server `cst_session/bench/script.py` now exists (32 lines, same order).
  - Accepted (L0): bench routes are added directly on the app via `register_bench_routes(...)`, not `include_router`, because FastAPI 0.165's lazy `_IncludedRouter` hides them from the guard route walk. The table stays flat and every route is guard-checked.
  - Accepted (L1): two existing codes reused rather than new ones: crisis_risk state → 422 `scenario_unavailable`; missing or non-manifest clip → 503 `speech_unavailable` (every clip until A8 runs, by design).
  - Accepted: `BENCH_PROJECT` pinned in main.py; bench-on in any other project stops startup before any cloud client is built.
- PENDING implementer Batch A round 4: A8 (clip generator with the us-voice STOP probe, written and tested offline, NOT run) and A9 (live smoke test marked `live`). Plus a parity guard: the client no longer carries script.ts, so the only check is server-side (manifest count == len(LINES) == 32).
- DONE implementer Batch B fix round: clips contract `{audio, text}`; WER scored against the server's reference line; a source guard bars any import of a client script module. npm test 1,437/1,437.
- Lead: verified script parity (32/32 lines, identical order) between the client script.ts and the server `cst_session/bench/script.py`, then deleted `apps/student/src/bench/script.ts` (untracked, never committed). Re-ran in apps/student: npm test 58/58 suites, 1,437 tests; lint and typecheck clean. Batch B closed.
- DONE implementer Batch A round 4: A8 make_bench_clips.py (offline-tested, 24 tests; STOP probe exits 3 with nothing written; no global host; idempotent; writes the .github/synthetic-fixtures.allow entries itself at owner run time because each needs the git blob sha) and A9 live smoke (4 tests, marked live, not run). session pytest 1820 passed / 8 live deselected; ruff, format, mypy clean. Batch A closed (A1–A9).
  - Accepted (L1): clips use en-US-Standard-C at 16 kHz (input voice), and the probe checks the Chirp 3 HD persona voice on us-texttospeech. The Google-voiced-input bias is already a recorded plan trade-off, and the ADR must state it.
  - Lead: added `*.pcm binary` to .gitattributes (core.autocrlf=true; makes binary handling explicit).
  - Noted: `.claude/worktrees/101-deepgram` pre-exists from #101's run, not created in this cycle. Left alone.

## Phase 5: Targeted verification (dispatch)
- PENDING qa-tester: Q1–Q3. Routing: reduces the uncertainty of whether every offline-provable AC (AC1 contract tests, AC5 swap-without-outside-change) and the T1–T13 guards actually hold on the integrated tree. Also produces verification.md and the transcript demo GIF (API change).
- PENDING security-reviewer (audit): mandatory trigger: new IAM role, secret import, new egress to Google/Deepgram, a new audio-carrying route, logging changes. Reduces the risk that the implementation drifted from threat-model T1–T13.
- PENDING policy-reviewer: diff touches a service, contract, dependency, logging and session state. Reduces the risk of conflict with ARCHITECTURE §5–§8 and POLICY (DAT-6/7, AGT rules).
- DISPATCHED Phase 5: qa-tester (Q1/Q2 + transcript GIF), security-reviewer (audit → security-audit.md), policy-reviewer, in parallel (3 of 4 slots).
- DONE policy-reviewer: no blocking finding; 4 non-blocking doc findings, all fixed by the Lead; 1 ESCALATE (scope of the ARCHITECTURE §6 TTS `us` exception) → owner.
- DONE security-reviewer (audit): PASS WITH FINDINGS, no CRITICAL/HIGH. MEDIUM S1 (cost caps are owner steps) → owner. LOW S2 (24 s overall deadline), S3 (concurrency cap 2) and S6 (quota project pinned) → implementer round 5. S4 removal Issue → Lead opens it with PR-A. S5 accepted (D-4). The role writes nothing in audit mode, so the Lead recorded everything in review.md.
- PARTIAL qa-tester: hit its 40-turn limit with no report; continued via SendMessage (finish verification.md + GIF, run the session suite last).
- PENDING implementer Batch A round 5: S2, S3, S6.
- DECISION NEEDED sent to owner: P1 §6 scope, S1 cost controls.
- Owner answers (verbatim), 2026-12-01:
  - P1 §6 scope: "Permanent exception (Recommended)". The TTS `us-texttospeech` line in ARCHITECTURE §6 is a standing exception, not bench-only.
  - S1 cost: "You set caps first (Recommended)". The owner sets a billing budget alert, Speech/TTS quota caps and a Deepgram balance cap before `speech_bench_enabled=true`. No code-side per-UID ceiling.
- DONE implementer Batch A round 5: S2 (24 s overall deadline → 504), S3 (2 concurrent turns per instance → 503 `speech_bench_busy`), S6 (quota project must equal BENCH_PROJECT, now in `cst_session/bench/__init__.py`). session pytest 1831 passed.
- DONE qa-tester (2 rounds): verification.md; AC1 (39 contract cases) and AC5 (89 tests plus a manual env swap) proven; AC2/3/4/6 pending PR-B. Every check green; gitleaks not installed locally (CI runs it), so Q1 stays [~]. Demo GIF at specs/020-speech-bakeoff/demo/020-speech-bakeoff.gif (6 scenes). QA added a turn-limit route test.
  - QA L1: `react-native-audio-api` `~1.0.2` → Lead pins it exactly; the O6 device build waits until the package is two weeks old (2026-12-14).
  - QA L1: CI doesn't run `terraform test` or `test_speech_terraform.py` (existing gap; governance has it too) → follow-up noted in PR-A, not fixed here (scope).

## Phase 6: Ship PR-A (2026-12-01)
- Lead: `react-native-audio-api` pinned exactly to 1.0.2 (QA L1). The lockfile was regenerated from `origin/dev` with npm 11.19.1, so the diff is +26 lines, only the package. The local npm 11.6.2 had rewritten 74 peer flags. Client tests 1437 passed; lint and typecheck clean.
- Owner answers recorded: ARCHITECTURE §6 source cell and ADR D-5 (P1); review.md and tasks.md O1 quota caps (S1).
- Removal Issue **#156** created: Backlog, HR Pending, Standard review, Plan Phase 6, Sequence 34.45, blocked by #20. Linked from the ADR Consequences and R2.
- Commit 16c8000, pushed. Demo published to pr-media at 60027d8. **PR #157** into `dev`, non-draft. Owner merges (`.github/` changed, Review Depth Owner decision).
- #20 set to Agent Review; progress comment posted.
- Phase 7 lessons: "A different local npm rewrote 74 peer flags…", "Test-clip text kept in both client and server will drift…". QA maxTurns is already covered by today's lesson.
- Worktrees: `.claude/worktrees/101-deepgram` belongs to #101, not this run; left for the owner.
- PR-A roster: implementer (Batch A, 5 rounds; Batch B, 2), devops, qa-tester (2), security-reviewer (threat model, audit), policy-reviewer, architect. **Status: PR-A shipped; PR-B waits on owner steps O1–O9.**

## 2026-12-02: PR-A merged; owner context on open-source speech
- PR #157 merged into dev 2026-12-02 01:20Z, with all CI green. No live measurement exists yet, because the baseline waits on owner steps O1 to O7. PR-A merged without the O3 clips, so the clips need a small follow-up PR into dev before the O4 deploy. Until then the bench answers 503 `speech_unavailable`.
- Owner context, verbatim: "look into open source speech model I could use becasue if a GEAP model is chosen it might be hard to configure the crisis persona due to regulations, ill get the rest to you later". #43 stays parked until the rest arrives.
- The Lead researched this (no specialist; it was a handful of lookups). Result: `open-source-speech.md`. Google's services list puts Speech-to-Text and Text-to-Speech under Pre-Trained APIs, not Generative AI Services, while Gemini and Gemini Live are Generative AI. The crisis exposure is mainly the Gemini persona. Chirp 3 HD's behavior on crisis text is unknown, and T13 keeps crisis lines out of the bench.
- DECISION NEEDED sent: how to fold open-source speech into #20.
- Owner answer, verbatim: "Probe first, OSS Issue (Recommended)". The baseline runs as planned. The crisis-line probe and the self-hosted adapter become two new Issues (Backlog, HR Pending), so #20's scope and its Human Review status stay as they are.
- Lead: created #159 (crisis-line probe; Seq 4.1, Medium, blocked by #101) and #160 (self-hosted adapter; Seq 4.2, Low, blocked by #20 and #159). Both are Backlog, HR Pending, Owner decision, Plan Phase 2. Progress comment posted on #20. #20 status is unchanged (Agent Review) until PR-B. The research note is uncommitted and ships with the clips PR.

## 2026-12-03: owner walk-through of O1–O3
- Milestone 2 is otherwise complete: #164 and #165 Done in Dev, and plan-archive PRs #167 and #169 merged. Owner choice, verbatim: "Walk me through O1–O3 (Recommended)".
- O1 HUMAN ACTION REQUIRED sent: budget alert, STT/TTS quotas at 60 rpm, data-logging screenshot (kept local), Deepgram key with the Member role, an expiry and prepaid only. Owner: "merged 169, starting O1 now".
- Lead opened the O1 pages in the owner's Chrome (Claude in Chrome, because the steps need the owner's real Google and Deepgram sign-ins). Finding: `speech.googleapis.com` and `texttospeech.googleapis.com` aren't enabled yet; the console shows Enable, and O2's Terraform enables them. So their quotas and the STT data-logging setting can't be set before O2. Re-sequenced (L1): O1a now = budget alert + Deepgram key; O1b right after the O2 apply and before O3 = both quotas at 60 rpm + data logging off with a screenshot. O2 makes no speech calls, so the caps still come before any live call, as the owner's S1 decision requires. Don't enable the APIs by hand: Terraform owns `google_project_service`.
- Billing now offers 'Alerts only' or 'Spend cap enforcement (available for limited services)'. Lead recommends Alerts only: it covers all services, and the cap may not cover Speech.
- Owner: "O1a done, $25 budget, Deepgram key expires 2026-12-31". Lead verified in the console: budget 'CST Budget Monthly' at $25 with 50/90/100; new Deepgram key 'CST-Test' (Member, 26 days); the old key (Default, no expiry) is still in Secret Manager v1. Next: the owner adds v2 and disables v1 (`latest` is used, main.tf:364), then deletes the old Deepgram key. Comment posted on #20.
- Owner rotated the secret (a 40-character key entered hidden, written with no trailing newline). `versions list`: v2 enabled 2026-12-04T07:10:50, v1 disabled. Cloud Run reads `latest`. Still open: deleting the old Deepgram key in the console. Next: O2.
- O2 plan differed from the runbook: 'Plan: 1 to import, 8 to add, 3 to change, 3 to destroy' vs 1/5/2/0. Lead analysis: the extra changes are the unapplied #138 rename (8eeaf9a). That is the grading env CST_VERTEX_LOCATION → CST_AGENT_PLATFORM_LOCATION, plus custom role cstVertexInvoke → cstAgentPlatformInvoke and its 2 members replaced (IAM only; role delete is soft, 7 days). Everything else matched: automatic replication, secret import with deletion_protection true, no secret or service replacement. origin/staging is still at #127 (e364459), before #139, so the services should run the hello placeholder. Gate sent to the owner: confirm both images are hello@sha256, then apply. If not, stop and re-plan. Runbook follow-up: update the O2 expected plan line to note the #138 rename on first apply.
- Owner check: session and grading both run hello@sha256:04e460af…, so the rename drift is harmless. Apply cleared. Note: the dev project has never run the real session service; O4 (dev → staging) is its first deploy.
- O2 DONE (owner): 'Apply complete! Resources: 1 imported, 8 added, 3 changed, 3 destroyed.' The speech and TTS APIs are on; cstSpeechRecognize is bound to cst-session; cstAgentPlatformInvoke has replaced cstVertexInvoke; the deepgram secret is imported with deletion protection and its accessor binding (cst-session only). Next: O1b (quotas + data logging), then O3.
- O1b pages opened in the owner's Chrome. Quota names found: STT 'US endpoint Recognize requests per minute' (default 201; the bench calls us-speech.googleapis.com) and TTS 'All requests per minute' (default 1,000). Data logging: 'Data logging is disabled for this project for Google Cloud Speech API', and the console notes V2 doesn't support data logging. The owner sets both quotas to 60 and saves a dated screenshot. Old Deepgram key 'SpeechGram-Test-Key' was still present at this check.
- O1b DONE, verified by the Lead in the console: STT 'US endpoint Recognize requests per minute' = 60; TTS 'All requests per minute' = 60; STT data logging disabled (the owner holds a dated screenshot locally); Deepgram has only CST-Test (Member, expires 2026-12-31). O1 and O2 ticked in tasks.md. Branch feature/20-bench-clips created from origin/dev so the O3 output lands there.
- O3 DONE (owner, 2026-12-04): the STOP probe passed (Chirp 3 HD served on us-texttospeech); 32 clips, 110.8 s in total, longest 4.65 s; '34 files changed'. The owner's ADC default quota project is another project, but the script billed the dev project explicitly (--quota-project).
- Lead checks on feature/20-bench-clips: session pytest 1957 passed twice. One earlier run had a one-off failure in test_qa_acceptance::test_carryover_a_firestore_outage_is_503_never_approval, which passes alone and on re-runs (an existing flake, unrelated). ruff, format and mypy clean; check_synthetic_fixtures passed (32 allowlisted); .pcm is binary per .gitattributes. Transcript demo recorded.

## 2026-12-04: O4 blocker found
- #170 merged 07:47Z, so O3 is complete. Owner: "run the benchmark".
- Lead finding (L2): deploy.yml builds and pushes only the accounts image. development.json pins sessionImage and gradingImage to hello@sha256:04e460af…. So the O4 dev → staging merge would NOT deploy the session service, and the bench routes would hit the placeholder. This is the 2026-11-25 follow-up ('the deploy.yml image build'). DECISION NEEDED sent.
- Owner (2026-12-04): "Add a session build to CI (Recommended)".
- Lead found two more preconditions before building it (L2, re-asked):
  1. Runbook session-grading-deploy.md §3 hard precondition and #105 owner decision: no real session image until the #72 approval check is deployed in accounts, session and Firestore rules. 152b888 (#72) is on dev, not in staging. Rules are deployed by hand (infra/accounts/README.md).
  2. The session service requires CST_STATE_SIGNING_KEY (main.py:66) and won't start without it. The key must reach only a reviewed image (inject_state_signing_key), so the first real image and the key injection have to land together.
  - Gap in the #20 plan: O5 pins $hello, so the bench routes would never reach real code.
- Owner (2026-12-04): "Two steps, #72 first (Recommended)".
- Lead filed #171 "Build and deploy the session service image from CI": Ready, Human Review Pending, Owner decision, Plan Phase 2, Seq 3.9, milestone Update #2. #20 is now blocked by #171. The build starts only once the owner marks #171 Reviewed and step 1 (staging promotion plus Firestore rules) is done.
- Update video delivered: output/CaseStudy_Tech_Voice_Mode_Demo_2026-12-04.mp4 (1080p, 48 s, simulated voice, captioned).
- 2026-12-04: Staging deploy run 47294428015 failed at the gateway roll: an unquoted comma in the bench turn's 200 description made the OpenAPI file invalid. The services rolled and the gateway kept its old config. Fix plus guard test in PR #173 (fix/20-gateway-bench-response, owner review for infra/). Demo: pr-media df25f39.
- Owner: "done". Confirmed: dev→staging merged, #72 in staging, #171 Reviewed. #171 started on feature/171-session-image.
- 2026-12-04 16:17 UTC: owner merged #173 (gateway quote fix) and #174 (#171 session image) into `dev`. #171 set Done in Dev. Next, owner only: apply `infra/ci-deploy` (1 to add), promote `dev → staging`, confirm Session rollout `action=wait`, run session-grading-deploy §3a, then O5.

## 2026-12-05: /build "finish milestone 2" (resume)
- State: Milestone 2's only open Issue is #20. origin/staging is at 5f6b877, so the dev → staging promotion of #173/#174 hasn't happened yet. No open PR for #20 or #171.
- Bookkeeping: D1–D3 shipped in PR-A (#157): the main.tf flags, the gateway bench conditional, and check_client_vendor_free.py wired at ci.yml:55. Ticked in tasks.md. O4 stays open until the promotion after #173/#174.
- Routing: no dispatch. Every remaining task (O4 promotion → ci-deploy apply → §3a → O5–O8 → O9) needs the owner's cloud credentials or merge rights, and R1/R2/Q3 need the live numbers. There's nothing for a specialist to reduce.
- HUMAN ACTION REQUIRED sent: apply infra/ci-deploy, promote dev → staging, check Session rollout action=wait, run runbook §3a steps 3–7, then O5. The O6 device build stays gated until 2026-12-14 (react-native-audio-api 1.0.2 age rule).
- Owner (2026-12-05): "ddo this" (the four HUMAN ACTION steps).
- Step 1 DONE (Lead): infra/ci-deploy plan was exactly 1 to add (google_artifact_registry_repository_iam_member.practice); applied, "1 added, 0 changed, 0 destroyed".
- Step 2: PR #175 (dev → staging) opened, all CI checks pass. The merge is BLOCKED by the staging ruleset (1 approving code-owner review, last-push approval). The PR was opened from the owner's gh login, so it can't be self-approved. The Lead didn't use --admin: the rulesets are the boundary. The owner merges it.
- Step 3 (§3a step 3, bootstrap_signing_key.py) was denied by the auto-mode permission classifier (secret write). Not retried. The owner runs it.
- Steps 3–4 remaining: owner.
- Owner merged #175 at 2026-12-06T05:28:46Z. Deploy run 47613267321 started.
- §3a step 3 DONE: the owner explicitly asked to run bootstrap_signing_key.py; the Lead ran it: "State-signing key version 2 added to Secret Manager."
- 2026-12-06 Deploy run 47613267321 succeeded. The session service stayed on hello with no key (action=wait). Built: practice/session@sha256:678af5528fe392d7afeb8fa44d0e1ce19250221d85f225af8fff9d8a245851c6.
- Lead noticed the runbook's AG-9 line ("Agents never do") after running the ci-deploy apply and the §3a step 5 update on "ddo this". It asked the owner. Owner: "Authorize me, one-off (Recommended)". Recorded in docs/decisions/ag9-one-off-exceptions.md.
- §3a step 4: digest verified. Step 5: session-00005-d72 serves the built image plus key. Step 6: plan with inject_state_signing_key=true: No changes. Step 7 part 1: §5 checks 1–11 = 403, 403, 200, 401/401, 404, cst-session only, cst-gateway only, [], 200, custom roles only (now including cstSpeechRecognize from PR-A; the runbook table needs that word, a follow-up for R2), cst-session only.
- Step 7 part 2 (synthetic approved/unapproved via the gateway): left to the owner. No tooling exists, and approving access is AGT-6.
- O5 apply: 0 added, 1 changed, 0 destroyed (CST_DEEPGRAM_API_KEY secretRef, CST_SPEECH_BENCH=enabled, PROVIDERS=["google","deepgram"]). session-00006-zft at 05:44:07Z.
- O5 live tests: left to the owner (ADC impersonation of cst-session, Deepgram key in the shell).
- 2026-12-06 O5 live tests. Owner: "run all the neccesary commands"; then "Time-limited grant, 2 hours (Recommended)" and "Yes, include Deepgram (Recommended)".
  - Impersonated ADC failed at first: the owner lacked iam.serviceAccounts.getAccessToken on cst-session (Owner doesn't include it). The grant command was blocked for the agent, so the owner ran it: Token Creator on cst-session, condition request.time < 2026-12-06T11:14:28Z.
  - Google: 2 passed, as cst-session with only its custom roles (A9 for Google). Deepgram: the secret read was blocked for the agent, so it's left to the owner's own run.
  - Grant removed right after (remove-iam-policy-binding --all); the SA policy is back to roles/iam.serviceAccountUser only. ADC restore to the owner's own login started.
- O5 Deepgram (owner's run, 2026-12-06): 2 passed, 2 skipped. O5 DONE (Google 2 + Deepgram 2). O4 ticked too: #175 promoted PR-A plus #173/#174. Next: O6, from 2026-12-14 (react-native-audio-api age). The bench stays enabled until O8.
- 2026-12-06 continue. Owner: "Draft PR into dev (Recommended)", "Yes, web now (Recommended)", "Keep it on (Recommended)", then "Preview link + all three lists (Recommended)".
  - Draft PR #176 (feature/20-o5-records): the AG-9 row, ADR prefill (O3 voice, dated prices, SLAs), runbook check 10, task ticks.
  - Runbook gap: web sign-in needs the channel origin in accounts' CORS list and in the web OAuth client's JS origins, as well as session's. Firebase authorized domains aren't needed: the server exchange uses a fixed requestUri, and the app has no Firebase JS SDK.
  - O6 web: the Lead built the bench export (vendor check clean). The preview deploy was denied by the classifier, so the owner ran it: channel speech-bench, https://casestudy-tech-dev-2e03d0--speech-bench-er4032k9.web.app, expires 2026-12-13 02:29. Accounts and session origin plans: 0/1/0 each; applied 10:31Z (accounts-00004-7sg, session-00007-998). Preflight: preview 200 with ACAO echoed, example.com 400.
  - Waiting on the owner: add the channel origin to the web OAuth client's JS origins (console), then the O7 web runs (Deepgram, then Google). O6 device part from 2026-12-14.