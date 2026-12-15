# The only ways in, both through a Cloudflare tunnel (outbound from the droplet) behind
# Cloudflare Access (deploy/README.md, "Reaching staging"):
#
# - Public hostname (var.hostname): the spectator page and only the backend paths the town CLI
#   and the page use. People log in with a one-time PIN; test agents and the CI playtest use the
#   players' service token (town-staging-players), which opens only this hostname.
# - Admin hostname (var.admin_hostname): the whole backend as raw TCP, for deploys and admin
#   commands with the admin key. Only the admin service token (town-staging-admin) opens it;
#   reached with `cloudflared access tcp`.
# - SSH hostname (var.ssh_hostname): the droplet's SSH, for debugging. People sign in in the
#   browser (email + PIN) and get a short-lived certificate; CI uses the admin service token and
#   a key that can only run town-diagnose.
#
# The Convex dashboard is not deployed.

locals {
  # Backend paths on the public hostname (sources in deploy/README.md, "The public address"):
  #   /api/query, /api/mutation           town CLI (town.mjs post())
  #   /api/<client version>/sync          spectator page's WebSocket (convex npm client)
  #   /api/storage/<uuid>                 stored files, e.g. the music (ctx.storage.getUrl)
  # Any other /api path answers 404; everything else is the spectator page.
  public_backend_paths = "^/api/(query|mutation|[0-9][0-9A-Za-z.+-]*/sync|storage/[0-9a-fA-F-]{36})$"
}

resource "random_bytes" "tunnel_secret" {
  length = 32
}

# prevent_destroy: replacing the tunnel changes its token and every route; Terraform applies
# automatically on merge into main, so a plan that would do that fails instead.
resource "cloudflare_zero_trust_tunnel_cloudflared" "town" {
  account_id    = var.cloudflare_account_id
  name          = "town-staging"
  config_src    = "cloudflare"
  tunnel_secret = random_bytes.tunnel_secret.base64

  lifecycle {
    prevent_destroy = true
  }
}

# The connector's token, built here from the secret Terraform generated rather than fetched:
# Cloudflare hands the token only to API tokens that can edit tunnels, and plans run with
# read-only credentials. Format (cloudflared's TunnelToken): base64 of
# {"a": account id, "s": tunnel secret (base64), "t": tunnel id}.
locals {
  tunnel_token = base64encode(jsonencode({
    a = var.cloudflare_account_id
    s = random_bytes.tunnel_secret.base64
    t = cloudflare_zero_trust_tunnel_cloudflared.town.id
  }))
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "town" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.town.id

  config = {
    ingress = [
      {
        hostname = var.admin_hostname
        service  = "tcp://backend:3210"
      },
      {
        # cloudflared runs in Docker: host.docker.internal is the droplet (docker-compose.prod.yml).
        hostname = var.ssh_hostname
        service  = "ssh://host.docker.internal:22"
      },
      {
        hostname = var.hostname
        path     = local.public_backend_paths
        service  = "http://backend:3210"
      },
      {
        hostname = var.hostname
        path     = "^/api(/|$)"
        service  = "http_status:404"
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
  for_each = toset([var.hostname, var.admin_hostname, var.ssh_hostname])

  zone_id = var.cloudflare_zone_id
  name    = each.key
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

# Two service tokens, each opening one hostname only.
resource "cloudflare_zero_trust_access_service_token" "players" {
  account_id = var.cloudflare_account_id
  name       = "town-staging-players"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_service_token" "admin" {
  account_id = var.cloudflare_account_id
  name       = "town-staging-admin"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_policy" "people" {
  account_id       = var.cloudflare_account_id
  name             = "town-staging: allowed people"
  decision         = "allow"
  include          = [for email in var.access_emails : { email = { email = email } }]
  session_duration = "24h"
}

resource "cloudflare_zero_trust_access_policy" "players_token" {
  account_id = var.cloudflare_account_id
  name       = "town-staging: test agents and CI playtest (players token)"
  decision   = "non_identity"
  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.players.id } },
  ]
}

resource "cloudflare_zero_trust_access_policy" "admin_token" {
  account_id = var.cloudflare_account_id
  name       = "town-staging: deploys and admin (admin token)"
  decision   = "non_identity"
  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.admin.id } },
  ]
}

# Public hostname: you in a browser (email + one-time PIN), agents and the CI playtest with the
# players' token.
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
    { id = cloudflare_zero_trust_access_policy.players_token.id, precedence = 2 },
  ]
}

# Admin hostname: the admin token only, no login for people.
resource "cloudflare_zero_trust_access_application" "admin" {
  account_id                = var.cloudflare_account_id
  name                      = "town-staging-admin"
  type                      = "self_hosted"
  domain                    = var.admin_hostname
  destinations              = [{ type = "public", uri = var.admin_hostname }]
  session_duration          = "24h"
  app_launcher_visible      = false
  service_auth_401_redirect = true

  policies = [
    { id = cloudflare_zero_trust_access_policy.admin_token.id, precedence = 1 },
  ]
}

# SSH hostname: you (browser SSH, email + PIN) and the admin token (the Diagnose workflow).
resource "cloudflare_zero_trust_access_application" "ssh" {
  account_id                = var.cloudflare_account_id
  name                      = "town-staging-ssh"
  type                      = "ssh"
  domain                    = var.ssh_hostname
  destinations              = [{ type = "public", uri = var.ssh_hostname }]
  session_duration          = "24h"
  app_launcher_visible      = false
  service_auth_401_redirect = true
  allowed_idps              = var.create_otp_identity_provider ? [cloudflare_zero_trust_access_identity_provider.otp[0].id] : null
  auto_redirect_to_identity = var.create_otp_identity_provider

  policies = [
    { id = cloudflare_zero_trust_access_policy.people.id, precedence = 1 },
    { id = cloudflare_zero_trust_access_policy.admin_token.id, precedence = 2 },
  ]
}

# The certificate authority whose short-lived certificates the droplet's SSH trusts.
resource "cloudflare_zero_trust_access_short_lived_certificate" "ssh" {
  account_id = var.cloudflare_account_id
  app_id     = cloudflare_zero_trust_access_application.ssh.id
}

# Rate limit per IP on backend API paths. The Free plan allows one rule, a 10 s period, a 10 s
# block, IP as the only characteristic and the URI path as the only request field (so no host
# filter: it covers /api/ on every hostname of the zone). Several CLI agents on one machine
# (1-2 requests/s each) plus the spectator page stay well below the default 150 per 10 s.
# The zone can have only one rate-limiting ruleset: set create_rate_limit_rule = false if it
# already has one.
resource "cloudflare_ruleset" "rate_limit" {
  count = var.create_rate_limit_rule ? 1 : 0

  zone_id     = var.cloudflare_zone_id
  name        = "Rate limiting (town staging, Terraform)"
  description = "Managed by Terraform in ai-town-multiplayer infra/staging"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    {
      ref         = "town_api_per_ip"
      description = "town: block an IP above the limit on /api/ paths"
      expression  = "(http.request.uri.path wildcard \"/api/*\")"
      action      = "block"
      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = 10
        requests_per_period = var.rate_limit_requests_per_10s
        mitigation_timeout  = 10
      }
    },
  ]
}
