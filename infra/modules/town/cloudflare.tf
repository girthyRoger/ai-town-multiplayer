# The only ways in, all through a Cloudflare tunnel (outbound from the droplet), with Cloudflare
# Access in front (deploy/README.md, "Reaching staging" and "Production"):
#
# - Public hostname (var.hostname): the spectator page and only the backend paths the town CLI
#   and the page use. The town CLI's own paths (player commands and sign-in, bead town-3e9) need
#   no Access login: every call carries the player's own token. The sign-in and host pages (/login,
#   /host) need a one-time PIN: hosts (var.access_emails) and the players the host approved on the
#   host page (the town keeps the Access list `approved` in step).
#   - staging (public_page = false): everything else needs the PIN too, the spectator page and its
#     WebSocket included (bead town-88g). The players' service token (town-staging-players) is
#     only for CI's spectator-page check.
#   - production (public_page = true): everything else is open to anyone, as the spectator page
#     is public (bead town-v4u.1). Access covers only /login and /host.
# - Admin hostname (var.admin_hostname): the whole backend as raw TCP, for deploys and admin
#   commands with the admin key. Only the admin service token (town-<environment>-admin) opens it;
#   reached with `cloudflared access tcp`.
# - SSH hostname (var.ssh_hostname): the droplet's SSH, for debugging. People sign in in the
#   browser (email + PIN) and get a short-lived certificate; CI uses the admin service token and
#   a key that can only run town-diagnose.
#
# The Convex dashboard is not deployed.

locals {
  # Backend paths on the public hostname (sources in deploy/README.md, "The public address"):
  #   /api/run/town/<function>            town CLI (town.mjs post()): the town module's functions only
  #   /api/<client version>/sync          spectator page's WebSocket (convex npm client)
  #   /api/storage/<uuid>                 stored files, e.g. the music (ctx.storage.getUrl)
  # Any other /api path answers 404; everything else is the spectator page. /api/query and
  # /api/mutation are not routed: they name the function in the body, so they would reach every
  # public function, the spectator page's world-wide queries included. Those go over the page's
  # WebSocket: behind Access on staging, open to anyone on production (public_page).
  public_backend_paths = "^/api/(run/town/[A-Za-z0-9_]+|[0-9][0-9A-Za-z.+-]*/sync|storage/[0-9a-fA-F-]{36})$"

  # Sign-in routes, HTTP actions on the backend's site port (convex/http.ts, bead town-3e9):
  #   /auth/start, /auth/poll, /auth/refresh, /auth/logout   town login / renewal / logout (CLI)
  #   /login, /host                                          sign-in and host pages (behind Access)
  public_site_paths = "^/(auth/(start|poll|refresh|logout)|login|host)$"

  # The town CLI's paths: reachable without an Access login (each call carries the player's token).
  # The town module holds only the player API (its functions check the token) and town:version.
  cli_paths = ["/api/run/town/*", "/auth/start", "/auth/poll", "/auth/refresh", "/auth/logout"]

  # Where the public hostname's Access application applies: the whole hostname (staging), or
  # only the sign-in and host pages (production, where the rest is public).
  access_paths = var.public_page ? ["/login", "/host"] : [""]
}

resource "random_bytes" "tunnel_secret" {
  length = 32
}

# prevent_destroy: replacing the tunnel changes its token and every route, so a plan that would
# do that fails instead.
resource "cloudflare_zero_trust_tunnel_cloudflared" "town" {
  account_id    = var.cloudflare_account_id
  name          = local.name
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
        path     = local.public_site_paths
        service  = "http://backend:3211"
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
  comment = "town ${var.environment} tunnel (Terraform: infra/${var.environment})"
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

# Service tokens, each opening one hostname only. Players no longer use theirs (they sign in with
# `town login`); staging keeps it for CI's spectator-page check. Production's page is public, so it
# has none.
resource "cloudflare_zero_trust_access_service_token" "players" {
  count = var.public_page ? 0 : 1

  account_id = var.cloudflare_account_id
  name       = "${local.name}-players"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_service_token" "admin" {
  account_id = var.cloudflare_account_id
  name       = "${local.name}-admin"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_policy" "people" {
  account_id       = var.cloudflare_account_id
  name             = "${local.name}: allowed people"
  decision         = "allow"
  include          = [for email in var.access_emails : { email = { email = email } }]
  session_duration = "24h"
}

# The players the host approved on the host page. The town replaces the list's items whenever the
# host adds or removes an email (convex/auth.ts, syncAccessList, with its own API token), so
# Terraform sets them only when it creates the list.
resource "cloudflare_zero_trust_list" "approved" {
  account_id  = var.cloudflare_account_id
  name        = "${local.name}: approved players"
  description = "Kept in step by the town's host page (ai-town-multiplayer convex/auth.ts). Do not edit by hand."
  type        = "EMAIL"
  items       = [for email in var.access_emails : { value = email }]

  lifecycle {
    ignore_changes = [items]
  }
}

resource "cloudflare_zero_trust_access_policy" "approved_players" {
  account_id       = var.cloudflare_account_id
  name             = "${local.name}: approved players (host page)"
  decision         = "allow"
  include          = [{ email_list = { id = cloudflare_zero_trust_list.approved.id } }]
  session_duration = "24h"
}

# The town CLI's paths need no Access login: player calls carry the player's token, sign-in calls
# a secret the CLI was just given (bead town-3e9). Only needed where Access covers the whole
# hostname (staging).
resource "cloudflare_zero_trust_access_policy" "cli_bypass" {
  count = var.public_page ? 0 : 1

  account_id = var.cloudflare_account_id
  name       = "${local.name}: town CLI paths (token-authenticated by the town)"
  decision   = "bypass"
  include    = [{ everyone = {} }]
}

resource "cloudflare_zero_trust_access_policy" "players_token" {
  count = var.public_page ? 0 : 1

  account_id = var.cloudflare_account_id
  name       = "${local.name}: test agents and CI playtest (players token)"
  decision   = "non_identity"
  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.players[0].id } },
  ]
}

