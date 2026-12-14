# Staging environment runbook

The staging town runs on DigitalOcean at `https://staging.newmans.dev`, behind Cloudflare Access.
Everything in it is created by Terraform in [`infra/staging`](../infra/staging), changed only after
the host approves a plan, and the code follows a release branch cut from `develop`. No real
credentials, account ids or email addresses belong in this repository: they live in GitHub secrets
and on the host's own machine.

## Architecture

```text
 you (browser, one-time PIN) ──┐
 CI / test agents (service    ─┤  Cloudflare Access ── Cloudflare tunnel ──┐ (outbound only)
   token via access-proxy)     ┘  staging.newmans.dev                      │
                                                                           ▼
  DigitalOcean nyc3, VPC ┌──────────── droplet s-2vcpu-2gb (holds no data) ─────────────┐
                         │ cloudflared ─► backend :3210  (Convex, pinned build)         │
                         │             └► web :8080      (spectator page, nginx)        │
                         └───────┬───────────────────────────────┬──────────────────────┘
                                 │ private network, TLS          │ HTTPS
                     Managed Postgres 17 (1 node)        Spaces: 5 private buckets
                     database firewall: droplet tag only  (files, modules, exports, ...)
```

| Piece | What it is | Where its data lives |
| --- | --- | --- |
| Droplet `town-staging-backend` | Docker Compose: `backend`, `web`, `cloudflared` ([docker-compose.prod.yml](docker-compose.prod.yml)) | nothing: can be destroyed and recreated |
| Managed Postgres `town-staging-pg` | All game data (database `convex_self_hosted`) | DigitalOcean, daily backups kept 7 days, point-in-time recovery |
| Spaces buckets `<prefix>-{exports,snapshot-imports,modules,files,search}` | Convex's stored files, deployed function code, exports, search indexes | DigitalOcean Spaces |
| Cloudflare tunnel, DNS record, Access application | The only way in | Cloudflare |

