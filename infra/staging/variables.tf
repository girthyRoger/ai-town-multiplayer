# Staging's inputs. Secrets and account identifiers come from GitHub secrets as TF_VAR_* in
# .github/workflows/terraform.yml; never put real values in this repository. What each setting
# does: infra/modules/town/variables.tf.

variable "staging_branch" {
  description = "Branch the staging droplet runs and follows (GitHub flow: main)."
  type        = string
  default     = "main"
}

variable "instance_secret" {
  description = "Convex INSTANCE_SECRET (openssl rand -hex 32). Defines the admin key; keep it fixed."
  type        = string
  sensitive   = true
}

variable "cloudflare_account_id" {
  description = "Cloudflare account that owns the zone."
  type        = string
  sensitive   = true
}

variable "cloudflare_zone_id" {
  description = "Cloudflare zone of the domain."
  type        = string
  sensitive   = true
}

variable "access_emails" {
  description = "Email addresses Cloudflare Access lets in (one-time PIN). Supplied as a GitHub secret."
  type        = list(string)
  sensitive   = true
}

variable "hostname" {
  type    = string
  default = "staging.newmans.dev"
}

variable "admin_hostname" {
  type    = string
  default = "staging-admin.newmans.dev"
}

variable "ssh_hostname" {
  type    = string
  default = "staging-ssh.newmans.dev"
}

variable "create_rate_limit_rule" {
  description = "Create the zone's rate-limiting rule (the Free plan allows one; staging owns it). Set false if the zone already has a rate-limiting ruleset."
  type        = bool
  default     = true
}

variable "rate_limit_requests_per_10s" {
  type    = number
  default = 150
}

variable "region" {
  description = "nyc3 rather than atl1 (nearer the host): atl1 sells only the pricier Premium and v5 sizes (about $58/month against $38 for the same spec, December 2026). The state bucket's endpoint is set separately, in versions.tf."
  type        = string
  default     = "nyc3"
}

variable "name_prefix" {
  type    = string
  default = "newmans-town-staging"
}

variable "repo_url" {
  type    = string
  default = "https://github.com/girthyRoger/ai-town-multiplayer"
}

variable "droplet_size" {
  description = "2 vCPU / 2 GiB."
  type        = string
  default     = "s-2vcpu-2gb"
}

variable "database_size" {
  description = "1 vCPU / 1 GiB, 22 connections ($15.15/month in nyc3, December 2026)."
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

variable "create_otp_identity_provider" {
  description = "The account already has a one-time PIN login method (set up by hand, 2026-12-14), and an account can have only one."
  type        = bool
  default     = false
}

variable "database_cluster_name" {
  description = "Changed only when restoring from a backup (deploy/README.md)."
  type        = string
  default     = "town-staging-pg"
}

variable "database_restore" {
  description = "Create the cluster from a backup of another cluster (restore procedure in deploy/README.md). Keep it set after a restore."
  type = object({
    source_cluster_name = string
    backup_created_at   = optional(string)
  })
  default = null
}
