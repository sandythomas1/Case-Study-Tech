# Offline configuration check for the speech bake-off delta (#20: T2, T5, T7, T8, T9).
# The provider is mocked, so this needs no credentials, state or network beyond
# `terraform init -backend=false`. Run: terraform test (from infra/session-grading).
# Absence checks that a plan cannot express (no audit config, no secret version) live in
# test_speech_terraform.py.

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

# check "grading_url_is_served" (#68) needs known urls; tests/grading_records.tftest.hcl checks them.
override_resource {
  target          = google_cloud_run_v2_service.grading
  override_during = plan
  values          = { urls = ["https://grading-123456789012.us-central1.run.app"] }
}

override_resource {
  target          = google_project_iam_custom_role.speech_recognize
  override_during = plan
  values          = { name = "projects/casestudy-tech-dev-2e03d0/roles/cstSpeechRecognize" }
}
# Distinct identities, so a binding to the wrong one fails the member checks below.
override_resource {
  target          = google_service_account.identity["session"]
  override_during = plan
  values          = { email = "cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com" }
}
override_resource {
  target          = google_service_account.identity["grading"]
  override_during = plan
  values          = { email = "cst-grading@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com" }
}
# A mock provider cannot import, so this stands in for the hand-created secret as
# `gcloud secrets describe deepgram-api-key` reports it: automatic replication, Google-managed
# encryption. A mock cannot diff against the real secret, so the run below pins the configured
# replication (the field that forces a replacement) to that shape, and the owner's real plan must
# still read "0 to destroy" (runbook O2).
override_resource {
  target          = google_secret_manager_secret.deepgram_api_key
  override_during = plan
  values = {
    id        = "projects/casestudy-tech-dev-2e03d0/secrets/deepgram-api-key"
    name      = "projects/casestudy-tech-dev-2e03d0/secrets/deepgram-api-key"
    project   = "casestudy-tech-dev-2e03d0"
    secret_id = "deepgram-api-key"
    replication = [{
      auto         = [{ customer_managed_encryption = [] }]
      user_managed = []
    }]
  }
}

variables {
  # Synthetic digests: the plan only needs syntactically valid pinned images.
  session_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  grading_image = "us-docker.pkg.dev/cloudrun/container/hello@sha256:1111111111111111111111111111111111111111111111111111111111111111"
}

run "bench_and_key_injection_are_off_by_default" {
  command = plan

  assert {
    condition     = var.speech_bench_enabled == false && var.inject_deepgram_api_key == false
    error_message = "Both speech flags must default to false (T2, T7)."
  }
  assert {
    condition = length(setintersection(
      toset([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name]),
      toset(["CST_SPEECH_BENCH", "CST_SPEECH_BENCH_PROVIDERS", "CST_DEEPGRAM_API_KEY"])
    )) == 0
    error_message = "By default the session must get no bench flag and no Deepgram key."
  }
  assert {
    condition = [
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env :
      e.value if e.name == "CST_SPEECH_PROVIDER"
    ] == ["google"]
    error_message = "The session uses the provider the #20 ADR selected: google."
  }
  assert {
    condition = alltrue([
      for e in google_cloud_run_v2_service.grading.template[0].containers[0].env :
      !can(regex("SPEECH|DEEPGRAM", e.name))
    ])
    error_message = "The grading service never receives speech settings or the Deepgram key."
  }
}

run "speech_hosts_and_location_are_pinned_to_us" {
  command = plan

  assert {
    condition = local.speech == {
      location = "us"
      stt_host = "us-speech.googleapis.com"
      tts_host = "us-texttospeech.googleapis.com"
    }
    error_message = "Speech must use the us location and the us regional hosts (ARCHITECTURE §6, T9)."
  }
  assert {
    condition     = !can(regex("global", jsonencode(local.speech)))
    error_message = "The global speech endpoint may route outside the US and is never allowed."
  }
  assert {
    condition = {
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name => e.value
      if startswith(e.name, "CST_SPEECH_")
      } == {
      CST_SPEECH_LOCATION = "us"
      CST_SPEECH_PROVIDER = "google"
      CST_SPEECH_STT_HOST = "us-speech.googleapis.com"
      CST_SPEECH_TTS_HOST = "us-texttospeech.googleapis.com"
    }
    error_message = "The session must receive exactly the selected provider and the pinned speech location and hosts."
  }
  assert {
    condition     = contains(local.services, "speech.googleapis.com") && contains(local.services, "texttospeech.googleapis.com")
    error_message = "Both speech APIs must be enabled through local.services."
  }
}

