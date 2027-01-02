# CaseStudy Tech — Architecture

**Question this file answers:** how must the system be organized? Read it before any Issue that
adds a component, endpoint, data store, external call or cross-service contract.

Status: reviewed with the owner on 2026-10-31 (Lab 3 · Challenge 2 · Feature 1). Items marked
**OPEN** are not decided. Do not guess them; stop and ask on the Issue.

Authority, highest first: SDD v1.0 (`output/CSCI_5520_CaseStudy_Tech_Software_Design_Document_Final.docx`)
→ Implementation Plan (`docs/lab3/implementation-plan.md`) → this file → code. Product rules live in
`docs/POLICY.md`, phase order in `docs/ROADMAP.md`, and task detail in GitHub Issues.

## 1. At a glance

CaseStudy Tech is a practice tool. A counseling student holds a timed, voice-first conversation with
a simulated client. When the conversation ends, a separate grader turns the complete transcript into
a developmental report. The report goes to the device. The server keeps the scores and, unless the
student opts out, one encrypted transcript per completed session for the student's own review
(POLICY DAT-1). The backend is a headless, stateless API: any instance can serve any request, and
web, iOS and Android share one contract.

```text
Student device (Expo app: web / iOS / Android) — holds the signed conversation state
   │  HTTPS + Firebase ID token
   ▼
API Gateway (one config, per-route backends; validates JWT)
   ├──► accounts service : sign-in exchange, refresh, /me, access requests + admin decisions, scores read, deletion
   └──► session service  : persona turns, speech, timer, conduct safeguard, end of session
              │  private service-to-service call (no gateway route)
              ▼
         grading service  : rubric scoring, evidence validation, score write, report

Agent Platform (persona, grader) · speech provider (behind an interface) · Firestore (scores + access records; grading records in a separate database)
Secret Manager (credentials, state-signing key) · Cloud Logging (no session content) · email provider (owner only, OD-3)
```

Diagram: `docs/02-gcp-architecture.png` (SDD Figure 1, Lucidchart source). Where the diagram and this
file differ, this file records the decisions and the code as built (plan PA-11).

## 2. Architecture decisions (owner interview, 2026-10-31)

