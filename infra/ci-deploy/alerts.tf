# Detective controls for what the deploy identity can still do (#120, owner decision 2026-12-20:
# "Accept, with alerts"; threat model T1, T3, T4). Each is a log-based metric over Cloud Audit
# Logs plus an alert policy that emails the owner. Admin Activity and System Event audit logs are
# always on and free, so nothing here turns on a log (no Data Access audit config).
#
# Every alert stays UNPROVEN until it has fired once on a real event
# (docs/runbooks/ci-deploy.md, "Deploy hardening (#120)", step 6). Where Google documents the exact
# field, the comment cites it. Where it doesn't, the comment says so. In the first and third alert a
# wrong field guess makes the alert fire on every matching call (noisy, never silent); the
# breakglass alert always keeps Google's own documented System Event query.

# The owner's alert address. No default and never committed: pass it with -var at plan time.
variable "alert_email" {
  type        = string
  description = "Email address that receives the #120 deploy-guardrail alerts. Pass with -var; never commit it."
  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be one email address."
  }
}

locals {
  deploy_identity  = "cst-deploy@${var.project_id}.iam.gserviceaccount.com"
  gateway_identity = "cst-gateway@${var.project_id}.iam.gserviceaccount.com"
  config_account   = "protoPayload.request.apiConfig.gatewayServiceAccount"
  config_backend   = "protoPayload.request.apiConfig.gatewayConfig.backendConfig.googleServiceAccount"
  guardrail_alerts = {
    binary_authorization_cleared = {
      metric = "deploy_binary_authorization_not_kept"
      title  = "cst-deploy changed a Cloud Run service or job without Binary Authorization"
      # Method names: https://cloud.google.com/run/docs/audit-logging (Admin Activity; v1 is what
      # gcloud run services/jobs update calls, v2 is the Admin API v2). The request body is the
      # AuditLog `request` field (https://cloud.google.com/logging/docs/reference/audit/auditlog/rest/Shared.Types/AuditLog),
      # which Google says may omit parameters. NOT CONFIRMED from docs: that Cloud Run logs the
      # full service or job under request.service / request.job. The v1 annotation is documented
      # (https://cloud.google.com/binary-authorization/docs/run/enabling-binauthz-cloud-run) and the
      # v2 field binaryAuthorization.useDefault is documented
      # (https://cloud.google.com/run/docs/reference/rest/v2/BinaryAuthorization). If the body isn't
      # logged, none of the "kept" paths match and the alert fires on every deploy: noisy, not silent.
      filter = join(" AND ", [
        "log_id(\"cloudaudit.googleapis.com/activity\")",
        "protoPayload.serviceName=\"run.googleapis.com\"",
        "protoPayload.authenticationInfo.principalEmail=\"${local.deploy_identity}\"",
        join("", [
          "protoPayload.methodName=(",
          join(" OR ", [for method in [
            "google.cloud.run.v1.Services.CreateService", "google.cloud.run.v1.Services.ReplaceService",
            "google.cloud.run.v1.Jobs.CreateJob", "google.cloud.run.v1.Jobs.ReplaceJob",
            "google.cloud.run.v2.Services.CreateService", "google.cloud.run.v2.Services.UpdateService",
            "google.cloud.run.v2.Jobs.CreateJob", "google.cloud.run.v2.Jobs.UpdateJob",
          ] : "\"${method}\""]),
          ")",
        ]),
        join("", [
          "NOT (",
          join(" OR ", [
            "protoPayload.request.service.metadata.annotations.\"run.googleapis.com/binary-authorization\"=\"default\"",
            "protoPayload.request.job.metadata.annotations.\"run.googleapis.com/binary-authorization\"=\"default\"",
            "protoPayload.request.service.binaryAuthorization.useDefault=true",
            "protoPayload.request.job.binaryAuthorization.useDefault=true",
          ]),
          ")",
        ]),
      ])
      runbook = "cst-deploy created or changed a Cloud Run service or job and the request did not keep binaryAuthorization useDefault (threat model T1). Read the audit entry, then run terraform plan on infra/accounts and infra/session-grading: drift on binary_authorization means it was cleared. Restore it with an owner apply."
    }
    breakglass = {
      metric = "cloud_run_breakglass"
      title  = "A Cloud Run deploy used Binary Authorization breakglass"
      # The System Event query is Google's own breakglass query for Cloud Run
      # (https://cloud.google.com/binary-authorization/docs/run/viewing-audit-logs-cloud-run). The
      # Admin Activity half also catches the request itself, for any principal, in both documented
      # forms: the v1 annotation run.googleapis.com/binary-authorization-breakglass
      # (https://cloud.google.com/binary-authorization/docs/run/using-breakglass-cloud-run) and the
      # v2 field binaryAuthorization.breakglassJustification. NOT CONFIRMED from docs: those request
      # paths in the audit entry, and whether a job breakglass writes a cloud_run_job System Event.
      filter = join(" OR ", [
        "(resource.type=\"cloud_run_revision\" AND log_id(\"cloudaudit.googleapis.com/system_event\") AND \"breakglass\")",
        join("", [
          "(log_id(\"cloudaudit.googleapis.com/activity\") AND protoPayload.serviceName=\"run.googleapis.com\" AND (",
          join(" OR ", [
            "protoPayload.request.service.metadata.annotations.\"run.googleapis.com/binary-authorization-breakglass\":*",
            "protoPayload.request.job.metadata.annotations.\"run.googleapis.com/binary-authorization-breakglass\":*",
            "protoPayload.request.service.binaryAuthorization.breakglassJustification:*",
            "protoPayload.request.job.binaryAuthorization.breakglassJustification:*",
          ]),
          "))",
        ]),
      ])
      runbook = "Someone deployed past Binary Authorization with breakglass (threat model T3). Find the principal and justification in the audit entry. If it was not the owner, treat it as an incident: roll the service back to a revision with an allowed image."
    }
    gateway_backend_identity = {
      metric = "gateway_config_wrong_backend_identity"
      title  = "An API Gateway config was created with a backend identity other than cst-gateway"
      # Method names: https://cloud.google.com/api-gateway/docs/audit-logging (Admin Activity, LRO).
      # Field: ApiConfig.gatewayServiceAccount
      # (https://cloud.google.com/api-gateway/docs/reference/rest/v1/projects.locations.apis.configs),
      # which gcloud's --backend-auth-service-account sets, and the beta
      # gatewayConfig.backendConfig.googleServiceAccount, which the bootstrap Terraform config sets
      # (gateway_config { backend_config { google_service_account } } in infra/accounts). NOT
      # CONFIRMED from docs: that the audit entry logs either under request.apiConfig. A long-running
      # call writes a start and an end entry
      # (https://cloud.google.com/logging/docs/audit/understanding-audit-logs). Only an end entry
      # that isn't also the start is excluded, since it may carry no request.
      filter = join(" AND ", [
        "log_id(\"cloudaudit.googleapis.com/activity\")",
        "protoPayload.serviceName=\"apigateway.googleapis.com\"",
        "protoPayload.methodName=(\"google.cloud.apigateway.v1.ApiGatewayService.CreateApiConfig\" OR \"google.cloud.apigateway.v1beta.ApiGatewayService.CreateApiConfig\")",
        "NOT (operation.last=true AND NOT operation.first=true)",
        join("", [
          "(",
          # Either field set to anything but cst-gateway, or neither logged at all (unknown: alert).
          join(" OR ", [
            "(${local.config_account}:* AND NOT ${local.config_account}=\"${local.gateway_identity}\")",
            "(${local.config_backend}:* AND NOT ${local.config_backend}=\"${local.gateway_identity}\")",
            "(NOT ${local.config_account}:* AND NOT ${local.config_backend}:*)",
          ]),
          ")",
        ]),
      ])
      runbook = "An API Gateway config was created whose backend identity is not cst-gateway (threat model T4). A config backed by cst-session could expose grading. Check the gateway still serves an accounts-ci-* config backed by cst-gateway, roll it back if not, and delete the bad config."
    }
  }
}

resource "google_monitoring_notification_channel" "owner" {
  display_name = "CaseStudy deploy guardrails (owner)"
  type         = "email"
  labels       = { email_address = var.alert_email }
}

resource "google_logging_metric" "guardrail" {
  for_each = local.guardrail_alerts
  name     = each.value.metric
  filter   = each.value.filter
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "guardrail" {
  for_each     = local.guardrail_alerts
  display_name = each.value.title
  combiner     = "OR"
  conditions {
    display_name = each.value.title
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.guardrail[each.key].name}\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }
  notification_channels = [google_monitoring_notification_channel.owner.id]
  documentation {
    content   = each.value.runbook
    mime_type = "text/markdown"
  }
}
