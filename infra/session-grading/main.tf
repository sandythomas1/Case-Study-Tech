variable "project_id" {
  type    = string
  default = "casestudy-tech-dev-2e03d0"
}
variable "region" {
  type    = string
  default = "us-central1"
}
# Images must be digest-pinned (no tags, no default), so a revision can never run
# an unreviewed image. They seed the first deploy with the public hello image by
# digest, with inject_state_signing_key false, so the key never reaches it. The key goes
# live with the first CI-built session image (#171, runbook step 3a).
variable "session_image" {
  type        = string
  description = "Session image pinned by digest (...@sha256:<64 hex>)."
  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.session_image))
    error_message = "session_image must be pinned by digest (@sha256:<64 hex>)."
  }
}
variable "grading_image" {
  type        = string
  description = "Grading image pinned by digest (...@sha256:<64 hex>)."
  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.grading_image))
    error_message = "grading_image must be pinned by digest (@sha256:<64 hex>)."
  }
}
variable "inject_state_signing_key" {
  type        = bool
  default     = false
  description = "Expose the state-signing key to the session container. Set true only for a reviewed #31 image."
  # The key never reaches Google's public placeholder (#171). Plans after runbook step 3a pass the
  # live CI-built image, so this holds even though Terraform ignores later image changes.
  validation {
    condition     = !var.inject_state_signing_key || !startswith(var.session_image, "us-docker.pkg.dev/cloudrun/container/hello")
    error_message = "inject_state_signing_key=true needs session_image to be the CI-built practice image, never the hello placeholder."
  }
}
# Live grading (#68, owner decision R10). CST_GRADING_RECORDS_DATABASE alone is the session's switch.
# Without it, live grading is off and any CST_GRADING_URL is ignored; with it, CST_GRADING_URL and
# CST_GRADING_AUDIENCE are required, or the session refuses to start. This flag sets all three or
# none. False keeps today's "feedback not available yet".
# Turn it on only once grading runs the reviewed grading image (the follow-up Issue that builds and
# rolls it): the placeholder answers /v1/grade with HTML, so every End would fail.
variable "live_grading_enabled" {
  type        = bool
  default     = false
  description = "Give the session service the three live-grading settings together (#68 R10)."
  validation {
    condition = !var.live_grading_enabled || (
      var.inject_state_signing_key && !startswith(var.grading_image, "us-docker.pkg.dev/cloudrun/container/hello")
    )
    error_message = "live_grading_enabled=true needs inject_state_signing_key=true and grading_image set to the live reviewed grading image, never the hello placeholder."
  }
}
# Score records (#40). Off until numbered scores ship (#47): live grading is narrative_only, so the
# writer is never called, and while it is off cst-grading holds no Firestore permission. Turning it
# on accepts the POLICY §10 risk that grading can create any document in (default).
variable "score_records_enabled" {
  type        = bool
  default     = false
  description = "Grant cst-grading create and get on (default) for score records (#40). Owner decision, re-decided at #47."
}
variable "allowed_origins" {
  type    = list(string)
  default = ["https://casestudy-tech-dev-2e03d0.web.app", "https://casestudy-tech-dev-2e03d0.firebaseapp.com"]
}
# Speech bake-off (#20, T2, T7). Both default to false, so a plain apply never exposes the
# Deepgram key or registers the bench routes. The owner turns them on for the run and off after it.
variable "inject_deepgram_api_key" {
  type        = bool
  default     = false
  description = "Expose the deepgram-api-key secret to the session container (CST_DEEPGRAM_API_KEY)."
}
variable "speech_bench_enabled" {
  type        = bool
  default     = false
  description = "Register the dev-only /v1/sessions/speech-bench/* routes (#20). Development project only."
  validation {
    # The session service repeats this check at startup; this one stops the apply first.
    condition     = !var.speech_bench_enabled || var.project_id == "casestudy-tech-dev-2e03d0"
    error_message = "speech_bench_enabled may be true only in the development project casestudy-tech-dev-2e03d0."
  }
}
# Which persona speaks (#296, docs/decisions/persona-fine-tuning.md). Setting it back is the whole rollback.
variable "persona_backend" {
  type        = string
  default     = "prompted"
  description = "prompted: today's persona. tuned: the model at local.agent_platform.tuned_persona_endpoint. Development project only."
  validation {
    condition     = contains(["prompted", "tuned"], var.persona_backend)
    error_message = "persona_backend must be prompted or tuned."
  }
  validation {
    # The session service repeats this check at startup; this one stops the apply first.
    condition     = var.persona_backend != "tuned" || var.project_id == "casestudy-tech-dev-2e03d0"
    error_message = "persona_backend may be tuned only in the development project casestudy-tech-dev-2e03d0."
  }
  validation {
    condition     = var.persona_backend != "tuned" || can(regex("^[0-9]{1,20}$", local.agent_platform.tuned_persona_endpoint))
    error_message = "persona_backend=tuned needs the tuned endpoint's number in local.agent_platform.tuned_persona_endpoint (#297)."
  }
}

