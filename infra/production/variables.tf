# Production's inputs. Secrets and account identifiers come from the `production` GitHub
# environment as TF_VAR_* in .github/workflows/terraform-production.yml; never put real values in
# this repository. What each setting does: infra/modules/town/variables.tf.

variable "release_tag" {
  description = "The release production's spectator page is built from (vX.Y.Z, a tag on main or on a fix branch from a released tag). The Terraform (production) workflow passes it; with no input it keeps the one production runs now."
  type        = string

  validation {
    condition     = can(regex("^v[0-9]+\\.[0-9]+\\.[0-9]+$", var.release_tag))
    error_message = "release_tag must be a release tag, vX.Y.Z."
  }
}

variable "instance_secret" {
  description = "Production's own Convex INSTANCE_SECRET (openssl rand -hex 32, never staging's). Defines the admin key; keep it fixed."
  type        = string
  sensitive   = true
}

variable "cloudflare_account_id" {
  type      = string
  sensitive = true
}

variable "cloudflare_zone_id" {
  type      = string
  sensitive = true
}

variable "access_emails" {
  description = "The hosts: who may open the host page and SSH to the droplet. Supplied as a GitHub secret."
  type        = list(string)
  sensitive   = true
}

variable "hostname" {
  type    = string
  default = "town.newmans.dev"
}

variable "admin_hostname" {
  type    = string
  default = "town-admin.newmans.dev"
}

variable "ssh_hostname" {
  type    = string
  default = "town-ssh.newmans.dev"
}

variable "region" {
  description = "Same region as staging (nyc3: the cheapest place for these sizes, December 2026)."
  type        = string
  default     = "nyc3"
}

variable "name_prefix" {
  type    = string
  default = "newmans-town-production"
}

variable "repo_url" {
  type    = string
  default = "https://github.com/girthyRoger/ai-town-multiplayer"
}

variable "droplet_size" {
  description = "2 vCPU / 2 GiB, as staging."
  type        = string
  default     = "s-2vcpu-2gb"
}

variable "database_size" {
  description = "1 vCPU / 1 GiB, 22 connections ($15.15/month in nyc3, December 2026), as staging."
  type        = string
  default     = "db-s-1vcpu-1gb"
}

variable "ssh_key_fingerprints" {
  type    = list(string)
  default = []
}

variable "ssh_source_addresses" {
  description = "Break-glass only, e.g. [\"203.0.113.7/32\"]. Default: no inbound at all."
  type        = list(string)
  default     = []
}

variable "database_cluster_name" {
  description = "Changed only when restoring from a backup (deploy/README.md)."
  type        = string
  default     = "town-production-pg"
}

variable "database_restore" {
  description = "Create the cluster from a backup of another cluster (restore procedure in deploy/README.md). Keep it set after a restore."
  type = object({
    source_cluster_name = string
    backup_created_at   = optional(string)
  })
  default = null
}
