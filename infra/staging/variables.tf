# Inputs. Secrets and account identifiers come from GitHub secrets as TF_VAR_* in
# .github/workflows/terraform.yml; never put real values in this repository.

variable "staging_branch" {
  description = "Branch the staging droplet runs and follows (GitHub flow: main)."
  type        = string
  default     = "main"

  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9._/-]*$", var.staging_branch))
    error_message = "staging_branch must be a branch name, e.g. main."
  }
}

variable "instance_secret" {
  description = "Convex INSTANCE_SECRET (openssl rand -hex 32). Defines the admin key; keep it fixed."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^[0-9a-f]{64}$", var.instance_secret))
    error_message = "instance_secret must be 64 lowercase hex characters (openssl rand -hex 32)."
  }
}

variable "cloudflare_account_id" {
  description = "Cloudflare account that owns the zone (sensitive so plans never print it)."
  type        = string
  sensitive   = true
}

variable "cloudflare_zone_id" {
  description = "Cloudflare zone of the domain (sensitive so plans never print it)."
  type        = string
  sensitive   = true
}

variable "access_emails" {
  description = "Email addresses Cloudflare Access lets in (one-time PIN). Supplied as a GitHub secret."
  type        = list(string)
  sensitive   = true

  validation {
    condition     = length(var.access_emails) > 0
    error_message = "access_emails needs at least one address."
  }
}

variable "hostname" {
  description = "Public hostname of the environment, in the Cloudflare zone."
  type        = string
  default     = "staging.newmans.dev"
}

variable "admin_hostname" {
  description = "Admin hostname (one level under the zone, so Universal SSL covers it): the backend as TCP, service token only."
  type        = string
  default     = "staging-admin.newmans.dev"
}

variable "ssh_hostname" {
  description = "SSH hostname, for debugging the droplet: through the tunnel, behind Access (browser SSH for people, the admin token for CI)."
  type        = string
  default     = "staging-ssh.newmans.dev"
}

variable "create_rate_limit_rule" {
  description = "Create the zone's rate-limiting rule. Set false if the zone already has a rate-limiting ruleset."
  type        = bool
  default     = true
}

variable "rate_limit_requests_per_10s" {
  description = "Requests per IP per 10 s to /api/ paths before Cloudflare blocks that IP for 10 s."
  type        = number
  default     = 150
}

variable "region" {
  description = "DigitalOcean region for the droplet, database and Spaces. nyc3 rather than atl1 (nearer the host): atl1 sells only the pricier Premium and v5 sizes (about $58/month against $38 for the same spec, December 2026). The state bucket's endpoint is set separately, in versions.tf."
  type        = string
  default     = "nyc3"
}

variable "name_prefix" {
  description = "Prefix of the Spaces bucket names (bucket names are global, so make it yours)."
  type        = string
  default     = "newmans-town-staging"
}

variable "repo_url" {
  description = "Public repository the server clones and follows."
  type        = string
  default     = "https://github.com/girthyRoger/ai-town-multiplayer"
}

variable "droplet_size" {
  description = "Droplet size slug for the backend server (2 vCPU / 2 GiB). The plan checks it is sold in the region and, if not, lists the sizes that are."
  type        = string
  default     = "s-2vcpu-2gb"
}

variable "database_size" {
  description = "Managed Postgres size slug: 1 vCPU / 1 GiB, 22 connections ($15.15/month in nyc3, December 2026; update local.monthly_cost if you change it)."
  type        = string
  default     = "db-s-1vcpu-1gb"
}

variable "ssh_key_fingerprints" {
  description = "SSH keys (fingerprints or ids in the DigitalOcean account) installed for root. Optional."
  type        = list(string)
  default     = []
}

variable "ssh_source_addresses" {
  description = "Break-glass only: addresses allowed to SSH in (e.g. [\"203.0.113.7/32\"]). Default: no inbound at all."
  type        = list(string)
  default     = []
}

variable "create_otp_identity_provider" {
  description = "Create the one-time PIN login method. The account already has one (set up by hand, 2026-12-14), and an account can have only one, so this is false; set true only for an account without one."
  type        = bool
  default     = false
}

variable "database_cluster_name" {
  description = "Name of the managed Postgres cluster. Changed only when restoring from a backup (deploy/README.md)."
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