locals {
  # Pinned by owner decision OD-2 (2026-11-22, #65). docs/decisions/agent-platform-governance.md records why.
  # These are locals, not variables, so no tfvars file or -var flag can swap a model or region at
  # apply time. A change needs a reviewed diff, a new owner decision and an updated record.
  # Location is the `us` multi-region: us-central1 returned 404 for both models in the #65 probe, so
  # the owner's fallback applies (ARCHITECTURE §6 exception). Never "global": it may route a request
  # outside the US.
  agent_platform = {
    location      = "us"
    persona_model = "gemini-3.8-flash"
    grader_model  = "gemini-4-argon"
    # The tuned persona's endpoint number. Empty until a tuned model passes its six bars and the
    # owner decides to use it (#297). Read only when var.persona_backend is "tuned".
    tuned_persona_endpoint = ""
  }
  # Speech-to-Text V2 and Cloud TTS on their `us` regional hosts (#20, ARCHITECTURE §6 exception,
  # T9). Locals, like agent_platform, so no tfvars can point the adapter at `global`. The adapter
  # also refuses any other location or host at startup.
  speech = {
    location = "us"
    stt_host = "us-speech.googleapis.com"
    tts_host = "us-texttospeech.googleapis.com"
  }
  # Deepgram is offered to the bench only when its key is injected; Google needs no key (ADC).
  speech_bench_providers = concat(["google"], var.inject_deepgram_api_key ? ["deepgram"] : [])
  services = toset([
    "run.googleapis.com", "artifactregistry.googleapis.com", "secretmanager.googleapis.com",
    "iam.googleapis.com", "aiplatform.googleapis.com", "firestore.googleapis.com",
    "speech.googleapis.com", "texttospeech.googleapis.com", "firebaserules.googleapis.com"
  ])
  # Once-per-session grading record (#68, owner decisions D1/D2): a separate database holding
  # documents `claims/{session_id}` with `created_at` and `expires_at` only. The session's
  # grading_record.py writes this collection; the TTL policy below is on the same collection group.
  grading_records = {
    database   = "grading-records"
    collection = "claims"
  }
  # Grading's deterministic URL, https://<service>-<project number>.<region>.run.app. The session
  # pins it as CST_GRADING_URL (T4), and both sides use it as the ID-token audience. It is built
  # here, not read from the grading resource, because grading needs its own URL as an env value,
  # which would be a self-reference. check "grading_url_is_served" confirms Cloud Run serves it.
  grading_service_name = "grading"
  grading_url          = "https://${local.grading_service_name}-${data.google_project.current.number}.${var.region}.run.app"
  # AD-3 timeout chain (innermost fires first so the session returns a controlled
  # lost-content error instead of a gateway 504):
  #   grading request (120s) < session's call to grading (130s)
  #   < session request (180s) < gateway end-session deadline (190s, gateway.yaml.template).
  # Change all four together.
  grading_timeout_seconds        = 120
  session_grading_client_seconds = 130
  session_timeout_seconds        = 180
}
resource "google_project_service" "required" {
  for_each           = local.services
  service            = each.key
  disable_on_destroy = false
}

# The gateway identity is owned by infra/accounts (AD-4: one gateway config).
data "google_service_account" "gateway" {
  account_id = "cst-gateway"
}
# For the project number in grading's deterministic URL.
data "google_project" "current" {
  project_id = var.project_id
}

resource "google_service_account" "identity" {
  for_each     = toset(["session", "grading"])
  account_id   = "cst-${each.key}"
  display_name = "CaseStudy ${each.key} development"
  depends_on   = [google_project_service.required]
}

