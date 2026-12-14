#!/usr/bin/env bash
# Writes a Terraform plan's summary (monthly cost, resources and actions) to the job summary and
# sets the step output `changes`: "none", or a fingerprint of the changes so the apply job can
# check it applies what was shown. Only addresses and actions are printed: the plan's JSON form
# holds secrets in plain text, so it never reaches the log and is deleted at once.
#   Usage (in infra/staging): plan-summary.sh tfplan
set -euo pipefail
plan=$1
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

{
  echo "## Terraform plan: staging"
  echo
  echo "**Monthly cost once applied:** $cost"
  echo
  echo "Create $(count create), update $(count update), delete $(count delete) (a replacement counts as a delete and a create). Fingerprint: \`$fingerprint\`."
  echo
  if [ "$fingerprint" != none ]; then
    echo "| Resource | Action |"
    echo "| --- | --- |"
    printf '%s' "$changes" | jq -r '.[] | "| `\(.address)` | \(.actions | join(" then ")) |"'
  else
    echo "No changes."
  fi
} >> "$GITHUB_STEP_SUMMARY"
echo "Plan: create $(count create), update $(count update), delete $(count delete); fingerprint $fingerprint"
