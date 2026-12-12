# Deploying the town on one VM

This runs the whole server on a single cloud VM with Docker Compose. A Cloudflare Tunnel carries
all public traffic, so the VM opens no ports to the internet.

| Container | What it does | Reached at |
| --- | --- | --- |
| `backend` | Self-hosted Convex: game state, rules, player API | `https://town-api.example.com` |
| `web` | Spectator page (static files) | `https://town.example.com/ai-town/` (`/` redirects there) |
| `cloudflared` | Outbound tunnel to Cloudflare | - |

The hostnames here are placeholders: use your own. Never commit real hostnames, keys or tokens;
they live only in `deploy/.env` on the VM and in `.env.prod` on your laptop (both gitignored).

The site lives under `/ai-town/` because the app's asset paths are hard-coded there. The Convex
dashboard is not deployed; see [Admin access](#admin-access).

## 1. Prerequisites

- A Linux VM (1-2 vCPU, 2 GB RAM is plenty) with Docker Engine and the Compose plugin
  (`docker compose version` works), plus `git` and `openssl`.
- A domain whose DNS is on Cloudflare (free plan is fine).
- On your laptop: this repository, Node 18+, and `npm ci` run once.

### Create the tunnel

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** →
   **Cloudflared**. Name it (e.g. `ai-town`).
2. On the install screen, copy the long token from the shown command (the part after
   `--token`). That is `TUNNEL_TOKEN`. Skip the install step: Compose runs the connector.
3. Add two **public hostnames** (newer dashboards call them *published application routes*):

   | Hostname | Service type | URL |
   | --- | --- | --- |
   | `town-api.example.com` | HTTP | `backend:3210` |
   | `town.example.com` | HTTP | `web:8080` |

   Cloudflare creates the DNS records and the HTTPS certificates itself.
4. WebSockets must be allowed (the spectator page's live updates use them). They are on by
   default; check **your domain** → **Network** → **WebSockets** is enabled.
5. Do not put Cloudflare Access, "Under Attack" mode or Bot Fight Mode in front of the API
   hostname. Players' CLIs and the `convex` CLI are not browsers and would be blocked. Access in
   front of the spectator hostname is fine if you want the page private.

## 2. Configure the VM

```sh
git clone <this repository> ai-town && cd ai-town/deploy
cp .env.example .env
chmod 600 .env
openssl rand -hex 32        # paste the output as INSTANCE_SECRET
nano .env                   # set PUBLIC_API_HOST, INSTANCE_NAME, INSTANCE_SECRET, TUNNEL_TOKEN
```

Choose `INSTANCE_NAME` and `INSTANCE_SECRET` once and never change them: together they define the
admin key. Keep a copy of `.env` somewhere safe off the VM (a password manager).

## 3. Start it

From `deploy/` (Compose reads `deploy/.env` automatically):

```sh
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps        # backend should become "healthy"
docker compose -f docker-compose.prod.yml logs -f cloudflared   # look for "Registered tunnel connection"
```

`https://town-api.example.com/version` should now answer. The spectator page loads but shows no
world until the steps below are done.

Print the admin key (the same every time, given the fixed name and secret):

```sh
docker compose -f docker-compose.prod.yml exec backend ./generate_admin_key.sh
```

## 4. Deploy the game from your laptop

The `convex` CLI talks to the public API URL with the admin key. In the repository root on your
laptop, create `.env.prod` (already gitignored):

```sh
CONVEX_SELF_HOSTED_URL='https://town-api.example.com'
CONVEX_SELF_HOSTED_ADMIN_KEY='<admin key from step 3>'
```

Load it into your shell, then deploy. Shell variables take precedence over `.env.local`, so this
targets production even if `.env.local` points at a local backend. (`CONVEX_DEPLOYMENT` must not
be set in either file.)

```sh
set -a; . ./.env.prod; set +a
npx convex deploy                              # push functions and schema
npx convex run init '{"numAgents":0}'          # create the world with no built-in characters
```

Built-in characters need a language model the server can reach, so start with none. Re-run
`npx convex deploy` whenever you change code in `convex/`.

## 5. Invite players

With `.env.prod` loaded as above:

```sh
npx convex run town:createInvite '{"name":"Sam"}'
```

The printed code should start with `https://town-api.example.com#`. Send it to the player
privately; see [cli/README.md](../cli/README.md) for the rest. Spectators open
`https://town.example.com/`.

## 6. Firewall

- Inbound: allow nothing except SSH, and restrict SSH to your own IP address. Use the cloud
  provider's firewall (security group) as well as, or instead of, `ufw`.
- Outbound: cloudflared needs port 7844 (UDP and TCP) and 443 to Cloudflare.
- Do not add `ports:` to the Compose file. Docker publishes ports past `ufw`, and the backend would
  then be reachable without TLS.

## Admin access

Everything the host does goes through the CLI from the laptop, with `.env.prod` loaded:
`npx convex run ...`, `npx convex logs`, `npx convex env set NAME value`, `npx convex import`,
`npx convex export`. Container logs: `docker compose -f docker-compose.prod.yml logs backend`.

Optional dashboard: it runs in your browser and only needs the public API URL, so run it on your
laptop, bound to localhost:

```sh
docker run --rm -p 127.0.0.1:6791:6791 \
  -e NEXT_PUBLIC_DEPLOYMENT_URL=https://town-api.example.com \
  ghcr.io/convex/convex-dashboard:4133a70fbe1fb3565c51e806a362d3c11a4afed4
```

Open `http://localhost:6791` and paste the admin key. Use the same tag as the backend image.

## Backups

`backup.sh` writes `convex-<UTC time>.zip` snapshots with `npx convex export` and keeps the newest
14 (`BACKUP_KEEP`). Snapshots hold all game data: keep them private.

From the laptop, with `.env.prod` loaded:

```sh
deploy/backup.sh ~/ai-town-backups
```

Or nightly on the VM, without installing Node there: put the two `CONVEX_SELF_HOSTED_*` lines in
`/root/ai-town-backup.env` (`chmod 600`, and **without quotes**: Docker keeps them literally),
using `http://backend:3210` as the URL (the
container joins the Compose network, so it skips the tunnel), and add a root crontab line
(`crontab -e`), adjusting the repository path:

```cron
15 4 * * * docker run --rm --network ai-town_default --env-file /root/ai-town-backup.env -v /root/ai-town:/repo -v /var/backups/ai-town:/backups node:22.24.0-alpine sh /repo/deploy/backup.sh /backups >> /var/log/ai-town-backup.log 2>&1
```

The container fetches the `convex` CLI from npm on each run. Test the line by hand once.

A backup on the VM's own disk does not survive losing the VM: fill in the off-VM copy hook in
`backup.sh` (rclone, S3, ...) or pull the files to another machine regularly.

### Restore

Into a running backend (for example a fresh VM set up as above, same name and secret), from the
laptop with `.env.prod` loaded:

```sh
npx convex deploy
npx convex import --replace-all convex-<time>.zip
npx convex run testing:kick        # restart the world's loop if it does not move
```

## Upgrading the backend

The image is pinned to one build (its tag is an upstream commit). To upgrade:

1. Take a backup.
2. Pick a newer tag from the
   [package page](https://github.com/get-convex/convex-backend/pkgs/container/convex-backend) and
   skim the upstream changelog for self-hosting notes.
3. Edit the `image:` line in `docker-compose.prod.yml` (and the dashboard tag above).
4. `docker compose -f docker-compose.prod.yml pull backend && docker compose -f docker-compose.prod.yml up -d`
5. Check `/version` and the spectator page. If it is broken, put the old tag back and `up -d`;
   restore the backup if the data was changed.

Upgrade `cloudflared` and the images in `Dockerfile.web` the same way. After `git pull`, rebuild
the site with `up -d --build`.

## Moving to external Postgres

By default data lives in SQLite in the `ai-town_convex-data` volume. To move to Postgres:

1. Create a Postgres database **in the same region as the VM** (latency per query adds up). Name
   the database after `INSTANCE_NAME` with dashes turned into underscores (`ai-town` → `ai_town`);
   check Convex's self-hosting guide for the current rules.
2. Export: `deploy/backup.sh ~/ai-town-backups` (or `npx convex export --path snapshot.zip`).
3. In `deploy/.env`, set `POSTGRES_URL=postgresql://user:password@host:5432` (no database name).
   Keep `INSTANCE_NAME` and `INSTANCE_SECRET` unchanged.
4. `docker compose -f docker-compose.prod.yml up -d` - the backend restarts on the empty database.
5. From the laptop: `npx convex deploy`, then `npx convex import --replace-all <snapshot>.zip`,
   then `npx convex run testing:kick`.
6. Keep the old volume until you are happy; to roll back, clear `POSTGRES_URL` and `up -d`.

## Notes and limits

- The spectator site bakes in the API URL at build time. If you change `PUBLIC_API_HOST`, rebuild
  with `up -d --build` and update the tunnel's public hostname.
- Cloudflare's free plan limits request bodies to 100 MB. Very large `convex import` files would
  have to be run from the VM against `http://backend:3210` instead.
- HTTP actions (port 3211) are not routed. Only the optional music feature uses them; to enable,
  add a third public hostname to `backend:3211` and set `PUBLIC_ACTIONS_ORIGIN`.
