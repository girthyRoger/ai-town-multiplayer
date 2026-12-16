# One environment of ai-town-multiplayer (staging or production) on DigitalOcean and Cloudflare
# (deploy/README.md is the runbook). infra/staging and infra/production call this module.
#
# One droplet runs the Convex backend, the spectator page and the Cloudflare tunnel connector
# and holds no data: the database is managed Postgres on the private network and Convex's files
# are in Spaces, so the droplet can be destroyed and recreated at will.

locals {
  # town-staging, town-production: every resource's name, so the two never collide.
  name        = "town-${var.environment}"
  backend_tag = "${local.name}-backend"

  # Convex's S3 use cases and their buckets.
  bucket_kinds = ["exports", "snapshot-imports", "modules", "files", "search"]

  # Monthly prices in USD, shown with every plan. The droplet's comes from DigitalOcean's size
  # list; the others are list prices (December 2026).
  monthly_cost = {
    droplet                  = data.digitalocean_sizes.droplet.sizes[0].price_monthly
    postgres                 = 15.15
    spaces_250gb_included    = 5.00
    cloudflare_tunnel_access = 0
  }
}

# The droplet size as DigitalOcean sells it in the region: its price, and a clear error at plan
# time, listing the sizes the region does sell, if it is not offered there.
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
  name        = local.name
  description = "ai-town-multiplayer ${var.environment}, managed by Terraform in infra/${var.environment}"
  purpose     = "Web Application"
  environment = title(var.environment)
  resources = concat(
    [digitalocean_droplet.backend.urn, digitalocean_database_cluster.pg.urn],
    [for b in digitalocean_spaces_bucket.convex : b.urn],
    [digitalocean_spaces_bucket.art.urn],
  )
}

resource "digitalocean_vpc" "town" {
  name   = local.name
  region = var.region
}

resource "digitalocean_tag" "backend" {
  name = local.backend_tag
}
