# The only way in: a Cloudflare tunnel (outbound from the droplet) behind Cloudflare Access.
# People log in with a one-time PIN sent to an allowed email; CI and test agents use a service
# token (deploy/access-proxy.mjs adds it). The Convex dashboard is not deployed at all.

locals {
  # Convex backend paths; everything else on the hostname is the spectator page.
  backend_paths = "^/(api|http|version|instance_name|instance_version|\\.well-known)(/|$)"
}

resource "random_bytes" "tunnel_secret" {
  length = 32
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "town" {
  account_id    = var.cloudflare_account_id
  name          = "town-staging"
  config_src    = "cloudflare"
  tunnel_secret = random_bytes.tunnel_secret.base64
}

data "cloudflare_zero_trust_tunnel_cloudflared_token" "town" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.town.id
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "town" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.town.id

  config = {
    ingress = [
      {
        hostname = var.hostname
        path     = local.backend_paths
        service  = "http://backend:3210"
      },
      {
        hostname = var.hostname
        service  = "http://web:8080"
      },
      {
        service = "http_status:404"
      },
    ]
  }
}

resource "cloudflare_dns_record" "town" {
  zone_id = var.cloudflare_zone_id
  name    = var.hostname
  type    = "CNAME"
  content = "${cloudflare_zero_trust_tunnel_cloudflared.town.id}.cfargotunnel.com"
  proxied = true
  ttl     = 1
  comment = "town staging tunnel (Terraform: infra/staging)"
}

# An account can have only one one-time PIN login method: set create_otp_identity_provider = false
# if it already has one (Access then offers every login method the account has).
resource "cloudflare_zero_trust_access_identity_provider" "otp" {
  count = var.create_otp_identity_provider ? 1 : 0

  account_id = var.cloudflare_account_id
  name       = "One-time PIN"
  type       = "onetimepin"
  config     = {}
}

resource "cloudflare_zero_trust_access_service_token" "ci" {
  account_id = var.cloudflare_account_id
  name       = "town-staging-ci"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_policy" "people" {
  account_id       = var.cloudflare_account_id
  name             = "town-staging: allowed people"
  decision         = "allow"
  include          = [for email in var.access_emails : { email = { email = email } }]
  session_duration = "24h"
}

resource "cloudflare_zero_trust_access_policy" "ci" {
  account_id = var.cloudflare_account_id
  name       = "town-staging: CI and test agents"
  decision   = "non_identity"
  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.ci.id } },
  ]
}

resource "cloudflare_zero_trust_access_application" "town" {
  account_id                = var.cloudflare_account_id
  name                      = "town-staging"
  type                      = "self_hosted"
  domain                    = var.hostname
  destinations              = [{ type = "public", uri = var.hostname }]
  session_duration          = "24h"
  app_launcher_visible      = false
  service_auth_401_redirect = true
  allowed_idps              = var.create_otp_identity_provider ? [cloudflare_zero_trust_access_identity_provider.otp[0].id] : null
  auto_redirect_to_identity = var.create_otp_identity_provider

  policies = [
    { id = cloudflare_zero_trust_access_policy.people.id, precedence = 1 },
    { id = cloudflare_zero_trust_access_policy.ci.id, precedence = 2 },
  ]
}
