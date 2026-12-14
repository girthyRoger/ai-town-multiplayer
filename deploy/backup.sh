#!/bin/sh
# Snapshot the Convex deployment to a timestamped ZIP and keep only the newest N.
#
# Usage:  deploy/backup.sh [target-dir]
#
# Needs Node (npx) and, in the environment:
#   CONVEX_SELF_HOSTED_URL        e.g. https://town-api.example.com (or http://backend:3210
#                                 when run in a container on the compose network)
#   CONVEX_SELF_HOSTED_ADMIN_KEY  the admin key (keep it out of shell history and the repo)
# Optional:
#   BACKUP_DIR   target directory if no argument is given (default: $HOME/ai-town-backups)
#   BACKUP_KEEP  how many snapshots to keep (default: 14)
#
# Snapshots contain every table, including invite token hashes: store them privately.
set -eu

: "${CONVEX_SELF_HOSTED_URL:?set CONVEX_SELF_HOSTED_URL}"
: "${CONVEX_SELF_HOSTED_ADMIN_KEY:?set CONVEX_SELF_HOSTED_ADMIN_KEY}"
export CONVEX_SELF_HOSTED_URL CONVEX_SELF_HOSTED_ADMIN_KEY

dir=${1:-${BACKUP_DIR:-$HOME/ai-town-backups}}
keep=${BACKUP_KEEP:-14}
case $keep in
  '' | *[!0-9]*) echo "BACKUP_KEEP must be a positive integer" >&2; exit 1 ;;
esac
[ "$keep" -ge 1 ] || { echo "BACKUP_KEEP must be at least 1" >&2; exit 1; }

umask 077
mkdir -p "$dir"
dir=$(cd "$dir" && pwd)

# Run from the repository root so npx finds the project's pinned convex CLI if installed.
cd "$(dirname "$0")/.."

stamp=$(date -u +%Y%m%dT%H%M%SZ)
out="$dir/convex-$stamp.zip"
tmp="$out.partial"

if ! npx --yes convex export --path "$tmp"; then
  rm -f "$tmp"
  echo "backup failed" >&2
  exit 1
fi
mv "$tmp" "$out"
echo "wrote $out"

# --- Off-VM copy (hook) ------------------------------------------------------------
# A backup on the same disk does not survive losing the VM. Copy "$out" somewhere else
# here, for example:
#   rclone copy "$out" remote:ai-town-backups/
#   aws s3 cp "$out" s3://your-bucket/ai-town/
# -----------------------------------------------------------------------------------

# Prune: keep the newest $keep snapshots. Names sort by time (UTC timestamp).
# shellcheck disable=SC2012  # names are generated above and contain no odd characters
ls -1 "$dir"/convex-*.zip 2>/dev/null | sort -r | tail -n +"$((keep + 1))" | while IFS= read -r old; do
  rm -f -- "$old"
  echo "pruned $old"
done
