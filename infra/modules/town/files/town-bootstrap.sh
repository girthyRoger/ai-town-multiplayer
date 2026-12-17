#!/bin/sh
# First boot of the backend droplet, run once by cloud-init (infra/modules/town).
# Log: /var/log/cloud-init-output.log
set -eu
. /opt/town/town.conf

# SSH through the tunnel first (files/sshd-town.conf), so it works even if a later step fails.
systemctl restart ssh || systemctl restart ssh.service || true

# Swap: building the spectator page can briefly need more than the droplet's 2 GB.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Docker Engine and the Compose plugin, from Docker's apt repository.
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $codename stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
usermod -aG docker town

# The code the page follows (WEB_REF: main on staging, a release tag on production). Only the
# spectator page is built from it here; the Convex functions are deployed by GitHub Actions
# (.github/workflows/deploy.yml).
remote=$(git ls-remote "$REPO_URL" "$WEB_REF" | awk -v ref="$WEB_REF" '$2 == ref { print $1 }')
rm -rf /opt/town/src
git init -q /opt/town/src
git -C /opt/town/src remote add origin "$REPO_URL"
git -C /opt/town/src fetch --depth 1 origin "$WEB_REF"
git -C /opt/town/src checkout -q --detach FETCH_HEAD

# The art pack (deploy/README.md, "Art pack"). Without it the backend and tunnel still start and
# the page is built without art; town-update-web then retries every 2 minutes (no web-built
# marker) until the pack is in its bucket.
rm -f /opt/town/web-built
if /usr/local/sbin/town-fetch-art; then
  art=yes
else
  art=no
  echo "town-bootstrap: building the spectator page WITHOUT art for now (see the error above)" >&2
fi

/usr/local/sbin/town-compose up -d --build
[ "$art" = yes ] && echo "$remote" > /opt/town/web-built

# From now on, follow WEB_REF (spectator page only).
systemctl daemon-reload
systemctl enable --now town-update-web.timer
echo "town-bootstrap: done"
