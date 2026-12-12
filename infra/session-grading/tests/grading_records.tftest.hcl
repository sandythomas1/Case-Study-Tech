# Offline configuration check for live grading (#68: D1, R3, R10, AG-7).
# The provider is mocked, so this needs no credentials, state or network beyond
# `terraform init -backend=false`. Run: terraform test (from infra/session-grading).
# What a plan cannot prove (that Firestore evaluates the IAM condition on this resource name, that the
# TTL policy is ACTIVE, that the rules release serves) is a live check in
# docs/runbooks/session-grading-deploy.md section 6.

mock_provider "google" {
  # Generated mock strings fail the provider's IAM member validation.
  mock_data "google_service_account" {
    defaults = {
      email  = "mock@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
      member = "serviceAccount:mock@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    }
  }
  # Synthetic project number for the deterministic grading URL.
  mock_data "google_project" {
    defaults = { number = "123456789012" }
  }
}

override_resource {
  target          = google_secret_manager_secret.deepgram_api_key
  override_during = plan
  values = {
    id        = "projects/casestudy-tech-dev-2e03d0/secrets/deepgram-api-key"
    secret_id = "deepgram-api-key"
  }
}
# Distinct identities, so a binding or env value for the wrong one fails the checks below.
override_resource {
  target          = google_service_account.identity["session"]
  override_during = plan
  values = {
    email     = "cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    unique_id = "100000000000000000001"
  }
}
override_resource {
  target          = google_service_account.identity["grading"]
  override_during = plan
  values = {
    email     = "cst-grading@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    unique_id = "100000000000000000002"
  }
}
override_resource {
  target          = google_project_iam_custom_role.grading_record_create
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstGradingRecordCreate" }
}
override_resource {
  target          = google_firebaserules_ruleset.grading_records
  override_during = plan
  values          = { name = "00000000-0000-0000-0000-000000000068" }
}
# Cloud Run lists both URLs for a service; the deterministic one must be among them.
override_resource {
  target          = google_cloud_run_v2_service.grading
  override_during = plan
  values = {
    uri  = "https://grading-abcdefghij-uc.a.run.app"
    urls = ["https://grading-123456789012.us-central1.run.app", "https://grading-abcdefghij-uc.a.run.app"]
  }
}

variables {
  # Synthetic digests: the plan only needs syntactically valid pinned images.
  session_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  grading_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:1111111111111111111111111111111111111111111111111111111111111111"
}

run "grading_records_database_is_separate_protected_and_us_central1" {
  command = plan

  assert {
    condition     = google_firestore_database.grading_records.name == "grading-records" && google_firestore_database.grading_records.name != "(default)"
    error_message = "The record store is the named database grading-records, never (default) (owner decision D1)."
  }
  assert {
    condition     = google_firestore_database.grading_records.location_id == "us-central1" && google_firestore_database.grading_records.type == "FIRESTORE_NATIVE"
    error_message = "grading-records is a Native-mode database in us-central1 (ARCHITECTURE §6)."
  }
  assert {
    condition     = google_firestore_database.grading_records.delete_protection_state == "DELETE_PROTECTION_ENABLED"
    error_message = "Delete protection must be on: losing the database drops the replay guard (R3)."
  }
  assert {
    condition     = google_firestore_database.grading_records.point_in_time_recovery_enablement == "POINT_IN_TIME_RECOVERY_DISABLED"
    error_message = "PITR stays off, so no expired claim outlives its TTL as a 7-day version."
  }
}

run "ttl_policy_is_on_claims_expires_at" {
  command = plan

  assert {
    condition = (
      google_firestore_field.grading_record_ttl.database == "grading-records" &&
      google_firestore_field.grading_record_ttl.collection == "claims" &&
      google_firestore_field.grading_record_ttl.field == "expires_at"
    )
    error_message = "The TTL policy must cover grading-records claims/{session_id}.expires_at."
  }
  assert {
    condition     = length(google_firestore_field.grading_record_ttl.ttl_config) == 1
    error_message = "ttl_config must be present; without it no TTL policy exists (R3, DAT-2)."
  }
  assert {
    condition     = length(google_firestore_field.grading_record_ttl.index_config) == 1 && length(google_firestore_field.grading_record_ttl.index_config[0].indexes) == 0
    error_message = "expires_at keeps no single-field index (nothing queries it)."
  }
}

run "client_rules_deny_everything_on_grading_records" {
  command = plan

  assert {
    condition     = google_firebaserules_release.grading_records.name == "cloud.firestore/grading-records"
    error_message = "The ruleset must be released to the grading-records database, not to (default)'s cloud.firestore."
  }
  assert {
    condition     = google_firebaserules_release.grading_records.ruleset_name == "projects/casestudy-tech-dev-2e03d0/rulesets/00000000-0000-0000-0000-000000000068"
    error_message = "The release must point at the grading-records ruleset."
  }
  assert {
    # one() fails on more than one match, so a second allow fails this run.
    condition     = one(regexall("allow [^;]*;", google_firebaserules_ruleset.grading_records.source[0].files[0].content)) == "allow read, write: if false;"
    error_message = "grading-records.rules must hold exactly one allow, the deny-all."
  }
}

run "session_may_only_create_and_only_in_grading_records" {
  command = plan

  assert {
    condition     = toset(google_project_iam_custom_role.grading_record_create.permissions) == toset(["datastore.entities.create"])
    error_message = "cstGradingRecordCreate holds datastore.entities.create and nothing else (no update, delete or list)."
  }
  assert {
    condition     = google_project_iam_member.grading_record_create.member == "serviceAccount:cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    error_message = "Only cst-session holds the record role."
  }
  assert {
    condition     = google_project_iam_member.grading_record_create.role == google_project_iam_custom_role.grading_record_create.name
    error_message = "The binding grants the custom record role."
  }
  assert {
    condition     = length(google_project_iam_member.grading_record_create.condition) == 1
    error_message = "The record role must be conditional; unconditioned it could create in (default)."
  }
  assert {
    condition     = google_project_iam_member.grading_record_create.condition[0].expression == "resource.name == \"projects/casestudy-tech-dev-2e03d0/databases/grading-records\""
    error_message = "The condition must limit the role to projects/<project>/databases/grading-records."
  }
  assert {
    condition     = !contains(google_project_iam_custom_role.session.permissions, "datastore.entities.create")
    error_message = "cstSessionIdentity is project-wide and must stay read-only."
  }
}

run "live_grading_is_off_by_default" {
  command = plan

  assert {
    condition     = var.live_grading_enabled == false
    error_message = "live_grading_enabled defaults to false (R10)."
  }
  assert {
    condition = length(setintersection(
      toset([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name]),
      toset(["CST_GRADING_URL", "CST_GRADING_AUDIENCE", "CST_GRADING_RECORDS_DATABASE"])
    )) == 0
    error_message = "With the flag off the session gets none of the three grading settings, so it keeps today's behaviour."
  }
  assert {
    condition = {
      for e in google_cloud_run_v2_service.grading.template[0].containers[0].env : e.name => e.value
      if contains(["CST_GRADING_AUDIENCE", "CST_SESSION_INVOKER", "CST_SESSION_INVOKER_ID"], e.name)
      } == {
      CST_GRADING_AUDIENCE   = "https://grading-123456789012.us-central1.run.app"
      CST_SESSION_INVOKER    = "cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
      CST_SESSION_INVOKER_ID = "100000000000000000001"
    }
    error_message = "Grading gets its own deterministic URL as audience and the session identity (email and unique id) as its only caller."
  }
  assert {
    condition     = local.grading_url == "https://${google_cloud_run_v2_service.grading.name}-123456789012.us-central1.run.app"
    error_message = "The audience is grading's deterministic URL https://<service>-<project number>.<region>.run.app."
  }
  assert {
    condition     = google_cloud_run_v2_service.grading.custom_audiences == tolist(["https://grading-123456789012.us-central1.run.app"])
    error_message = "Grading's only custom audience is its deterministic URL, the audience the session requests (C6)."
  }
}

run "live_grading_on_sets_all_three_together" {
  command = plan

  variables {
    session_image            = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:2222222222222222222222222222222222222222222222222222222222222222"
    grading_image            = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/grading@sha256:3333333333333333333333333333333333333333333333333333333333333333"
    inject_state_signing_key = true
    live_grading_enabled     = true
  }

  assert {
    condition = {
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name => e.value
      if startswith(e.name, "CST_GRADING_")
      } == {
      CST_GRADING_URL              = "https://grading-123456789012.us-central1.run.app"
      CST_GRADING_AUDIENCE         = "https://grading-123456789012.us-central1.run.app"
      CST_GRADING_RECORDS_DATABASE = "grading-records"
      CST_GRADING_TIMEOUT_SECONDS  = "130"
    }
    error_message = "With the flag on the session gets URL = audience = grading's deterministic URL, the record database and the 130 s timeout."
  }
  assert {
    condition     = can(regex("^https://[a-z0-9-]+-[0-9]+\\.[a-z]+-[a-z]+[0-9]\\.run\\.app$", one([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.value if e.name == "CST_GRADING_URL"])))
    error_message = "CST_GRADING_URL must have the https://<name>-<hash>.<region>.run.app shape the session pins (T4)."
  }
  assert {
    condition = one([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.value if e.name == "CST_GRADING_AUDIENCE"]) == one([
      for e in google_cloud_run_v2_service.grading.template[0].containers[0].env : e.value if e.name == "CST_GRADING_AUDIENCE"
    ])
    error_message = "The audience the session requests must equal the one grading verifies."
  }
}

run "live_grading_is_refused_while_grading_runs_the_placeholder" {
  command = plan

  variables {
    session_image            = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:2222222222222222222222222222222222222222222222222222222222222222"
    inject_state_signing_key = true
    live_grading_enabled     = true
  }

  expect_failures = [var.live_grading_enabled]
}

run "live_grading_is_refused_without_the_signing_key" {
  command = plan

  variables {
    grading_image        = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/grading@sha256:3333333333333333333333333333333333333333333333333333333333333333"
    live_grading_enabled = true
  }

  expect_failures = [var.live_grading_enabled]
}
