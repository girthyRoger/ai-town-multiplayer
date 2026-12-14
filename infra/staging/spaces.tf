# Convex's file storage, module storage, exports, imports and search indexes, in private Spaces
# buckets. force_destroy stays false: Terraform never deletes a bucket that still holds files.

resource "digitalocean_spaces_bucket" "convex" {
  for_each = toset(local.bucket_kinds)

  name          = "${var.name_prefix}-${each.key}"
  region        = var.region
  acl           = "private"
  force_destroy = false
}

# The backend's own key: read and write on exactly these buckets, nothing else.
resource "digitalocean_spaces_key" "backend" {
  name = "${var.name_prefix}-backend"

  dynamic "grant" {
    for_each = digitalocean_spaces_bucket.convex
    content {
      bucket     = grant.value.name
      permission = "readwrite"
    }
  }
}
