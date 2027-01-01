variable "project_id" {
  type    = string
  default = "casestudy-tech-dev-2e03d0"
}
variable "region" {
  type    = string
  default = "us-central1"
}
variable "image" {
  type        = string
  description = "Immutable accounts image digest or revision tag built from verified source."
}
# Output session_service_url of infra/session-grading. Empty keeps the gateway
# config accounts-only, so this module still applies before session exists.
# The check pins this project (URL hash 447ob3nwoa-uc, number 613104664964);
# update it for the production project.
variable "session_service_url" {
  type    = string
  default = ""
  validation {
    condition     = var.session_service_url == "" || can(regex("^https://session-(447ob3nwoa-uc\\.a|613104664964\\.us-central1)\\.run\\.app$", var.session_service_url))
    error_message = "session_service_url must be empty or this development project's session Cloud Run URL."
  }
}
variable "allowed_origins" {
  type    = list(string)
  default = ["https://casestudy-tech-dev-2e03d0.web.app", "https://casestudy-tech-dev-2e03d0.firebaseapp.com"]
}
# The one admin Firebase UID for the admin access routes (#73). Empty means no admin: every
# admin call is refused. Pass it with -var or an untracked tfvars file; never commit it.
variable "admin_uid" {
  type    = string
  default = ""
  validation {
    condition     = var.admin_uid == "" || can(regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$", var.admin_uid))
    error_message = "admin_uid must be empty or one Firebase UID (letters, digits, _ and -)."
  }
}

locals {
  services = toset([
    "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com", "apikeys.googleapis.com", "iam.googleapis.com",
    "iamcredentials.googleapis.com", "apigateway.googleapis.com", "servicemanagement.googleapis.com",
    "servicecontrol.googleapis.com", "cloudscheduler.googleapis.com", "monitoring.googleapis.com",
    "binaryauthorization.googleapis.com"
  ])
}
resource "google_project_service" "required" {
  for_each           = local.services
  service            = each.key
  disable_on_destroy = false
}
resource "google_service_account" "identity" {
  for_each     = toset(["accounts", "deletion", "gateway", "scheduler", "build"])
  account_id   = "cst-${each.key}"
  display_name = "CaseStudy ${each.key} development"
  depends_on   = [google_project_service.required]
}
resource "google_project_iam_custom_role" "accounts" {
  role_id     = "cstAccounts"
  title       = "CaseStudy account API"
  description = "Verify owners; read scores, record access and durable deletion requests."
  # No firebaseauth.users.update (#104): only the deletion job can disable a user.
  # datastore.entities.update stays (owner, 2026-12-19): the admin approve, deny and revoke
  # decisions update access/{uid} (#73). Nothing else in this service updates a record.
  permissions = [
    "firebaseauth.users.get",
    "datastore.databases.get", "datastore.entities.get", "datastore.entities.list",
    "datastore.entities.create", "datastore.entities.update"
  ]
}
resource "google_project_iam_custom_role" "deletion" {
  role_id     = "cstDeletion"
  title       = "CaseStudy deletion worker"
  description = "Read queued requests, disable/delete auth users, erase owner records and mark completion."
  permissions = [
    "firebaseauth.users.get", "firebaseauth.users.update", "firebaseauth.users.delete",
    "datastore.databases.get", "datastore.entities.get", "datastore.entities.list",
    "datastore.entities.update", "datastore.entities.delete"
  ]
}
resource "google_project_iam_member" "runtime" {
  for_each = {
    accounts = google_project_iam_custom_role.accounts.name
    deletion = google_project_iam_custom_role.deletion.name
  }
  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.identity[each.key].email}"
}
resource "google_artifact_registry_repository" "accounts" {
  location      = var.region
  repository_id = "accounts"
  format        = "DOCKER"
  # A pushed tag can never be moved, so the deploy's "reuse src-<git tree>" step always gets the
  # image first pushed under that tag (#120 R6). New tags are still allowed. An in-place update.
  docker_config {
    immutable_tags = true
  }
  depends_on = [google_project_service.required]
}

