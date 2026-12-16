#!/bin/sh
# Fetches the Tiny Farm RPG art pack zip from the private art bucket (infra/modules/town/spaces.tf) into
# the spectator page's build context, /opt/town/src/.art-pack/ (git-ignored), where
# deploy/Dockerfile.web unpacks it and runs `npm run art`. Run by town-bootstrap and
# town-update-web before every web build. The pack is licensed for use only: it stays in the
# bucket, the build context and the build stage, never in the served image or a log.
#
# Credentials: the backend's Spaces key from /opt/town/.env (read-only on this bucket). They go to
# curl on its standard input, never on a command line, and are never printed.
# The host uploads the zip once: deploy/README.md, "Art pack".
set -eu

ENV_FILE=${TOWN_ENV_FILE:-/opt/town/.env}
DEST=${1:-/opt/town/src/.art-pack}
KEY=tiny-farm-rpg.zip

# A value from the compose env file (written by Terraform as NAME='value').
setting() { sed -n "s/^$1='\(.*\)'\$/\1/p" "$ENV_FILE" | head -n 1; }

endpoint=$(setting S3_ENDPOINT_URL)
bucket=$(setting ART_BUCKET)
if [ -z "$endpoint" ] || [ -z "$bucket" ]; then
  echo "town-fetch-art: S3_ENDPOINT_URL or ART_BUCKET missing from $ENV_FILE (written by Terraform)" >&2
  exit 1
fi
url="$endpoint/$bucket/$KEY"

mkdir -p "$DEST"
part="$DEST/$KEY.part"
rm -f "$part"
trap 'rm -f "$part"' EXIT

# Signature V4 as the backend signs (region us-east-1, path-style URL). The empty-body hash is
# set explicitly so every curl version signs the same payload hash.
status=$(
  printf 'user = "%s:%s"\n' "$(setting S3_ACCESS_KEY_ID)" "$(setting S3_SECRET_ACCESS_KEY)" |
    curl -sS -K - --aws-sigv4 'aws:amz:us-east-1:s3' \
      -H 'x-amz-content-sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' \
      --retry 3 --connect-timeout 20 --max-time 600 -o "$part" -w '%{http_code}' "$url"
) || {
  echo "town-fetch-art: could not download $url" >&2
  exit 1
}

case "$status" in
  200) ;;
  404)
    echo "town-fetch-art: the art pack is missing: no $KEY in the bucket $bucket." >&2
    echo "town-fetch-art: upload it once as deploy/README.md, \"Art pack\", explains; the page is not rebuilt until then." >&2
    exit 1
    ;;
  403)
    echo "town-fetch-art: access denied to $url (the backend's Spaces key needs read on $bucket: infra/modules/town/spaces.tf)" >&2
    exit 1
    ;;
  *)
    echo "town-fetch-art: $url answered HTTP $status" >&2
    exit 1
    ;;
esac

if [ "$(head -c 2 "$part")" != PK ]; then
  echo "town-fetch-art: $KEY in $bucket is not a zip archive (deploy/README.md, \"Art pack\")" >&2
  exit 1
fi
mv -f "$part" "$DEST/$KEY"
echo "town-fetch-art: art pack fetched ($(du -h "$DEST/$KEY" | cut -f1))"
