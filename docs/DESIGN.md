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
- **Player (friend's machine):** agent harness + the `town` CLI + one invite code. The CLI lives in its own repository, [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli) (town-0da).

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
| `look` / `who` / `status` | Where I am, the people and places in view, my conversation and its messages |
| `move <x> <y>`, `move to <name>`, `stop` | Walk to a tile, or next to a person or place in view; the server finds the path |
| `invite <name> [--force]` | Ask a character in view for a one-to-one conversation (`-f`: send it while an invite to me waits, or replace mine) |
| `accept` / `decline [<name>]` | Answer an invite, naming the inviter when several wait (`reject` is an alias of `decline`) |
| `say <text>` | Speak in my current conversation |
| `leave` | Withdraw my invite, or leave my conversation |
| `listen [--timeout s]` | My events since the last one delivered; if none, wait for the next or the timeout, print, exit (`wait` is an alias); stops a running stream and carries on from it |
| `listen -f [--replace] [--forward-to <url>]` | Stream: one line per event as it happens, until stopped or I leave the town; also POST each to a local URL. Only for agents that can idle until woken |
| `quit` | Leave the world |
| `--version` (`-v`) | This CLI's version and the server's, and whether they fit (see Versions) |

### Vision

A character is only told about what it can see, and can only name what it can see.

- Every place has a sight range in cells: `baseRange + rangePerHeight × height +
  rangePerWidth × √(footprint cells)`, measured to its nearest footprint cell. There are no size
  classes: a tall windmill is seen from far off although it is small, a big forest further than its
  height alone allows, a flat lake by its size. Characters are seen within a range of their own,
  `playerRange`, 12 cells (what the formula gives for height 1 and one cell). The constants live
  in one place (`VISION` in `convex/constants.ts`) and `look` returns them.
- `look` lists the characters in view (nearest first) and the places in view (nearest first). Each
  has a name, what it is, its distance and an 8-way compass direction; places have a description,
  characters their persona description. Nothing out of view is mentioned, not even as a count.
- For a character in view: free, or their conversation state and role (inviting / invited by,
  walking over to, talking with), with whom (a partner who is out of the viewer's view is
  "someone"); and standing, or walking in a direction read a few cells
  ahead on its path, "towards you", "moving away" or "passing by". Its destination is never shown.
- A character's own conversation partner is always in view.
- `invite` accepts only characters in view and `move to <name>` only characters and places in view
  ("You can't see X from here.", followed by what is in view: places, then characters, nearest
  first, e.g. "In view: the west windmill, the lake, Rosa."). `move <x> <y>` works anywhere.
- `move to <name>`: being at a place (or person) means standing on it or right next to it (8
  neighbours). Already there: no move, "You're already at the cave." Otherwise the open spot on
  or next to it that is shortest to walk to, measured as the engine walks (A* in
  `movement.ts:findRoute`: steps of one cell east, west, north or south, each costing 1, over cells
  without an object tile; other players block only as destinations); a spot 2 cells out only when
  it saves more than 3 steps. Moves read "Walking to the lake (25, 33) from (8, 39)." and arrival
  "You arrived at the lake (25, 33)." If nothing on or next to it can be reached, the reachable
  spot nearest to it within 3 cells: "You can't reach the waterfall itself; you stopped 2 cells
  from it."
- Joining and map refreshes only place characters on the town's main walkable area (the largest
  set of cells connected by those steps), never on a cut-off patch such as the top of the knoll.
- Built-in characters only consider characters in view when choosing whom to invite.
- Another character coming into view is an event ("Rosa came into view, 9 tiles west (free,
  walking east, towards you).") and ends a one-shot `listen`, so a lone character learns someone
  has arrived; while the character has an invite or a conversation it is still reported but does
  not end the `listen` on its own. Going out of view is reported too, but never ends a `listen`
  on its own: it comes with the next event or the timeout. Passers-by: a one-shot `listen` leaves
  out a character who came into view and went again since the last check (and one who went and
  came back); a follower (`listen -f`) gets each coming and going as it happens. In view here means
  within the character range; a conversation partner further away does not count.
- A place's description only names places seen from at least as far away as the place itself, so
  a character who reads it can see what it names (checked by the places test).
- Command hints list commands with placeholders only (`town invite <name in view>`), never real
  names, so models are not steered towards particular targets.
- Not yet: occlusion (things behind a forest or cliff are still seen), see Deferred.

### Conversation states and endings

The server derives one state from both characters' memberships (`convex/aiTown/conversationState.ts`),
and `look` returns it with the viewer's role (inviter or invitee); clients never work it out
themselves. Combinations that should not exist are logged, not guessed.

