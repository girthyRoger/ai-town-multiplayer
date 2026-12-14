# Staging environment of ai-town-multiplayer on DigitalOcean (deploy/README.md is the runbook).
#
# One droplet runs the Convex backend, the spectator page and the Cloudflare tunnel connector
# and holds no data: the database is managed Postgres on the private network and Convex's files
# are in Spaces, so the droplet can be destroyed and recreated at will.

locals {
  backend_tag = "town-staging-backend"

  # Convex's S3 use cases and their buckets.
  bucket_kinds = ["exports", "snapshot-imports", "modules", "files", "search"]

  # Rough monthly prices in USD (December 2026), shown with every plan.
  monthly_cost = {
    droplet_s_2vcpu_2gb      = 18.00
    postgres_db_s_1vcpu_1gb  = 15.15
    spaces_250gb_included    = 5.00
    cloudflare_tunnel_access = 0
  }
}

resource "digitalocean_project" "town" {
  name        = "town-staging"
  description = "ai-town-multiplayer staging, managed by Terraform in infra/staging"
  purpose     = "Web Application"
  environment = "Staging"
  resources = concat(
    [digitalocean_droplet.backend.urn, digitalocean_database_cluster.pg.urn],
    [for b in digitalocean_spaces_bucket.convex : b.urn],
  )
}

resource "digitalocean_vpc" "town" {
  name   = "town-staging"
  region = var.region
}

resource "digitalocean_tag" "backend" {
  name = local.backend_tag
}
