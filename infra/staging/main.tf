# Staging environment of ai-town-multiplayer on DigitalOcean (deploy/README.md is the runbook).
#
# One droplet runs the Convex backend, the spectator page and the Cloudflare tunnel connector
# and holds no data: the database is managed Postgres on the private network and Convex's files
# are in Spaces, so the droplet can be destroyed and recreated at will.

locals {
  backend_tag = "town-staging-backend"

  # Convex's S3 use cases and their buckets.
  bucket_kinds = ["exports", "snapshot-imports", "modules", "files", "search"]

  # Monthly prices in USD, shown with every plan. The droplet's comes from DigitalOcean's size
  # list; the others are list prices (Postgres: Premium Intel 1 GiB in atl1, $20.30, December 2026).
  monthly_cost = {
    droplet                  = data.digitalocean_sizes.droplet.sizes[0].price_monthly
    postgres                 = 20.30
    spaces_250gb_included    = 5.00
    cloudflare_tunnel_access = 0
  }
}

# The droplet size as DigitalOcean sells it in the region: its price, and a clear error at plan
# time if the size is not offered there (atl1 sells only Premium CPUs).
data "digitalocean_sizes" "droplet" {
  filter {
    key    = "slug"
    values = [var.droplet_size]
  }

  lifecycle {
    postcondition {
      condition     = length(self.sizes) == 1
      error_message = "DigitalOcean lists no droplet size ${var.droplet_size} (or the token cannot read sizes)."
    }
    postcondition {
      condition     = self.sizes[0].available && contains(self.sizes[0].regions, var.region)
      error_message = "Droplet size ${var.droplet_size} is not sold in ${var.region} (it is in: ${join(", ", self.sizes[0].regions)}). Sizes with 2-4 GiB sold there: ${join(", ", [for s in data.digitalocean_sizes.in_region.sizes : "${s.slug} (${s.vcpus} vCPU, ${s.memory} MiB, USD ${s.price_monthly}/month)" if s.memory >= 2048 && s.memory <= 4096])}."
    }
  }
}

# Every size sold in the region, to suggest alternatives when droplet_size is not.
data "digitalocean_sizes" "in_region" {
  filter {
    key    = "regions"
    values = [var.region]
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
