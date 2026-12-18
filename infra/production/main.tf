# Production environment of ai-town-multiplayer at town.newmans.dev (deploy/README.md,
# "Production"). Everything is defined once in infra/modules/town, shared with staging; this root
# sets production's values and holds its state. Bead town-v4u.1.
#
# Differences from staging:
# - The spectator page is public: anyone can watch the town without signing in (an ant farm).
#   Access covers only the sign-in and host pages; players use their own sign-in (town-3e9).
# - The page follows the release the backend runs (town-v4u.2): Deploy (production) pushes a
#   release's functions, and the droplet builds the page from that release's tag within minutes.
#   Only a droplet's very first build uses web_ref (main), for the minute or two until then.
# - No rate-limiting rule of its own: the zone's one Free-plan rule, created by staging, covers
#   every hostname of the zone, this one included.

module "town" {
  source = "../modules/town"

  environment          = "production"
  public_page          = true
  web_ref              = "refs/heads/main"
  page_follows_release = true

  instance_secret       = var.instance_secret
  cloudflare_account_id = var.cloudflare_account_id
  cloudflare_zone_id    = var.cloudflare_zone_id
  access_emails         = var.access_emails

  hostname       = var.hostname
  admin_hostname = var.admin_hostname
  ssh_hostname   = var.ssh_hostname

  create_rate_limit_rule = false

  region        = var.region
  name_prefix   = var.name_prefix
  repo_url      = var.repo_url
  droplet_size  = var.droplet_size
  database_size = var.database_size

  database_cluster_name = var.database_cluster_name
  database_restore      = var.database_restore

  ssh_key_fingerprints         = var.ssh_key_fingerprints
  ssh_source_addresses         = var.ssh_source_addresses
  create_otp_identity_provider = false
}

# The backend's own database user `convex` (dropped 18 Dec 2026: production connects as the
# cluster's admin user, like staging). Terraform forgets it rather than deleting it: it may own
# tables made after its grant, and nothing uses it. Delete it in the control panel when convenient.
removed {
  from = module.town.digitalocean_database_user.backend

  lifecycle {
    destroy = false
  }
}
