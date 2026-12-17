# Staging environment of ai-town-multiplayer (deploy/README.md is the runbook). Everything is
# defined once in infra/modules/town, shared with production; this root sets staging's values and
# holds its state. Staging follows main and is private: the whole public hostname is behind
# Cloudflare Access except the town CLI's paths (bead town-88g).

module "town" {
  source = "../modules/town"

  environment = "staging"
  public_page = false
  web_ref     = "refs/heads/${var.staging_branch}"

  instance_secret       = var.instance_secret
  cloudflare_account_id = var.cloudflare_account_id
  cloudflare_zone_id    = var.cloudflare_zone_id
  access_emails         = var.access_emails

  hostname       = var.hostname
  admin_hostname = var.admin_hostname
  ssh_hostname   = var.ssh_hostname

  # The zone's one Free-plan rate-limiting rule lives here and covers every hostname of the zone,
  # production's included.
  create_rate_limit_rule      = var.create_rate_limit_rule
  rate_limit_requests_per_10s = var.rate_limit_requests_per_10s

  region        = var.region
  name_prefix   = var.name_prefix
  repo_url      = var.repo_url
  droplet_size  = var.droplet_size
  database_size = var.database_size

  database_cluster_name = var.database_cluster_name
  database_restore      = var.database_restore

  ssh_key_fingerprints         = var.ssh_key_fingerprints
  ssh_source_addresses         = var.ssh_source_addresses
  create_otp_identity_provider = var.create_otp_identity_provider
}