# Agent Platform: inference only, on any model endpoint in the project. Keep no endpoint here that
# isn't pinned above (#296, #297). roles/aiplatform.user also grants dataset, model,
# training-job and endpoint management, which neither service needs. This role is
# also part of the zero-retention controls (#65): without cachedContents.create or
# batchPredictionJobs.create, neither service can create an explicit context cache
# or a batch job (record settings 3 and 8). Adding either permission needs an owner decision.
# Renamed from Vertex AI on 2026-11-25 (docs/decisions/agent-platform-governance.md,
# "Rename, 2026-11-25"). The new role_id still forces a replacement.
moved {
  from = google_project_iam_custom_role.vertex_invoke
  to   = google_project_iam_custom_role.agent_platform_invoke
}
moved {
  from = google_project_iam_member.vertex
  to   = google_project_iam_member.agent_platform
}
resource "google_project_iam_custom_role" "agent_platform_invoke" {
  role_id     = "cstAgentPlatformInvoke"
  title       = "CaseStudy Agent Platform inference"
  description = "Call hosted Agent Platform models (generateContent / predict) only."
  permissions = ["aiplatform.endpoints.predict"]
}
# Session repeats the accounts identity check (ARCHITECTURE flow 2): revocation
# lookup plus point reads of the deletion marker and access record. Read-only,
# no list, no write. Firestore IAM cannot be scoped to a collection, so this
# role can point-read any document by path; the service code limits it to
# account_deletions/{uid} and the access record.
resource "google_project_iam_custom_role" "session" {
  role_id     = "cstSessionIdentity"
  title       = "CaseStudy session identity check"
  description = "Check token revocation and read the owner's deletion marker and access record."
  permissions = ["firebaseauth.users.get", "datastore.databases.get", "datastore.entities.get"]
}
# Retired, unbound since #204 (security finding S12, owner decision 2026-12-12). Its project-wide
# datastore.entities.create let a grading bug write a deletion marker. cst-grading's only Firestore
# grant now is score_record_write (#40), off by default. The role stays because a
# deleted custom role ID can't be reused for weeks. DISABLED makes any binding to it inert, and the
# API needs at least one permission, so it keeps only the harmless databases.get. The #40 score
# writer has its own narrow, conditional grant (score_record_write below); never re-bind this role.
resource "google_project_iam_custom_role" "grading" {
  role_id     = "cstGrading"
  title       = "CaseStudy grading (retired)"
  description = "Retired and unbound (#204, S12). Never bind again."
  stage       = "DISABLED"
  permissions = ["datastore.databases.get"]
}
resource "google_project_iam_member" "agent_platform" {
  for_each = google_service_account.identity
  project  = var.project_id
  role     = google_project_iam_custom_role.agent_platform_invoke.name
  member   = "serviceAccount:${each.value.email}"
}
# Speech-to-Text V2 sync recognize on the implicit `_` recognizer, with inline config (#20, T8).
# No roles/speech.* role and no recognizer create, update or delete. Cloud TTS has no data-plane
# permission to grant: any identity in a project with the API on can synthesize (README IAM).
resource "google_project_iam_custom_role" "speech_recognize" {
  role_id     = "cstSpeechRecognize"
  title       = "CaseStudy speech recognition"
  description = "Call Speech-to-Text V2 recognize only. No recognizer management."
  permissions = ["speech.recognizers.recognize"]
}
resource "google_project_iam_member" "speech_recognize" {
  project = var.project_id
  role    = google_project_iam_custom_role.speech_recognize.name
  member  = "serviceAccount:${google_service_account.identity["session"].email}"
}
# Session only. The key stays "session", so its binding's address does not change. Grading's
# binding was removed by #204 (S12); its only Firestore grant is score_record_write (#40).
resource "google_project_iam_member" "runtime" {
  for_each = {
    session = google_project_iam_custom_role.session.name
  }
  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.identity[each.key].email}"
}

