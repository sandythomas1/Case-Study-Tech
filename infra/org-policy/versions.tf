terraform {
  required_version = ">= 1.9, < 2.0"
  backend "gcs" {}
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }
}

# The Org Policy API bills and quotas against the caller's project unless told otherwise; with
# user credentials that is often no project at all. Send both to this project.
provider "google" {
  project               = var.project_id
  user_project_override = true
  billing_project       = var.project_id
}
