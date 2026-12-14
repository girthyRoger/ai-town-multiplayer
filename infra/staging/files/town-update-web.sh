#!/bin/sh
# Run every 2 minutes by town-update-web.timer. If the release branch has moved, pull it and
# rebuild and restart only the spectator page. The Convex functions are deployed by GitHub
# Actions; the backend, tunnel and their settings change only through Terraform.
set -eu
. /opt/town/town.conf
cd /opt/town/src

remote=$(git ls-remote "$REPO_URL" "refs/heads/$RELEASE_BRANCH" | cut -f1)
if [ -z "$remote" ]; then
  echo "town-update-web: $RELEASE_BRANCH not found on $REPO_URL" >&2
  exit 1
fi
[ "$remote" = "$(git rev-parse HEAD)" ] && exit 0

echo "town-update-web: $RELEASE_BRANCH moved to $remote, rebuilding the spectator page"
git fetch --depth 1 origin "refs/heads/$RELEASE_BRANCH"
git reset --hard FETCH_HEAD
/usr/local/sbin/town-compose up -d --build --no-deps web
docker image prune -f > /dev/null