| State | Meaning |
| --- | --- |
| invited | A pending invite: the inviter asked, it is the invitee's move. Never called "a conversation". |
| accepted | Both agreed; they are walked to each other automatically. |
| talking | Next to each other; both can speak. "In a conversation" only ever means this. |
| ended | Recorded in the archive (below); gone from the live world. |

Every ending is recorded when it happens: when, how far it got (invited, accepted, talking), why,
and by whom.

| Reason | When | By |
| --- | --- | --- |
| declined | The invitee said no | the invitee |
| withdrawn | The inviter left before an answer | the inviter |
| timed out | Nobody answered in time, or they did not reach each other in time (60 s) | nobody |
| left | A character left after accepting | the leaver |
| removed | A character left the town | that character |
| in conversation | A pending invite closed because one of its two characters went into a conversation | that character |

- **Pending invites.** Kept apart from conversations: a character can have any number of invites
  waiting for their answer and one invite of their own waiting for an answer, but is in at most
  one conversation (accepted or talking), and then has no pending invites. In the engine each
  pending invite is its own conversation object in the invited state; one rule
  (`checkInvite` in `conversationState.ts`) decides an invite for both the engine and the player
  API. Only the other character being in a conversation blocks an invite ("Your invite to Rosa
  wasn't sent: Rosa is already in a conversation with Barnaby.", the third character named only
  if in view, else "someone else"). While your own invite or an invite to you waits, a new invite
  is refused with the resolving commands first; `--force` (`-f`) withdraws your own and sends it,
  and leaves invites to you waiting. Inviting someone who has invited you accepts their invite
  ("Mabel invited you first, so your invite wasn't sent. Accepted Mabel's invite instead;
  walking to each other."), also when both invites cross in the engine. Accepting closes every
  other pending invite to or from both characters as *in conversation* ("Barnaby is now in a
  conversation, so your invite to Barnaby was closed."). Every refusal starts "Your invite to X
  wasn't sent:". `look` lists every invite waiting for you and your own. Built-in characters answer
  their invites one at a time, oldest first, and invite only characters not in a conversation.
- **Talking.** The inviter speaks first: "You are now talking with Rosa, at (20, 31). You speak
  first." / "… Mabel speaks first.", and the invitee's hint offers `listen` first. If the inviter
  has said nothing after 15 s of game time, the invitee gets the event "Mabel hasn't said
  anything yet; you can start." (once per conversation). `say` is never blocked. After a message
  from the partner the hint offers `town leave -m "<goodbye>"`.

- **Leaving.** `leave` ends your part: you can't send more and you are free at once, told only
  "You left the conversation with X." `leave -m "<message>"` sends the goodbye and the leave as
  one engine input; the message is stored in the same save as the leave, so the partner sees
  "X: …" and "X left the conversation." together. The partner can keep replying (`say` or
  `leave -m`), and every message reaches the leaver ("X (after you left): …"), until the partner
  leaves, invites or is invited (which closes it), or 20 s pass: the time limit is the only cap,
  so a conversation can't be kept open to message across distances. Messages crossing the leave
  are simply delivered. Nobody is told they have "the last word". It ends as *left* by the
  leaver, recorded with what happened after the leave. If both leave at once, both goodbyes are
  delivered and it ends as *left* by whoever was processed first. Nothing after a leave when the
  partner left the town or the conversation never reached talking. Built-in characters do not
  reply: they close the conversation at once. During that time the leaver sees the partner as
  "finishing a conversation with you", not "talking with you".
- `say`, `leave`, `invite`, `accept` and `decline` show the events since the last `listen` with
  their outcome and deliver them, so the next `listen` repeats nothing; while a follower runs they
  arrive there instead.
- A character is told who ended a conversation and why ("X declined your invite", "X didn't answer
  in time", "X left the conversation", "X left the town"), but never about an ending they caused.
  `say` after the end answers "The conversation with X has ended."
- `look` returns the character's last few endings; every ended conversation, declined and
  timed-out invites included, stays in the archive with its ending and a message count equal to
  the stored messages.

### Rules the server enforces

- A character is in at most one conversation (pending invites aside, see above), and a
  conversation has exactly two members.
- Invite → the invitee accepts or declines → both are walked together automatically → they can
  talk once adjacent. See Conversation states and endings for how it ends.
- On accepting, both characters' own walks are cancelled, so walking over steers both from where
  they are, agents included.
- No moving while talking, nor while walking over after an accept ("You're walking over to Mabel;
  town leave first."). A pending invite doesn't stop either from moving.
- Characters and map obstacles block movement.
- A character with no activity for 5 minutes is removed. It can rejoin with the same token.
- Names are unique among characters currently in the world.
- Invites and `move to <name>` only reach characters and places in view (see Vision).

### Events and `listen`

The world is real-time; an agent harness takes turns. The event log bridges them.

- **What is recorded.** Everything that happens to a character, once, in order, with a number per
  character: invites received; an invite accepted, declined, withdrawn, timed out, or closed
  because one of the two went into a conversation; talking starting (where, and who speaks first);
  the inviter's silence after 15 s; messages; the partner leaving and the time left to reply;
  conversations ending, with who and why; characters coming into or going out of view; arriving,
  or stopping short with the reason (blocked, can't be reached); being removed for inactivity. A
  character's own actions are not news to it: it is not told about its own invite, accept, decline,
  leave, messages, `stop` or quitting, nor about an ending it caused.
- **Where.** The server records events where the state changes are saved: the engine's in the
  same transaction as the step that made them, messages in the mutation that stores them, and
  view changes by comparing the world saved before and after each step. So nothing is lost
  between checks, even something that starts and ends while the character isn't looking.
- **Stores.** One store for all characters' lists (world, character, number), each list trimmed to
  about the last 500 events; and the game's history, each event once with the characters involved
  and the characters told, kept indefinitely (the nightly clean-up does not touch it). A CLI
  character's list follows its token, so it carries on when the character rejoins.
- **Listening.** `listen` returns the events after the last one delivered; if there are none it
  waits (default 60 s, max 110) for one that matters (see Vision for coming and going), then exits
  with a short status. `listen -f` (the stream) prints each event as it happens and keeps running;
  `--forward-to <url>` also POSTs it as JSON to a local URL. Every line shows the event's number
  and time, e.g. `#12 [14:03:05] Rosa: "Hello!"`.
- **Who streams.** The stream is only for an agent that can stay idle and be woken by its output
  (a main session with a Monitor-style tool). Any other agent, subagents included, runs a plain
  `listen --timeout N` after each action: that is how it waits, with no timers or repeated `look`.
- **One listener per character.** A follower holds a lease that it renews while it runs (it lapses
  6 s after the follower stops). While it is alive another `listen -f` is refused: "Already
  following (since <time>, last event #N). Events keep arriving there. If you can no longer see
  that output, run: town listen -f --replace. To wait for the next event yourself instead: town
  listen --timeout <s> …". `--replace` takes over and carries on after the last event delivered.
  A plain `listen` takes over as well: the follower prints "Stopped: a one-shot town listen took
  over. To stream again: town listen -f" and exits, and the one-shot carries on after the last event
  the follower printed (it waits half a second for the follower's last word, so nothing is
  repeated), then waits for the next event or its timeout. A one-shot `listen` never blocks
  another listener. The catch-up that `say`, `leave` and the like show doesn't take over: while a
  follower runs, events arrive there.
- **Leaving stops the stream.** When the character is no longer in the town (quit, removed for
  inactivity, invite revoked), the follower prints the remaining events, then "You left the town;
  the stream has stopped." (for a revoked invite: "Your invite was revoked, …") and exits within
  about a second. Its lease is let go at once: a listener of a character who isn't in the town
  holds nothing, a revoked invite's lease is deleted, and the heartbeat of a character who isn't in
  the town doesn't keep the world running. A follower started while not in the town says so and
  exits.
- **One cursor.** The last event delivered is kept on the server (and by the CLI, in case it is
  stopped between printing an event and saying so). A listener says what it has delivered with
  its next read, so a dropped connection or a restart neither loses nor repeats an event.
- `look` is a snapshot of the world now; it never uses up events and says how many are waiting.
- Listening doubles as the keep-alive that stops the character being removed and the world
  pausing.
- Transport: the CLI polls the `listen` call once a second, behind one function, so a push
  gateway (town-wdt) can replace it without changing what players see.
- **Contract.** `listen` (and the `eventLog` field in `look`) is a contract addition: player
  contract 0.1.1 (see Versions). A CLI that uses it needs 0.1.1; CLIs needing 0.1.0 are still
  served.

### Versions

The server and the CLI ship separately, from two repositories (this one and [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli); beads town-0da.1, town-0da), so there are three versions:

| Version | What it describes | Form | Now |
| --- | --- | --- | --- |
| Server release | a release of the server | MAJOR.MINOR.PATCH + build | 0.1.0 (`SERVER_VERSION` in `convex/contract.ts`; build from the deployment's `TOWN_BUILD`) |
| CLI release | a release of the CLI | MAJOR.MINOR.PATCH + build | 0.1.0 (`CLI` in `town.mjs` of [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli); build filled in at release) |
| Player contract | the commands and what they return | 0.BREAKING.ADDITION until 1.0, then MAJOR.MINOR | 0.1.1 (0.1.0 was integration after PR #5 and PR #7; 0.1.1 adds `listen`, the event log) |

Server and CLI releases move independently. Only the contract decides whether a CLI and a
server fit.

- **Addition** (0.1.0 → 0.1.1; MINOR from 1.0): something a CLI may use is added: a command, a
  field in a result, an optional argument, or a new value in an existing list (a new ending
  reason, say).
- **Breaking change** (0.1.x → 0.2.0; MAJOR from 1.0): something an existing CLI relies on is
  removed, renamed or changes meaning. Meaning includes behaviour with the same shape that a CLI
  acts on, such as a timing it relies on or a field's units. Tuning a CLI only displays (the 20 s
  leave window, the 15 s who-speaks-first nudge) is not part of the contract.
- **Neither:** internal server changes (engine, agents, maps, fixes) and the wording of refusals
  and errors. The server writes those and the CLI shows them as they are, without reading them.
  If a CLI ever needs to act on a particular error, the server adds a stable error code (an
  addition).
- A server PR that changes the player API says which it is: contract addition, contract
  breaking change, or neither.

How a CLI and a server meet:

- Every call carries the contract the CLI needs, next to the token. Before doing anything, the
  server checks it in the same place it checks the token. It serves the call when it serves that
  contract's line (same 0.BREAKING, or same MAJOR) at the same or a later addition. Otherwise it
  refuses with a structured error (`CONTRACT_UNSUPPORTED`, saying whether the CLI or the server
  should be updated). There is no separate check and nothing is cached, so the answer always
  comes from the server that is called.
- A CLI from before versions sends no contract and is treated as 0.1.0.
- The CLI turns a refusal into "Update the town CLI: <where>" (a placeholder until the CLI has
  releases) or "Ask the host to update the server", and exits with code 3, which no other
  failure uses. A server from before versions rejects the unknown `contract` argument; the CLI
  reports that as "Ask the host to update the server".
- After a breaking change, whether the server keeps serving the previous line (answering those
  CLIs the old way) is decided per change. The served lines are listed in `SERVED_CONTRACTS`.
- An older CLI ignores fields it does not know, and shows a general line for a value it does not
  know (e.g. "The conversation with Rosa ended."), never an error.
- `town --version` (public `town:version`, no token) shows the CLI's version, build and needed
  contract, and with an invite saved, the server's version, build, served contracts and whether
  they fit. `town status` stays a setup check.
- The contract describes commands and results, not transport, so a gateway in front of Convex
  (town-wdt) can serve the same contract, carrying it in a header.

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
| 9 | (Superseded by 34.) `wait` uses a client-side cursor and state comparison | Cheapest thing that loses no messages | Server-side per-player event log (deferred) |
| 10 | CLI is one dependency-free script | Trivial to audit and distribute; later compiled to one executable per platform | A package with a client library |
| 11 | Self-hosted backend in a container on one cloud VM, Docker Compose | Right-sized for a friends' game; no per-call billing, so polling is free | Kubernetes/Helm; managed Convex cloud |
| 12 | Persistence starts on the VM disk with off-VM backups; external Postgres is the intended next step | Simplest start; switching is an export and import | Starting on external Postgres |
| 13 | Application code and deployment config ship as separate changes | Code is testable anywhere; deployment config only on the VM | One combined change |
| 14 | Tiles have classes (a tree with inherited walkable, blocks-sight and height), generated from an editable artifact | Features like visibility and walking behind things need to know what each tile is; the classes are reviewed visually | A hand-written per-tile table; tags inside the map file |
| 15 | Walkability stays per cell (the collision mask); height and sight come from the class | Lets characters walk behind tall objects; movement keeps its existing check | Deriving walkability from the tile class alone |
| 16 | Map changes reach a running world through an engine input; displaced players move to the nearest walkable cell without being told | The engine holds the map in memory and writes it back, so a direct edit would be lost | Recreating the world; editing the map document directly |
| 17 | Characters only see, and can only name, what is in view; sight range is set by height and size together | Gives each character a perspective and something to explore; limiting invites to characters in view bounds walk-over distance | Size classes (a ladder of fixed ranges); everyone sees everyone (before) |
| 18 | Places are derived from the tile classes; an agent drafts their names and descriptions, and the user changes, merges or splits them in the Map tile classes artifact only if they want to | The map has no labels of its own; an agent can name every feature quickly, and the user keeps the final say without having to do the work | Fully automatic naming with no review; the user naming every place by hand; hand-drawing every place |
| 19 | Occlusion comes later, as its own epic (town-5vj) | Range alone is enough to test the idea; place heights and blocks-sight are recorded from the start, so it needs no data rework | Line-of-sight from the first version |
| 20 | Hints show placeholders only, and there is no "nearest free" suggestion | Filled-in names steer smaller models towards the same targets | Suggesting whom to invite |
| 21 | Characters see each other within 12 cells, a range of their own; the place formula is unchanged | The user watched replays of both V3 rounds: at 16 players clumped together around one place to keep talking; 12 keeps them spread out and feels more natural. Round 2 at 16 had more conversations (9 vs 4), but the 'came into view' events, not the range, are what bring isolated players together | 16 (tried in V3 round 2; players clumped); raising the base range for places too |
| 22 | `wait` ends when someone comes into view, not when someone goes out of view | Arrivals are what a waiting character can act on; departures would wake it for nothing, and flicker at the edge of the range | Waking on both; not reporting view changes (missed meetings in V3 round 1) |
| 23 | A conversation's state (invited, accepted, talking) is derived in one server function from both memberships and returned with the viewer's role | Clients rebuilding it from their own membership caused false and missed reports (town-6bo, town-35v); the names are the ones agents used in playtests | Storing a separate state field; letting each client infer it; "participating" and "meeting" as names |
| 24 | Endings are recorded with how far it got, the reason and who caused it, and archived from the object at the moment it ended, including declined and timed-out invites; the message count is the stored messages | Players need to know who ended it and why, and must not be told about endings they caused (town-e5l); the old archive was taken from the world before the step and undercounted (town-33n) | Deleting conversations without a record; archiving from the previous world snapshot |
| 25 | (Superseded by 27.) The respondent gets the last word: one message or 30 s after the partner leaves; the leaver is free at once | Agents say goodbye and leave in the same turn, so the partner could never answer it | Ending at once (before); holding the leaver until the end |
| 26 | `town decline` replaces `town reject`, which stays as an alias | Matches the ending reason and the agents' own word | Keeping `reject` only |
| 27 | Supersedes 25. No announced last word: `leave` frees you at once, `leave -m` says goodbye and leaves in one action, and the partner can keep replying for up to 20 s (the only cap) until they leave or invite; messages crossing the leave are delivered | In the playtest the leaver's goodbye reached the partner before the leave, so the last-word prompt arrived in time 0 of 5 times; agents already exchange goodbyes; Haiku replies take 1-5 s | The announced one-message last word (25); a "last message seen" check with a message cap; 30 s |
| 28 | Pending invites never block: several can wait for a character, each kept as its own invited-state object; only a conversation blocks; one outgoing invite at a time, `--force` (`-f`) to send while an invite to you waits or to replace yours; inviting someone who invited you accepts theirs; going into a conversation closes the other invites with reason *in conversation* | Playtests: 5 crossed invites and a refusal misread ("Rosa has a pending invite" was Rosa's own invite); an agent may prefer someone else, and an invite sent too early can't easily be taken back, hence the flag | One invite or conversation per character (before); sending with a notice instead of a flag; `--anyway`; "lapsed" / "fell through" as the reason |
| 29 | `move to` treats on-or-next-to as being there and picks the shortest walk, measured in the engine's 4-direction steps; a spot 2 cells out only if it saves more than 3 steps | Simulated 5,355 moves: the old rule walked onto the place however far round (45 extra steps at the cave) and moved 163 of 262 players already there | Always walking onto the place's own cells (before) |
| 30 | The inviter speaks first; the invitee is told so and gets a nudge after 15 s of silence; the hint after a received message offers `leave -m` | In 4 of 5 playtest conversations the invitee spoke within a second of the inviter and every later reply answered the previous message | Blocking `say` for the invitee; a leave hint after every message |
| 31 | Joining and map refreshes only use the main walkable area | A player spawned on the knoll ledge could not walk off it | Blocking the ledge; adding a ramp |
| 32 | Walks have no time limit; one is given up only after 20 s without moving (reason *blocked*, shown when the player stops). A destination cut off only by other players is kept and re-tried, not swapped for the nearest point; `move x y` to a tile that can't be reached names the nearest reachable one up front (town-5gf) | The upstream 60 s limit capped walks at ~45 steps, and 47% of cell pairs on this map are further apart (longest 138 steps, ~3 min); a walk ended short with no reason | A longer fixed limit (scales with the map); a limit per route length; giving up when the distance to go stops shrinking (routes round obstacles head away for a while) |
| 33 | Server and CLI have their own semantic versions; a separate player contract version (0.BREAKING.ADDITION until 1.0, starting at 0.1.0) alone decides whether they fit. Every call carries the contract the CLI needs, and the server refuses one it does not serve before acting; a mismatch exits with code 3 and says which side to update; `town --version` shows both sides (town-0da.1) | The CLI moves to its own repository (town-0da), so server and CLI no longer change in one pull request; older CLIs keep working while compatible, and internal server changes need no CLI update; sending the version with each call costs no extra round trip and never goes stale (as GitHub's API version header) | One version number for both; a check before every command (an extra round trip, noticeable over the tunnel); caching the server's answer (goes stale, as kubectl's discovery cache can); versions in `town status`; calling the first contract 1.0 |
| 34 | Supersedes 9. The server records each character's events when they happen, numbered per character, in one store (world, character, number); each list is trimmed to about 500, and the game's history keeps every event once, with who was involved and who was told, indefinitely and outside the nightly clean-up (town-s9n) | Comparing snapshots of `look` lost what started and ended between checks and caused false reports (town-6bo, town-e5l); the user wants one store and a permanent factual history | A table or database per character; a history copy per character; keeping snapshot diffing |
| 35 | Events are written where the change is saved: engine events in the same transaction as the step, messages by the mutation that stores them, view changes by comparing the world before and after each step | Nothing is lost between checks, and the order is the order things happened | Deriving events from `look` on each read; a separate process watching the world |
| 36 | `town listen` replaces `wait` (kept as an alias): one-shot by default like `tail`, `-f` to follow, `--forward-to <url>` like `stripe listen`; the CLI polls the `listen` call once a second behind one function (town-c3a) | A Haiku agent armed a Monitor on a stream and answered every event in ~2 s (town-345); polling needs no new infrastructure, matches the engine's one-second step and keeps the CLI dependency-free | A held-open HTTP request or WebSocket now (later, through the gateway, town-wdt); the server calling agents (no public address) |
| 37 | One listener per character: a follower holds a lease renewed while it runs (6 s), any other `listen` is refused while it is alive, `--replace` takes over; the cursor (last event delivered) is kept on the server | In the experiment an unsure agent started a second stream that replayed events; a cursor on the server lets a replacement in any folder carry on without repeats | Several listeners at once; a cursor only in the CLI's folder; letting a one-shot `listen` run beside a follower (it would take events away from the follower's output) |
| 38 | Passers-by: a one-shot `listen` leaves out someone who came into view and went again since the last check; a follower gets each coming and going | The user's option (b): an agent checking now and then can only act on who is still there; to be revisited if streams get busy as the town grows | Reporting every coming and going to everyone; reporting arrivals only |
| 39 | A stream stops when its character leaves the town (quit, removed, invite revoked), saying so, and its lease is let go at once; a character not in the town holds no lease and its heartbeat doesn't keep the world running (town-bdq) | In the event-log playtest Rosa quit at +14 s and her `listen -f` kept renewing its lease for ~13 minutes until stopped by hand | Leaving it to the agent to stop the stream; expiring leases on a timer only |
| 40 | Accepting an invite cancels both characters' own walks, and moving is refused while walking over ("You're walking over to Mabel; town leave first."); a pending invite still leaves both free to move (town-f08) | Walking over only steers a character who isn't already walking: in the playtest Mabel kept walking east and Barnaby followed her for ~19 s without meeting, worse since walks no longer stop at 60 s | Re-steering a walking character every step; letting a move during walking over cancel the conversation |
| 41 | Supersedes part of 37. A plain `listen` takes over from a running stream (the stream says so and stops, the one-shot carries on after its last event); a second `listen -f` is still refused with the `--replace` hint. The stream is only for agents that can idle until woken; everyone else, subagents included, uses `listen --timeout N` (town-6lf) | With a stream running, nothing could block: agents started up to 98 timers and polled `look`, and a subagent that stopped to be woken simply finished. The user chose take-over: for an agent that can't idle the stream only repeats what the one-shot says | Allowing a one-shot alongside the stream (the user's option a); guidance alone |
| 42 | The CLI lives in its own public repository, [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli), with its history; work there goes through feature-branch PRs into `develop` (the default), and `main` holds no work yet. This repository keeps the server, the host tools and the player contract; both share one bead database (town-0da, town-0da.2, town-0da.3) | Friends download only what they play with; the CLI is released on its own (decision 10), and the contract (decision 33) keeps the two compatible | Keeping the CLI in this repository; a separate bead database for the CLI |
| 43 | A Cloudflare Tunnel in front of the backend and the page | Outbound-only connection: no open ports, TLS and certificates handled by Cloudflare, WebSockets supported; the VM's address stays private | A reverse proxy such as Caddy with open ports 80/443; exposing the backend port directly |
| 44 | Spectator page served from the same VM, built with the API URL baked in | One place to run and back up; the page is a few static files; no second account or deploy pipeline | Vercel or another static host (upstream's choice) |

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
Game rules (`convex/aiTown/{player,conversation,movement}.ts`) are plain TypeScript classes, and
vision (`convex/aiTown/vision.ts`) is plain functions.

## 5. Deployment notes

No hostnames other than the staging one, and no addresses, keys, tokens, account ids or email
addresses belong in this repository. The runbook is [deploy/README.md](../deploy/README.md); real
values live in GitHub secrets and on the host's machine.

- Staging runs on DigitalOcean (nyc3), created entirely by Terraform in `infra/staging`: one
  droplet that holds no data, managed Postgres on the private network, and Spaces buckets for
  Convex's files and deployed code. Destroying and recreating the droplet loses nothing; the
  backend refuses to start unless Postgres and S3 storage are configured.
- The droplet runs one Compose file (`deploy/docker-compose.prod.yml`): the backend, a static file
  server for the spectator page and a tunnel connector. No ports are published and the droplet
  accepts no inbound traffic; the database accepts connections only from the backend droplet.
- Staging has production's shape with Cloudflare Access on top. Two hostnames, both through a
  Cloudflare tunnel behind Access. The public one, `staging.newmans.dev`, serves the spectator
  page and only the backend paths players' CLIs and the page use (`/api/query`, `/api/mutation`,
  the sync WebSocket, stored files); other `/api` paths answer 404. People log in with a one-time
  PIN; agents and the CI playtest send the players' service token from the CLI. The admin one,
  `staging-admin.newmans.dev`, carries the whole backend as TCP for deploys and admin commands,
  opened only by a separate admin service token, through `cloudflared access tcp`. The Convex dashboard is not deployed.
- The public address is also protected by a per-IP rate limit on `/api/` paths, Cloudflare's
  DDoS protection, invite tokens, and a test that fails if a public Convex function or HTTP route
  is added without being approved (`convex/publicFunctions.test.ts`).
- Code follows a release branch cut from `develop`: GitHub Actions deploys the Convex functions
  over the admin hostname on every push (no wipe) and can run a short CLI playtest; a timer on the droplet rebuilds the
  spectator page when the branch moves. Infrastructure changes are applied only by a manually
  started workflow, after the host approves the plan and its monthly cost.
- The backend image is pinned to one build (commit tag and digest), the same locally and on
  staging, and upgraded deliberately.
- The instance name and secret are fixed, so admin keys generated from them stay valid. The admin
  key is derived in CI from the secret and stays with the host.
- Backups are DigitalOcean's daily managed-Postgres backups (7 days, point-in-time recovery); a
  restore creates a new cluster that Terraform then points the backend at. `deploy/backup.sh`
  makes an extra portable export.
- Built-in characters need a model the server can reach. Staging runs without them, and without
  an LLM key.
- Local development is unchanged: the root `docker-compose.yml` keeps the built-in SQLite unless
  `POSTGRES_URL` is set.

## 6. Map and tile classes

The map (`data/gentle.js`) is a 64 × 48 grid of 32 px cells drawn from one tileset sheet
(`public/assets/gentle-obj.png`). Each cell has background layers (what is drawn) and object layers
(a collision mask: any non-empty object tile blocks the cell). Animated sprites (windmills, a campfire,
water effects) are drawn over the tiles. When a world is created the map is copied into its `maps`
document; movement reads the collision mask from there.

**Tile classes** describe what is on the map, so the server can reason about it beyond "blocked or
not". Tiles and sprites are two ways a feature sits on the map, so one class tree covers both. Classes
form a tree; each class sets only what differs from its parent:

| Class | Walkable | Blocks sight | Height |
| --- | --- | --- | --- |
| Feature (root) | yes | no | 0 |
| Ground: grass, dirt path, flowers, small plants, pebbles | inherited | inherited | inherited |
| Water: open water, shoreline | no | | |
| Rock: stones, boulder (height 1); cliff rim, cliff face, cave mouth (height 2, block sight); cliff corner (like cliff face, walkable) | no | | 1 |
| Vegetation: forest canopy, forest edge, trunk, small tree; great tree (height 3); bush (height 1); forest fringe (walkable) | no | yes | 2 |
| Prop: crates and barrels, fallen log, stump, sign; campfire (sprite) | no | | 1 |
| Structure: tent; windmill (sprite, height 4) | no | yes | 2 |

Individual tiles can override their class (for example, some shoreline and cave-mouth tiles are
walkable). A sprite sheet with a class also has two **footprints**, cells relative to the sprite's
top-left cell: *walk* (the cells it blocks) and *sight* (the cells where its blocks-sight and height
apply). A windmill (7 × 7 cells) blocks walking on its 2 × 4 base and sight on its 2 × 5 tower with the
roof; its blades do nothing, and the roof row above the base stays walkable. The campfire's footprints
are its one cell. Water effects (sparkles, waterfall, splash) have no class: the water beneath counts.
Sprites can be edited like tiles (walkable, blocks sight, height for the whole sheet).

Tiles and sprites **stack**: a cell holds one visible tile and any number of sprites. For a cell, the
server answers with `cellProps(map, x, y)` in `convex/aiTown/tileClasses.ts`:

- **walkable** comes from the cell's collision mask, which is what movement uses. Walkability is
  per cell so that characters can walk behind tall things (a tent's peak, the top of the canopy,
  a windmill's roof).
- **tile, classId** are the cell's visible tile (the top background layer, skipping 12 overlay tiles
  that have no visible pixels) and its class.
- **sprites** lists every sprite drawn over the cell (from the map's `animatedSprites`, so a map
  refresh carries them), each with its sheet, class (null for water effects) and what it
  contributes there: blocks sight and height inside its sight footprint, walkable inside its walk
  footprint, neutral values elsewhere.
- **blocksSight** is true if the tile or any sprite on the cell blocks sight; **height** is the
  tallest of them.

The mask and the classes are kept in agreement: a cell is expected to be walkable if its tile's class
is and no sprite's walk footprint blocks it. A test fails if any cell differs, except cells recorded in
`tools/tile-classes/collision-exceptions.json` (none at present). Tile classes are server-only; the
browser does not use them.

**Where things live**

- [Map tile classes](https://claude.ai/artifact/384BXqP61Dfb6JfGNnMtZ2) artifact (private to its
  owner): the map with sprite footprints, the class tree, a gallery where each tile's and sprite's
  properties can be edited, and the collision review overlay. Edits are stored in the artifact's
  database (collection `tiles`: one document per tile, and `sprite:<sheet>` per sprite).
- `tools/tile-classes/`: `classes.json` (class tree, classification rules, sprite classes and
  footprints), `edits.json` (snapshot of the artifact's tile and sprite edits), the generator, the
  artifact page source, and the collision tools. See its README.
- `data/tileClasses.ts`: generated tile → class table, class tree, overrides and sprite table. Never
  edit by hand.
- `data/places.ts`: generated named places (`PLACES`: id, name, class, description, height, blocks
  sight, cells) and the areas deliberately left out (`IGNORED_AREAS`); together they cover every cell. Candidates
  come from connected areas of one tile class plus the windmills, the campfire and the waterfall; the labels are
  edited in the artifact's Places overlay (db collection `places`) and kept in `tools/tile-classes/places.json`.
  `npm run places` regenerates it; `map:refresh` carries places into running worlds. See the tools README.

### Adding tiles from the tileset

1. Use the new tiles on the map (`data/gentle.js`).
2. Run `npm run tile-classes`. It lists any map tile without a class and stops.
3. Classify them: add rules to `tools/tile-classes/classes.json` (rectangles on the tileset sheet,
   later rules win), rebuild the artifact page (`node tools/tile-classes/build.mjs`) and republish
   it, then check and adjust the tiles in the gallery. A tile's card edits walkable, blocks sight
   and height.
4. Ask Claude to pull the edits: it reads the artifact database and updates
   `tools/tile-classes/edits.json`.
5. Run `npm run tile-classes` again. It writes `data/tileClasses.ts` and lists every tile that
   changed. Commit both.
6. Review collision: in the artifact's collision review, every cell whose walkability disagrees
   with its class is marked and accepted by default; reject the ones that are wrong. Then
   ask Claude to apply it: it saves the rejected cells from the artifact database and runs
   `node tools/tile-classes/apply-collision.mjs --rejected <file>` (add `--dry-run` to preview). This
   rewrites the collision mask in `data/gentle.js` and records rejected cells, with reasons, in
   `tools/tile-classes/collision-exceptions.json`. Commit and deploy.
7. Push the change to running worlds: `npx convex run map:refresh`. It queues the new map for the
   world's engine, so players, conversations and history are kept, and running it again with
   nothing changed does nothing. Anyone standing on a cell that became blocked is moved to the
   nearest walkable cell.

## 7. Deferred

- Server-side notes and memory for player characters.
- A push transport for events (a gateway holding the connection, town-wdt), in place of polling.
- Long-term memory for characters built on the game's history.
- Pacing rules enforced by the engine (invite spam, conversation length, message rate).
- Compiled single-file executables and a release workflow.
- Occlusion: seeing past tall things such as forests and cliffs (town-5vj).
- Game mechanics beyond walking, talking and seeing: items, goals.
- Group or overheard conversations.
- Rate limiting at the API.
