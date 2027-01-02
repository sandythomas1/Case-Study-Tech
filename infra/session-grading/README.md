# Development session and grading infrastructure

This module owns the private `session` and `grading` Cloud Run services (#18), their dedicated
identities, the `practice` image repository, and the empty `session-state-signing-key` secret. It
adds no transcript, audio or session store. Encrypted transcript storage with Cloud KMS (owner
decision 2026-11-18; POLICY DAT-1 and ARCHITECTURE §7–§8 as amended in
`docs/decisions/transcript-storage.md`) is a separate follow-up Issue. No real image runs here until
the #72 approval check is deployed (runbook step 3). The shared API
Gateway stays in `infra/accounts` (AD-4). The deploy workflow renders its session routes from the
live `session` URL.

Bootstrap and verify with [the runbook](../../docs/runbooks/session-grading-deploy.md). After
bootstrap, the deploy workflow rolls both images, as `sessionImage` and `gradingImage` in
`infra/environments/development.json` say (session: the image CI builds from `services/session`, #171;
grading: the image CI builds from `services/grading/Dockerfile` at the repository root, #204).
Terraform ignores image changes. The first real session image and the
signing key go live together through runbook step 3a. Roll back with
[the CI deploy runbook](../../docs/runbooks/ci-deploy.md#rollback). `cst-deploy` (from
`infra/ci-deploy`) can act as `cst-session` and `cst-grading` to roll a revision; it holds no role
in the table below.

## IAM

| Identity | Holds | Scope |
|---|---|---|
| `cst-gateway` (from `infra/accounts`) | `roles/run.invoker` | `session` service only |
| `cst-session` | `roles/run.invoker` | `grading` service only (authoritative binding) |
| `cst-session` | `roles/secretmanager.secretAccessor` | `session-state-signing-key` secret only |
| `cst-session` | `cstSessionIdentity`: `firebaseauth.users.get`, `datastore.databases.get`, `datastore.entities.get` | Project |
| `cst-grading` | None while `score_records_enabled` is false (the default). When true, `cstScoreRecordWrite` (#40): create and get, conditioned on `(default)`. `cstGrading` stays unbound and `DISABLED` since #204 (S12) | none |
| `cst-session`, `cst-grading` | `cstAgentPlatformInvoke`: `aiplatform.endpoints.predict` | Project |
| `cst-session` | `cstSpeechRecognize`: `speech.recognizers.recognize` | Project (#20) |
| `cst-session` | `cstGradingRecordCreate`: `datastore.entities.create` | `grading-records` database only, by IAM condition `resource.name == "projects/<project>/databases/grading-records"` (#68) |
| `cst-session` | `roles/secretmanager.secretAccessor` | `deepgram-api-key` secret only (authoritative binding, #20) |

No primitive role, no `allUsers` invoker, no downloaded key. The session's read-only identity role
exists because every service repeats the accounts identity check (ARCHITECTURE flow 2): revocation,
deletion marker and access record.

**Firestore IAM cannot be scoped to a collection or document path.** `datastore.*` permissions apply
to the whole database. `cst-session` can point-read any document whose path it knows, but cannot
list, update or delete. Its path limits (`account_deletions/{uid}` and the access record) are
enforced in service code and tests, not IAM. Server SDK calls bypass `infra/firestore.rules`.

**`cst-grading` has one Firestore grant, for score records, and it is off (#40, owner decisions 2026-12-13).**
#204 (security finding S12, owner decision 2026-12-12) removed the old project-wide `cstGrading`
binding, whose `datastore.entities.create` could write a deletion marker. The role stays, `DISABLED`
and without `entities.create`, because a deleted custom role ID can't be reused for weeks. Never bind
it again. #40 adds `cstScoreRecordWrite`: `datastore.databases.get`, `datastore.entities.create` and
`datastore.entities.get`, conditioned on `(default)`, bound only when `score_records_enabled` is true. The grading service creates
`students/{uid}/scores/{session_id}` in a transaction that first reads `account_deletions/{uid}`. It
can't update, delete or list. It could still create another document in `(default)`, such as a
deletion marker that the hourly deletion job would act on, which is the accepted risk in POLICY §10. `tests/grading_identity.tftest.hcl` fails if any other binding gives
`cst-grading` a `datastore.*` permission, or if this one loses its condition or gains a permission.

Until scores carry numbers (#47), live grading never writes a score, so `score_records_enabled` stays
false and an apply creates the role but no binding. #47 re-decides turning it on. Until then a
numbered report would fail closed: the write is denied, the report fails, and nothing is saved.

`cstAgentPlatformInvoke` replaces `roles/aiplatform.user`, which also manages datasets, models, endpoints
and training jobs. It is also a zero-retention control: without `cachedContents.create` or
`batchPredictionJobs.create`, neither service can create a context cache or a batch job. Adding any
permission needs an owner decision and an update to `docs/decisions/agent-platform-governance.md`.

## Live grading and the grading record (#68)

`grading-records` is a second Firestore database (Native, `us-central1`, delete protection on, PITR
off, `prevent_destroy`). The session claims each session once in `claims/{session_id}`, with
`created_at` and `expires_at` only, and a TTL policy on `claims.expires_at` deletes each claim after
it expires (usually within 24 hours of `expires_at`). `infra/grading-records.rules` is released to it
as `cloud.firestore/grading-records` and denies every client. `cst-session` gets create, and only
create, in this database through a conditional binding; in `(default)` it stays read-only. It can
also read a claim, because `cstSessionIdentity`'s `datastore.entities.get` is project-wide.

`cst-grading` has no permission in `grading-records` (its #40 grant is conditioned on `(default)`),
so it can't create a claim there. #68 had accepted that risk (an early claim denies one report); it
is now gone.

| Variable | Default | Effect when true |
|---|---|---|
| `live_grading_enabled` | `false` | Sets `CST_GRADING_URL`, `CST_GRADING_AUDIENCE` and `CST_GRADING_RECORDS_DATABASE` on the session together (R10). Refused unless `inject_state_signing_key=true` and `grading_image` is not the placeholder |

Grading always gets `CST_GRADING_AUDIENCE`, `CST_SESSION_INVOKER` and `CST_SESSION_INVOKER_ID` (the
session identity's email and unique id) for its AG-7 caller check. The audience is grading's
deterministic URL `https://grading-<project number>.us-central1.run.app`, built in `local.grading_url`;
`check "grading_url_is_served"` warns if Cloud Run does not list it. The runbook (step 6) has the
apply order and live checks.

## Speech bake-off (#20)

`speech.googleapis.com` and `texttospeech.googleapis.com` are enabled. `local.speech` pins the `us`
location and the `us-speech.googleapis.com` and `us-texttospeech.googleapis.com` hosts, passed to
the session as `CST_SPEECH_LOCATION`, `CST_SPEECH_STT_HOST` and `CST_SPEECH_TTS_HOST`. They are
locals, so no tfvars can select `global`.

`cstSpeechRecognize` holds only `speech.recognizers.recognize`, for sync recognize on the implicit
`_` recognizer with inline config. No identity can create, update or delete a recognizer, and no
predefined `roles/speech.*` role is granted. **Cloud TTS has no data-plane permission to grant:
any identity in this project can call `text:synthesize` once the API is on.** The live smoke test
(`services/session/tests/live/test_live_speech.py`) confirms `cst-session` can synthesize with no role.

The hand-created `deepgram-api-key` secret is adopted with an `import` block. Terraform manages its
metadata only: there is no `secret_version` resource, so the value never enters configuration or
state. `prevent_destroy` and `deletion_protection` block any delete. The owner checks the plan reads
"1 to import" and "0 to destroy" before applying (`specs/020-speech-bakeoff/runbook.md`).

| Variable | Default | Effect when true |
|---|---|---|
| `inject_deepgram_api_key` | `false` | Sets `CST_DEEPGRAM_API_KEY` from the secret by reference, and offers Deepgram to the bench |
| `speech_bench_enabled` | `false` | Sets `CST_SPEECH_BENCH=enabled` and `CST_SPEECH_BENCH_PROVIDERS`. Refused outside `casestudy-tech-dev-2e03d0` |

`CST_SPEECH_PROVIDER` is `google`, as the #20 ADR records (owner decision, 2026-12-06). No Data Access audit config exists
for the speech APIs (T6-2), and `test_speech_terraform.py` keeps it that way. The Speech quota cap
is set in the console, not here: the provider has no Service Usage quota-override resource and the
Speech V2 metric names are unverified.

## Gemini Enterprise Agent Platform models and region (#65)

`local.agent_platform` in `main.tf` pins the region and the models (OD-2). Each service gets only its own
model:

| Service | Env var | Value |
|---|---|---|
| `session`, `grading` | `CST_AGENT_PLATFORM_LOCATION` | `us`, the multi-region (never `global`) |
| `session` | `CST_PERSONA_MODEL` | `gemini-3.8-flash` |
| `grading` | `CST_GRADER_MODEL` | `gemini-4-argon` |

They are locals, so no tfvars or `-var` flag can change them. The one switch is `persona_backend` (#296): `prompted` by
default, and `tuned` sets `CST_PERSONA_BACKEND` and `CST_PERSONA_TUNED_ENDPOINT` on `session`. Terraform refuses `tuned`
outside the development project, and until `local.agent_platform.tuned_persona_endpoint` holds an endpoint number. That
pin is empty until the owner decides in #297. How to switch: `docs/runbooks/session-grading-deploy.md`, section 7.

Neither model is served on
`us-central1` (HTTP 404), so an Agent Platform client must call the `us` multi-region host
`https://aiplatform.us.rep.googleapis.com` (ARCHITECTURE §6 exception). The project-wide Agent Platform
settings that Terraform can't express are applied and checked by the owner with `agent_platform_governance.py`:
`disable-cache` sets setting 1, `check` reads settings 1–3 (setting 2 counts a 404 only after a control read of the same model succeeds) and `probe` checks the location. It uses the owner's gcloud session and prints only PASS/FAIL lines.
`docs/decisions/agent-platform-governance.md` lists the steps and holds the evidence.

Checks, offline:

```
python -m unittest discover -s infra/session-grading -p "test_*.py"
terraform -chdir=infra/session-grading init -backend=false   # in a scratch copy if you hold real state
terraform -chdir=infra/session-grading test
```

## Timeouts (AD-3)

The end-session request waits for grading, so the timeouts nest and the innermost fires first:
grading Cloud Run 120 s < session's call to grading 130 s (`CST_GRADING_TIMEOUT_SECONDS`) < session
Cloud Run 180 s < gateway `deadline` 190 s on `POST /v1/sessions/end`. Turns get a 30 s gateway
deadline; every other route keeps the 15 s gateway default. Change the `locals` in `main.tf` and
`infra/gateway.yaml.template` together.

## Logging

Cloud Run request logs and API Gateway logs record method, path, status and latency, never request
bodies, and this module enables nothing that would add them. Route paths carry no session content.
Application logs must go through the content-free helper (#63).