| ID | Decision | Why | Cost accepted |
|---|---|---|---|
| AD-1 | **The app holds the conversation and the session service signs it** (resolves plan OD-1). Each reply returns a signed state the app sends back with the next turn. | Stateless services survive Cloud Run restarts, scale-in and rerouting. The SDD already keeps recoverable turn state on the device (§5.1, RC-08). An external session store is forbidden (RC-03). | Signing code, a signing key and requests that grow to tens of KB by minute 10. |
| AD-2 | **Rewind is an accepted MVP risk.** A stateless server cannot detect an app resending an older signed state. | Only the student's own developmental score is affected. Threats, slurs and harassment still end the session at once for an unmodified app. A per-turn Firestore counter would add latency and a dependency to every turn. | A student could undo a turn or reset the one conduct warning. After End session or a persona-model failure, a kept earlier state can still send turns until the time limit, and each session is graded at most once (#68; owner, 2026-11-25). After a session ends for conduct (#33), a kept earlier state can also send turns until the time limit. A conduct ending creates the session's grading record, so that session is never graded (owner, 2026-12-10; built in #68). If End session and a conduct-ending turn race, the first to create the record wins and the app disables End while a turn is sending (owner, 2026-12-11). Revisit before any instructor feature makes scores matter to others. |
| AD-3 | **The session service calls the grader privately** and returns the report on the end-session response. | The grader has no public surface and receives only transcripts the session service has verified. | The end-session request waits for grading, so its timeouts must cover it. |
| AD-4 | **One API Gateway config with per-route backends** for the accounts and session services. | One host, one JWT and CORS setup, one base URL for the app. | Every service deploy touches one shared gateway config. **Approved exception, not built yet (owner, 2027-01-01, #178):** a second gateway that carries just the streaming voice route. It stays in development until the feature is GA or its terms are cleared. It is needed because API Gateway fixes streaming when a gateway is created (`docs/decisions/voice-latency.md`, #290). |
| AD-5 | **Two GCP projects.** The existing development project serves the `dev` and `staging` branches with synthetic data only. A separate production project serves `main` and is created before the release gate review (#77). | Real student data never shares a project, credentials or logs with test data. | A second Terraform environment to build and keep in step. |

## 3. Components

| Component | Responsibility | Code | State |
|---|---|---|---|
| Student app | Screens, voice and text input, the signed conversation state, on-device report PDF, score history view | `apps/student` (Expo Router) | Built in PR #62 (shell, sign-in, account) |
| Identity Platform | Google sign-in only; issues Firebase ID and refresh tokens | `infra/accounts` | Built in PR #62 |
| API Gateway | The one public HTTPS entry; validates Firebase JWTs on protected routes; routes per path (AD-4) | `infra/gateway.yaml.template` | Built for the accounts routes, `/v1/sessions` and `/v1/scenarios` |
| Accounts service | Server-side Google token exchange and refresh, current student, own scores read, account deletion; access requests, the approval check and admin decisions (POLICY ACC-4 to ACC-9) | `services/accounts` | Built in PR #62; access approval is #72, #73 |
| Session service | Verifies and signs conversation state, persona turns, speech calls, time limit, conduct safeguard, end of session, grader call; the released-scenario library read (`GET /v1/scenarios`, #28) | `services/session` | Speech interface (#64), the three read-only scenario configs (#27) and the library read (#28); the rest is Phase 3–4 |
| Grading service | Private. Accepts only complete transcripts from the session service, scores against the anchor spec, validates evidence, writes scores, returns the report | `services/grading` | #35 grading logic; #36 evidence checks; #68 private `/v1/grade` with the AG-7 caller check; the score write is #40 |
| Gemini Enterprise Agent Platform (formerly Vertex AI) | Persona inference, conduct classification (#33, on the persona model with its own prompt) and grader inference, as separate calls with separate prompts | — | `gemini-3.8-flash` for personas, `gemini-4-argon` for the grader (OD-2, settled 2026-11-22 in `docs/decisions/agent-platform-governance.md`) |
| Speech provider | Speech-to-text and text-to-speech behind a replaceable interface | `services/session/cst_session/speech` | Interface and fake built (#64); Google selected for the MVP (`docs/decisions/speech-provider.md`, 2026-12-06); the Deepgram adapter stays in the code, unused (#101) |
| Firestore | `students/{uid}/scores/{scoreId}`, `account_deletions/{uid}` and one server-only access record per account (`access/{uid}`) | `infra/firestore.rules` | Built in PR #62; access record and gate built in #72 |
| Grading records (Firestore database `grading-records`) | One server-only record per session id, holding creation and expiry times only. The session service creates it before grading and on a conduct ending; an existing record means the session is never graded. Deleted by TTL. The session service may create but not update or delete documents there (it can read them through its project-wide read). The grading service has no permission in this database: its only Firestore grant (#40) is conditioned on `(default)`. Only the session service creates records, but the accounts service's project-wide role reaches this database too, until #257 | `infra/session-grading` | #68 |
| Email provider | Sends the owner one email per access request (name and Google email only) | not yet | Vendor open (OD-3, #74) |
| Secret Manager | Every provider credential, the Identity Platform API key and the state-signing key | `infra/` | Built in PR #62 |
| Cloud Logging | Operational metadata and errors, never session content | content-free helper | Phase 1 (#63) |

## 4. Key flows

1. **Sign-in.** The app gets a Google ID token (native Google Sign-In, web Google Identity
   Services). It posts the token to `/v1/auth/google`. On the web it also sends a one-time value whose
   SHA-256 Google put in the token, and the accounts service refuses a web token without the match
   (#104; iOS and Android are #248). The service exchanges the token with Identity Platform using the
   server-held API key and returns Firebase tokens. The ID token lives
   only in memory. The refresh token goes to SecureStore on native and stays in memory on web.
   Source: `docs/decisions/0001-account-boundaries.md`.
2. **Protected request.** The gateway validates the JWT and calls the private Cloud Run service as
   its service account. The service re-verifies the original token from the forwarded
   authorization header. It also checks revocation, the `google.com` provider, the deletion
   marker and that the account is approved (read on every request, failing closed; #72). Decoded
   gateway user info and caller-supplied UIDs are never trusted.
   Before approval, only access state, request access, sign-out and deletion are reachable. A
   request emails the owner (#74), who decides in the admin queue (#73, #76). The admin is server
   configuration, never a client claim. The admin routes use the server-configured admin guard
   instead of the approval check (owner, 2026-12-18, #73).
3. **Practice turn (AD-1).** The app sends the student's turn (audio or text) together with the
   signed state from the previous reply. Before doing anything else, the session service checks the
   signature, that the state belongs to the verified UID, and that the time limit has not passed.
   It then transcribes speech if needed, applies the conduct safeguard and gets the persona reply
   from Agent Platform. It synthesizes speech if needed and returns the reply with a new signed state.
   The state covers the owner UID, scenario, start time, every turn and the conduct-warning count.
   Text mode makes no speech calls. Any instance can serve any turn.
   On a spoken turn the safeguard and the persona run together, and the reply is held until the
   safeguard clears it (owner, 2027-01-01, #178; built in #287). If the safeguard objects or fails,
   the persona call is stopped and its reply dropped. Approved, not built yet: the reply streams back
   sentence by sentence, with the signed state last (#291).
4. **End and grade (AD-3).** Manual end or the time limit closes the session. The session service
   verifies the final signed state is complete, claims the session's grading record (a session already
   claimed, including by a conduct ending, is never graded) and calls the grading service privately, with its
   own service identity, through the completed-session handoff contract (#66). The grader scores
   the transcript and validates every cited turn. It applies the fixed weights and the crisis
   override, writes the overall and six category scores to Firestore, and returns the report. The
   session service passes the report back on the end-session response. The gateway deadline and
   both Cloud Run timeouts on this route must exceed the grading time. The gateway default is 15 s.
5. **Report and export.** The app shows the report and builds the PDF on the device (PA-6). The
   narrative never goes back to the server.
6. **Score history.** The app reads `/v1/scores` through the accounts service. The client has no
   Firebase SDK. The Firestore rules are a second line of defence, not a read path.
7. **Account deletion.** After confirmation, the accounts service writes `account_deletions/{uid}`
   first, so access fails closed. The private hourly deletion job, the only identity that can
   disable a user (#104), then disables the account, revokes its tokens, and deletes it, its scores
   and its access record. Until that job succeeds, the marker alone refuses the student's tokens.
   Cleanup retries until done, within 30 days (RC-04).
8. **Failure.** Any speech, persona, grading, timeout or connectivity failure ends without a score
   and offers a retry or a new text session (RC-08, RC-09). An invalid, expired or foreign signed
   state is rejected, and the app takes the same lost-content path.

## 5. Boundaries and dependency rules

- **Client → gateway only.** The app calls nothing but the gateway and Google sign-in. It never
  calls Agent Platform, the speech provider, the grader or Firestore, and it holds no API keys (RC-06).
- **Session and grading are separate services with separate prompts** (RC-10, DD-02). The session
  service never computes or shows a score. The grader never runs during a session.
- **The grader has no gateway route.** Only the session service's service account may invoke it
  (AD-3). It accepts nothing but the completed-session contract (#66).
- **Only the grading service writes scores.** It creates `students/{uid}/scores/{session_id}` once, in a transaction that first reads `account_deletions/{uid}` (#40). Its grant is create and get only, conditioned on `(default)`, and stays off until numbered scores ship (#47; owner, 2026-12-13). The residual risk of creating other documents there, including a deletion marker the deletion job would act on, is POLICY §10. Client writes are denied by the rules. The accounts
  service reads and deletes but never creates scores. One exception, for live demos only (POLICY
  SCO-10; owner, 2026-12-13, #224: "Seed script via #40 store"): the owner runs `services/grading/tools/sample_scores.py`
  with their own credentials. It writes a few records marked `sample: true` through the same #40 store
  code, only in the dev project and only for an approved test account the owner names (the demo
  student), and removes only records with
  that mark. History labels them "Sample · not a real session". The tool isn't in the grading image.
- **Speech goes through the provider interface** (#64). No session code imports a vendor SDK
  directly, so the vendor can be swapped (RC-16, plan §6 CD-1).
- **Inside each service:** HTTP layer → application logic → adapters (Firestore, Agent Platform,
  speech, Identity Platform, Secret Manager). Domain logic such as score weights, safeguard rules
  and state verification has no framework or vendor imports and is unit-tested without the network.
- **Every new service copies the accounts service's identity check** (flow 2) rather than writing
  its own.
- **Contracts merge before consumers** (plan §4 rule 3): speech interface, signed-state format,
  session handoff, report schema, Firestore rules and deletion marker. The report schema is
  `report/report-contract.v1.md` (#59) and its v2 delta `report/report-contract.v2.md` (#35, #37:
  adds the crisis safety result `not_determined`; history stays v1), checked by
  `scripts/ci/check_report_contract.py`. The
  session handoff is `handoff/completed-session.v1.schema.json` (#66), generated from
  `services/session/cst_session/handoff/` and checked by that service's tests.

## 6. Technology decisions

Do not replace these without an owner decision and a new decision record.

| Decision | Choice | Source |
|---|---|---|
| Client | Expo (React Native + react-native-web), one codebase, Expo Router, custom dev builds (Expo Go cannot do native Google sign-in) | DD-06, RC-14, PA-7, ADR 0001 |
| Backend | Python 3.12, FastAPI, one private Cloud Run service per responsibility | PA-7, DD-09 |
| Session state | Client-held, server-signed; no server-side session store | AD-1, AD-2 |
| Cloud | GCP, `us-central1`, managed services only; development and production projects. Three exceptions run in the `us` multi-region: Google Speech-to-Text Chirp 3, if used (Google serves it only in `us` and `eu`); Google Cloud Text-to-Speech, if used, only through `us-texttospeech.googleapis.com`; and Agent Platform, only for models that Google's data-residency table lists under "US multi-region" (both pinned models returned HTTP 404 on `us-central1` in the #65 probe). Data stays in the US; for Agent Platform that rests on Google's documented ML-processing boundary for those models, not on a contract. Neither Text-to-Speech nor Agent Platform uses `global`, which may process a request anywhere. | DD-09, AD-5, owner decisions 2026-11-22 (`docs/decisions/provider-zero-retention.md`, `docs/decisions/agent-platform-governance.md`) and 2026-12-01 (Text-to-Speech, a standing exception, not benchmark-only: "Permanent exception (Recommended)"; `docs/decisions/speech-provider.md` D-5) |
| Edge | One API Gateway config, per-route backends; a second, streaming gateway for spoken turns is approved for development, not built yet (#290) | AD-4 |
| Identity | Identity Platform with Google sign-in only; server-side token exchange | RC-01, DD-05, ADR 0001 |
| Models | Hosted models on Agent Platform with a prompt harness; no fine-tuning or self-hosting. One exception is approved in direction only (owner, 2027-01-01, #218): a persona tuned from the pinned Gemini persona model on owner-approved, made-up dialogues, in development only and off by default. Nothing is drafted until the owner approves the plan, and nothing is trained until the owner changes SDD §2.3 and DD-01 (`docs/decisions/persona-fine-tuning.md`) | DD-01, SDD §2.3 |
| Speech | Replaceable interface; Google Speech-to-Text Chirp 3 and Text-to-Speech Chirp 3 HD. The app sends one request per turn (2026-12-06 ADR), and the service speaks the reply's sentences in separate calls at the same time (#288). A streamed reply is approved, not built yet (2027-01-01, `docs/decisions/voice-latency.md`) | RC-16, PA-2 (MVP exception) |
| Data | Firestore: score records, saved transcripts encrypted at the application layer with a Cloud KMS key, and one access record per account (POLICY DAT-1 and DAT-2 exceptions); the content-free once-per-session grading record in the separate `grading-records` database (owner, 2026-12-11, #68) | DD-03, RC-04, PA-12, owner decision 2026-11-18 (`docs/decisions/transcript-storage.md`) |
| Infrastructure | Terraform under `infra/`; gateway config generated from a template. After bootstrap, the deploy workflow rolls images and gateway configs with gcloud (owner decision 2026-11-22, #105; `docs/runbooks/ci-deploy.md` "Who owns what") | PA-11 |
| Report export | PDF built on the device; no server render endpoint | PA-6 |
| iOS | TestFlight or internal distribution only. Builds use Expo Application Services (EAS) for internal iOS builds only; EAS never sees session content or student data | RC-15, owner decision 2026-11-22 |
| Web hosting | Firebase Hosting serves the static web export (development project today) | Owner decision 2026-11-22 |

## 7. Trust and data boundaries

| Data | May exist in | Must never reach |
|---|---|---|
| Audio, transcript, excerpts, narrative feedback | App memory during the session and report view, including the signed state; request bodies in transit; service memory while processing; the speech provider and Agent Platform under written zero-retention terms | Firestore (except the saved transcript in the next row), any database or cache, logs, analytics, crash reports, test fixtures, an external session store, device storage |
| Saved transcript of a completed session (POLICY DAT-1) | Firestore under the owner's UID, encrypted by the grading service with a Cloud KMS key; decrypted only by the accounts service for its owner; the app while the student reviews it; a file the student chooses to export | Any other student, the admin or any human principal, any model or vendor, an eval or calibration set, logs, the development project (as real data) |
| Score record: overall and category scores, completion time, crisis safety result | Firestore under the owner's UID; the app. A labeled demo sample (`sample: true`, POLICY SCO-10) only in the development project, under the demo student | Any other student; the admin. A sample: the production project, any real student |
| Access record: display name, Google email, state, times, version, up to 20 decision entries (action, time, admin UID; owner, 2026-12-18, #73), erased with the account | Firestore (server-only); the admin queue; the owner's email (name and email only) | Logs; any account other than its owner and the admin |
| Grading record: session id, creation and expiry times | The `grading-records` Firestore database (server-only, TTL-deleted) | Any UID, reason, conduct label or session content; any client |
| Firebase ID token | App memory; request headers | Disk on any platform, logs |
| Refresh token | Native SecureStore; web memory | Logs, web storage |
| Provider credentials and the state-signing key | Secret Manager; service runtime | The client bundle, git, logs |

Trust boundaries: the device is untrusted. The gateway checks the token, and each service checks
it again. A transcript is trusted only if the session service signed it. Vendors are trusted only
after a written zero-retention record (RC-05). Request-body logging stays off at the gateway and in
Cloud Run (plan IR-5).

## 8. Invariants

- **Never** persist session content anywhere (RC-03), except the saved transcript of a completed
  session, which only the grading service writes, encrypted (POLICY DAT-1). Audio, excerpts and
  narrative feedback are never persisted. State loss takes the lost-content path; it is never
  patched with storage, and recovery never reads a saved transcript.
- **Never** let a human principal decrypt a saved transcript in production.
- **Never** process a turn or grade a transcript whose signed state fails verification, belongs to
  another UID or is past its time limit.
- **Never** produce a score from an incomplete transcript or an unvalidated grader result (RC-09,
  RC-18).
- **Never** store a score record without a graded session, except a labeled demo sample (POLICY
  SCO-10) that the owner seeds in the development project for the demo student.
- **Never** let a client write to Firestore, call the grader or pick the UID it acts as (RC-02).
- **Never** add a third-party service, SDK or model API without an owner decision and a
  zero-retention record. This includes telemetry and crash reporting (RC-05, plan AG-3).
- **Never** expose a service to the internet except through the gateway.
- **Never** let real student data into the development project (AD-5).
- **Always** compute the overall score in code from the fixed RC-17 weights.
- **Always** verify identity twice: at the gateway and in the service.
- **Always** read secrets from Secret Manager at runtime.

## 9. Deployment and runtime

| Branch | GCP project | Data |
|---|---|---|
| `dev`, `staging` | Development (`infra/environments/development.json`) | Synthetic only |
| `main` | Production (created before the release gate review) | Real students, after the gate |

- Cloud Run services are private (no unauthenticated invoke). The gateway service account invokes
  the accounts and session services. Only the session service account invokes the grader.
- Every deploy needs a human's approval. No agent triggers a deploy (plan AG-9). One-off owner
  exceptions are listed in `docs/decisions/ag9-one-off-exceptions.md` and never carry forward.
- Deploys run from GitHub Actions (`.github/workflows/deploy.yml`, #105). The owner's merge into
  `staging` is the approval for a development deploy. A push to `main` waits for the owner's
  approval on the `production` environment. The workflow signs in with Workload Identity
  Federation as `cst-deploy`. It cannot create Cloud Run services, change Cloud Run or project
  IAM, or read Terraform state or secrets. It can update any setting of an existing service or the
  job, and holds the custom `cstDeployGateway` role (create a gateway config and point the gateway
  at it, #120), so workflow review, not IAM, keeps it to images and gateway configs. Binary
  Authorization admits only images from the project's `accounts` and `practice` repositories, plus
  the Cloud Run `hello` placeholder pinned by digest while the deploy config still accepts it
  (#120). No Google Cloud key exists. After bootstrap, CI owns the running images and the served gateway config; Terraform owns everything else
  (`docs/runbooks/ci-deploy.md`).
- The web app is a static export on Firebase Hosting. Native iOS builds run on EAS for internal
  distribution only.
- Real students use the system only after the release gate review (#70): written zero-retention
  terms (PA-3) and the calibration and safeguard gates (PA-10).

## 10. Open questions — do not guess

| ID | Question | Blocks | Settled by |
|---|---|---|---|
| OQ-01 | Speech vendor and turn transport (one request per turn, or streaming) | Voice session work | **Closed 2026-12-06** (#20, `docs/decisions/speech-provider.md`, Accepted). Google, one request per turn, for the MVP. The PA-2 miss is an owner exception. Streaming was decided on 2027-01-01 (#178, `docs/decisions/voice-latency.md`) |
| OD-3 | Which email provider sends the owner's access-request emails | Owner notification email (#74) | Owner decision with a data-use record (POLICY DAT-5) |

Known risk: AD-2 (rewind). Revisit it before any instructor or cohort feature.
