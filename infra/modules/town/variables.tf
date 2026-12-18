# Inputs of one town environment. The roots (infra/staging, infra/production) set them; secrets
# and account identifiers come from GitHub secrets as TF_VAR_* in the Terraform workflows. Never
# put real values in this repository.

variable "environment" {
  description = "Environment name, used in every resource's name: staging or production."
  type        = string

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "public_page" {
  description = "true: anyone may watch the spectator page, and only the sign-in and host pages (/login, /host) are behind Access. false: the whole public hostname is behind Access except the town CLI's paths (staging, bead town-88g)."
  type        = bool
}

variable "web_ref" {
  description = "Git ref the droplet builds the spectator page from and follows: a branch (refs/heads/main, staging) or a release tag (refs/tags/vX.Y.Z, production)."
  type        = string

  validation {
    condition     = can(regex("^refs/(heads/[A-Za-z0-9][A-Za-z0-9._/-]*|tags/v[0-9]+\\.[0-9]+\\.[0-9]+)$", var.web_ref))
    error_message = "web_ref must be refs/heads/<branch> or refs/tags/vX.Y.Z."
  }
}

variable "page_follows_release" {
  description = "Production (town-v4u.2): after the droplet's first build from web_ref, the spectator page follows the release the backend runs (tag v<SERVER_VERSION>) instead of web_ref."
  type        = bool
  default     = false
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
  description = "The hosts: email addresses Cloudflare Access lets in with a one-time PIN, and who may SSH to the droplet. Supplied as a GitHub secret."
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
}

variable "admin_hostname" {
  description = "Admin hostname (one level under the zone, so Universal SSL covers it): the backend as TCP, service token only."
  type        = string
}

variable "ssh_hostname" {
  description = "SSH hostname, for debugging the droplet: through the tunnel, behind Access (browser SSH for people, the admin token for CI)."
  type        = string
}

variable "create_rate_limit_rule" {
  description = "Create the zone's rate-limiting rule. The Free plan allows one per zone and it covers every hostname, so only one environment creates it (staging)."
  type        = bool
}

variable "rate_limit_requests_per_10s" {
  description = "Requests per IP per 10 s to /api/ and /auth/ paths before Cloudflare blocks that IP for 10 s."
  type        = number
  default     = 150
}

variable "region" {
  description = "DigitalOcean region for the droplet, database and Spaces."
  type        = string
}

variable "name_prefix" {
  description = "Prefix of the Spaces bucket and key names (bucket names are global)."
  type        = string
}

variable "repo_url" {
  description = "Public repository the server clones and follows."
  type        = string
}

variable "droplet_size" {
  description = "Droplet size slug for the backend server. The plan checks it is sold in the region and, if not, lists the sizes that are."
  type        = string
}

variable "database_size" {
  description = "Managed Postgres size slug (update local.monthly_cost if you change it)."
  type        = string
}

variable "database_cluster_name" {
  description = "Name of the managed Postgres cluster. Changed only when restoring from a backup (deploy/README.md)."
  type        = string
}

variable "database_restore" {
  description = "Create the cluster from a backup of another cluster (restore procedure in deploy/README.md). Keep it set after a restore."
  type = object({
    source_cluster_name = string
    backup_created_at   = optional(string)
  })
  default = null
}

variable "dedicated_database_user" {
  description = "true: the backend connects as its own database user (convex), not the cluster's admin user. The user needs one grant, run once per cluster by the host (deploy/README.md, 'The backend's database user')."
  type        = bool
  default     = false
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
  description = "Create the one-time PIN login method. An account can have only one; the shared account already has one, so this is false."
  type        = bool
  default     = false
}