# Grading record store (#68, owner decisions D1/D2). A separate database, so the session's create
# permission cannot reach the access records, deletion markers or scores in (default). Documents
# hold timestamps only (POLICY DAT-2), and the TTL policy deletes each one after expires_at.
# PITR stays off: these claims are disposable and need no 7-day version history.
resource "google_firestore_database" "grading_records" {
  project                           = var.project_id
  name                              = local.grading_records.database
  location_id                       = var.region
  type                              = "FIRESTORE_NATIVE"
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  # Losing the database would drop the replay guard (R3), so no plan may replace or destroy it.
  lifecycle { prevent_destroy = true }
  depends_on = [google_project_service.required]
}
# TTL on claims.expires_at. Firestore deletes an expired document, usually within 24 hours of
# expiry. The empty index_config turns off this field's single-field indexes: nothing queries it,
# and an index on a monotonically increasing timestamp would only add write hotspots.
resource "google_firestore_field" "grading_record_ttl" {
  project    = var.project_id
  database   = google_firestore_database.grading_records.name
  collection = local.grading_records.collection
  field      = "expires_at"
  ttl_config {}
  index_config {}
}
# Explicit deny-all for client SDKs on this database (infra/grading-records.rules). The release
# name for a named database is cloud.firestore/<database id>, as firebase-tools also releases it.
resource "google_firebaserules_ruleset" "grading_records" {
  project = var.project_id
  source {
    files {
      name    = "grading-records.rules"
      content = file("${path.module}/../grading-records.rules")
    }
  }
  # A release always points at a ruleset, so a changed file needs the new one first.
  lifecycle { create_before_destroy = true }
  depends_on = [google_project_service.required]
}
resource "google_firebaserules_release" "grading_records" {
  project      = var.project_id
  name         = "cloud.firestore/${google_firestore_database.grading_records.name}"
  ruleset_name = "projects/${var.project_id}/rulesets/${google_firebaserules_ruleset.grading_records.name}"
}
# The session claims each session once, with create() only (no get-then-set, no update, no delete).
# Firestore IAM cannot be scoped below a database, so the condition limits this role to the
# grading-records database; (default) stays read-only for cst-session (cstSessionIdentity).
resource "google_project_iam_custom_role" "grading_record_create" {
  role_id     = "cstGradingRecordCreate"
  title       = "CaseStudy grading record claim"
  description = "Create once-per-session grading records. Bound to the grading-records database only."
  permissions = ["datastore.entities.create"]
}
resource "google_project_iam_member" "grading_record_create" {
  project = var.project_id
  role    = google_project_iam_custom_role.grading_record_create.name
  member  = "serviceAccount:${google_service_account.identity["session"].email}"
  condition {
    title       = "grading-records database only"
    description = "Create grading records in the grading-records database, never in (default) (#68)."
    expression  = "resource.name == \"projects/${var.project_id}/databases/${local.grading_records.database}\""
  }
}

# Score records (#40, owner decision 2026-12-13: "Grading: create+get on main DB"). The grading
# service writes students/{uid}/scores/{session_id} once per scored session, in a transaction that
# first reads account_deletions/{uid} and writes nothing once a deletion has begun. Firestore IAM
# can't be scoped below a database, so this can create, never update, delete or list, any
# document in (default), including a deletion marker the deletion job would act on. That residual
# risk is accepted in POLICY §10. The code touches only those two paths
# (services/grading/tests/test_score_store.py guards it). Off until numbered scores ship (#47): the
# owner decided on 2026-12-13 to keep it off ("Fix wording + flag off (Recommended)").
resource "google_project_iam_custom_role" "score_record_write" {
  role_id     = "cstScoreRecordWrite"
  title       = "CaseStudy score record write"
  description = "Create score records and read deletion markers in (default). No update, delete or list (#40)."
  permissions = ["datastore.databases.get", "datastore.entities.create", "datastore.entities.get"]
}
resource "google_project_iam_member" "score_record_write" {
  count   = var.score_records_enabled ? 1 : 0
  project = var.project_id
  role    = google_project_iam_custom_role.score_record_write.name
  member  = "serviceAccount:${google_service_account.identity["grading"].email}"
  condition {
    title       = "(default) database only"
    description = "Score records live in (default); grading gets nothing in grading-records (#40)."
    expression  = "resource.name == \"projects/${var.project_id}/databases/(default)\""
  }
}

resource "google_artifact_registry_repository" "practice" {
  location      = var.region
  repository_id = "practice"
  description   = "Session and grading images"
  format        = "DOCKER"
  # A pushed tag can never be moved, so the deploy's "reuse src-<hash>" step always gets the image
  # first pushed under that tag (#120, the #204 suggestion). New tags are still allowed. In place.
  docker_config {
    immutable_tags = true
  }
  depends_on = [google_project_service.required]
}
# No cst-build writer here any more (#120, #171 S3 follow-up): the deploy workflow is the only
# builder of the session and grading images, and no Cloud Build config builds them. cst-deploy's
# writer binding lives in infra/ci-deploy.

resource "google_secret_manager_secret" "state_signing" {
  secret_id = "session-state-signing-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.required]
}
# The value is generated and added in memory by bootstrap_signing_key.py; it is
# never in Terraform configuration, state, tfvars, an output or git.
resource "google_secret_manager_secret_iam_binding" "session" {
  secret_id = google_secret_manager_secret.state_signing.id
  role      = "roles/secretmanager.secretAccessor"
  members   = ["serviceAccount:${google_service_account.identity["session"].email}"]
}

