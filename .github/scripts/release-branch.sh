#!/bin/bash
# Whether a release tag may be released from where it points (bead town-v4u.2, criterion 7):
# - on main, as almost always; or
# - as the exception, a patch release (vX.Y.Z, Z > 0) on a fix branch cut from an earlier release
#   of the same line (it leaves main at a tag vX.Y.W, W < Z), for when main
#   can't be released yet. The same fix also goes into main (deploy/README.md, Releasing to
#   production).
# Anything else is refused. Run in a full clone (fetch-depth: 0) with the tag checked out.
#   Usage: release-branch.sh <tag> [<main ref>]
set -euo pipefail
tag=$1
main=${2:-origin/main}

if git merge-base --is-ancestor HEAD "$main"; then
  echo "Release $tag is on main."
  exit 0
fi

if [[ ! $tag =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  echo "::error::The release tag $tag is not on main, and is not a vX.Y.Z patch tag."
  exit 1
fi
line="v${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"
patch=${BASH_REMATCH[3]}
if [ "$patch" = 0 ]; then
  echo "::error::The release tag $tag points at a commit that is not on main. Only a patch release (vX.Y.Z with Z above 0) may come from a fix branch."
  exit 1
fi
# Cut from the release itself: where the branch leaves main is an earlier release of this line
# (a branch from later main, carrying unreleased work, is refused).
base=$(git merge-base HEAD "$main")
for earlier in $(git tag --list "$line.*"); do
  [[ $earlier =~ \.([0-9]+)$ ]] || continue
  if [ "${BASH_REMATCH[1]}" -lt "$patch" ] && [ "$(git rev-list -n 1 "$earlier")" = "$base" ]; then
    echo "Release $tag is a patch release on a fix branch from $earlier (not on main). Merge the same fix into main too."
    exit 0
  fi
done
echo "::error::The release tag $tag points at a commit that is neither on main nor on a fix branch from an earlier $line.* release."
exit 1
