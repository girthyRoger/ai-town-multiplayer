#!/bin/sh
# Portable snapshot of the town (all tables plus stored files) to a timestamped ZIP, keeping
# the newest N. Run it on your own machine, not on the droplet (which holds no data and has no
# Node): against staging over the admin hostname (`cloudflared access tcp`, deploy/README.md),
# or against a local backend.
#
# This is an extra, portable copy, e.g. before upgrading the backend. The backup that protects
# staging is DigitalOcean's: managed Postgres keeps daily backups for 7 days with point-in-time
# recovery (restore procedure in deploy/README.md).
#
# Usage:  deploy/backup.sh [target-dir]
#
# Needs Node (npx) and, in the environment:
#   CONVEX_SELF_HOSTED_URL        e.g. http://127.0.0.1:8787 (cloudflared access tcp to staging)
#   CONVEX_SELF_HOSTED_ADMIN_KEY  an admin key (deploy/README.md, "Admin access"); keep it out of
#                                 shell history and the repo. Keys generated from the same instance
#                                 name and secret all stay valid, though each one differs.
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

if ! npx --yes convex export --include-file-storage --path "$tmp"; then
  rm -f "$tmp"
  echo "backup failed" >&2
  exit 1
fi
mv "$tmp" "$out"
echo "wrote $out"

# --- Second copy (hook) -------------------------------------------------------------
# Copy "$out" to a second place here if you want one, for example:
#   rclone copy "$out" remote:ai-town-backups/
# -----------------------------------------------------------------------------------

# Prune: keep the newest $keep snapshots. Names sort by time (UTC timestamp).
# shellcheck disable=SC2012  # names are generated above and contain no odd characters
ls -1 "$dir"/convex-*.zip 2>/dev/null | sort -r | tail -n +"$((keep + 1))" | while IFS= read -r old; do
  rm -f -- "$old"
  echo "pruned $old"
done
