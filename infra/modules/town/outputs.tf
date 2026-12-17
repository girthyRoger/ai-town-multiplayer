output "url" {
  description = "The environment's public address."
  value       = "https://${var.hostname}"
}

output "admin_hostname" {
  description = "Admin hostname: the backend as TCP behind Access (service token only), via cloudflared access tcp."
  value       = var.admin_hostname
}

output "art_bucket" {
  description = "Private bucket for the art pack zip (deploy/README.md, \"Art pack\"); the droplet reads it on every web build."
  value       = digitalocean_spaces_bucket.art.name
}

output "monthly_cost_estimate" {
  description = "Rough monthly cost in USD (the droplet's price from DigitalOcean, the rest list prices)."
  value = format(
    "about $%.2f/month: droplet $%.2f + managed Postgres $%.2f + Spaces $%.2f + Cloudflare Tunnel and Access (free plan, up to 50 users) $0",
    sum(values(local.monthly_cost)),
    local.monthly_cost.droplet,
    local.monthly_cost.postgres,
    local.monthly_cost.spaces_250gb_included,
  )
}

output "ssh_hostname" {
  description = "SSH hostname (through the tunnel, behind Access): browser SSH for people, the Diagnose workflow for CI."
  value       = var.ssh_hostname
}

output "diagnose_ssh_private_key" {
  description = "CI's SSH key for the Diagnose workflow; on the droplet it can only run town-diagnose."
  value       = tls_private_key.diagnose.private_key_openssh
  sensitive   = true
}

output "droplet_id" {
  description = "The backend droplet."
  value       = digitalocean_droplet.backend.id
}

output "database_private_host" {
  description = "Private hostname of the managed Postgres cluster (reachable only from the backend droplet)."
  value       = digitalocean_database_cluster.pg.private_host
}

output "players_access_client_id" {
  description = "Players' service token id (public hostname only; staging only, null in production): CI's spectator-page check, as TOWN_ACCESS_CLIENT_ID."
  value       = one(cloudflare_zero_trust_access_service_token.players[*].client_id)
  sensitive   = true
}

output "players_access_client_secret" {
  description = "Players' service token secret (public hostname only; staging only, null in production), as TOWN_ACCESS_CLIENT_SECRET."
  value       = one(cloudflare_zero_trust_access_service_token.players[*].client_secret)
  sensitive   = true
}

output "admin_access_client_id" {
  description = "Admin service token id (admin hostname only): deploys and admin, as TUNNEL_SERVICE_TOKEN_ID for cloudflared."
  value       = cloudflare_zero_trust_access_service_token.admin.client_id
  sensitive   = true
}

output "admin_access_client_secret" {
  description = "Admin service token secret (admin hostname only), as TUNNEL_SERVICE_TOKEN_SECRET for cloudflared."
  value       = cloudflare_zero_trust_access_service_token.admin.client_secret
  sensitive   = true
}

# Sign-in settings the deploy gives the backend (`npx convex env set`, deploy.yml; bead town-3e9).
output "access_team_domain" {
  description = "The Cloudflare Access team domain that signs the pages' tokens (ACCESS_TEAM_DOMAIN)."
  value       = "https://${data.cloudflare_zero_trust_organization.this.auth_domain}"
}

output "access_aud" {
  description = "The Access application audience tag of the sign-in and host pages (ACCESS_AUD)."
  value       = cloudflare_zero_trust_access_application.town.aud
}

output "access_list_id" {
  description = "The Access list of approved players the town keeps in step (ACCESS_LIST_ID)."
  value       = cloudflare_zero_trust_list.approved.id
}

output "web_ref" {
  description = "The git ref the spectator page is built from (a branch on staging, a release tag on production)."
  value       = var.web_ref
}

output "database_user" {
  description = "The database user the backend connects as."
  value       = local.database_user
}
