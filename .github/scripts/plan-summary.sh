#!/usr/bin/env bash
# Writes a Terraform plan's summary (monthly cost, resources and actions) to the job summary and
# sets two step outputs:
# - `changes`: "none", or a fingerprint of the changes, so a later job can check it applies the
#   same plan;
# - `protected`: "none", or the resources that hold the environment's data (the Postgres cluster and its
#   database, production's database user, the Spaces buckets: Convex's and the art pack's, the
#   tunnel and its secret) that the plan would delete or replace. Staging's workflow then waits for
#   the host's approval before applying; production's waits for it on every apply anyway.
# It fails the plan when the plan would create or replace the droplet while DigitalOcean does not
# sell its size in the region (the check droplet_size_sold): the old droplet would be destroyed
# and the new one refused, leaving the town down (as on 2026-12-16).
# Only addresses and actions are printed: the plan's JSON form holds secrets in plain text, so it
# never reaches the log and is deleted at once.
#   Usage (in infra/staging or infra/production): plan-summary.sh tfplan [environment]
set -euo pipefail
plan=$1
environment=${2:-staging}
json=$(mktemp)
trap 'rm -f "$json"' EXIT
terraform show -json "$plan" > "$json"

changes=$(jq -c '[.resource_changes[]? | select(.change.actions != ["no-op"]) | {address, actions: .change.actions}]' "$json")
count() { jq --arg a "$1" '[.resource_changes[]? | select(.change.actions | index($a))] | length' "$json"; }
cost=$(jq -r '.planned_values.outputs.monthly_cost_estimate.value // "unknown"' "$json")

if [ "$changes" = "[]" ]; then
  fingerprint=none
else
  fingerprint=$(printf '%s' "$changes" | sha256sum | cut -c1-16)
fi
echo "changes=$fingerprint" >> "$GITHUB_OUTPUT"

# Data resources the plan would delete (a replacement includes a delete), inside the shared module
# (module.town.) or at the root (staging's addresses before the module).
protected_re='^(module\.town\.)?(digitalocean_database_cluster\.pg|digitalocean_database_db\.convex(\[[0-9]+\])?|digitalocean_database_user\.backend(\[[0-9]+\])?|digitalocean_spaces_bucket\.(convex(\[.*\])?|art)|cloudflare_zero_trust_tunnel_cloudflared\.town|random_bytes\.tunnel_secret)$'
protected=$(printf '%s' "$changes" |
  jq -r --arg re "$protected_re" '[.[] | select((.actions | index("delete")) and (.address | test($re))) | .address] | join(" ")')
echo "protected=${protected:-none}" >> "$GITHUB_OUTPUT"

# The droplet, and the check that its size is sold, matched by the end of their addresses so they
# are found inside a module too (module.town.…).
droplet_new=$(printf '%s' "$changes" |
  jq -r '[.[] | select((.actions | index("create")) and (.address | test("(^|\\.)digitalocean_droplet\\.backend$"))) | .address] | join(" ")')
size_unsold=$(jq -r '[.checks[]? | select((.address.to_display // "" | test("(^|\\.)check\\.droplet_size_sold$")) and (.status == "fail" or .status == "error"))] | length' "$json")

{
  echo "## Terraform plan: $environment"
  echo
  echo "**Monthly cost once applied:** $cost"
  echo
  echo "Create $(count create), update $(count update), delete $(count delete) (a replacement counts as a delete and a create). Fingerprint: \`$fingerprint\`."
  if [ -n "$protected" ]; then
    echo
    echo "**Deletes or replaces data resources, so it waits for the host's approval:** $protected"
  fi
  if [ -n "$droplet_new" ]; then
    echo
    if [ "$size_unsold" != 0 ]; then
      echo "**Stopped: creates or replaces the droplet ($droplet_new), but DigitalOcean does not sell its size in the region now.** The old droplet would be destroyed and the new one refused. Re-run when the size is sold again (see the warning droplet_size_sold), or change droplet_size."
    else
      echo "**Creates or replaces the droplet ($droplet_new):** the town is down for a few minutes while the new one starts."
    fi
  fi
  echo
  if [ "$fingerprint" != none ]; then
    echo "| Resource | Action |"
    echo "| --- | --- |"
    printf '%s' "$changes" | jq -r '.[] | "| `\(.address)` | \(.actions | join(" then ")) |"'
  else
    echo "No changes."
  fi
} >> "$GITHUB_STEP_SUMMARY"
echo "Plan: create $(count create), update $(count update), delete $(count delete); fingerprint $fingerprint; data resources deleted or replaced: ${protected:-none}"
if [ -n "$droplet_new" ] && [ "$size_unsold" != 0 ]; then
  echo "::error::The plan creates or replaces the droplet ($droplet_new), but DigitalOcean does not sell its size in the region now: the old droplet would be destroyed and the new one refused. Re-run when the size is sold again, or change droplet_size."
  exit 1
fi
