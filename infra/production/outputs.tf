# Production's outputs, read by the workflows and by the host (deploy/README.md).
# Descriptions: infra/modules/town/outputs.tf.

output "url" {
  value = module.town.url
}

output "admin_hostname" {
  value = module.town.admin_hostname
}

output "ssh_hostname" {
  value = module.town.ssh_hostname
}

output "art_bucket" {
  value = module.town.art_bucket
}

output "monthly_cost_estimate" {
  value = module.town.monthly_cost_estimate
}

output "diagnose_ssh_private_key" {
  value     = module.town.diagnose_ssh_private_key
  sensitive = true
}

output "droplet_id" {
  value = module.town.droplet_id
}

output "database_private_host" {
  value = module.town.database_private_host
}

output "admin_access_client_id" {
  value     = module.town.admin_access_client_id
  sensitive = true
}

output "admin_access_client_secret" {
  value     = module.town.admin_access_client_secret
  sensitive = true
}

output "access_team_domain" {
  value = module.town.access_team_domain
}

output "access_aud" {
  value = module.town.access_aud
}

output "access_list_id" {
  value = module.town.access_list_id
}

output "web_ref" {
  value = module.town.web_ref
}

output "release_tag" {
  description = "The release the spectator page is built from; the Terraform (production) workflow keeps it when given no new one."
  value       = var.release_tag
}

output "database_user" {
  value = module.town.database_user
}