resource "cloudflare_zero_trust_access_policy" "admin_token" {
  account_id = var.cloudflare_account_id
  name       = "${local.name}: deploys and admin (admin token)"
  decision   = "non_identity"
  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.admin.id } },
  ]
}

# Public hostname (staging: all of it; production: /login and /host only): hosts and approved
# players in a browser (email + one-time PIN), and on staging CI's page check with the players'
# token. Its signed token (the `aud` below) tells the sign-in and host pages who is there.
# Cookies: HttpOnly, and not sent with forms posted from other sites.
resource "cloudflare_zero_trust_access_application" "town" {
  account_id                 = var.cloudflare_account_id
  name                       = local.name
  type                       = "self_hosted"
  domain                     = "${var.hostname}${local.access_paths[0]}"
  destinations               = [for p in local.access_paths : { type = "public", uri = "${var.hostname}${p}" }]
  session_duration           = "24h"
  app_launcher_visible       = false
  service_auth_401_redirect  = true
  allowed_idps               = var.create_otp_identity_provider ? [cloudflare_zero_trust_access_identity_provider.otp[0].id] : null
  auto_redirect_to_identity  = var.create_otp_identity_provider
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"

  policies = concat(
    [
      { id = cloudflare_zero_trust_access_policy.people.id, precedence = 1 },
      { id = cloudflare_zero_trust_access_policy.approved_players.id, precedence = 2 },
    ],
    [for p in cloudflare_zero_trust_access_policy.players_token : { id = p.id, precedence = 3 }],
  )
}

# The town CLI's paths on the public hostname (more specific than the hostname, so Access uses
# this application for them). Only where Access covers the whole hostname (staging).
resource "cloudflare_zero_trust_access_application" "cli" {
  count = var.public_page ? 0 : 1

  account_id           = var.cloudflare_account_id
  name                 = "${local.name}-cli"
  type                 = "self_hosted"
  domain               = "${var.hostname}${local.cli_paths[0]}"
  destinations         = [for p in local.cli_paths : { type = "public", uri = "${var.hostname}${p}" }]
  app_launcher_visible = false

  policies = [
    { id = cloudflare_zero_trust_access_policy.cli_bypass[0].id, precedence = 1 },
  ]
}

# The team's Access domain: who signs the tokens the sign-in and host pages verify.
data "cloudflare_zero_trust_organization" "this" {
  account_id = var.cloudflare_account_id
}

# Admin hostname: the admin token only, no login for people.
resource "cloudflare_zero_trust_access_application" "admin" {
  account_id                = var.cloudflare_account_id
  name                      = "${local.name}-admin"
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
  name                      = "${local.name}-ssh"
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
# The zone can have only one rate-limiting ruleset, so one environment creates it (staging) and it
# protects the others' hostnames too (production sets create_rate_limit_rule = false).
resource "cloudflare_ruleset" "rate_limit" {
  count = var.create_rate_limit_rule ? 1 : 0

  zone_id     = var.cloudflare_zone_id
  name        = "Rate limiting (town ${var.environment}, Terraform)"
  description = "Managed by Terraform in ai-town-multiplayer infra/${var.environment}"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    {
      ref         = "town_api_per_ip"
      description = "town: block an IP above the limit on /api/ and /auth/ paths"
      expression  = "(http.request.uri.path wildcard \"/api/*\") or (http.request.uri.path wildcard \"/auth/*\")"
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
