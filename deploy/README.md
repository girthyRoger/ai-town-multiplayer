# Staging environment runbook

The staging town runs on DigitalOcean at `https://staging.newmans.dev`, behind Cloudflare Access.
Everything in it is created by Terraform in [`infra/staging`](../infra/staging), changed only after
the host approves a plan, and the code follows a release branch cut from `develop`. Staging has
production's shape with Cloudflare Access on top. No real credentials, account ids or email
addresses belong in this repository: they live in GitHub secrets and on the host's own machine.

## Architecture

```text
 public hostname  staging.newmans.dev        admin hostname  staging-admin.newmans.dev
 you: browser, email one-time PIN            CI deploy, you: cloudflared access tcp + ADMIN token
 agents, CI playtest: town CLI + PLAYERS token  (whole backend as TCP, for deploys and admin)
 rate limit per IP, path allowlist                       │
              │        Cloudflare Access (+ DDoS protection)
              └──────────────── Cloudflare tunnel ───────┘  (outbound from the droplet only)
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
| Cloudflare tunnel, two DNS records, two Access applications, a rate-limiting rule | The only ways in | Cloudflare |

The droplet's firewall allows no inbound traffic at all, and no ports are published. The database
accepts connections only from droplets tagged `town-staging-backend`. The Convex dashboard is not
deployed. No built-in AI characters run, so no LLM key is needed.

The backend refuses to start unless Postgres and all S3 settings are present (a guard in the
Compose file). Without S3, Convex would keep the deployed function code on the droplet's disk,
and losing the droplet would then break every function.

## The public address and its protections

`staging.newmans.dev` serves the spectator page and only the backend paths that players' CLIs and
the page need:

| Path (to the backend) | Who uses it | Where that comes from |
| --- | --- | --- |
| `POST /api/query`, `POST /api/mutation` | town CLI | `post()` in the CLI's `town.mjs` (develop): ``fetch(`${url}/api/${kind}`)`` with kind `query` or `mutation`; its `version` command is the query `town:version`, not `/version` |
| `GET /api/<client version>/sync` (WebSocket) | spectator page | `convex` npm client, `browser/sync/client.js`: ``wss://<origin>/api/${version}/sync``, version = the installed package (1.51.1 today); the page's queries and mutations (e.g. `world:heartbeatWorld`) all go over it |
| `GET /api/storage/<uuid>` | spectator page (music) | `ctx.storage.getUrl` in `convex/music.ts`; the backend formats `{origin}/api/storage/{storage_id}` |

Any other `/api` path answers 404 at Cloudflare and never reaches the backend: deploys, `run`,
data, exports, imports, the admin API, `/api/action`, `/api/storage/upload`. `/version`, `/http/...`
(HTTP actions, only the optional music webhook) and everything else go to the spectator page.
The rule is `local.public_backend_paths` in `infra/staging/cloudflare.tf`;
`infra/staging/publicPaths.test.ts` checks it against these paths and the admin ones.

Protections on the public address, outermost first:

- **Cloudflare Access**: nobody gets through without an allowed email's one-time PIN or the
  players' service token (which opens nothing else).
- **Cloudflare's DDoS protection**, on by default for proxied hostnames.
- **Rate limit per IP**: more than 150 requests in 10 s to `/api/` paths and that IP is blocked
  for 10 s. Several CLI agents on one machine (1 to 2 requests per second each) plus the page
  stay well below it. Free plan limits: one rule, 10 s period and timeout, IP only, and only the
  URI path in the expression, so the rule covers `/api/` on every hostname of the zone. The
  threshold is the `rate_limit_requests_per_10s` input. If the zone already has a rate-limiting
  rule, set `create_rate_limit_rule = false` (the Free plan allows one).
- **The path allowlist** above.
- **Public-function check**: `convex/publicFunctions.test.ts` fails CI if a public Convex query,
  mutation, action or HTTP route is not on its approved list. Adding one exposes it on the
  internet, so it goes on the list, with a reason, in the same pull request.
- **Invite tokens**: every player command needs a player's secret token; only a token's hash is
  stored, and the host can revoke it.

## Costs

About **$38/month** in nyc3, December 2026: droplet $18 (the plan reads its price from
DigitalOcean), managed Postgres $15.15, Spaces $5 (250 GB and 1 TB transfer included), Cloudflare Tunnel, Access (up to 50 users) and the rate
limiting rule $0 on the Free plan. Every Terraform plan shows this estimate in its summary before
anything is applied.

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
   - the state bucket: create a private bucket in **atl1** (Atlanta; the backend endpoint in
     `infra/staging/versions.tf`) by hand (e.g.
     `<prefix>-tfstate`, with versioning on if offered), then a limited key with read/write on that bucket only
     (`TF_STATE_ACCESS_KEY_ID` / `TF_STATE_SECRET_ACCESS_KEY`). Terraform never manages this
     bucket.
3. **Cloudflare API token** (dash.cloudflare.com > My Profile > API Tokens > Create custom token):
   - Account > Cloudflare Tunnel > Edit
   - Account > Access: Apps and Policies > Edit
   - Account > Access: Service Tokens > Edit
   - Account > Access: Organizations, Identity Providers, and Groups > Edit
   - Zone > DNS > Edit, for the zone `newmans.dev` only
   - Zone > Zone WAF > Edit, for the zone `newmans.dev` only (the rate-limiting rule)

   Also note the account id and the zone id (zone overview page, right-hand column). Zero Trust
   must be enabled on the account (free plan; it asks for a team name once), with a **One-time PIN**
   login method (Zero Trust > Integrations > Identity providers, or Settings > Authentication in the
   older layout). Terraform uses the existing one: `create_otp_identity_provider` defaults to false;
   set it true only for an account without one (an account can have only one).
4. **Instance secret**: `openssl rand -hex 32`. It defines the admin key; never change it.
5. **Read-only credentials for plans and deploys.** The plan runs automatically on pull requests,
   with the workflow files of that pull request, so it gets credentials that can only look:
   anything that changes infrastructure then always goes through the apply and your approval.
   - a DigitalOcean token with the same resource types as (1) but **read** only;
   - a Cloudflare token with the same permissions as (3) but **Read** instead of Edit (if a plan
     reports a missing permission, the error names it);
   - a Spaces key with **read** on the state bucket only. Plans take existing resources from the
     state instead of re-reading them (a per-bucket read cannot read bucket settings); the apply
     re-reads everything with the full credentials and stops if anything changed since approval;
   - a second Spaces key with **read** on the state bucket only, for code deploys (they only read
     Terraform outputs).
6. **GitHub** (repository Settings):
   - Environments > New environment, three of them:
     - `staging-plan` (plans on pull requests): the secrets in the table below, but with the
       read-only values from (5): `DIGITALOCEAN_TOKEN`, `CLOUDFLARE_API_TOKEN`,
       `SPACES_ACCESS_KEY_ID`/`SPACES_SECRET_ACCESS_KEY` and `TF_STATE_ACCESS_KEY_ID`/
       `TF_STATE_SECRET_ACCESS_KEY` all hold the read-only versions (plans never take the state
       lock, so reading is enough).
     - `staging` (apply): the secrets in the table below with the full-power values; turn on **Required reviewers** and add yourself, so
       nothing is applied without your approval; under **Deployment branches** allow only
       `develop` and `release/*`, so no other branch can apply.
     - `staging-deploy` (code deploys on the release branch): `INSTANCE_SECRET`, and
       `TF_STATE_ACCESS_KEY_ID`/`TF_STATE_SECRET_ACCESS_KEY` holding the deploy key from (5)
       (read-only on the state bucket).
   - Secrets and variables > Actions > Variables (repository): `TF_STATE_BUCKET` (the state
     bucket's name), `STAGING_RELEASE_BRANCH` (e.g. `release/0.2.0`) and, once the town CLI can
     send the Access headers (bead town-0da.7), `STAGING_CLI_SMOKE` = `true`.

   | Secret | Value |
   | --- | --- |
   | `DIGITALOCEAN_TOKEN` | the API token (1) |
   | `SPACES_ACCESS_KEY_ID`, `SPACES_SECRET_ACCESS_KEY` | full-access Spaces key (2) |
   | `TF_STATE_ACCESS_KEY_ID`, `TF_STATE_SECRET_ACCESS_KEY` | state bucket key (2) |
   | `CLOUDFLARE_API_TOKEN` | the Cloudflare token (3) |
   | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID` | from (3) |
   | `ACCESS_EMAILS` | who may log in, as a list: `["you@example.com"]` |
   | `INSTANCE_SECRET` | from (4) |

7. **On your machine** (for admin access): `cloudflared` (Cloudflare's downloads page, or
   `winget install Cloudflare.cloudflared`) and Terraform, to read the service tokens from the state.

## Creating the environment

1. Cut the release branch from `develop` and push it: `git push origin develop:release/0.2.0`
   (matching `STAGING_RELEASE_BRANCH`), then merge a "Release 0.2.0" pull request into it that
   raises `SERVER_VERSION` in `convex/contract.ts` and the Versions section of `docs/DESIGN.md`.
   The deploy workflow fails until step 3 is done; that is expected.
2. Actions > **Terraform (staging)** > Run workflow (on `develop` or the release branch). The
   **Plan** job's summary lists every resource to be created and the monthly cost.
3. Read it, then approve the **Apply** job (it re-plans and stops if anything differs from the
   plan you read). Creation takes about 10 minutes; the droplet then needs about 5 more to install
   Docker and build the page.
   If an apply is interrupted and something it was changing ends up gone (say a droplet it was
   deleting), the next apply stops because its fresh plan differs from the approved one. Run the
   workflow with **Refresh records only** ticked and approve it: it updates Terraform's records to
   match what exists, changes nothing else, and lists the records it changed. Then run it normally.
4. Actions > **Deploy (staging)** > Run workflow on the release branch (or push to it): it deploys
   the Convex functions over the admin hostname and creates the world with no built-in characters
   (and runs the CLI playtest once `STAGING_CLI_SMOKE` is on).
5. Open `https://staging.newmans.dev/`, enter your email, then the PIN Cloudflare sends.

Check from the DigitalOcean control panel (no SSH needed): Spaces Object Storage > the bucket
ending `-modules` contains files once Deploy has run. That proves the deployed code is stored in
Spaces, not on the droplet, so replacing the droplet loses nothing.

Deeper first-boot check (optional, needs break-glass SSH, see [Debugging](#debugging-the-droplet)):
`town-compose ps` shows three containers up, and
`town-compose exec backend sh -c "tr '\0' '\n' < /proc/1/cmdline | grep -x -- --s3-storage"`
prints `--s3-storage` (S3 mode on; the guard should make this always true). The command prints
only that flag: the backend's full command line contains secrets.

## How a release goes out

- **Code** (`convex/`): push to the release branch. **Deploy (staging)** runs the tests, opens
  the admin connection and runs `npx convex deploy`: functions and schema change, data stays.
  Schema changes must carry existing data forward (as in local development).
- **Spectator page**: a timer on the droplet checks the release branch every 2 minutes and, when
  it moved, pulls it and rebuilds and restarts only the `web` container.
- **Infrastructure** (`infra/`, `deploy/docker-compose.prod.yml`, `deploy/.env` contents): open a
  pull request; **Terraform (staging)** posts the plan summary on it. After merging, run the
  workflow by hand and approve the apply. Changes to the Compose file or the droplet's settings
  replace the droplet, which loses nothing.
- **A new release branch**: cut it, set `STAGING_RELEASE_BRANCH` to it, run Terraform (the droplet
  is replaced to follow the new branch), then run Deploy on the new branch.

Releases follow git-flow: one branch per release, `release/X.Y.Z`, cut from `develop`. Fixes found on
staging go into the release branch by pull request and are then merged back into `develop`, so nothing
is lost. When the release is good it is merged into `main` (tags and GitHub Releases come later, bead
town-0da.6).

## Reaching staging

**You, in a browser:** `https://staging.newmans.dev/`. Cloudflare asks for your email and sends a
one-time PIN; the session lasts 24 hours. Only addresses in `ACCESS_EMAILS` get a PIN.

Two Access service tokens, each opening one hostname only (Terraform outputs, read from the state
as shown below):

| Token | Opens | Used by | Outputs |
| --- | --- | --- | --- |
| `town-staging-players` | public hostname only | test agents, playtests, the CI playtest | `players_access_client_id`, `players_access_client_secret` |
| `town-staging-admin` | admin hostname only | the CI deploy step, your own machine for admin | `admin_access_client_id`, `admin_access_client_secret` |

**Agents and the CI playtest, with the town CLI:** straight to `https://staging.newmans.dev`, with
the players' token in the CLI's environment (`TOWN_ACCESS_CLIENT_ID`, `TOWN_ACCESS_CLIENT_SECRET`;
CLI support is bead town-0da.7, in progress). Invites carry the real URL, as for any player:

```sh
npx convex run town:createInvite '{"name":"Rosa"}'     # over the admin connection, below
export TOWN_ACCESS_CLIENT_ID=$(terraform -chdir=infra/staging output -raw players_access_client_id)
export TOWN_ACCESS_CLIENT_SECRET=$(terraform -chdir=infra/staging output -raw players_access_client_secret)
node town.mjs join '<code>'
```

The CI playtest in **Deploy (staging)** does exactly this with the CLI's `develop` branch. It is
off until the repository variable `STAGING_CLI_SMOKE` is `true`, because it fails until the CLI
sends the headers; the deploy itself does not depend on it.

**Admin and deploys, over the admin hostname:** `staging-admin.newmans.dev` carries the whole
backend as raw TCP, behind Access with the admin token as the only way in (no email login, and
the players' token does not open it). `cloudflared access tcp` forwards a local port to it; CI
deploys this way, and so do you (and production will, later). Read the admin token from the
Terraform state, once per shell:

```sh
cd infra/staging
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...     # state bucket key, from your password manager
terraform init -backend-config="bucket=<state bucket>"
export TUNNEL_SERVICE_TOKEN_ID=$(terraform output -raw admin_access_client_id)
export TUNNEL_SERVICE_TOKEN_SECRET=$(terraform output -raw admin_access_client_secret)
cd ../..

cloudflared access tcp --hostname staging-admin.newmans.dev --url 127.0.0.1:8787   # leave running
```

Treat both tokens like passwords. The admin token stays with CI's deploy step and your machine;
give agents only the players' token. Even through the admin hostname, anything beyond public
functions still needs the admin key.

## Admin access

The admin key comes from the instance secret, with the pinned backend image:

```sh
docker run --rm --entrypoint ./generate_key \
  ghcr.io/convex/convex-backend:4133a70fbe1fb3565c51e806a362d3c11a4afed4 convex-self-hosted '<instance secret>'
```

Keys generated from the same name and secret all stay valid, though each one differs. With
`cloudflared access tcp` running (above):

```sh
export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:8787 CONVEX_SELF_HOSTED_ADMIN_KEY='<admin key>'
npx convex logs                                        # function logs
npx convex run town:listInvites
npx convex run town:revokeInvite '{"name":"Rosa"}'
```

Shell variables take precedence over `.env.local`, so this targets staging even if `.env.local`
points at the local backend. The dashboard, on your machine only, against the forwarded port:

```sh
docker run --rm -p 127.0.0.1:6791:6791 -e NEXT_PUBLIC_DEPLOYMENT_URL=http://127.0.0.1:8787 \
  ghcr.io/convex/convex-dashboard:4133a70fbe1fb3565c51e806a362d3c11a4afed4
```

## Backups and restore

**Backups:** DigitalOcean backs up the managed Postgres cluster daily and keeps 7 days, with
point-in-time recovery inside that window, off the droplet. Nothing to run. Spaces objects are not
backed up by DigitalOcean (they are stored redundantly, but a delete is final); the only files
today are optional music. For an extra, portable copy (tables plus files), for example before a
backend upgrade, run [`backup.sh`](backup.sh) on your machine with the admin connection and key
set as above.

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
4. Merge, run **Terraform (staging)** and approve. Terraform creates the new cluster from the
   backup, its firewall rule, and replaces the droplet so the backend points at the new cluster.
   Run **Deploy (staging)** once.
5. Check the town (`town look`, the spectator page). The old cluster is now outside Terraform: keep
   it until you are sure, then delete it in the control panel (it is billed until then).

**If the deployed code is ever lost** (functions return 500 and `npx convex deploy` fails because
the old module blobs are gone; with the S3 guard this should not happen): with the admin
connection and key set, `npx convex export --path snapshot.zip`; drop and recreate the database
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
3. Check the public path allowlist still matches the new client and backend (the WebSocket path
   carries the `convex` npm version; `publicPaths.test.ts` checks the installed one).
4. The Terraform plan on the pull request shows the droplet being replaced. Merge, run Terraform,
   approve, then run **Deploy (staging)**.

`cloudflared` (droplet image, and `.github/scripts/install-cloudflared.sh` for CI) and the images
in `Dockerfile.web` are pinned the same way and upgraded the same way.

## Debugging the droplet

The droplet accepts no inbound connections (DigitalOcean's Droplet Console uses SSH, so it cannot
connect either). SSH goes through the tunnel instead, on the SSH hostname
(`staging-ssh.newmans.dev`, behind Access):

- **Diagnose staging** (Actions > Diagnose staging > Run workflow, on the release branch): a
  read-only report of the containers, their recent logs, the first-boot log, memory and disk. It
  uses the admin service token and a key that can only run `town-diagnose`, which masks every
  secret before printing (the Actions logs of this repository are public). Start here.
- **You, in the browser:** open `https://staging-ssh.newmans.dev`, sign in with your email and
  PIN, and log in as `town`. Cloudflare issues a short-lived certificate for your sign-in; there
  is no password or key to keep. `town` can use Docker and read the logs:
  - `sudo town-diagnose` (the same report), `town-compose ps`, `town-compose logs -f web`
  - first boot: `/var/log/cloud-init-output.log`; page updates: `journalctl -u town-update-web`
  - never print `/opt/town/.env`: it holds the secrets
- **Last resort:** DigitalOcean's **Recovery Console** (Droplet > Access) is a screen and keyboard
  that needs no network, with the root password DigitalOcean emails when it creates the droplet.
  The `ssh_source_addresses` and `ssh_key_fingerprints` inputs still open direct SSH for
  break-glass use (adding a key replaces the droplet); remove them afterwards.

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