run "speech_role_holds_only_recognize_and_only_session_has_it" {
  command = plan

  assert {
    condition     = google_project_iam_custom_role.speech_recognize.permissions == toset(["speech.recognizers.recognize"])
    error_message = "cstSpeechRecognize must hold only speech.recognizers.recognize (no recognizer CRUD, T8)."
  }
  assert {
    condition     = google_project_iam_custom_role.speech_recognize.role_id == "cstSpeechRecognize"
    error_message = "The speech role id is cstSpeechRecognize."
  }
  assert {
    condition     = google_project_iam_member.speech_recognize.member == "serviceAccount:cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
    error_message = "Only cst-session may hold cstSpeechRecognize."
  }
  assert {
    condition     = google_project_iam_member.speech_recognize.role == google_project_iam_custom_role.speech_recognize.name
    error_message = "The session binding must grant the custom role, not a predefined speech role."
  }
}

run "deepgram_secret_is_imported_not_replaced" {
  command = plan

  assert {
    condition     = google_secret_manager_secret.deepgram_api_key.secret_id == "deepgram-api-key"
    error_message = "The import must adopt the existing deepgram-api-key secret."
  }
  assert {
    condition     = length(google_secret_manager_secret.deepgram_api_key.replication[0].auto) == 1 && length(google_secret_manager_secret.deepgram_api_key.replication[0].user_managed) == 0
    error_message = "Replication must stay automatic, matching the console-created secret, or the plan replaces it."
  }
  assert {
    condition     = google_secret_manager_secret.deepgram_api_key.deletion_protection == true
    error_message = "deletion_protection must stay on, so removing the block cannot delete the key."
  }
  assert {
    condition     = google_secret_manager_secret_iam_binding.deepgram_api_key.members == toset(["serviceAccount:cst-session@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"])
    error_message = "The authoritative accessor binding must list cst-session only."
  }
  assert {
    condition     = google_secret_manager_secret_iam_binding.deepgram_api_key.role == "roles/secretmanager.secretAccessor"
    error_message = "The Deepgram binding grants secretAccessor and nothing else."
  }
}

run "bench_on_in_development_registers_the_routes" {
  command = plan

  variables {
    speech_bench_enabled    = true
    inject_deepgram_api_key = true
  }

  assert {
    condition = {
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name => e.value
      if e.name == "CST_SPEECH_BENCH" || e.name == "CST_SPEECH_BENCH_PROVIDERS"
      } == {
      CST_SPEECH_BENCH           = "enabled"
      CST_SPEECH_BENCH_PROVIDERS = jsonencode(["google", "deepgram"])
    }
    error_message = "With the flag on, the session gets CST_SPEECH_BENCH=enabled and both providers."
  }
  assert {
    condition = one([
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env :
      e.value_source[0].secret_key_ref[0].secret if e.name == "CST_DEEPGRAM_API_KEY"
    ]) == "deepgram-api-key"
    error_message = "The Deepgram key must come from Secret Manager by reference, never as a value."
  }
  assert {
    condition = alltrue([
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env :
      e.value == null || e.value == "" if e.name == "CST_DEEPGRAM_API_KEY"
    ])
    error_message = "CST_DEEPGRAM_API_KEY must never carry a literal value."
  }
}

run "bench_without_the_key_offers_google_only" {
  command = plan

  variables {
    speech_bench_enabled = true
  }

  assert {
    condition = one([
      for e in google_cloud_run_v2_service.session.template[0].containers[0].env :
      e.value if e.name == "CST_SPEECH_BENCH_PROVIDERS"
    ]) == jsonencode(["google"])
    error_message = "Deepgram is offered only when its key is injected."
  }
  assert {
    condition     = !contains([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name], "CST_DEEPGRAM_API_KEY")
    error_message = "The key stays out unless inject_deepgram_api_key is true."
  }
}

run "bench_is_refused_outside_development" {
  command = plan

  variables {
    project_id           = "casestudy-tech-prod-123456"
    speech_bench_enabled = true
  }

  expect_failures = [var.speech_bench_enabled]
}

# #171: the signing key never reaches the hello placeholder, even if a plan asks for it.
run "signing_key_is_refused_with_the_placeholder_image" {
  command = plan

  variables {
    inject_state_signing_key = true
  }

  expect_failures = [var.inject_state_signing_key]
}

run "signing_key_is_mounted_with_the_ci_built_image" {
  command = plan

  variables {
    session_image            = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:2222222222222222222222222222222222222222222222222222222222222222"
    inject_state_signing_key = true
  }

  assert {
    condition     = contains([for e in google_cloud_run_v2_service.session.template[0].containers[0].env : e.name], "CST_STATE_SIGNING_KEY")
    error_message = "With a CI-built image and the flag on, the session service must mount the signing key."
  }
}
