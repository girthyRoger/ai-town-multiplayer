# The backend server: Convex backend, spectator page and tunnel connector in Docker Compose.
# It holds no data, so replacing it (any change to user_data does) loses nothing.

locals {
  # The backend's own user (production) or the cluster's admin user (staging).
  database_user     = var.dedicated_database_user ? digitalocean_database_user.backend[0].name : digitalocean_database_cluster.pg.user
  database_password = var.dedicated_database_user ? digitalocean_database_user.backend[0].password : digitalocean_database_cluster.pg.password

  postgres_url = format(
    "postgresql://%s:%s@%s:%d",
    local.database_user,
    urlencode(local.database_password),
    digitalocean_database_cluster.pg.private_host,
    digitalocean_database_cluster.pg.port,
  )

  # Variables for /opt/town/docker-compose.yml (deploy/docker-compose.prod.yml; see
  # deploy/.env.example). Single quotes: Compose takes the values literally.
  compose_env = <<-EOT
    # Written by Terraform (infra/modules/town/droplet.tf, ${var.environment}). Secrets: never print or copy this file.
    PUBLIC_HOST='${var.hostname}'
    INSTANCE_SECRET='${var.instance_secret}'
    POSTGRES_URL='${local.postgres_url}'
    S3_ENDPOINT_URL='https://${var.region}.digitaloceanspaces.com'
    S3_BUCKET_PREFIX='${var.name_prefix}'
    ART_BUCKET='${digitalocean_spaces_bucket.art.name}'
    S3_ACCESS_KEY_ID='${digitalocean_spaces_key.backend.access_key}'
    S3_SECRET_ACCESS_KEY='${digitalocean_spaces_key.backend.secret_key}'
    TUNNEL_TOKEN='${local.tunnel_token}'
    WEB_BUILD_CONTEXT='/opt/town/src'
    PG_CA_HOST_FILE='/opt/town/pg-ca.pem'
  EOT

  # Read by the bootstrap and update scripts.
  town_conf = <<-EOT
    REPO_URL='${var.repo_url}'
    WEB_REF='${var.web_ref}'
  EOT

  # Staging's page follows web_ref; production's follows the release the backend runs (town-v4u.2).
  update_web = var.page_follows_release ? file("${path.module}/files/town-update-web-release.sh") : file("${path.module}/files/town-update-web.sh")

  # Scripts are stored with LF in git; strip CR in case of a Windows checkout.
  server_files = [
    { path = "/opt/town/docker-compose.yml", mode = "0644", content = file("${path.module}/../../../deploy/docker-compose.prod.yml") },
    { path = "/opt/town/.env", mode = "0600", content = local.compose_env },
    { path = "/opt/town/town.conf", mode = "0644", content = local.town_conf },
    { path = "/opt/town/pg-ca.pem", mode = "0644", content = data.digitalocean_database_ca.pg.certificate },
    { path = "/usr/local/sbin/town-bootstrap", mode = "0755", content = file("${path.module}/files/town-bootstrap.sh") },
    { path = "/usr/local/sbin/town-compose", mode = "0755", content = file("${path.module}/files/town-compose.sh") },
    { path = "/usr/local/sbin/town-update-web", mode = "0755", content = local.update_web },
    { path = "/usr/local/sbin/town-fetch-art", mode = "0755", content = file("${path.module}/files/town-fetch-art.sh") },
    { path = "/etc/systemd/system/town-update-web.service", mode = "0644", content = file("${path.module}/files/town-update-web.service") },
    { path = "/etc/systemd/system/town-update-web.timer", mode = "0644", content = file("${path.module}/files/town-update-web.timer") },
    { path = "/usr/local/sbin/town-diagnose", mode = "0755", content = file("${path.module}/files/town-diagnose.sh") },
    { path = "/etc/ssh/sshd_config.d/10-town.conf", mode = "0644", content = file("${path.module}/files/sshd-town.conf") },
    { path = "/etc/ssh/town-access-ca.pub", mode = "0644", content = "${cloudflare_zero_trust_access_short_lived_certificate.ssh.public_key}\n" },
    { path = "/etc/ssh/town-principals/town", mode = "0644", content = local.ssh_principals },
  ]

  # Cloudflare's short-lived certificates name the person by the part of their email before the @.
  ssh_principals = join("", [for email in var.access_emails : "${split("@", email)[0]}\n"])

  cloud_init = templatefile("${path.module}/cloud-init.yaml.tftpl", {
    files               = [for f in local.server_files : merge(f, { content = replace(f.content, "\r\n", "\n") })]
    diagnose_public_key = trimspace(tls_private_key.diagnose.public_key_openssh)
  })
}

resource "digitalocean_droplet" "backend" {
  name       = "${local.name}-backend"
  region     = var.region
  size       = var.droplet_size
  image      = "ubuntu-24-04-x64"
  vpc_uuid   = digitalocean_vpc.town.id
  tags       = [digitalocean_tag.backend.id]
  monitoring = true
  backups    = false
  # Off: it holds no data, and with it on the provider waits about a minute for the shutdown,
  # times out and fails the apply while DigitalOcean deletes the droplet anyway (twice on
  # 2026-12-14). Power-off deletion is immediate.
  graceful_shutdown = false
  ssh_keys          = var.ssh_key_fingerprints
  user_data         = local.cloud_init

  # The database, its firewall rule and the tunnel's routes exist before the backend boots.
  depends_on = [
    digitalocean_database_db.convex,
    digitalocean_database_user.backend,
    digitalocean_database_firewall.pg,
    cloudflare_zero_trust_tunnel_cloudflared_config.town,
  ]
}

# CI's key for the "Diagnose" workflow. On the droplet it can only run town-diagnose. The
# private half lives in the Terraform state (a sensitive output), like the other generated secrets.
resource "tls_private_key" "diagnose" {
  algorithm = "ED25519"
}

# No inbound traffic at all: the tunnel connects outwards (SSH too, see cloudflare.tf). ssh_source_addresses is for break-glass
# debugging only and is empty by default.
resource "digitalocean_firewall" "backend" {
  name = "${local.name}-backend"
  tags = [digitalocean_tag.backend.id]

  dynamic "inbound_rule" {
    for_each = length(var.ssh_source_addresses) > 0 ? [1] : []
    content {
      protocol         = "tcp"
      port_range       = "22"
      source_addresses = var.ssh_source_addresses
    }
  }

  outbound_rule {
    protocol              = "tcp"
    port_range            = "1-65535"
    destination_addresses = ["0.0.0.0/0", "::/0"]
  }

  outbound_rule {
    protocol              = "udp"
    port_range            = "1-65535"
    destination_addresses = ["0.0.0.0/0", "::/0"]
  }

  outbound_rule {
    protocol              = "icmp"
    destination_addresses = ["0.0.0.0/0", "::/0"]
  }
}
