#!/usr/bin/env bash
# Installs cloudflared, pinned to one release from Cloudflare's GitHub releases, and checks its
# SHA-256 before use. Used by CI and the staging deploy (`cloudflared access tcp`). To upgrade,
# change both lines below (the digest is on the release page, next to cloudflared-linux-amd64).
#   Usage: install-cloudflared.sh   (puts cloudflared on PATH for the following steps)
set -euo pipefail
version=2026.12.0
sha256=55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef

dest="$RUNNER_TEMP/cloudflared-bin"
mkdir -p "$dest"
curl -fsSL --retry 3 -o "$dest/cloudflared" \
  "https://github.com/cloudflare/cloudflared/releases/download/$version/cloudflared-linux-amd64"
echo "$sha256  $dest/cloudflared" | sha256sum --check --strict -
chmod +x "$dest/cloudflared"
echo "$dest" >> "$GITHUB_PATH"
"$dest/cloudflared" --version
