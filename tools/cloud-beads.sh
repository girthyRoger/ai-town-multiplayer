#!/usr/bin/env bash
# Gives a cloud session the beads: installs bd, signs it in to DoltHub, and fetches the database (AGENTS.md).
# The key is DOLTHUB_KEY, "<key id>:<its .jwk file in base64>", set in the cloud environment. It is never printed.
set -euo pipefail
[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0

# A start hook's output reaches the agent only if the hook exits with 0, so a failure is told that way.
step="installing bd"
log=$(mktemp)
finish() {
  [ "$?" = 0 ] && failed= || failed=1
  host=$(sed -nE 's#.*Get "https://([^/"]+).*#\1#p' "$log" | tail -1)
  rm -f "$log"
  [ -n "$failed" ] || exit 0
  echo "Beads: $step failed, so the beads here are missing or out of date. Tell the owner, and do not change any beads."
  [ -z "$host" ] || echo "The download from $host failed. The owner can check that this cloud environment allows that host."
  exit 0
}
trap finish EXIT
# Shows a command's errors too, without its progress lines or the signatures in DoltHub's download addresses.
shown() { "$@" 2>&1 | sed -E '/chunks complete/d; s/\?X-Amz-[^" ]*//g' | tee "$log"; }

BD_VERSION=1.4.0
bin="$HOME/.local/bin"
mkdir -p "$bin"
if ! PATH="$bin:$PATH" command -v bd >/dev/null; then
  base="https://github.com/gastownhall/beads/releases/download/v$BD_VERSION"
  file="beads_${BD_VERSION}_linux_amd64.tar.gz"
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/$file" "$base/$file"
  curl -fsSL -o "$tmp/checksums.txt" "$base/checksums.txt"
  (cd "$tmp" && grep " $file\$" checksums.txt | sha256sum -c --quiet -)
  tar -xzf "$tmp/$file" -C "$tmp"
  install -m 755 "$(find "$tmp" -type f -name bd | head -1)" "$bin/bd"
  rm -rf "$tmp"
fi
# For the commands of the session.
[ -z "${CLAUDE_ENV_FILE:-}" ] || echo "export PATH=\"$bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
export PATH="$bin:$PATH"

if [ -z "${DOLTHUB_KEY:-}" ]; then
  echo "Beads: DOLTHUB_KEY is not set in this cloud environment, so there are no beads here. Tell the owner."
  exit 0
fi
step="signing in to DoltHub"
umask 077
mkdir -p "$HOME/.dolt/creds"
printf '%s' "${DOLTHUB_KEY#*:}" | base64 -d > "$HOME/.dolt/creds/${DOLTHUB_KEY%%:*}.jwk"
printf '{"user.creds":"%s"}' "${DOLTHUB_KEY%%:*}" > "$HOME/.dolt/config_global.json"

cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
chmod 700 .beads
db=.beads/embeddeddolt
if [ -d "$db" ]; then
  step="reading the copy of the beads that was already here"
  origin=$(bd dolt remote list | awk '$1 == "origin" { print $2 }')
  case "$origin" in
    "" | git+*)
      # Left by a fetch that broke off, or made when beads were synced through GitHub: it can't be synced with DoltHub.
      old=".beads/backup/embeddeddolt-$(date +%Y%m%d-%H%M%S)"
      mkdir -p .beads/backup
      mv "$db" "$old"
      echo "Beads: the copy that was here did not come from DoltHub. It is now in $old."
      ;;
  esac
fi
step="fetching the beads from DoltHub"
if [ -d "$db" ]; then shown bd dolt pull; else shown bd bootstrap --yes; fi
echo "Beads are here and up to date. Read AGENTS.md before you change any."
