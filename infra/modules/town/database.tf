# Managed Postgres on the private network. All town data lives here; DigitalOcean keeps daily
# backups for 7 days with point-in-time recovery. Only the backend droplet (by tag) can connect.

resource "digitalocean_database_cluster" "pg" {
  name                 = var.database_cluster_name
  engine               = "pg"
  version              = "17"
  size                 = var.database_size
  region               = var.region
  node_count           = 1
  private_network_uuid = digitalocean_vpc.town.id

  maintenance_window {
    day  = "sunday"
    hour = "08:00"
  }

  # Restore procedure: deploy/README.md, "Restoring the database".
  dynamic "backup_restore" {
    for_each = var.database_restore == null ? [] : [var.database_restore]
    content {
      database_name     = backup_restore.value.source_cluster_name
      backup_created_at = backup_restore.value.backup_created_at
    }
  }

  lifecycle {
    prevent_destroy = true
  }
}

# The database Convex uses: INSTANCE_NAME (convex-self-hosted) with "-" turned into "_".
# A cluster restored from a backup already has it.
resource "digitalocean_database_db" "convex" {
  count      = var.database_restore == null ? 1 : 0
  cluster_id = digitalocean_database_cluster.pg.id
  name       = "convex_self_hosted"
}

# The backend's own database user (dedicated_database_user; production). Creating it is all the
# DigitalOcean API can do: Postgres 15 and later give a new user no right to create tables in the
# public schema, and only a connection from inside the private network can grant it. The host runs
# that grant once per cluster (deploy/README.md, "The backend's database user"); a restored cluster
# keeps it. Until then the backend cannot create its tables and keeps restarting.
resource "digitalocean_database_user" "backend" {
  count      = var.dedicated_database_user ? 1 : 0
  cluster_id = digitalocean_database_cluster.pg.id
  name       = "convex"
}

resource "digitalocean_database_firewall" "pg" {
  cluster_id = digitalocean_database_cluster.pg.id

  rule {
    type  = "tag"
    value = digitalocean_tag.backend.name
  }
}

data "digitalocean_database_ca" "pg" {
  cluster_id = digitalocean_database_cluster.pg.id
}
