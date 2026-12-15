#!/bin/sh
# Run every 2 minutes by town-update-web.timer. If the staging branch has moved since the last
# successful build, pull it, fetch the art pack (town-fetch-art) and rebuild and restart only the
# spectator page. The Convex functions are deployed by GitHub Actions; the backend, tunnel and
# their settings change only through Terraform.
#
# /opt/town/web-built holds the commit of the last page built with the art. A failed run (the art
# pack missing from its bucket, a failed build) leaves it alone, so the next run tries again.
set -eu
. /opt/town/town.conf
BUILT=/opt/town/web-built
cd /opt/town/src

remote=$(git ls-remote "$REPO_URL" "refs/heads/$STAGING_BRANCH" | cut -f1)
if [ -z "$remote" ]; then
  echo "town-update-web: $STAGING_BRANCH not found on $REPO_URL" >&2
  exit 1
fi
[ "$remote" = "$(cat "$BUILT" 2> /dev/null || true)" ] && exit 0

echo "town-update-web: $STAGING_BRANCH is at $remote, rebuilding the spectator page"
git fetch --depth 1 origin "refs/heads/$STAGING_BRANCH"
git reset --hard FETCH_HEAD
/usr/local/sbin/town-fetch-art
/usr/local/sbin/town-compose up -d --build --no-deps web
git rev-parse HEAD > "$BUILT"
docker image prune -f > /dev/null
