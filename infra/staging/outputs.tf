output "url" {
  description = "The environment, behind Cloudflare Access."
  value       = "https://${var.hostname}"
}

output "admin_hostname" {
  description = "Admin hostname: the backend as TCP behind Access (service token only), via cloudflared access tcp."
  value       = var.admin_hostname
}

output "monthly_cost_estimate" {
  description = "Rough monthly cost in USD (list prices, December 2026)."
  value = format(
    "about $%.2f/month: droplet $%.2f + managed Postgres $%.2f + Spaces $%.2f + Cloudflare Tunnel and Access (free plan, up to 50 users) $0",
    sum(values(local.monthly_cost)),
    local.monthly_cost.droplet_s_2vcpu_2gb,
    local.monthly_cost.postgres_db_s_1vcpu_1gb,
    local.monthly_cost.spaces_250gb_included,
  )
}

output "droplet_id" {
  description = "The backend droplet."
  value       = digitalocean_droplet.backend.id
}

output "database_private_host" {
  description = "Private hostname of the managed Postgres cluster (reachable only from the backend droplet)."
  value       = digitalocean_database_cluster.pg.private_host
}

output "access_client_id" {
  description = "Cloudflare Access service token id, for CI, test agents and admin access (CF-Access-Client-Id)."
  value       = cloudflare_zero_trust_access_service_token.ci.client_id
  sensitive   = true
}

output "access_client_secret" {
  description = "Cloudflare Access service token secret (CF-Access-Client-Secret)."
  value       = cloudflare_zero_trust_access_service_token.ci.client_secret
  sensitive   = true
}
