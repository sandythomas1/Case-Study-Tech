# Project-level built-in constraints that keep Cloud Run's guardrails on (#120 R3). Only the owner
# applies this module (POLICY AGT-6), and applies it last: after infra/accounts has created the
# Binary Authorization policy and infra/accounts and infra/session-grading have set use_default on
# every service and the job (docs/runbooks/ci-deploy.md, "Deploy hardening (#120)").
#
# It is a separate module, with its own state, because the development project has no Organization
# parent. Google documents both constraints as settable on a project, but whether a project with no
# Organization accepts them is only proven by this apply. If the apply refuses them, nothing else
# is affected, and AC3 rests on the cited permission instead: turning off a service's invoker IAM
# check needs run.services.setIamPolicy (https://cloud.google.com/run/docs/securing/managing-access),
# which cstDeploy (infra/ci-deploy) does not hold. Without run.allowedBinaryAuthorizationPolicies,
# cst-deploy's run.services.update could clear Binary Authorization on a service (threat model T1),
# so the policy then guards against mistakes only; say so on #120.

variable "project_id" {
  type    = string
  default = "casestudy-tech-dev-2e03d0"
}

resource "google_project_service" "orgpolicy" {
  service            = "orgpolicy.googleapis.com"
  disable_on_destroy = false
}

# Every Cloud Run service and job must name the project's default Binary Authorization policy, so an
# update can't turn enforcement off or point it elsewhere
# (https://cloud.google.com/binary-authorization/docs/run/requiring-binauthz-cloud-run).
resource "google_org_policy_policy" "binary_authorization" {
  name   = "projects/${var.project_id}/policies/run.allowedBinaryAuthorizationPolicies"
  parent = "projects/${var.project_id}"
  spec {
    rules {
      values {
        allowed_values = ["default"]
      }
    }
  }
  depends_on = [google_project_service.orgpolicy]
}

# No Cloud Run service may turn off its invoker IAM check, whoever asks.
resource "google_org_policy_policy" "invoker_iam" {
  name   = "projects/${var.project_id}/policies/run.managed.requireInvokerIam"
  parent = "projects/${var.project_id}"
  spec {
    rules {
      enforce = "TRUE"
    }
  }
  depends_on = [google_project_service.orgpolicy]
}
