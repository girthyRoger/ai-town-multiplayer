#!/bin/sh
# Production's town-update-web (bead town-v4u.2), run every 2 minutes by town-update-web.timer.
# The page follows the release the backend runs: it asks the backend (inside the droplet) for
# its SERVER_VERSION, and builds the release tag vX.Y.Z of that version. A release reaches
# production when Deploy (production) pushes its Convex functions; the page follows within a few
# minutes, and goes back with them on a rollback. A deploy that is refused changes nothing.
#
# Staging uses town-update-web.sh instead, which follows a branch (WEB_REF in town.conf).
# /opt/town/web-built holds the commit of the last page built with the art. A failed run (the
# art pack missing from its bucket, a failed build) leaves it alone, so the next run tries again,
# and the page built before keeps serving.
set -eu
. /opt/town/town.conf
BUILT=/opt/town/web-built
cd /opt/town/src

answer=$(/usr/local/sbin/town-compose exec -T backend curl -fsS -X POST \
  -H 'Content-Type: application/json' \
  -d '{"path":"town:version","args":{},"format":"json"}' \
  http://localhost:3210/api/query 2> /dev/null || true)
# {"value":{..., "server":{"build":...,"version":"X.Y.Z"}, ...}}: keys in any order.
version=$(printf '%s' "$answer" | grep -oE '"server":\{[^}]*\}' | grep -oE '"version":"[0-9]+\.[0-9]+\.[0-9]+"' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' || true)
if [ -z "$version" ]; then
  # A new droplet, before the first release is deployed (or the backend still starting).
  echo "town-update-web: the backend reports no server version yet; nothing to build"
  exit 0
fi
ref="refs/tags/v$version"

remote=$(git ls-remote "$REPO_URL" "$ref" | awk -v ref="$ref" '$2 == ref { print $1 }')
if [ -z "$remote" ]; then
  echo "town-update-web: the backend runs $version but $REPO_URL has no tag v$version" >&2
  exit 1
fi
[ "$remote" = "$(cat "$BUILT" 2> /dev/null || true)" ] && exit 0

echo "town-update-web: the backend runs $version, rebuilding the spectator page from v$version ($remote)"
git fetch --depth 1 origin "$ref"
git checkout -q -f --detach FETCH_HEAD
/usr/local/sbin/town-fetch-art
/usr/local/sbin/town-compose up -d --build --no-deps web
echo "$remote" > "$BUILT"
docker image prune -f > /dev/null
