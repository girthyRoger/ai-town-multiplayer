# Convex's file storage, module storage, exports, imports and search indexes, in private Spaces
# buckets. force_destroy stays false: Terraform never deletes a bucket that still holds files.
# prevent_destroy: they hold the environment's data, so a plan that would delete or replace one
# fails instead (staging applies automatically on merge into main: .github/workflows/terraform.yml).

resource "digitalocean_spaces_bucket" "convex" {
  for_each = toset(local.bucket_kinds)

  name          = "${var.name_prefix}-${each.key}"
  region        = var.region
  acl           = "private"
  force_destroy = false

  lifecycle {
    prevent_destroy = true
  }
}

# The Tiny Farm RPG art pack (licensed for use, never redistribution), uploaded once by the host
# (deploy/README.md, "Art pack"). Every web build on the droplet fetches it with the backend's key
# (files/town-fetch-art.sh) and ships only the PNGs built from it. Protected like the others: a
# plan that deletes or replaces it waits for the host's approval (.github/scripts/plan-summary.sh).
resource "digitalocean_spaces_bucket" "art" {
  name          = "${var.name_prefix}-art"
  region        = var.region
  acl           = "private"
  force_destroy = false

  lifecycle {
    prevent_destroy = true
  }
}

# The backend's own key: read and write on exactly Convex's buckets, read only on the art bucket,
# nothing else.
resource "digitalocean_spaces_key" "backend" {
  name = "${var.name_prefix}-backend"

  dynamic "grant" {
    for_each = digitalocean_spaces_bucket.convex
    content {
      bucket     = grant.value.name
      permission = "readwrite"
    }
  }

  grant {
    bucket     = digitalocean_spaces_bucket.art.name
    permission = "read"
  }
}