# The Deepgram key (#20, T7) was created by hand in the console with automatic replication.
# Terraform adopts the secret's metadata only: there is no secret_version resource, so the value
# never enters configuration, state, tfvars, an output or git. The replication must match
# `gcloud secrets describe deepgram-api-key`, or the plan replaces the secret and deletes its
# versions. prevent_destroy makes such a plan fail, and deletion_protection still stops a delete
# if this block is ever removed. The owner's plan must read "1 to import ... 0 to destroy".
import {
  to = google_secret_manager_secret.deepgram_api_key
  id = "projects/${var.project_id}/secrets/deepgram-api-key"
}
resource "google_secret_manager_secret" "deepgram_api_key" {
  secret_id           = "deepgram-api-key"
  deletion_protection = true
  replication {
    auto {}
  }
  lifecycle { prevent_destroy = true }
  depends_on = [google_project_service.required]
}
# Authoritative: only the session identity can read the key.
resource "google_secret_manager_secret_iam_binding" "deepgram_api_key" {
  secret_id = google_secret_manager_secret.deepgram_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  members   = ["serviceAccount:${google_service_account.identity["session"].email}"]
}

# Ingress stays ALL because the gateway and the session service reach Cloud Run
# over Google's public front end; IAM invoker bindings are the access boundary.
resource "google_cloud_run_v2_service" "grading" {
  name                = local.grading_service_name
  location            = var.region
  deletion_protection = true
  ingress             = "INGRESS_TRAFFIC_ALL"
  # Enforce the project Binary Authorization policy, which infra/accounts owns (#120 R2). Never in
  # ignore_changes, so a cleared setting shows as drift in the next plan.
  binary_authorization {
    use_default = true
  }
  # Cloud Run IAM accepts an ID token for this audience explicitly (C6), the same value the session
  # requests and the AG-7 check verifies.
  custom_audiences = [local.grading_url]
  template {
    service_account                  = google_service_account.identity["grading"].email
    max_instance_request_concurrency = 10
    timeout                          = "${local.grading_timeout_seconds}s"
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = var.grading_image
      resources { limits = { cpu = "1", memory = "512Mi" } }
      env {
        name  = "CST_PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "CST_AGENT_PLATFORM_LOCATION"
        value = local.agent_platform.location
      }
      env {
        name  = "CST_GRADER_MODEL"
        value = local.agent_platform.grader_model
      }
      # AG-7 caller check (#68): the ID token's aud must be this URL, and its sub the session
      # identity's unique id (or its verified email). Identifiers only, no secret.
      env {
        name  = "CST_GRADING_AUDIENCE"
        value = local.grading_url
      }
      env {
        name  = "CST_SESSION_INVOKER"
        value = google_service_account.identity["session"].email
      }
      env {
        name  = "CST_SESSION_INVOKER_ID"
        value = google_service_account.identity["session"].unique_id
      }
      startup_probe {
        http_get { path = "/health" }
        initial_delay_seconds = 2
        period_seconds        = 5
      }
      liveness_probe {
        http_get { path = "/health" }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }
  # The deploy workflow sets the image after bootstrap (#105); gcloud stamps the client fields.
  lifecycle { ignore_changes = [template[0].containers[0].image, client, client_version] }
  # A scored report needs its score record permission (#40).
  depends_on = [
    google_project_iam_member.runtime,
    google_project_iam_member.agent_platform,
    google_project_iam_member.score_record_write,
  ]
}
# Authoritative: only the session identity may invoke the grader (AD-3).
# The gateway has no binding and no route here.
resource "google_cloud_run_v2_service_iam_binding" "grading" {
  location = var.region
  name     = google_cloud_run_v2_service.grading.name
  role     = "roles/run.invoker"
  members  = ["serviceAccount:${google_service_account.identity["session"].email}"]
}
# Warns at plan or apply if Cloud Run does not serve the deterministic URL that both services use
# as the audience (unknown, so skipped, until grading exists).
check "grading_url_is_served" {
  assert {
    condition     = contains(google_cloud_run_v2_service.grading.urls, local.grading_url)
    error_message = "Cloud Run does not list local.grading_url among the grading service's urls; the session would pin, and both sides would expect, the wrong audience."
  }
}

resource "google_cloud_run_v2_service" "session" {
  name                = "session"
  location            = var.region
  deletion_protection = true
  ingress             = "INGRESS_TRAFFIC_ALL"
  # The same project policy as grading (#120 R2).
  binary_authorization {
    use_default = true
  }
  template {
    service_account                  = google_service_account.identity["session"].email
    max_instance_request_concurrency = 20
    timeout                          = "${local.session_timeout_seconds}s"
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = var.session_image
      resources { limits = { cpu = "1", memory = "512Mi" } }
      env {
        name  = "CST_PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "CST_AGENT_PLATFORM_LOCATION"
        value = local.agent_platform.location
      }
      env {
        name  = "CST_PERSONA_MODEL"
        value = local.agent_platform.persona_model
      }
      # Both or none (#296). Not set means the prompted persona, as before.
      dynamic "env" {
        for_each = var.persona_backend == "tuned" ? {
          CST_PERSONA_BACKEND        = var.persona_backend
          CST_PERSONA_TUNED_ENDPOINT = local.agent_platform.tuned_persona_endpoint
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name  = "CST_ALLOWED_ORIGINS"
        value = jsonencode(var.allowed_origins)
      }
      env {
        name  = "CST_GRADING_TIMEOUT_SECONDS"
        value = tostring(local.session_grading_client_seconds)
      }
      # All three or none (R10, var.live_grading_enabled). The URL is also the audience.
      dynamic "env" {
        for_each = var.live_grading_enabled ? {
          CST_GRADING_URL              = local.grading_url
          CST_GRADING_AUDIENCE         = local.grading_url
          CST_GRADING_RECORDS_DATABASE = google_firestore_database.grading_records.name
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name  = "CST_SPEECH_LOCATION"
        value = local.speech.location
      }
      env {
        name  = "CST_SPEECH_STT_HOST"
        value = local.speech.stt_host
      }
      env {
        name  = "CST_SPEECH_TTS_HOST"
        value = local.speech.tts_host
      }
      # Owner decision 2026-12-06 (#20, docs/decisions/speech-provider.md): Google for the MVP.
      env {
        name  = "CST_SPEECH_PROVIDER"
        value = "google"
      }
      dynamic "env" {
        for_each = var.speech_bench_enabled ? {
          CST_SPEECH_BENCH           = "enabled"
          CST_SPEECH_BENCH_PROVIDERS = jsonencode(local.speech_bench_providers)
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = var.inject_deepgram_api_key ? [1] : []
        content {
          name = "CST_DEEPGRAM_API_KEY"
          value_source {
            secret_key_ref {
              secret = google_secret_manager_secret.deepgram_api_key.secret_id
              # Pinned, so a rotation is a reviewed change (#104, docs/runbooks/key-rotation.md).
              version = "2"
            }
          }
        }
      }
      dynamic "env" {
        for_each = var.inject_state_signing_key ? [1] : []
        content {
          name = "CST_STATE_SIGNING_KEY"
          value_source {
            secret_key_ref {
              secret = google_secret_manager_secret.state_signing.secret_id
              # Pinned, like the key above. A change ends the sessions in progress.
              version = "2"
            }
          }
        }
      }
      startup_probe {
        http_get { path = "/health" }
        initial_delay_seconds = 2
        period_seconds        = 5
      }
      liveness_probe {
        http_get { path = "/health" }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }
  # The deploy workflow sets the image after bootstrap (#105); gcloud stamps the client fields.
  lifecycle { ignore_changes = [template[0].containers[0].image, client, client_version] }
  depends_on = [
    google_project_iam_member.runtime,
    google_project_iam_member.agent_platform,
    google_secret_manager_secret_iam_binding.session,
    google_secret_manager_secret_iam_binding.deepgram_api_key,
    google_project_iam_member.speech_recognize,
    # A revision with live grading on must find its record store, TTL, rules and permission.
    google_project_iam_member.grading_record_create,
    google_firestore_field.grading_record_ttl,
    google_firebaserules_release.grading_records,
    google_cloud_run_v2_service.grading,
  ]
}
# Authoritative: only the gateway identity; no allUsers binding.
resource "google_cloud_run_v2_service_iam_binding" "session" {
  location = var.region
  name     = google_cloud_run_v2_service.session.name
  role     = "roles/run.invoker"
  members  = [data.google_service_account.gateway.member]
}

output "session_service_url" { value = google_cloud_run_v2_service.session.uri }
output "grading_service_url" { value = google_cloud_run_v2_service.grading.uri }
output "grading_audience" { value = local.grading_url }
output "grading_records_database" { value = google_firestore_database.grading_records.name }
output "image_repository" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.practice.repository_id}"
}
