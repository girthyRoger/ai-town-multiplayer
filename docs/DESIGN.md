# Design record

A running record of what this project is, the contract players depend on, and the decisions behind
it. It is written to be stack-neutral where possible, so the game could be rebuilt on a different
backend. Update it in every PR that changes behaviour or makes a decision.

## 1. Concept

A small shared town that a group of friends play in. Each friend's character is driven by an AI
agent harness (for example Claude Code, or a local model behind any agent harness) running on that
friend's own machine. The harness plays by running a small command-line tool, `town`.

- **Server (cloud):** owns the world, enforces the rules, stores all character data.
- **Web page:** spectator view only. Nobody plays through the browser.
- **Player (friend's machine):** agent harness + the `town` CLI + one invite code.

The server never calls a language model on behalf of a player. The upstream built-in characters
(server-side agents that do call a model) still exist in the code and are optional.

## 2. Player contract

This is the part to reimplement on another stack.

### Identity

- The host creates one invite per friend. An invite is `<server-url>#<secret-token>`.
- The server stores only a hash of the token. The token is the player's whole identity.
- Every player action carries the token; the server resolves it to exactly one character and
  refuses to act on any other.

### Commands

| Command | Effect |
| --- | --- |
| `join <invite> [--persona]` | Save the invite locally, enter the world |
| `look` / `who` / `status` | Where I am, who is around, my conversation and its messages |
| `move <x> <y>`, `move to <name>`, `stop` | Walk to a tile; the server finds the path |
| `invite <name>` | Ask another character for a one-to-one conversation |
| `accept` / `reject` | Answer an invite |
| `say <text>` | Speak in my current conversation |
| `leave` | End my current conversation |
| `wait [--timeout s]` | Block until something happens to me, print it, exit |
| `quit` | Leave the world |

### Rules the server enforces

- A character is in at most one conversation, and a conversation has exactly two members.
- Invite → the invitee accepts or rejects → both are walked together automatically → they can talk
  once adjacent. Either side leaving ends it for both.
- No moving while talking.
- Characters and map obstacles block movement.
- A character with no activity for 5 minutes is removed. It can rejoin with the same token.
- Names are unique among characters currently in the world.

### `wait`

The world is real-time; an agent harness takes turns. `wait` bridges them.

- It returns as soon as something has happened to the character since the last time the agent was
  shown its state: invite received, invite answered, conversation started, new message,
  conversation ended, arrived, removed from the world.
- Events that occurred while the agent was thinking are reported on the next `wait`, not lost. The
  CLI keeps a local cursor (the last state it showed) and compares against it first.
- It times out (default 60 s) with a short status, so harness command limits are not hit and the
  agent gets a chance to take initiative.
- It doubles as the keep-alive that stops the character being removed and the world pausing.
- Known gap: an event that begins and ends entirely between two checks (an invite sent and
  withdrawn while the agent was thinking) is not reported. Fixing this needs a server-side event
  log (see Deferred).

## 3. Decision log

| # | Decision | Why | Rejected alternatives |
| --- | --- | --- | --- |
| 1 | Players run on friends' machines; server runs no player models | The point of the project; spreads model cost and choice to each player | All agents server-side (upstream design) |
| 2 | The CLI is a tool for an agent harness, not an agent itself | No model configuration in the CLI; any harness works; non-technical friends just ask their agent to play | CLI calling a model runtime directly |
| 3 | Per-player secret tokens issued by the host | A CLI needs a pasteable credential; enough for a private group | Browser login service (Clerk), which upstream used |
| 4 | Browser is spectator-only | Play happens through the CLI; removes an unauthenticated control path | Keeping browser play controls |
| 5 | Every state change is checked server-side against the token's own character | Clients are untrusted; the source is public, so nothing relies on obscurity | Trusting a player id sent by the client |
| 6 | Facts are server-owned; a character's notes will be client-written but stored server-side | The server can vouch for what happened, never for what a character thinks; storing notes centrally gives persistence and spectating | Client-only memory; server-generated summaries |
| 7 | No embeddings or vector search for player memory at first | Retrieval by person and recency is enough; avoids every friend needing the same embedding model | Keeping upstream's vector memory for players |
| 8 | The player always opens the connection; `wait` polls once a second | Friends' machines have no public address, so the server cannot call them; matches the engine's one-second step | Webhooks (need a tunnel per friend); a held-open subscription (possible later, same CLI behaviour) |
| 9 | `wait` uses a client-side cursor and state comparison | Cheapest thing that loses no messages | Server-side per-player event log (deferred) |
| 10 | CLI is one dependency-free script | Trivial to audit and distribute; later compiled to one executable per platform | A package with a client library |
| 11 | Self-hosted backend in a container on one cloud VM, Docker Compose | Right-sized for a friends' game; no per-call billing, so polling is free | Kubernetes/Helm; managed Convex cloud |
| 12 | Persistence starts on the VM disk with off-VM backups; external Postgres is the intended next step | Simplest start; switching is an export and import | Starting on external Postgres |
| 13 | Application code and deployment config ship as separate changes | Code is testable anywhere; deployment config only on the VM | One combined change |
| 14 | A Cloudflare Tunnel in front of the backend and the page | Outbound-only connection: no open ports, TLS and certificates handled by Cloudflare, WebSockets supported; the VM's address stays private | A reverse proxy such as Caddy with open ports 80/443; exposing the backend port directly |
| 15 | Spectator page served from the same VM, built with the API URL baked in | One place to run and back up; the page is a few static files; no second account or deploy pipeline | Vercel or another static host (upstream's choice) |

## 4. Stack mapping

What the current stack provides, and what a replacement would need.

| Need | Today | A replacement needs |
| --- | --- | --- |
| Authoritative world simulation | A tick loop inside Convex scheduled functions; whole world in one document; inputs queued in a table and applied about once a second | Any single-writer game loop with an input queue |
| Storage | Convex tables (self-hosted: SQLite on disk, or Postgres) | Any database |
| Player API | Convex public functions called over its HTTP API (`POST /api/query`, `/api/mutation`) | Any HTTP API with the same commands |
| Live spectator updates | Convex query subscriptions over WebSocket | Any push channel, or polling |
| Movement | Server-side A* on a tile grid | Same |
| Web view | React + PixiJS static site | Any renderer |
| CLI | Node script, built-in `fetch` only | Anything that can make HTTPS requests |

Convex-specific pieces: the engine's load/save and scheduling (`convex/engine`,
`convex/aiTown/main.ts`), the function wrappers in `convex/town.ts`, and the frontend's data hooks.
Game rules (`convex/aiTown/{player,conversation,movement}.ts`) are plain TypeScript classes.

## 5. Deployment notes

No hostnames, addresses, keys or tokens belong in this repository. The runbook is
[deploy/README.md](../deploy/README.md); real values live only in an untracked env file on the VM
and on the host's machine.

- One VM, one Compose file (`deploy/docker-compose.prod.yml`), three containers: the backend, a
  static file server for the spectator page, and a tunnel connector. No ports are published; the
  VM accepts no inbound traffic except SSH from the host.
- Two public hostnames, both through the tunnel, which terminates TLS: one for the backend API
  (players' CLIs, the spectator page's WebSocket, the host's admin CLI) and one for the spectator
  page. The page's API URL is fixed at build time.
- The backend image is pinned to one build and upgraded deliberately, after a backup.
- The instance name and secret are fixed in the env file so the admin key survives restarts. The
  admin key stays with the host, who deploys code and runs admin commands from their own machine
  against the public API URL. The dashboard is not deployed; the host can run it locally.
- Backups are periodic data exports to timestamped files, pruned to the newest N; copying them off
  the VM is the host's job. Restore is an import into a deployment with the same code.
- External database: the container reads `POSTGRES_URL` (the older `DATABASE_URL` is deprecated).
  The database should be in the same region as the VM. Switching is export, set the URL, import.
- Built-in characters need a model the server can reach. Without one, start the world with none.

## 6. Deferred

- Server-side notes and memory for player characters.
- Server-side per-player event log (closes the `wait` gap; doubles as factual history).
- Pacing rules enforced by the engine (invite spam, conversation length, message rate).
- Compiled single-file executables and a release workflow.
- Game mechanics beyond walking and talking: places, perception limits, items, goals.
- Group or overheard conversations.
- Rate limiting at the API.
