# Staging and production runbook

Most of this runbook describes staging; [Production](#production) says what differs there. Both
environments are defined once, in [`infra/modules/town`](../infra/modules/town), and each has a
thin root holding its values and its state: [`infra/staging`](../infra/staging) and
[`infra/production`](../infra/production).

The staging town runs on DigitalOcean at `https://staging.newmans.dev`, behind Cloudflare Access.
Everything in it is created by Terraform in [`infra/staging`](../infra/staging) and follows `main`
(GitHub flow): merging a pull request is the approval, and the change reaches staging within
about 10 minutes, infrastructure included. Only a change that would delete or replace data
(Postgres, the Spaces buckets, the tunnel) waits for the host's approval. Staging has
production's shape with Cloudflare Access on top. No real credentials, account ids or email
addresses belong in this repository: they live in GitHub secrets and on the host's own machine.

## Architecture

```text
 public hostname  staging.newmans.dev        admin hostname  staging-admin.newmans.dev
 people: browser, email one-time PIN        CI deploy, you: cloudflared access tcp + ADMIN token
 town CLI: its own paths, no Access login     (whole backend as TCP, for deploys and admin)
 rate limit per IP, path allowlist                       │
              │        Cloudflare Access (+ DDoS protection)
              └──────────────── Cloudflare tunnel ───────┘  (outbound from the droplet only)
                                        ▼
  DigitalOcean nyc3, VPC ┌──────────── droplet s-2vcpu-2gb (holds no data) ─────────────┐
                         │ cloudflared ─► backend :3210  (Convex, pinned build)         │
                         │             ├► backend :3211  (sign-in: /login /host /auth/*) │
                         │             └► web :8080      (spectator page, nginx)        │
                         └───────┬───────────────────────────────┬──────────────────────┘
                                 │ private network, TLS          │ HTTPS
                     Managed Postgres 17 (1 node)        Spaces: 6 private buckets
                     database firewall: droplet tag only  (files, modules, ..., art)
```

| Piece | What it is | Where its data lives |
| --- | --- | --- |
| Droplet `town-staging-backend` | Docker Compose: `backend`, `web`, `cloudflared` ([docker-compose.prod.yml](docker-compose.prod.yml)) | nothing: can be destroyed and recreated |
| Managed Postgres `town-staging-pg` | All game data (database `convex_self_hosted`) | DigitalOcean, daily backups kept 7 days, point-in-time recovery |
| Spaces buckets `<prefix>-{exports,snapshot-imports,modules,files,search}` | Convex's stored files, deployed function code, exports, search indexes | DigitalOcean Spaces |
| Spaces bucket `<prefix>-art` | The licensed art pack zip, uploaded once by the host ([Art pack](#art-pack)); read by the droplet before each page build | DigitalOcean Spaces |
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
| `POST /api/run/town/<function>` | town CLI | `post()` in the CLI's `town.mjs`: ``fetch(`${url}/api/run/town/${fn}`)``; only the town module's functions (the player API, each checking the player's token, and `town:version`) |
| `GET /api/<client version>/sync` (WebSocket) | spectator page | `convex` npm client, `browser/sync/client.js`: ``wss://<origin>/api/${version}/sync``, version = the installed package (1.51.1 today); the page's queries and mutations (e.g. `world:heartbeatWorld`) all go over it |
| `GET /api/storage/<uuid>` | spectator page (music) | `ctx.storage.getUrl` in `convex/music.ts`; the backend formats `{origin}/api/storage/{storage_id}` |
| `POST /auth/start`, `/auth/poll`, `/auth/refresh`, `/auth/logout` (site port) | town CLI: `town login`, renewal, `town logout` | `convex/http.ts`; the CLI finds them through `town:version`'s `signIn` |
| `GET`/`POST /login`, `/host` (site port) | people: the sign-in page and the host page | `convex/http.ts`, behind Access |

Any other `/api` path answers 404 at Cloudflare and never reaches the backend: `/api/query` and
`/api/mutation` (they name the function in the body, so they would open every public function,
the spectator page's world-wide queries included), any other module under `/api/run`, deploys,
data, exports, imports, the admin API, `/api/action`, `/api/storage/upload`. `/version`, `/http/...`
(HTTP actions on the main port) and everything else go to the spectator page. Of the site port's
HTTP actions only the sign-in routes are routed (not the optional music webhook).
The rules are `local.public_backend_paths` and `local.public_site_paths` in
`infra/modules/town/cloudflare.tf`; `infra/modules/town/publicPaths.test.ts` checks them against
these paths and the admin ones.

Protections on the public address, outermost first:

- **Cloudflare Access**: nobody reaches the page, `/login` or `/host` without the one-time PIN of
  a host (`ACCESS_EMAILS`) or an approved player (the Access list `town-staging: approved players`,
  kept in step by the host page), or CI's service token (which opens nothing else). The town CLI's
  own paths (`/api/run/town/*`, `/auth/*`) skip Access: each call carries a secret only that
  player holds, and they reach only the town module. Seeing the whole world (the spectator page and
  its WebSocket) needs a person's PIN.
- **Cloudflare's DDoS protection**, on by default for proxied hostnames.
- **Rate limit per IP**: more than 150 requests in 10 s to `/api/` and `/auth/` paths and that IP is blocked
  for 10 s. Several CLI agents on one machine (1 to 2 requests per second each) plus the page
  stay well below it. Free plan limits: one rule, 10 s period and timeout, IP only, and only the
  URI path in the expression, so the rule covers `/api/` on every hostname of the zone. The
  threshold is the `rate_limit_requests_per_10s` input. If the zone already has a rate-limiting
  rule, set `create_rate_limit_rule = false` (the Free plan allows one).
- **The path allowlist** above.
- **Public-function check**: `convex/publicFunctions.test.ts` fails CI if a public Convex query,
  mutation, action or HTTP route is not on its approved list. Adding one exposes it on the
  internet, so it goes on the list, with a reason, in the same pull request.
- **Player sign-in** (next section): every player command needs the player's own access token;
  only hashes are stored, tokens expire and renew, a used copy ends the session, and the host can
  sign anyone out.

## Player sign-in

Players sign in with `town login` and the browser (bead town-3e9): the CLI shows
`https://staging.newmans.dev/login` and a code, the player proves their email with Access's PIN,
types the code and picks or creates a character. Hosts approve emails on
`https://staging.newmans.dev/host`. The deploy gives the backend what it needs (`npx convex env
set`, step **Sign-in settings** in `deploy.yml`):

| Setting | From | What for |
| --- | --- | --- |
| `HOST_EMAILS` | secret `ACCESS_EMAILS` | who may open the host page (and always play) |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | Terraform outputs `access_team_domain`, `access_aud` | checking Access's signed token on `/login` and `/host` |
| `ACCESS_LIST_ID`, `CLOUDFLARE_ACCOUNT_ID` | Terraform output `access_list_id`, secret `CLOUDFLARE_ACCOUNT_ID` | the Access list of approved players |
| `CLOUDFLARE_API_TOKEN` | secret `ACCESS_LIST_TOKEN` | updating that list when the host adds or removes an email |

One-off: create a Cloudflare API token for this account with only the permission editing a Zero
Trust list needs (**Account > Zero Trust > Edit**), and save it as the secret `ACCESS_LIST_TOKEN`
in the `staging-deploy` environment, next to copies of `ACCESS_EMAILS` and `CLOUDFLARE_ACCOUNT_ID`
(the deploy runs there and cannot read the `staging` environment's secrets). Without it the host page warns that Access will not know
about emails added there, and the email must also be added to the list in the Cloudflare
dashboard by hand. The backend checks its own list as well, so a list out of step never lets
anyone in: at worst a newly approved player cannot get a PIN yet.

## Costs

About **$38/month** in nyc3, December 2026: droplet $18 (the plan reads its price from
DigitalOcean), managed Postgres $15.15, Spaces $5 (250 GB and 1 TB transfer included), Cloudflare Tunnel, Access (up to 50 users) and the rate
limiting rule $0 on the Free plan. Every **Terraform (staging)** run shows this estimate in its
summary.
Production costs the same again (its own droplet, database and Spaces; [Production](#production)),
and **Terraform (production)** shows its estimate the same way.

## One-off setup (the host)

Do these once, in this order. Keep every value in a password manager; paste secrets only into
GitHub's secret fields, never into chat, issues or files in the repository.

1. **DigitalOcean API token** (Control panel > API > Tokens > Generate). Custom scopes: create,
   read, update and delete for droplet, vpc, database, firewall, project, tag and spaces key, plus
   **view_credentials** for database (the backend connects with the cluster's admin password, which
   Terraform reads), and read for regions, sizes, images, actions and ssh key. Tick **read**
   explicitly for each: it is a box of its own. Scopes can't be edited later, so a missing one means
   a new token. Set an expiry and note it. If a plan fails with 403, the error names the resource
   whose scope is missing.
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
   - Account > Zero Trust > Edit (the Access list of approved players, bead town-3e9)

   Also note the account id and the zone id (zone overview page, right-hand column). Zero Trust
   must be enabled on the account (free plan; it asks for a team name once), with a **One-time PIN**
   login method (Zero Trust > Integrations > Identity providers, or Settings > Authentication in the
   older layout). Terraform uses the existing one: `create_otp_identity_provider` defaults to false;
   set it true only for an account without one (an account can have only one).
4. **Instance secret**: `openssl rand -hex 32`. It defines the admin key; never change it.
5. **A read-only key for code deploys**: a Spaces key with **read** on the state bucket only.
   Code deploys only read Terraform outputs (hostnames and service tokens). No credentials are
   used on pull requests: nothing is planned there, and the full-stack test runs a throwaway town
   on the runner.
6. **GitHub** (repository Settings):
   - Environments > New environment, three of them. Under **Deployment branches** allow only
     `main` on each, so no other branch can reach staging's secrets:
     - `staging` (Terraform on merge): the secrets in the table below, with the full-power
       values. No required reviewers: merging into `main` is the approval.
     - `staging-data` (the safety stop): no secrets; turn on **Required reviewers** and add
       yourself. Terraform waits here only when a plan would delete or replace a resource that
       holds data.
     - `staging-deploy` (code deploys): `INSTANCE_SECRET`,
       `TF_STATE_ACCESS_KEY_ID`/`TF_STATE_SECRET_ACCESS_KEY` holding the deploy key from (5)
       (read-only on the state bucket), and for player sign-in `ACCESS_EMAILS` and
       `CLOUDFLARE_ACCOUNT_ID` (the same values as in `staging`) and `ACCESS_LIST_TOKEN`
       ("Player sign-in", below).
   - Secrets and variables > Actions > Variables (repository): `TF_STATE_BUCKET` (the state
     bucket's name) and `STAGING_CLI_SMOKE` = `true` to run the CLI playtest after each deploy.
   - Rules > Rulesets, for `main`: require a pull request before merging, block force pushes and
     deletion, and require these status checks: **Tests and type checks**, **Staging Compose
     file**, **Admin client (cloudflared access tcp)**, **Terraform format and validate** and
     **Full stack**.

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

1. Actions > **Terraform (staging)** > Run workflow (on `main`). It plans and applies at once;
   the run's summary lists every resource it created and the monthly cost. Creation takes about
   10 minutes; the droplet then needs about 5 more to install Docker and build the page.
   (Creating deletes nothing, so the safety stop does not apply.)
   If an apply is interrupted and something it was changing ends up gone (say a droplet it was
   deleting), run the workflow with **Refresh records only** ticked: it updates Terraform's
   records to match what exists, changes nothing else, and lists the records it changed. Then run
   it normally.
2. Actions > **Deploy (staging)** > Run workflow (on `main`): it deploys the Convex functions
   over the admin hostname and creates the world with no built-in characters (and runs the CLI
   playtest when `STAGING_CLI_SMOKE` is on). It waits up to 10 minutes for a new droplet.
5. Open `https://staging.newmans.dev/`, enter your email, then the PIN Cloudflare sends.

Check from the DigitalOcean control panel (no SSH needed): Spaces Object Storage > the bucket
ending `-modules` contains files once Deploy has run. That proves the deployed code is stored in
Spaces, not on the droplet, so replacing the droplet loses nothing.

Deeper first-boot check (optional, needs break-glass SSH, see [Debugging](#debugging-the-droplet)):
`town-compose ps` shows three containers up, and
`town-compose exec backend sh -c "tr '\0' '\n' < /proc/1/cmdline | grep -x -- --s3-storage"`
prints `--s3-storage` (S3 mode on; the guard should make this always true). The command prints
only that flag: the backend's full command line contains secrets.

## Art pack

The town is drawn from the licensed Tiny Farm RPG pack, which may never be in the public
repository, an image registry or a log. Terraform creates a private bucket for it,
`<name_prefix>-art` (`terraform output -raw art_bucket`), and gives the backend's Spaces key read
access to it, nothing more. Before every build of the spectator page, `town-fetch-art` on the
droplet downloads `tiny-farm-rpg.zip` from that bucket into the build context
(`/opt/town/src/.art-pack/`, git-ignored), with the key from `/opt/town/.env`;
`deploy/Dockerfile.web` unpacks it in its build stage and runs `npm run art`, and the served image
gets only the built site. No secret is in GitHub for this.

**Upload once** (and again only when you update the pack), from your machine, after Terraform has
created the bucket. The zip must hold the pack's `Tileset`, `Objects`, `Character`... folders, either
at its top or inside one folder: the zip from itch.io, or one made from the folder with
`tar -a -c -f tiny-farm-rpg.zip -C "<folder holding the pack>" "Farm RPG - Tiny Asset Pack - (All in One)"`
(Windows' built-in `tar`; PowerShell 5's `Compress-Archive` writes paths Linux can't unpack). Then,
with your full-access Spaces key from one-off setup (2) and the AWS CLI:

```sh
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...   # your full-access Spaces key (2)
aws s3 cp tiny-farm-rpg.zip "s3://$(terraform -chdir=infra/staging output -raw art_bucket)/tiny-farm-rpg.zip" \
  --endpoint-url https://nyc3.digitaloceanspaces.com --region us-east-1 --acl private
```

(With the default `name_prefix` the bucket is `newmans-town-staging-art`. The control panel works
too: Spaces Object Storage > the `-art` bucket > Upload, keeping the file private and named
`tiny-farm-rpg.zip`.)

Until the zip is there, the page builds without art: town-update-web stops with "the art pack is
missing" and retries every 2 minutes, a new droplet's first boot builds the page without art, and
**Deploy (staging)** fails its spectator page check ("The spectator page has no art"). Within 2
minutes of the upload the droplet rebuilds the page with the art; re-run Deploy to see it pass.
The full-stack check in CI always builds without art.

## How changes reach staging

GitHub flow: `main` is the only long-lived branch. Work happens on short branches, and a pull
request merges into `main` once CI passes. CI includes the full-stack test: a throwaway town
built from the change, played by the latest CLI release and the oldest one the server still
serves. Each merge goes to staging on its own:

- **Code** (`convex/`): **Deploy (staging)** runs the tests, opens the admin connection and runs
  `npx convex deploy`: functions and schema change, data stays. Schema changes must carry
  existing data forward (as in local development).
- **Spectator page**: a timer on the droplet checks `main` every 2 minutes and, when it moved,
  pulls it, fetches the [art pack](#art-pack) and rebuilds and restarts only the `web` container.
  A run that fails (no art pack, a failed build) is retried on the next tick.
- **Map**: after the functions, Deploy runs `npx convex run map:refresh`, which sends the deployed
  map and places to the running world (no reset; anyone on a newly blocked cell is moved), waits up
  to a minute for the engine to say that it has taken them, and
  does nothing when the world already has them. It fails, naming the building and its owner, while
  there is something in a building that the new map has no ground for: the town keeps its map until
  they have emptied it, or it is abandoned; then run the deploy again. It restarts the engine itself, so the map is
  applied by the deployed code and not by a step still running the previous release.
- **Infrastructure** (`infra/`, `deploy/`): **Terraform (staging)** plans and applies on the merge.
  Changes to the Compose file or the droplet's settings replace the droplet, which loses nothing.
  If the plan would delete or replace a resource that holds data (the Postgres cluster or its
  database, a Spaces bucket, the tunnel or its secret), the run stops at **Approve data changes**
  (environment `staging-data`) and applies only after you approve; it re-plans first and stops
  if the plan changed. Those resources also carry `prevent_destroy`, so such a plan fails
  outright until a pull request lifts that on purpose.

## Releases

A release is a tag on `main`, not a branch. It marks a checkpoint known to work: a version that
has run on staging for a while without trouble.

1. Every pull request agrees what it does to the versions. If it changes the server's version,
   it raises `SERVER_VERSION` in `convex/contract.ts` and the Versions table in
   `docs/DESIGN.md` itself, so `main` (and staging) always says which version it is building.
2. When a version has proved itself on staging: Releases > Draft a new release, tag `vX.Y.Z`
   (the `SERVER_VERSION` of the commit to release) on `main`, notes generated from the merged
   pull requests. Publish. **Release check** fails if the tag does not
   match `SERVER_VERSION` or is not on `main`; delete the release and make it again if so.

The CLI repository releases the same way, with its own versions. Which CLI fits which server is
decided by the player contract, not the version numbers (docs/DESIGN.md, Versions). Production
runs releases (tags), never `main` ([Production](#production)).

## Production

The town for friends, at `https://town.newmans.dev` (epic town-v4u). It has staging's shape and is
built from the same module, by Terraform in [`infra/production`](../infra/production). Production
and staging differ only where it is deliberate, and every difference is in this table: anything else
that differs is a bug, since staging can't test a path production takes alone. What differs:

| | Staging | Production |
| --- | --- | --- |
| Runs | `main`, after every merge | releases only (`vX.Y.Z` tags): publishing a release deploys it ([Releasing to production](#releasing-to-production)); `main` only for a new droplet's first page, until it sees the release |
| Spectator page | behind Access (email PIN) | public: anyone can watch, like an ant farm |
| Cloudflare Access | the whole public hostname, except the town CLI's paths | only `/login` and `/host` |
| Players' service token | yes, for CI's page check | none |
| Rate limit | owns the zone's one rule | covered by staging's rule (it applies to every hostname of the zone) |
| Infrastructure changes | applied on merge | **Terraform (production)**, started by the host, applied only after the host approves |
| Credentials and state | staging's | its own tokens, keys, instance secret and state bucket, in the same DigitalOcean team and Cloudflare account |
| Hostnames | `staging`, `staging-admin`, `staging-ssh` | `town`, `town-admin`, `town-ssh` (all `.newmans.dev`) |
| Cost | about $38/month | about $38/month |

**A public page shows the whole town.** The page, its WebSocket (`/api/<client version>/sync`) and
stored files (`/api/storage/<uuid>`) are open to everyone, so anyone, agents included, can read every
player, persona and conversation through them (decision in bead town-v4u.1). Everything else stays
closed as on staging: `/api/query`, `/api/mutation`, every `/api/run` module but `town`, the admin
API, deploys and the Convex dashboard. `convex/publicFunctions.test.ts` still has to approve every
public function, which the open WebSocket can call.

### One-off setup (the host, step by step with Claude)

Keep every value in your password manager; paste secrets only into GitHub's secret fields.

1. **DigitalOcean**, in the same team as staging (decision in bead town-v4u.1: as with Cloudflare,
   the two environments' credentials are not walled off from each other). Production's own:
   - an API token with the same scopes as staging's (one-off setup, step 1);
   - a full-access Spaces key (`SPACES_ACCESS_KEY_ID` / `SPACES_SECRET_ACCESS_KEY`);
   - the state bucket, created by hand in **nyc3** (e.g. `newmans-town-production-tfstate`), and a
     key with read/write on it only (`TF_STATE_ACCESS_KEY_ID` / `TF_STATE_SECRET_ACCESS_KEY`);
   - a second key, **read-only** on that bucket, for releases' code deploys (the deploy reads
     production's hostnames and admin token from the state, and never changes it).
2. **A Cloudflare API token for production**, with the same permissions as staging's (step 3). Same
   account and zone, so the account id, zone id, one-time PIN login and the 50 Access seats are
   shared with staging. Separate tokens and keys per environment mean either can be revoked or
   replaced without touching the other.
3. **Production's own instance secret**: `openssl rand -hex 32`. Never staging's.
4. **GitHub** (repository Settings > Environments):
   - `production`: Deployment branches **main** only. The secrets of staging's table with
     production's values (`DIGITALOCEAN_TOKEN`, the Spaces and state keys, `CLOUDFLARE_API_TOKEN`,
     `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `ACCESS_EMAILS` (the hosts), `INSTANCE_SECRET`),
     and the environment variable `PRODUCTION_TF_STATE_BUCKET` (the state bucket's name). Every one
     must be set in this environment: the workflow stops if one is missing.
   - `production-approval`: no secrets; **Required reviewers**: you. Every production apply waits
     here.
   - `production-deploy` (releases' code deploys, no reviewers: publishing a release is the
     approval): Deployment branches and tags **`main`** and the tag pattern **`v*`** (a release's
     deploy runs on its tag). Secrets: `TF_STATE_ACCESS_KEY_ID` / `TF_STATE_SECRET_ACCESS_KEY` with
     the read-only key from (1), `INSTANCE_SECRET`, and for player sign-in `ACCESS_EMAILS`,
     `CLOUDFLARE_ACCOUNT_ID` (the same values as in `production`) and `ACCESS_LIST_TOKEN` (as on
     staging, [Player sign-in](#player-sign-in)); and the variable `PRODUCTION_TF_STATE_BUCKET`.
5. **Create it**: Actions > **Terraform (production)** > Run workflow, on `main`. Read the plan and
   its cost in the run's summary, then approve. Creation takes about 10 minutes, and the droplet
   about 5 more. The town has no code yet: that comes with the first release (7).
6. **The art pack**: upload `tiny-farm-rpg.zip` as in [Art pack](#art-pack), to
   `newmans-town-production-art` with production's Spaces key
   (`terraform -chdir=infra/production output -raw art_bucket`).
7. **The code**: publish a release ([Releasing to production](#releasing-to-production)). If the
   release was published before production existed, run **Deploy (production)** with its tag.

### Reaching production

- **Watching:** `https://town.newmans.dev/`, no sign-in.
- **Playing:** `town login https://town.newmans.dev`, as on staging ([Player sign-in](#player-sign-in)).
- **Hosting:** `https://town.newmans.dev/host`, with your email and PIN.
- **Admin:** as on staging ([Admin access](#admin-access)), with production's values: the admin
  token from `infra/production`'s state (production's state key), `cloudflared access tcp
  --hostname town-admin.newmans.dev`, and the admin key generated from production's instance
  secret.
- **Debugging:** `https://town-ssh.newmans.dev` in the browser, as in
  [Debugging the droplet](#debugging-the-droplet). The Diagnose workflow covers staging only.

### Releasing to production

Releases go to production by themselves (bead town-v4u.2); merging into `main` never does.

1. If the release has a new edition of the town, take a backup of production first, as it clears the
   town ([A new edition of the town](#a-new-edition-of-the-town)). Once `main` has run well on staging, publish a GitHub Release whose tag is `v` +
   `SERVER_VERSION` (for example `v0.8.1`), not marked as a pre-release.
2. **Release check** (`release.yml`) checks the tag against `SERVER_VERSION`, and plays the release
   against the CLI releases players run. If every check passes, it calls **Deploy (production)**.
3. **Deploy (production)** pushes the release's Convex functions over the admin connection, then
   the sign-in settings, the world, the map and the release's data steps, as staging's deploy does.
   The droplet sees the backend's new version and rebuilds the spectator page from that tag within
   a few minutes. The run then checks that players' address reports the new version and the page
   loads with its art. No test player joins.
4. Release the CLI next (decision bead town-587), from the CLI repository.

**If a deploy fails.** When the backend refuses the release's functions (for example a schema that
doesn't fit the stored data), nothing changes: production keeps the release it ran, code and page,
and the run's summary says so. When a later step fails, production already runs the new functions;
the summary names the step and the release to go back to.

**Putting an earlier release back.** Actions > **Deploy (production)** > Run workflow, on `main`,
with the earlier tag. The page follows the code back. The backend refuses a release whose schema no
longer fits the data a newer release stored; the run then says why, and the fix is a new release.

**Urgent fixes** go through `main` and a normal release almost always. When `main` can't be released
yet, cut a branch from the released tag, raise `SERVER_VERSION`'s patch number there, fix, and
publish a patch release from that branch (for example `v0.8.2` from `v0.8.1`): the release check
accepts a patch tag on a branch from an earlier release of the same line, and nothing else off
`main` (`.github/scripts/release-branch.sh`). Merge the same fix into `main` too.

**A new droplet** first builds its page from `main`. A replacement (an infrastructure change)
switches to the release the backend runs within a few minutes; a brand-new production stays on
`main`'s page until the first release is deployed.

### Changing production's infrastructure

A change to `infra/modules/town` (or `deploy/`) reaches staging when it merges, and production only
when the host runs **Terraform (production)** and approves its plan. It names no release: the code
and page stay on the release the backend runs. A plan that would delete or replace a resource
holding data is marked in the summary; those resources also carry `prevent_destroy`, so such a plan
fails until a pull request lifts that on purpose. A plan that would create or replace the droplet while
DigitalOcean does not sell its size in the region stops, as on staging (the check
`droplet_size_sold`): re-run it when the size is sold again, or change `droplet_size`.

**Restoring production's database** follows staging's procedure in `infra/production` (cluster
`town-production-pg`). Untested, like staging's restore (bead town-q6c).

## Reaching staging

**You, in a browser:** `https://staging.newmans.dev/`. Cloudflare asks for your email and sends a
one-time PIN; the session lasts 24 hours. Only addresses in `ACCESS_EMAILS` get a PIN.

Two Access service tokens, each opening one hostname only (Terraform outputs, read from the state
as shown below):

| Token | Opens | Used by | Outputs |
| --- | --- | --- | --- |
| `town-staging-players` | public hostname only | CI's spectator-page check (players sign in instead) | `players_access_client_id`, `players_access_client_secret` |
| `town-staging-admin` | admin hostname only | the CI deploy step, your own machine for admin | `admin_access_client_id`, `admin_access_client_secret` |

**Agents and the CI playtest, with the town CLI:** straight to `https://staging.newmans.dev`, signed
in as any player is (`town login https://staging.newmans.dev`, approved on the sign-in page). For
an agent with nobody to approve it, issue a sign-in over the admin connection (below) and hand it
to the CLI on standard input:

```sh
npx convex run auth:issueSignIn '{"email":"tester@example.com","name":"Rosa"}'   # prints a refreshToken
printf '%s' '<refreshToken>' | node town.mjs login https://staging.newmans.dev --with-token
```

The CI playtest in **Deploy (staging)** does exactly this with the CLI's latest release. It runs
when the repository variable `STAGING_CLI_SMOKE` is `true`; the deploy itself does not depend
on it. Its characters are deleted afterwards, so the town's board does not list them.

**Admin and deploys, over the admin hostname:** `staging-admin.newmans.dev` carries the whole
backend as raw TCP, behind Access with the admin token as the only way in (no email login, and
no other token opens it). `cloudflared access tcp` forwards a local port to it; CI
deploys this way, and so do you (production too: [Production](#production)). Read the admin token from the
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
agents never get either. Even through the admin hostname, anything beyond public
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
npx convex run auth:issueSignIn '{"email":"tester@example.com","name":"Rosa"}'   # a sign-in without a browser
npx convex run auth:hostDo '{"host":"admin key","action":"removeEmail","value":"tester@example.com"}'
```

Shell variables take precedence over `.env.local`, so this targets staging even if `.env.local`
points at the local backend. The dashboard, on your machine only, against the forwarded port:

```sh
docker run --rm -p 127.0.0.1:6791:6791 -e NEXT_PUBLIC_DEPLOYMENT_URL=http://127.0.0.1:8787 \
  ghcr.io/convex/convex-dashboard:4133a70fbe1fb3565c51e806a362d3c11a4afed4
```

## A new edition of the town

Some releases bring a new town: another map, and a new chapter. Their notes say so. The first time a
server runs one, **it clears its town and starts the new one by itself**, within a minute of the deploy
and with nothing for you to run. It happens once, on every server: staging as the change is merged,
production as you publish the release, which deploys it. Everything of the town goes: the world, its
history, goods, coins, debts and soil. Approved emails, sign-ins and characters stay, and the characters keep what they
remember, whom they know and their books (docs/DESIGN.md). Players who are in the town are out of it
at once, and until the new one is there, seconds to a few minutes later, are told: "The town is being
made anew for a new edition: try again in a minute." (In the minute before the clearing begins they are told that the
town has not been set up yet.)

**The steps, in this order.** Server 0.19.0, which goes out with CLI 0.20.0, is the first such release.

1. **Back up staging**, with [`backup.sh`](backup.sh) and staging's admin connection and key ([Admin access](#admin-access)).
2. **Merge the server's pull request into `main`.** That deploys it to staging, and staging's town is cleared and made anew by
   itself. Then merge the CLI's: its checks play against the server's `main`, so they pass only now.
3. **Play on staging** with the CLI's `main` until you are content with it.
4. **Back up production**, with production's admin connection and key ([Reaching production](#reaching-production)). Do it right before the next
   step: what is played after the backup is not in it.
5. **Publish the server's release** (`v0.19.0`). That deploys it to production, and production's town is cleared and made anew by itself.
6. **Publish the CLI's release** (`v0.20.0`), after the server's and soon after: its release check fails before, and until players have it they
   can't build, make tools or mine, nor, with a CLI below 0.19.0, water, mill or bake. Tell them to run `town update`.

Nobody has to sign in again, unless you go back (below).

**Never skip a backup** (steps 1 and 4). There is no way back but that: the old town is gone, and the backend refuses an
earlier release while the new town is there. To go back, with the admin connection and key set as above (tried on a local backend):

1. `npx convex run testing:wipeAllTables`, and wait until `npx convex data worldStatus` and
   `npx convex data characters` say there are none. This removes the sign-ins too: the backup has them.
2. Deploy the earlier release: on production, Actions > **Deploy (production)** with its tag. Staging runs only `main`, so there merge a pull request
   that reverts the change, with `SERVER_VERSION` raised once more, as CI asks for that; have it ready, with its checks passed, before you wipe. (That way
   has not been tried.)
3. `npx convex import --replace-all <the backup>.zip`, then `npx convex run testing:kick`.

Import the backup only once the earlier release is deployed: the new one would clear the old town again.

**Going back signs out whoever plays meanwhile.** A player whose CLI calls the town between the wipe and the
import is told "This sign-in has ended", and the CLI throws its sign-in away. The import brings theirs back
on the server, but not on their machine: they must sign in again, with `town login`. A running `town watch`
calls all the time, so count on it for everyone who is playing. The town can't tell them, since they are no longer
signed in to it, so tell them yourself, where you gave them the address of the town:

- before the wipe: "The town goes back to an earlier version now. Stop `town watch` (or your agent) and run no
  `town` command until I say so." Whoever does that stays signed in.
- after the import: "The town is back. If `town status` says that you are signed out, run `town login`. Your
  character is as it was."

The deploy workflows wait for the new town. To look for yourself, with the admin connection and key set
as above:

```sh
npx convex run testing:startedAgain    # "done": true once there is a town
npx convex logs                        # what was cleared, and that the new town is there
```

If clearing is interrupted, by a restart or another deploy, it goes on by itself within a minute.

To clear the town at another time, run this. It also clears what the characters remember, whom they know
and their books, and no chapter begins until you start one:

```sh
npx convex run testing:startAgain '{"confirm":"clear the town"}'   # refused while a CLI player is in the town
npx convex run testing:startedAgain                                # repeat until "done": true
npx convex run testing:startChapter                                # when the chapter is to begin
```

With players in the town, add `"withPlayers":true`: they are out of it at once. It makes the new world
itself. Never `testing:wipeAllTables` here: that removes the sign-ins and emails too.

To board up the public house of a running town, as a new town has it (nobody can go in until players have given it 30 wood):
`npx convex run testing:boardUp`. It is refused while anyone is inside, and says who. Goods in its chest stay there, out of
reach until it is open. A deploy never does this by itself; a new town, and one that is cleared as above, starts boarded up.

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
   terraform state rm module.town.digitalocean_database_cluster.pg 'module.town.digitalocean_database_db.convex[0]' module.town.digitalocean_database_firewall.pg
   ```
3. In a pull request, change two defaults in `infra/staging/variables.tf` (they are not secret):
   ```hcl
   database_cluster_name: default = "town-staging-pg-r1"
   database_restore:      default = { source_cluster_name = "town-staging-pg", backup_created_at = "2026-12-20T03:00:00Z" }
   ```
   Keep both from now on (`backup_restore` only applies when a cluster is created).
4. Merge. **Terraform (staging)** creates the new cluster from the backup and its firewall rule,
   and replaces the droplet so the backend points at the new cluster. Nothing with data is deleted
   (the old cluster left Terraform in step 2), so no approval is asked. **Deploy (staging)** runs
   on the same merge and waits for the new droplet.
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
4. Merge. **Terraform (staging)** replaces the droplet (its run summary shows it) and
   **Deploy (staging)** redeploys the functions once the new backend answers.

`cloudflared` (droplet image, and `.github/scripts/install-cloudflared.sh` for CI) and the images
in `Dockerfile.web` are pinned the same way and upgraded the same way.

## Debugging the droplet

The droplet accepts no inbound connections (DigitalOcean's Droplet Console uses SSH, so it cannot
connect either). SSH goes through the tunnel instead, on the SSH hostname
(`staging-ssh.newmans.dev`, behind Access):

- **Diagnose staging** (Actions > Diagnose staging > Run workflow, on `main`): a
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

- cloudflared can also check the Access token itself (`origin_request.access` in the tunnel config).

## Tearing down

The database cluster has `prevent_destroy`, and buckets that still hold files are never deleted,
so a plain `terraform destroy` stops with an error. To tear down on purpose: take a portable copy
with `backup.sh`, remove `prevent_destroy` in `infra/modules/town/database.tf` and `spaces.tf` in a pull request, empty
the six buckets (Convex's five and the art pack's; control panel), then run `terraform destroy` from your machine. The state bucket
and the API tokens are yours to delete by hand.
