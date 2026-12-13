# Offline check that cst-grading's only Firestore permission is the #40 score record grant (#204,
# security finding S12, owner decision 2026-12-12; #40, owner decision 2026-12-13). The provider is mocked, so this needs no credentials, state or network
# beyond `terraform init -backend=false`. Run: terraform test (from infra/session-grading).
# test_grading_identity_terraform.py fails if main.tf gains a project IAM binding this file does not
# list below. That the live project holds no other binding is a live check
# (docs/runbooks/session-grading-deploy.md section 5, check 10).

mock_provider "google" {
  # Generated mock strings fail the provider's IAM member validation.
  mock_data "google_service_account" {
    defaults = {
      email  = "mock@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
      member = "serviceAccount:mock@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    }
  }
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
override_resource {
  target          = google_cloud_run_v2_service.grading
  override_during = plan
  values          = { urls = ["https://grading-123456789012.us-central1.run.app"] }
}
# Distinct identities, so a binding for the wrong one fails the checks below.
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
# Known role names, so each binding's role can be looked up to its permissions.
override_resource {
  target          = google_project_iam_custom_role.session
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstSessionIdentity" }
}
override_resource {
  target          = google_project_iam_custom_role.grading
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstGrading" }
}
override_resource {
  target          = google_project_iam_custom_role.agent_platform_invoke
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstAgentPlatformInvoke" }
}
override_resource {
  target          = google_project_iam_custom_role.speech_recognize
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstSpeechRecognize" }
}
override_resource {
  target          = google_project_iam_custom_role.grading_record_create
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstGradingRecordCreate" }
}
override_resource {
  target          = google_project_iam_custom_role.score_record_write
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstScoreRecordWrite" }
}

variables {
  # Synthetic digests: the plan only needs syntactically valid pinned images.
  session_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  grading_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:1111111111111111111111111111111111111111111111111111111111111111"
}

run "cst_grading_holds_only_the_score_record_grant" {
  command = plan

  assert {
    condition     = keys(google_project_iam_member.runtime) == ["session"]
    error_message = "Only the session keeps a runtime binding; cst-grading's cstGrading binding is gone (S12)."
  }
  assert {
    # Every project IAM binding in this module (the list is kept complete by
    # test_grading_identity_terraform.py) except the #40 grant, checked on its own below. A binding
    # to cst-grading must grant a custom role of this module, and that role must hold no datastore.*
    # permission. A predefined role fails closed.
    condition = alltrue([
      for binding in concat(
        values(google_project_iam_member.runtime),
        values(google_project_iam_member.agent_platform),
        [google_project_iam_member.speech_recognize, google_project_iam_member.grading_record_create],
        ) : length([
          for permission in lookup({
            for role in [
              google_project_iam_custom_role.session,
              google_project_iam_custom_role.grading,
              google_project_iam_custom_role.agent_platform_invoke,
              google_project_iam_custom_role.speech_recognize,
              google_project_iam_custom_role.grading_record_create,
              google_project_iam_custom_role.score_record_write,
            ] : role.name => role.permissions
          }, binding.role, ["unknown.predefined.role"]) : permission
          if startswith(permission, "datastore.") || permission == "unknown.predefined.role"
      ]) == 0
      if binding.member == "serviceAccount:cst-grading@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    ])
    error_message = "cst-grading holds no datastore.* permission outside the #40 score record grant (S12, #204)."
  }
  assert {
    # Off by default (owner, 2026-12-13): cst-grading holds no Firestore permission until #47.
    condition     = length(google_project_iam_member.score_record_write) == 0
    error_message = "The #40 score grant is off unless score_records_enabled is true."
  }
  assert {
    # Grading still calls Gemini, so it keeps the inference-only role.
    condition     = google_project_iam_member.agent_platform["grading"].role == "projects/casestudy-tech-dev-2e03d0/roles/cstAgentPlatformInvoke"
    error_message = "cst-grading keeps cstAgentPlatformInvoke for its model calls."
  }
  assert {
    condition     = google_project_iam_member.runtime["session"].member == "serviceAccount:cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com" && google_project_iam_member.runtime["session"].role == "projects/casestudy-tech-dev-2e03d0/roles/cstSessionIdentity"
    error_message = "The session keeps its cstSessionIdentity binding at the same address."
  }
}

run "the_retired_cstGrading_role_is_disabled_and_cannot_create" {
  command = plan

  assert {
    condition     = google_project_iam_custom_role.grading.role_id == "cstGrading"
    error_message = "The role keeps its ID: a deleted custom role ID can't be reused for weeks."
  }
  assert {
    condition     = google_project_iam_custom_role.grading.stage == "DISABLED"
    error_message = "cstGrading is DISABLED, so a binding to it has no effect."
  }
  assert {
    condition     = !contains(google_project_iam_custom_role.grading.permissions, "datastore.entities.create")
    error_message = "cstGrading no longer holds datastore.entities.create."
  }
  assert {
    condition     = toset(google_project_iam_custom_role.grading.permissions) == toset(["datastore.databases.get"])
    error_message = "cstGrading keeps only the one harmless permission the API needs."
  }
}

run "score_record_grant_when_enabled" {
  command = plan

  variables {
    score_records_enabled = true
  }

  assert {
    condition     = google_project_iam_member.score_record_write[0].member == "serviceAccount:cst-grading@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com" && google_project_iam_member.score_record_write[0].role == "projects/casestudy-tech-dev-2e03d0/roles/cstScoreRecordWrite"
    error_message = "The #40 grant goes to cst-grading, through cstScoreRecordWrite."
  }
  assert {
    condition     = google_project_iam_member.score_record_write[0].condition[0].expression == "resource.name == \"projects/casestudy-tech-dev-2e03d0/databases/(default)\""
    error_message = "The #40 grant is conditioned on the (default) database only."
  }
  assert {
    # Create and get only: never update, delete, list or an admin permission (#40, owner 2026-12-13).
    condition     = toset(google_project_iam_custom_role.score_record_write.permissions) == toset(["datastore.databases.get", "datastore.entities.create", "datastore.entities.get"])
    error_message = "cstScoreRecordWrite holds exactly databases.get, entities.create and entities.get."
  }
}