Routing on the one hostname: `/api`, `/http`, `/version`, `/instance_name`, `/instance_version` and
`/.well-known` go to the backend; everything else goes to the spectator page (served under
`/ai-town/`, `/` redirects there). The droplet's firewall allows no inbound traffic at all. The
database accepts connections only from droplets tagged `town-staging-backend`. The Convex
dashboard is not deployed; admin access is only with the admin key, through Access (see
[Admin access](#admin-access)). No built-in AI characters run, so no LLM key is needed.

The backend refuses to start unless Postgres and all S3 settings are present (a guard in the
Compose file). Without S3, Convex would keep the deployed function code on the droplet's disk,
and losing the droplet would then break every function.

## Costs

About **$38/month**, list prices in December 2026: droplet $18, managed Postgres $15.15, Spaces $5
(250 GB and 1 TB transfer included), Cloudflare Tunnel and Access $0 (free plan, up to 50 users).
Every Terraform plan shows this estimate in its summary before anything is applied.

## One-off setup (the host)

Do these once, in this order. Keep every value in a password manager; paste secrets only into
GitHub's secret fields, never into chat, issues or files in the repository.

1. **DigitalOcean API token** (Control panel > API > Tokens > Generate). Custom scopes: create,
   read, update and delete for droplet, vpc, database, firewall, project, tag and spaces key, plus
   read for regions, sizes, images, actions and ssh key. Set an expiry and note it. If a plan
   fails with 403, the error names the missing scope.
2. **Spaces keys** (Control panel > Spaces Object Storage > Access Keys):
   - a full-access key for Terraform to create buckets (`SPACES_ACCESS_KEY_ID` /
     `SPACES_SECRET_ACCESS_KEY`);
   - the state bucket: create a private bucket in nyc3 by hand (e.g. `<prefix>-tfstate`, with
     versioning on if offered), then a limited key with read/write on that bucket only
     (`TF_STATE_ACCESS_KEY_ID` / `TF_STATE_SECRET_ACCESS_KEY`). Terraform never manages this
     bucket.
3. **Cloudflare API token** (dash.cloudflare.com > My Profile > API Tokens > Create custom token):
   - Account > Cloudflare Tunnel > Edit
   - Account > Access: Apps and Policies > Edit
   - Account > Access: Service Tokens > Edit
   - Account > Access: Organizations, Identity Providers, and Groups > Edit
   - Zone > DNS > Edit, for the zone `newmans.dev` only

   Also note the account id and the zone id (zone overview page, right-hand column). Zero Trust
   must be enabled on the account (free plan; it asks for a team name once). If the account
   already has a one-time PIN login method, set `create_otp_identity_provider = false` (an input
   in `infra/staging/variables.tf`).
4. **Instance secret**: `openssl rand -hex 32`. It defines the admin key; never change it.
5. **GitHub** (repository Settings):
   - Environments > New environment, three of them:
     - `staging-plan` (plans on pull requests): all secrets in the table below.
     - `staging` (apply): the same secrets; turn on **Required reviewers** and add yourself, so
       nothing is applied without your approval.
     - `staging-deploy` (code deploys on the release branch): `INSTANCE_SECRET`,
       `TF_STATE_ACCESS_KEY_ID`, `TF_STATE_SECRET_ACCESS_KEY`.
   - Secrets and variables > Actions > Variables (repository): `TF_STATE_BUCKET` (the state
     bucket's name) and `STAGING_RELEASE_BRANCH` (e.g. `release/0.1`).

   | Secret | Value |
   | --- | --- |
   | `DIGITALOCEAN_TOKEN` | the API token (1) |
   | `SPACES_ACCESS_KEY_ID`, `SPACES_SECRET_ACCESS_KEY` | full-access Spaces key (2) |
   | `TF_STATE_ACCESS_KEY_ID`, `TF_STATE_SECRET_ACCESS_KEY` | state bucket key (2) |
   | `CLOUDFLARE_API_TOKEN` | the Cloudflare token (3) |
   | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID` | from (3) |
   | `ACCESS_EMAILS` | who may log in, as a list: `["you@example.com"]` |
   | `INSTANCE_SECRET` | from (4) |

## Creating the environment

1. Cut the release branch from `develop` and push it: `git push origin develop:release/0.1`
   (matching `STAGING_RELEASE_BRANCH`). The deploy workflow fails until step 3 is done; that is
   expected.
2. Actions > **Terraform (staging)** > Run workflow (on `develop` or the release branch). The
   **Plan** job's summary lists every resource to be created and the monthly cost.
3. Read it, then approve the **Apply** job (it re-plans and stops if anything differs from the
   plan you read). Creation takes about 10 minutes; the droplet then needs about 5 more to install
   Docker and build the page.
4. Actions > **Deploy (staging)** > Run workflow on the release branch (or push to it): it deploys
   the Convex functions, creates the world with no built-in characters and runs a short playtest
   with the CLI.
5. Open `https://staging.newmans.dev/`, enter your email, then the PIN Cloudflare sends.

First-boot check (optional, needs break-glass SSH, see [Debugging](#debugging-the-droplet)):
`town-compose ps` shows three containers up, and
`town-compose exec backend sh -c "tr '\0' '\n' < /proc/1/cmdline | grep -x -- --s3-storage"`
prints `--s3-storage` (S3 mode on; the guard should make this always true). The command prints
only that flag: the backend's full command line contains secrets.

## How a release goes out

- **Code** (`convex/`): push to the release branch. **Deploy (staging)** runs the tests, then
  `npx convex deploy` through the Access proxy: functions and schema change, data stays. Schema
  changes must carry existing data forward (as in local development).
- **Spectator page**: a timer on the droplet checks the release branch every 2 minutes and, when
  it moved, pulls it and rebuilds and restarts only the `web` container.
- **Infrastructure** (`infra/`, `deploy/docker-compose.prod.yml`, `deploy/.env` contents): open a
  pull request; **Terraform (staging)** posts the plan summary on it. After merging, run the
  workflow by hand and approve the apply. Changes to the Compose file or the droplet's settings
  replace the droplet, which loses nothing.
- **A new release branch**: cut it, set `STAGING_RELEASE_BRANCH` to it, run Terraform (the droplet
  is replaced to follow the new branch), then run Deploy on the new branch.

Fixes go to `develop` first and are cherry-picked or merged into the release branch.

## Reaching staging

**In a browser (you):** `https://staging.newmans.dev/`. Cloudflare asks for your email and sends a
one-time PIN; the session lasts 24 hours. Only addresses in `ACCESS_EMAILS` get a PIN.

**CI:** the deploy workflow reads the Access service token from the Terraform state, starts
[`access-proxy.mjs`](access-proxy.mjs) on `127.0.0.1:8787` and points the Convex CLI and the town
CLI at it. Nothing is printed: all secrets are masked.

**Test agents and your own CLI:** run the proxy on your machine with the service token, then use
`http://127.0.0.1:8787` as the server:

```sh
# Once: read the service token from the Terraform state (needs Terraform and the state key).
cd infra/staging
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...     # state bucket key, from your password manager
terraform init -backend-config="bucket=<state bucket>"
export CF_ACCESS_CLIENT_ID=$(terraform output -raw access_client_id)
export CF_ACCESS_CLIENT_SECRET=$(terraform output -raw access_client_secret)
cd ../..

node deploy/access-proxy.mjs          # leave running; prints the address it listens on
```

The town CLI takes the server URL from the invite code (`<url>#<token>`), so create invites for
agents with the proxy's URL (needs the admin key, below):

```sh
npx convex run town:createInvite '{"name":"Rosa","url":"http://127.0.0.1:8787"}'
```

An agent then plays with `node town.mjs join '<code>'` on the same machine as the proxy. Treat the
service token like a password; it lets anyone through Access.

## Admin access

The admin key comes from the instance secret, with the pinned backend image:

```sh
docker run --rm --entrypoint ./generate_key \
  ghcr.io/convex/convex-backend:4133a70fbe1fb3565c51e806a362d3c11a4afed4 convex-self-hosted '<instance secret>'
```

Keys generated from the same name and secret all stay valid, though each one differs. With the
proxy running:

```sh
export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:8787 CONVEX_SELF_HOSTED_ADMIN_KEY='<admin key>'
npx convex logs                                        # function logs
npx convex run town:listInvites
npx convex run town:revokeInvite '{"name":"Rosa"}'
```

Shell variables take precedence over `.env.local`, so this targets staging even if `.env.local`
points at the local backend. Optional dashboard, on your machine only:

```sh
docker run --rm -p 127.0.0.1:6791:6791 -e NEXT_PUBLIC_DEPLOYMENT_URL=http://127.0.0.1:8787 \
  ghcr.io/convex/convex-dashboard:4133a70fbe1fb3565c51e806a362d3c11a4afed4
```

## Backups and restore

**Backups:** DigitalOcean backs up the managed Postgres cluster daily and keeps 7 days, with
point-in-time recovery inside that window, off the droplet. Nothing to run. Spaces objects are not
backed up by DigitalOcean (they are stored redundantly, but a delete is final); the only files
today are optional music. For an extra, portable copy (tables plus files), for example before a
backend upgrade, run [`backup.sh`](backup.sh) on your machine with the proxy and admin key set as
above.

**Restoring the database** (tested later; follow and update this when it is first tried).
DigitalOcean restores a backup into a **new** cluster; the old one stays until you delete it.

1. Pick the time: Control panel > Databases > `town-staging-pg` > Backups.
2. Detach the old cluster from Terraform, on your machine in `infra/staging` (state key exported):
   ```sh
   terraform state rm digitalocean_database_cluster.pg 'digitalocean_database_db.convex[0]' digitalocean_database_firewall.pg
   ```
3. In a pull request, change two defaults in `infra/staging/variables.tf` (they are not secret):
   ```hcl
   database_cluster_name: default = "town-staging-pg-r1"
   database_restore:      default = { source_cluster_name = "town-staging-pg", backup_created_at = "2026-12-20T03:00:00Z" }
   ```
   Keep both from now on (`backup_restore` only applies when a cluster is created).
4. Merge, run **Terraform (staging)** and approve. Terraform creates the new cluster from the backup, its firewall rule, and
   replaces the droplet so the backend points at the new cluster. Run **Deploy (staging)** once.
5. Check the town (`town look`, the spectator page). The old cluster is now outside Terraform: keep
   it until you are sure, then delete it in the control panel (it is billed until then).

**If the deployed code is ever lost** (functions return 500 and `npx convex deploy` fails because
the old module blobs are gone; with the S3 guard this should not happen): with the proxy and admin
key set, `npx convex export --path snapshot.zip`; drop and recreate the database
`convex_self_hosted` (and the grant below if a dedicated user is in use); `npx convex deploy`;
`npx convex import --replace-all snapshot.zip`; `npx convex run testing:kick`. Players' saved
invites keep working. (Verified locally against Postgres.)

## Upgrading the pinned backend

The backend image is pinned by commit tag and digest, the same build locally (root
`docker-compose.yml`) and on staging. To upgrade, in its own pull request:

1. Take a portable copy with `backup.sh` (and note the time, for a point-in-time restore).
2. Pick a newer tag from the
   [package page](https://github.com/get-convex/convex-backend/pkgs/container/convex-backend), read
   the self-hosting changelog, and change the tag and digest in both Compose files (and the
   dashboard's in the root one).
3. The Terraform plan on the pull request shows the droplet being replaced. Merge, run Terraform,
   approve, then run **Deploy (staging)**.

`cloudflared` and the images in `Dockerfile.web` are pinned the same way and upgraded the same way.

## Debugging the droplet

The droplet accepts no inbound connections. For a break-glass session, add your address to the
`ssh_source_addresses` input (e.g. `["203.0.113.7/32"]`) and an SSH key to
`ssh_key_fingerprints`, apply, and remove both afterwards (adding a key replaces the droplet).
DigitalOcean's Recovery Console also works without SSH. On the droplet:

- `town-compose ps`, `town-compose logs -f backend` (Compose wrapper for `/opt/town`)
- first boot: `/var/log/cloud-init-output.log`; page updates: `journalctl -u town-update-web`
- never print `/opt/town/.env`: it holds the secrets

## Later hardening

- **A dedicated database user** instead of the cluster's admin user `doadmin` (only the backend can
  reach the database either way). The user needs one grant from inside the VPC (from the droplet:
  `docker run --rm -it postgres:17-alpine psql '<admin connection string>'`):
  ```sql
  CREATE ROLE convex LOGIN PASSWORD '<generated>';
  -- the database convex_self_hosted already exists, owned by doadmin
  \c convex_self_hosted
  GRANT ALL ON SCHEMA public TO convex;
  ```
  Then point `POSTGRES_URL` at `convex` (a `digitalocean_database_user` resource can create the
  role and password; the grant stays manual).
- cloudflared can also check the Access token itself (`origin_request.access` in the tunnel config).

## Tearing down

The database cluster has `prevent_destroy`, and buckets that still hold files are never deleted,
so a plain `terraform destroy` stops with an error. To tear down on purpose: take a portable copy
with `backup.sh`, remove `prevent_destroy` in `infra/staging/database.tf` in a pull request, empty
the five buckets (control panel), then run `terraform destroy` from your machine. The state bucket
and the API tokens are yours to delete by hand.