# Project Binary Authorization policy (#120 R2). Cloud Run admits only images from this development
# project's own accounts and practice repositories, plus Google's hello placeholder by digest, and
# refuses everything else. The project ID is the literal development ID, never var.project_id: a
# production project must never admit development images (threat model T8). The trailing "/**"
# admits every image and digest under that one repository, never a sibling repo such as
# accounts-x or a later remote repo. Services and the job opt in with binary_authorization
# { use_default = true }; the project constraint in infra/org-policy keeps them opted in.
# The global system policy is off: it only exempts Google's GKE system images, and Cloud Run uses none.
# Remove the hello entry once no service, job or kept revision runs it (docs/runbooks/ci-deploy.md).
resource "google_binary_authorization_policy" "project" {
  admission_whitelist_patterns {
    name_pattern = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/**"
  }
  admission_whitelist_patterns {
    name_pattern = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/**"
  }
  admission_whitelist_patterns {
    name_pattern = "us-docker.pkg.dev/cloudrun/container/hello@sha256:44bfcbb0d45a7e7354093bf16c66c8c3bc955151b5c7c6f52e1c19f008c4c8f6"
  }
  global_policy_evaluation_mode = "DISABLE"
  default_admission_rule {
    evaluation_mode  = "ALWAYS_DENY"
    enforcement_mode = "ENFORCED_BLOCK_AND_AUDIT_LOG"
  }
  depends_on = [google_project_service.required]
}
resource "google_storage_bucket" "build" {
  name                        = "${var.project_id}-account-builds"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  lifecycle_rule {
    condition { age = 14 }
    action { type = "Delete" }
  }
}
resource "google_artifact_registry_repository_iam_member" "build" {
  location   = google_artifact_registry_repository.accounts.location
  repository = google_artifact_registry_repository.accounts.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.identity["build"].email}"
}
resource "google_storage_bucket_iam_member" "build" {
  # Cloud Build also checks bucket metadata before reading the source archive.
  for_each = toset(["roles/storage.objectViewer", "roles/storage.legacyBucketReader"])
  bucket   = google_storage_bucket.build.name
  role     = each.key
  member   = "serviceAccount:${google_service_account.identity["build"].email}"
}
resource "google_project_iam_member" "build_logs" {
  project = var.project_id
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.identity["build"].email}"
}
resource "google_apikeys_key" "identity" {
  name         = "accounts-identity"
  display_name = "Accounts server Identity Platform exchange only"
  restrictions {
    api_targets { service = "identitytoolkit.googleapis.com" }
    api_targets { service = "securetoken.googleapis.com" }
  }
  depends_on = [google_project_service.required]
}
resource "google_secret_manager_secret" "identity" {
  secret_id = "accounts-identity-api-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.required]
}
# Secret value is transferred in memory by bootstrap_identity_secret.py, never
# placed in Terraform configuration, a local env file, an output or a build.
# Only the API reads it: the deletion job doesn't sign anyone in (#104).
resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each  = toset(["accounts"])
  secret_id = google_secret_manager_secret.identity.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.identity[each.key].email}"
}
resource "google_cloud_run_v2_service" "accounts" {
  name                = "accounts"
  location            = var.region
  deletion_protection = true
  ingress             = "INGRESS_TRAFFIC_ALL"
  # Enforce the project policy above (#120 R2). Never in ignore_changes, so a cleared setting shows
  # as drift in the next plan.
  binary_authorization {
    use_default = true
  }
  template {
    service_account                  = google_service_account.identity["accounts"].email
    max_instance_request_concurrency = 20
    timeout                          = "30s"
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = var.image
      resources { limits = { cpu = "1", memory = "512Mi" } }
      env {
        name  = "CST_PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "CST_REQUEST_URI"
        value = "https://${var.project_id}.firebaseapp.com"
      }
      env {
        name  = "CST_ALLOWED_ORIGINS"
        value = jsonencode(var.allowed_origins)
      }
      env {
        name  = "CST_ADMIN_UID"
        value = var.admin_uid
      }
      env {
        name = "CST_IDENTITY_API_KEY"
        value_source {
          secret_key_ref {
            secret = google_secret_manager_secret.identity.secret_id
            # Pinned, so a rotation is a reviewed change (docs/runbooks/key-rotation.md).
            version = "1"
          }
        }
      }
      startup_probe {
        http_get { path = "/health" }
        initial_delay_seconds = 2
        period_seconds        = 5
      }
    }
  }
  # The deploy workflow sets the image after bootstrap (#105, docs/runbooks/ci-deploy.md);
  # var.image only seeds the first revision. gcloud also stamps client fields on each update.
  lifecycle { ignore_changes = [template[0].containers[0].image, client, client_version] }
  depends_on = [
    google_project_iam_member.runtime,
    google_secret_manager_secret_iam_member.runtime,
    google_binary_authorization_policy.project,
  ]
}
# Authoritative invoker policy: only the gateway identity; no allUsers binding.
resource "google_cloud_run_v2_service_iam_binding" "gateway" {
  location = var.region
  name     = google_cloud_run_v2_service.accounts.name
  role     = "roles/run.invoker"
  members  = ["serviceAccount:${google_service_account.identity["gateway"].email}"]
}
resource "google_cloud_run_v2_job" "deletion" {
  name                = "account-deletion"
  location            = var.region
  deletion_protection = true
  # The same project policy as the accounts service (#120 R2).
  binary_authorization {
    use_default = true
  }
  template {
    template {
      service_account = google_service_account.identity["deletion"].email
      max_retries     = 2
      timeout         = "600s"
      containers {
        image   = var.image
        command = ["python", "-m", "cst_accounts.main"]
        resources { limits = { cpu = "1", memory = "512Mi" } }
        env {
          name  = "CST_PROJECT_ID"
          value = var.project_id
        }
      }
    }
  }
  # Set by the deploy workflow after bootstrap, like the service above (#105).
  lifecycle { ignore_changes = [template[0].template[0].containers[0].image, client, client_version] }
  depends_on = [google_project_iam_member.runtime, google_binary_authorization_policy.project]
}
resource "google_cloud_run_v2_job_iam_binding" "scheduler" {
  location = var.region
  name     = google_cloud_run_v2_job.deletion.name
  role     = "roles/run.invoker"
  members  = ["serviceAccount:${google_service_account.identity["scheduler"].email}"]
}
resource "google_cloud_scheduler_job" "deletion" {
  name             = "account-deletion-hourly"
  region           = var.region
  schedule         = "0 * * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"
  retry_config {
    retry_count          = 3
    min_backoff_duration = "30s"
    max_backoff_duration = "300s"
  }
  http_target {
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${google_cloud_run_v2_job.deletion.name}:run"
    http_method = "POST"
    body        = base64encode("{}")
    headers     = { "Content-Type" = "application/json" }
    oauth_token { service_account_email = google_service_account.identity["scheduler"].email }
  }
  depends_on = [google_cloud_run_v2_job_iam_binding.scheduler]
}
resource "google_api_gateway_api" "accounts" {
  provider   = google-beta
  api_id     = "accounts"
  depends_on = [google_project_service.required]
}
resource "google_api_gateway_api_config" "accounts" {
  provider             = google-beta
  api                  = google_api_gateway_api.accounts.api_id
  api_config_id_prefix = "accounts-"
  openapi_documents {
    document {
      path = "accounts.yaml"
      contents = base64encode(templatefile("${path.module}/../gateway.yaml.template", {
        PROJECT_ID           = var.project_id
        ACCOUNTS_SERVICE_URL = google_cloud_run_v2_service.accounts.uri
        SESSION_SERVICE_URL  = var.session_service_url
        # The bootstrap config never carries the #20 speech-bench routes; only CI renders them.
        SPEECH_BENCH = ""
      }))
    }
  }
  gateway_config {
    backend_config { google_service_account = google_service_account.identity["gateway"].email }
  }
  # This is the bootstrap config only. After the first deploy, the deploy workflow renders the
  # template and rolls a new config when it changes (#105, AD-4), so Terraform must neither
  # replace this one nor point the gateway back at it.
  lifecycle {
    create_before_destroy = true
    ignore_changes        = [openapi_documents]
  }
  depends_on = [google_cloud_run_v2_service_iam_binding.gateway]
}
resource "google_api_gateway_gateway" "accounts" {
  provider   = google-beta
  gateway_id = "accounts"
  region     = var.region
  api_config = google_api_gateway_api_config.accounts.id
  lifecycle { ignore_changes = [api_config] }
}
# The admin access queue query (#73): state ==, then requested_at and document id, newest first.
# services/accounts/cst_accounts/store.py QUEUE_ORDER must match (tests/test_admin_access.py).
# The "all" filter uses the automatic single-field index. Without this index the list is a 503.
resource "google_firestore_index" "access_queue" {
  project    = var.project_id
  database   = "(default)"
  collection = "access"
  fields {
    field_path = "state"
    order      = "ASCENDING"
  }
  fields {
    field_path = "requested_at"
    order      = "DESCENDING"
  }
  fields {
    field_path = "__name__"
    order      = "DESCENDING"
  }
}
resource "google_logging_metric" "sweeps" {
  name   = "account_deletion_sweeps"
  filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"account-deletion\" AND jsonPayload.event=\"account_deletion_sweep\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}
resource "google_monitoring_alert_policy" "sweep_missing" {
  display_name = "Account cleanup has not reported for three hours"
  combiner     = "OR"
  conditions {
    display_name = "No completed deletion sweep"
    condition_absent {
      filter   = "resource.type=\"cloud_run_job\" AND metric.type=\"logging.googleapis.com/user/${google_logging_metric.sweeps.name}\""
      duration = "10800s"
      aggregations {
        alignment_period   = "3600s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }
  documentation {
    content   = "Inspect Cloud Run account-deletion executions and Cloud Scheduler. Logs contain counts only. Resolve failures before any original 30-day deletion deadline. Notification channels must be attached before enrolling real students."
    mime_type = "text/markdown"
  }
}
resource "google_logging_metric" "sweep_failures" {
  name   = "account_deletion_failures"
  filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"account-deletion\" AND (jsonPayload.failed>0 OR jsonPayload.overdue>0 OR severity>=ERROR)"
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}
resource "google_monitoring_alert_policy" "sweep_failure" {
  display_name = "Account cleanup failed or exceeded its deadline"
  combiner     = "OR"
  conditions {
    display_name = "Cleanup failure"
    condition_threshold {
      filter          = "resource.type=\"cloud_run_job\" AND metric.type=\"logging.googleapis.com/user/${google_logging_metric.sweep_failures.name}\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }
  documentation {
    content   = "Inspect account-deletion job counts and retry executions. Do not log credentials or owner records. Attach verified notification channels before real student use."
    mime_type = "text/markdown"
  }
}
output "service_url" { value = google_cloud_run_v2_service.accounts.uri }
output "gateway_url" { value = "https://${google_api_gateway_gateway.accounts.default_hostname}" }
output "identity_key_name" { value = google_apikeys_key.identity.id }
output "build_bucket" { value = google_storage_bucket.build.name }
