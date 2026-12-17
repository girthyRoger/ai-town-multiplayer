# Staging's resources were defined in this root until the shared module (infra/modules/town,
# bead town-v4u.1). These blocks tell Terraform they moved, so it renames its records instead of
# deleting and recreating anything. Keep them: they cost nothing and protect any old state.

moved {
  from = random_bytes.tunnel_secret
  to   = module.town.random_bytes.tunnel_secret
}

moved {
  from = cloudflare_zero_trust_tunnel_cloudflared.town
  to   = module.town.cloudflare_zero_trust_tunnel_cloudflared.town
}

moved {
  from = cloudflare_zero_trust_tunnel_cloudflared_config.town
  to   = module.town.cloudflare_zero_trust_tunnel_cloudflared_config.town
}

moved {
  from = cloudflare_dns_record.town
  to   = module.town.cloudflare_dns_record.town
}

moved {
  from = cloudflare_zero_trust_access_identity_provider.otp
  to   = module.town.cloudflare_zero_trust_access_identity_provider.otp
}

moved {
  from = cloudflare_zero_trust_access_service_token.players
  to   = module.town.cloudflare_zero_trust_access_service_token.players[0]
}

moved {
  from = cloudflare_zero_trust_access_service_token.admin
  to   = module.town.cloudflare_zero_trust_access_service_token.admin
}

moved {
  from = cloudflare_zero_trust_access_policy.people
  to   = module.town.cloudflare_zero_trust_access_policy.people
}

moved {
  from = cloudflare_zero_trust_list.approved
  to   = module.town.cloudflare_zero_trust_list.approved
}

moved {
  from = cloudflare_zero_trust_access_policy.approved_players
  to   = module.town.cloudflare_zero_trust_access_policy.approved_players
}

moved {
  from = cloudflare_zero_trust_access_policy.cli_bypass
  to   = module.town.cloudflare_zero_trust_access_policy.cli_bypass[0]
}

moved {
  from = cloudflare_zero_trust_access_policy.players_token
  to   = module.town.cloudflare_zero_trust_access_policy.players_token[0]
}

moved {
  from = cloudflare_zero_trust_access_policy.admin_token
  to   = module.town.cloudflare_zero_trust_access_policy.admin_token
}

moved {
  from = cloudflare_zero_trust_access_application.town
  to   = module.town.cloudflare_zero_trust_access_application.town
}

moved {
  from = cloudflare_zero_trust_access_application.cli
  to   = module.town.cloudflare_zero_trust_access_application.cli[0]
}

moved {
  from = cloudflare_zero_trust_access_application.admin
  to   = module.town.cloudflare_zero_trust_access_application.admin
}

moved {
  from = cloudflare_zero_trust_access_application.ssh
  to   = module.town.cloudflare_zero_trust_access_application.ssh
}

moved {
  from = cloudflare_zero_trust_access_short_lived_certificate.ssh
  to   = module.town.cloudflare_zero_trust_access_short_lived_certificate.ssh
}

moved {
  from = cloudflare_ruleset.rate_limit
  to   = module.town.cloudflare_ruleset.rate_limit
}

moved {
  from = digitalocean_database_cluster.pg
  to   = module.town.digitalocean_database_cluster.pg
}

moved {
  from = digitalocean_database_db.convex
  to   = module.town.digitalocean_database_db.convex
}

moved {
  from = digitalocean_database_firewall.pg
  to   = module.town.digitalocean_database_firewall.pg
}

moved {
  from = digitalocean_droplet.backend
  to   = module.town.digitalocean_droplet.backend
}

moved {
  from = tls_private_key.diagnose
  to   = module.town.tls_private_key.diagnose
}

moved {
  from = digitalocean_firewall.backend
  to   = module.town.digitalocean_firewall.backend
}

moved {
  from = digitalocean_project.town
  to   = module.town.digitalocean_project.town
}

moved {
  from = digitalocean_vpc.town
  to   = module.town.digitalocean_vpc.town
}

moved {
  from = digitalocean_tag.backend
  to   = module.town.digitalocean_tag.backend
}

moved {
  from = digitalocean_spaces_bucket.convex
  to   = module.town.digitalocean_spaces_bucket.convex
}

moved {
  from = digitalocean_spaces_bucket.art
  to   = module.town.digitalocean_spaces_bucket.art
}

moved {
  from = digitalocean_spaces_key.backend
  to   = module.town.digitalocean_spaces_key.backend
}
