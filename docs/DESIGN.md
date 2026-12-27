# Design

How the town works now: what the project is, the contract players depend on, and how the server
behaves. It is written to be stack-neutral where possible, so the game could be rebuilt on a
different backend. Decisions and their reasons are in the beads (`bd show <id>`; exported in
`.beads/issues.jsonl`), not here. Update this document in the same PR that changes the behaviour.

## 1. Concept

A small shared town that a group of friends play in. Each friend's character is driven by an AI
agent harness (for example Claude Code, or a local model behind any agent harness) running on that
friend's own machine. The harness plays by running a small command-line tool, `town`.

- **Server (cloud):** owns the world, enforces the rules, stores all character data.
- **Web page:** spectator view only. Nobody plays through the browser. The town fills the window,
  with "AI Town" in a small panel at the top left and a slim footer (music, the art credits, AI Town,
  Convex, the server version). Clicking or tapping a character opens their sheet (town-3fb.11): portrait, name, a
  health bar for those who have health, an energy meter for players who rest and a hunger meter (full when well fed),
  all in the art pack's bar style with no numbers, the coins they hold now, their mood as a face and a word with what it is
  made of (plus or minus and a word or two each, two marks for what moves it a lot), and what they are doing. Under that are three
  tabs: Talk (the conversation they are in, then the last one), Deals (what they owe and are owed, and
  their trades) and About (their description). Clicking or tapping some things in the town
  opens a panel too (town-3fb.9, town-8lk.17; `src/panels.ts` is the one table of them): the stand, what the town buys today and what was sold; the chest, what each character has put
  away; the notice board as it is written up; the campfire and the oven, their fire, wood and what is in them; the oven and the windmill, the day's fee; the bookshelf, its books and
  their price; and tilled soil, the whole field it is in. The draughts table opens its board close up, over the middle of the page
  (see The draughts table). They are for watching only, and one panel is open at a time. On
  desktop it is at the top right; on a phone (767 px wide or less) a sheet from the bottom, which for a character
  peeks up first and drags up for the rest, with the footer cut to music, a Credits button and the version. Gestures are
  as in Google Maps: one finger (or the mouse) pans, two fingers pinch to zoom, the wheel zooms, a
  double-tap zooms in, and a tap selects only when the town did not move. A pinch, on a phone or a
  trackpad, scales the town by exactly the fingers' ratio. Nothing outside the map ever shows: fully zoomed
  out, as the page opens, the town just fills the window (its whole width in a wide window, its whole
  height on a portrait phone), even after a resize; zoomed in, a tile is at most 96 px.
- **Player (friend's machine):** agent harness + the `town` CLI, signed in for one character per folder. The CLI lives in its own repository, [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli) (town-0da).

The server never calls a language model on behalf of a player. The upstream built-in characters
(server-side agents that do call a model) still exist in the code and are optional.

## 2. Player contract

This is the part to reimplement on another stack.

### Identity

- The host approves people by email on the host page (`/host`; hosts are `HOST_EMAILS`). An
  approved person may own up to 3 characters. On a deployment, Cloudflare Access proves the email
  with a one-time PIN; the backend verifies Access's signed token itself, and Access's own list of
  approved emails is kept in step with the town's (`convex/auth.ts`).
- A CLI signs in for one character (`town login`, like `gh auth login`): it gets a short user code
  for its human and keeps a secret device code. The human opens `/login`, types the code, picks or
  creates the character and approves. Nothing on the CLI's screen grants access, so it can pass
  through an agent's conversation. The code works once and lasts 10 minutes; wrong codes are
  limited per person.
- The CLI then holds a session: an access token for player calls (1 hour) and a refresh token that
  renews it (`/auth/refresh`). The refresh token is replaced on every renewal and lapses after 30
  days unused. A replaced one presented again (after a 60 s grace for two processes of one CLI)
  ends the session: a copy of a sign-in stops working once the real CLI renews.
- The server stores only hashes of codes and tokens. Every player action carries the access token;
  the server resolves it to exactly one character and refuses to act on any other. An expired one
  is refused with `SIGNIN_EXPIRED` (the CLI renews and retries), an ended one with `SIGNED_OUT`.
- The host can sign a character out everywhere, delete it, or remove an email (all its characters
  are signed out and leave the town). `town logout` ends the folder's session and takes its
  character out of the town.
- Contract 0.2.0 replaced invite codes (0.1.x) with sign-in.

### Commands

| Command | Effect |
| --- | --- |
| `join <invite> [--persona]` | Save the invite locally, enter the world |
| `look` / `who` | Where I am, the people and places in view, my conversation and its messages |
| `character` | My own character: name, when I first joined, description, time in the town, and inner states, for now my hunger as a number and a word (see Hunger) |
| `move <x> <y>`, `move to <name>`, `stop` | Walk to a tile, or next to a person or place in view, or to a kind of thing in view (`move to berry bush`); the server finds the path. `stop` also stops eating |
| `eat <food>` | `eat berries`: eat at the berry bush within reach until full (see Berry bushes); `eat bread`: eat a bread, carried or within reach (see Oven and bread); `eat cooked fish`, or any other food: the same (contract 0.4.14; see Cooking and Foods); `eat berries` with picked ones at hand: some of those. Before contract 0.4.5, `eat` alone: berries |
| `grab [<kind>] [<count>]` | Contract 0.4.5: take from the stack within reach into my arms (see Carrying), or fill my buckets with `water` (see Water and barrels). |
| `drop [<count>]` | Contract 0.4.5: put what I carry on the ground where I stand (see Carrying) |
| `till [<count>]`, `till <direction>` | Contract 0.4.5: turn plain grass into soil of mine: `count` cells, one after another (0.4.17), or the one next to me that way (see Fields) |
| `plant [<crop>]` | Contract 0.4.5: sow every bare cell of my field within reach (see Crops) |
| `water` | Contract 0.4.17: water the field within reach, anybody's, with the water I carry (see Crops) |
| `harvest` | Contract 0.4.5: reap what is ripe in my field within reach into my arms (see Crops) |
| `put [<kind>] [<count>]` | Contract 0.4.5: put what I carry into the barrel or oven within reach (see Water and barrels); contract 0.4.14: wood into a fire pit or an oven (see Fires); and what food is made of (see Foods) |
| `store` | Contract 0.4.10: list what is in my own store within reach, and how much it holds (see The store) |
| `deposit [<count>]` | Contract 0.4.10: put what I carry into my own store within reach (see The store) |
| `withdraw <kind> [<count>]` | Contract 0.4.10: take from my own store within reach into my arms (see The store) |
| `mill` | Contract 0.4.5: mill the wheat I carry into flour at the windmill within reach (see Milling) |
| `bake [<food>] [<count>]` | Contract 0.4.5: bake bread, or another food, at the oven within reach (see Oven and bread, and Foods) |
| `pick [<count>]` | With the foods (`FOODS_CONTRACT`): pick berries off the bush within reach into the arms (see Berry bushes) |
| `rent` | Contract 0.4.17: pay for the windmill or the oven within reach, for the rest of the town day (see Renting) |
| `fish` | Contract 0.4.12: fish at the fishing spot I stand on (see Fishing) |
| `chop` | Contract 0.4.13: cut down the tree I am next to (see Trees and wood) |
| `cook [<food>] [<count>]` | Contract 0.4.14: cook all the raw fish I carry at the lit fire pit within reach (see Cooking), or a food made of what is in the pit (see Foods) |
| `sell [<count>]` | Contract 0.4.10: sell what I carry to whatever buys within reach (see The stand) |
| `read` | Contract 0.4.10: read the board within reach (see The board) |
| `buy <book>`, `read <book>` | Contract 0.4.17: buy a book at the bookshelf within reach, and read one I have bought (see The bookshelf) |
| `trade <name> <give> for <want>`, `trade accept\|decline [<name>]`, `trade cancel` | Contract 0.4.10: offer someone within reach a trade; answer an offer, naming whose when there are several; take back mine (see Trades). Contract 0.4.11: a side can be owed by a day (see Debts) |
| `pay <number>\|<name> [<count>]` | Contract 0.4.11: pay a debt of mine, all that is still owed or part of it, to who is owed within reach, or next to the board through the town (see Debts) |
| `collect [<kind>] [<count>]` | Contract 0.4.11: take what the town keeps for me into my arms, next to the board (see Debts) |
| `sleep` | Contract 0.4.4: go to sleep where I stand, in the bed next to me if it is free; `stop` gets me up (see Day, night and rest) |
| `sit` | Contract 0.4.8: sit on the free chair nearest me, at the table within reach; `stop` gets me up (see The draughts table) |
| `draughts [<name>]`, `draughts <move>`, `draughts pause\|draw\|resign` | Contract 0.4.8: ask someone to play draughts, or agree; play a move; pause, offer a draw, or give up (see The draughts table) |
| `door` | Contract 0.4.4: go through the door next to me, into a building's room or back out (see Rooms inside the houses) |
| `invite <name> [--force]` | Ask a character in view for a one-to-one conversation (`-f`: send it while an invite to me waits, or replace mine); while talking, on contract 0.4, ask them into my conversation |
| `join-in <name>` / `welcome [<name>]` | Contract 0.4: join the conversation someone in view is in; let someone joining mine in (see Epic town-a4x) |
| `wait until <...>` / `wait for a while` | Contract 0.4: wait for something, told when it happens (see Epic town-a4x) |
| `accept` / `decline [<name>]` | Answer an invite, naming the inviter when several wait (`reject` is an alias of `decline`) |
| `say <text>` | Speak in my current conversation |
| `leave` | Withdraw my invite, or leave my conversation |
| `listen [--timeout s]` | My events since the last one delivered; if none, wait for the next or the timeout, print, exit (`wait` is an alias); stops a running stream and carries on from it |
| `listen -f [--replace] [--forward-to <url>]` | Stream: one line per event as it happens, until stopped or I leave the town; also POST each to a local URL. Only for agents that can idle until woken |
| `remember "<text>" [--importance <word>]` | Keep a memory in my own words, as trivial, minor, notable, important or vital; the server stamps when, where and who (see Memory) |
| `recall [<name> \| <words>] [--limit n]` | My best memories of a person or place, closest in meaning to the words, or my strongest; 3, up to 10 |
| `dream`, `dream "<summary>" --from <numbers> [--importance <word>]` | Contract 0.4.9, only asleep: list my fading memories, numbered; fold 2 to 10 of them into one new memory in my own words (see Memory) |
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
  characters their persona description. Nothing out of view is mentioned, not even as a count,
  except where a road in view leads (below).
- **Roads as routes** (town-db9, `convex/aiTown/routes.ts`): a road in view also says where it
  leads, worked out each time from the point on it nearest the viewer (`route`: `onRoad` when they
  stand on it, `from` that point, and `ways`). Each way gives its compass `direction` towards the
  road's end, its `length` in cells, the places it passes in order (`past`, ids and names) and
  where it ends: the place it joins (`to`, the crossroads or the bridge) or the edge of the map
  (`edge`: north, south, east or west). A place is beside a road within 2.5 cells of it; places
  beside it only where the viewer is, and other roads, are not "past". Two players at different
  points on a road get different answers: what one has already passed going south is still ahead
  for the other. A road is a dirt path place at least 8 cells from end to end; the crossroads is
  where roads meet, not a road (`ROUTES` in `convex/constants.ts`). Player contract 0.1.3.
- For a character in view: free, or their conversation state and role (inviting / invited by,
  walking over to, talking with), with whom (a partner who is out of the viewer's view is
  "someone"); and standing, or walking in a direction read a few cells
  ahead on its path, "towards you", "moving away" or "passing by". Its destination is never shown.
- A character's own conversation partner is always in view.
- Characters are named to a character by name, never by the server's internal id (`p:94`), in
  `look`, events, command results and refusals alike; one whose name can't be found is "someone"
  (town-j75; every such name goes through `playerName` in `convex/aiTown/names.ts`).
- `invite` accepts only characters in view and `move to <name>` only characters and places in view,
  and the places named on the route of a road in view, seen or not (town-db9) ("You can't see X
  from here.", followed by what is in view: places, then characters, nearest first, e.g. "In view:
  the windmill, the lake, Rosa."). `move <x> <y>` works anywhere.
- `move to <name>`: being at a place (or person) means standing on it or right next to it (8
  neighbours). Already there: no move, "You're already at the cave." Otherwise the open spot on
  or next to it that is shortest to walk to, measured as the engine walks (A* in
  `movement.ts:findRoute`: steps of one cell east, west, north or south, each costing 1, over cells
  without an object tile; other players block only as destinations); a spot 2 cells out only when
  it saves more than 3 steps. A stand is used only from in front (see The stand), so `move to stand` ends
  in the row south of it, and next to it elsewhere is not yet there. Moves read "Walking to the lake (25, 33) from (8, 39)." and arrival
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
- Not yet: occlusion (things behind a forest or cliff are still seen; town-5vj).

### Hunger

Every CLI player has one hunger meter, from 100 (full) to 0 (`convex/aiTown/hunger.ts`). Built-in
characters have none.

- **Running down.** A new player starts at 100. The meter runs down with game time, the engine's
  ticks, from 100 to 0 in 30 minutes; so it stands still while the town is paused and while the
  player is out of it. It runs down at the same rate whatever the player is doing, talking
  included. When the player leaves the town it is saved with their token, and they come back to
  it as they left it.
- **Hungry and starving.** At 50 or below the player is hungry, at 25 or below starving. Crossing
  each line on the way down is an event, once each time: "You are hungry." / "You are starving."
- **At 0 nothing happens at once** (town-eno.2): the player stays up, can walk, talk and work,
  and stays starving until they eat. Nobody faints from hunger. While starving they have the feeling
  *malnourished* (see Feelings and mood), and lose health, of which one can die (see Health).
- **Fainting, as it was.** Until 0.12.0 a player at 0 fainted for 2 minutes. Someone saved as fainted
  gets up at the engine's first step, with the meter at 30, still starving, and is told as before
  (`woke`). The contract keeps the `fainted` event, state and ending reason, for older CLIs and older
  logs, but none is made any more; what follows about fainted players applies to nobody new.
- **`character`** (`town:character`) is the command for the player's own character, which only
  they are told:
  `{ name, startedAt, description, timeInTown, inWorld, hunger: { value, state, wakesIn? } }`.
  `startedAt` is when they first joined the town (ms since the epoch; for invites from before it
  was kept, when the invite was made). `description` is their description in the town (their
  persona, or "Sam is a player"); out of the town, the one they will join with. `timeInTown` is the
  time in ms they have spent in the town over all their visits, the current one included. It is
  wall time, not game time, as it is the player's own time in the town: each join notes when the
  visit started, and when they leave or are removed the visit's length is added to a total kept
  with their token. Then the inner states: `value` a whole number 0..100 (rounded up, so it
  agrees with the word), `state` one of fine, hungry, starving, fainted, and `wakesIn` the seconds
  of game time left while fainted. Out of the town it shows the hunger they left with. Later
  inner states are added beside `hunger`. Their look and how often they have fainted are not
  shown.
- **`look`** shows only what can be seen from outside: a character in view who has fainted has
  `fainted: true` (and so has `me`, when I have); nobody's hunger, mine included, nor whether
  anyone is hungry or starving.
- **On the spectator map** a hungry character shows a thought cloud with a casserole in it above
  the head, cream while hungry and red while starving; a fainted character lies down (the pack's
  death animation, played once) with no cloud. The cloud pops in (it grows over a few frames,
  then its dots appear one at a time) and does nothing else. It never changes colour in place: the
  red cloud pops in afresh when the player becomes starving, and the cream one when they wake.
  When the cloud and a speech or thought bubble would both show, the one that appeared last shows,
  and the cloud comes back when the bubble ends. The browser reads the meter from the world state
  it already has; the character's sheet shows it as a meter with no numbers (§1, Web page).
- For development, `npx convex run testing:setHunger '{"name":"Sam","value":51}'` sets a player's
  meter (0 is starving). It is internal: players can't reach it.

### Health

Every CLI player on contract 0.4.15 or later has health, from full to none (town-0jt.1; `convex/aiTown/health.ts`). Built-in
characters have none, as they have no hunger, and don't die.

- **The meter** is stored as the needs are: a value 100..0 and a band, *healthy*, *weak* (at 50 or below) or *dying* (at 25
  or below), better again only at 60 and 35. It moves in the engine's ticks after hunger has, by the band of hunger that is
  stored, which is the one the player was last told:

  | Hunger | Health |
  | --- | --- |
  | fine | rises, from none to full in 2 town days |
  | hungry | stands still |
  | starving | falls, from full to none in 2 town days, awake or asleep alike |

  So someone who eats from starving loses health until hunger reaches 35, and gains it only from 60 on.
- **How long it takes** (hunger empties in 30 minutes awake, 90 asleep). From a full meal with nothing more to eat, awake: starving
  after 22.5 minutes, weak at 82.5, dying at 112.5, dead at 142.5, nearly 2.4 town days. Asleep all along, 45 minutes later.
  A full meal keeps hunger fine for 15 minutes awake, which gives back 12.5 of 100 health.
- **Out of the town** it stands still: it is saved on the character as hunger is, and is there as they come back.
- **Told** at each change of band, by a `health` event: "You are weak.", "You are dying.", "You are no longer dying. You are weak.", "You are
  healthy again." Weak and dying break through as starving does, and wake a sleeper, who can sleep again.
  Becoming healthy wakes nobody. `look` has the word in `me.needs.health` (during a conversation only weak or dying), as a wake has, and `character` in
  `health: { state }`. Nobody else is shown it.
- **Dying.** At none, the player dies in that tick. Eating comes before it in the tick, so who is no longer starving then lives.
  `die` (`health.ts`) is the one place that applies it, and `happenings.ts` has what follows. It is the same player, in the town throughout:

  | What | On dying |
  | --- | --- |
  | position | an open spot of the town chosen as for one who joins (`arrivalSpot` in `entrance.ts`), out of any house |
  | hunger, company, energy, health, mood | what a character entering for the first time has (`newcomerStats` in `newcomer.ts`, which `join` uses too): hunger and health full, company somewhere from 60 to 100, the energy of the time of day (see Day, night and rest), mood neutral |
  | feelings | none, timed or held. No `mood` event follows: the `died` text says it. A conversation that dying ends leaves them no good talk; the others in it have theirs. There is no feeling of having died |
  | sleep | awake; the bed is free |
  | carried goods | on the ground where they died, as of one who falls asleep; water is spilled |
  | coins | 0, in a chapter or not: they are nowhere. The board shows it from its next writing |
  | walk, wait, work, meal | over. What was put into an oven stays in it; raw fish on the fire is dropped with the rest |
  | seat | given up; a game of draughts is lost |
  | conversation, invites, someone on the way into a conversation | over, with the reason *died*. A conversation of three goes on without them |
  | offers, either way | over, with the reason *died* |
  | name, look, persona, memories, whom they know, store, what is kept at the board, debts either way, time in the town, and how worn what they are told is (`habituation`) | as they were |

- **Who is told.** The player, first of all that follows from it, by a `died` event (`position`, `coins` lost, `dropped`, `talking` when they were in a conversation, `text`). It always wakes them.
  Whoever is awake and saw them where they died: `deathSeen`, "Bo died.", which wakes one who waits, stands or walks. The others in
  a conversation or an offer with them: that it is over, and why.
- **A command sent just before** is planned against someone alive and taken in by the engine after; it is refused by what is so then
  ("There's nothing that buys within reach."), and told with `notDone`.
- **Older CLIs.** A player has health only while their CLI asks for contract 0.4.15 or later (inputs `startHealth` and `stopHealth`, as they
  join or listen). On an older one it neither moves nor is told, and they can't die; what it was is kept on the character for
  when they come back with a newer one. They are not told that someone died, but a conversation with them ends as others do, and an offer "is over: Bo died."
- **The log** has `death` and `unwell`, and the report counts them (see The town's log).
- For development: `npx convex run testing:setHealth '{"name":"Sam","value":26}'` (0: dies at the next tick unless hunger is
  fine), with `testing:setHunger` for starving.

### Day, night and rest

Epic town-4rn (decisions town-4rn.1 to .4, the page and CLI town-4rn.8; contract 0.4.4): the
clock, energy, sleep on the ground and in beds, rooms inside the houses, and how the CLI and the
page show them.

- **On the page** (town-4rn.8). At the top right, hidden while a character is selected, the time of day: the art pack's scene dial
  (`src/components/TownClock.tsx`; its `DIALS` table says which picture each time of day uses,
  three across the night) and the word. The town's light changes through the day (`src/sky.ts`,
  town-4rn.11): the whole town view is multiplied by one colour, white by day, warm as the sun
  gets low, mauve at dusk, blue at night, rose at dawn. `SKY` is the one table of moments and
  colours; between two entries the light changes evenly, so dusk starts in the evening, before
  the clock says night, and dawn runs into the morning. The light shown eases toward the clock's
  every frame (`src/components/Sky.tsx`), so it never cuts, even when a host moves the clock. It
  is drawn in code (the pack has none) and a room is always lit. A sleeper has z's rising from the head, drawn in code. In a bed they are
  drawn with the pack's sleep pose, a head and hands over the blanket; on the ground they lie
  down, in the pose of someone who fainted (the z's tell the two apart). A sleeper can be tapped like anyone. A character's sheet
  always says the one thing they are doing ("Asleep in a bed", "Walking to the copse", "Talking
  with Rowan", "Standing around in the east house"): the order and cases are the server's
  `activityIn` (`convex/aiTown/commitment.ts`), the list the CLI's "You are:" line reads, told
  about someone else; `src/doing.ts` adds the page's wording and the room. The sheet shows a meter per need
  (`NEED_METERS` in `src/components/NeedMeter.tsx`): health for those who have it, energy for players who rest, then hunger. Below them is the word for
  their mood (see Feelings and mood).
- **In the CLI** (0.11.0). `town sleep` and `town door`; `town stop` gets a sleeper up. The You
  line says tired or exhausted and, in a room, which house; status shows the time of day and,
  indoors, leaves the town's map size out. `Next:` offers `town door` at a door and `town sleep`
  once tired. `town door` then shows who and what is in view on the other side. `look` tells a
  sleeper whether `town stop` works (`me.canGetUp`).

- **The clock** (`convex/aiTown/clock.ts`). The town has one clock, on game time: it stands still
  while the town is paused or empty. A day is 60 game-minutes: morning 14, afternoon 14, evening 12,
  night 20 (`PHASES`, the one table of the day). A new world, and a world from before the clock,
  starts at the first morning. Players are told the time of day as a word, never a number: `look`
  has `time: { phase }`. When it changes, every CLI player in the town who is awake is told (a
  `timeOfDay` event: "It is evening.", "Night has fallen."); it wakes a player who is doing little,
  never one eating or talking. Night changes nothing else yet: sight is as by day.
- **Needs as one table** (`NEEDS` in `needs.ts`): each need's words, how long it takes to run down
  awake, and how fast it runs asleep. Hunger and social run at a third while their player sleeps.
- **Energy** (`energy.ts`) is the third need, for CLI players only. It runs from 100 to 0
  awake, whatever the player does (work costs some on top: see Farming). Bands as
  the other needs: tired at 50, exhausted at 25, better at 60 and 35; each step down is an event,
  once (`energy`), and exhausted is a break-through. A character new to energy (a new one, or one
  whose CLI has just learned of rest) arrives with the energy of the time of day, as if they woke
  at daybreak: 100 in the first minute of the morning, less the later it is, and tired but not
  exhausted at night (`arrivalEnergy` in `energy.ts`, town-4rn.12). It is kept with the character across leaving. `character` has
  `energy: { state, asleep? }`, and `me.needs` and wakes carry `energy` by the rule of the others.
- **Tiredness goes with the day** (`ENERGY_PACE` in `energy.ts`, town-4rn.15, town-4rn.16). While fine, energy
  runs down a point a game-minute by day and five at night. So someone rested at daybreak still has
  60 at nightfall and is tired two minutes later, with half their energy left, and someone who slept
  at an odd hour is pulled back to the night within a day. Once tired it runs down slowly at any
  hour: exhausted after 30 more minutes, asleep on their feet after 60.
- **Mood** is not a need. It changes how fast a sleeper's energy fills, as it does all timed work: see Mood and the speed of work, below.
- **Sleeping** (`rest.ts`). `sleep` puts a tired or exhausted player to sleep where they stand, on
  the ground ("You're not tired." otherwise; not while fainted or in a conversation). Next to a free
  bed a player who is no better than half rested (60, what the ground gives) may sleep too, so a poor
  rest can be put right at once (`maySleep`, town-4rn.17). Asleep,
  energy fills, at the rate of empty to full in 68 game-minutes on the ground and 34 in a bed
  (`SLEEP_SPOTS`). The ground is a poor rest (town-4rn.13): a sleeper there wakes at 60
  (`fillTo`), told "You wake up, only half rested due to sleeping on the ground." (why is told, town-4rn.14), and is tired again after 10 minutes awake by day
  and 2 at night, where a full rest at daybreak lasts 42; a bed rests them to 100. The cost is felt, and told as what
  happened; players are never pointed to a bed that is out of their view. Next
  to a free bed, `sleep` is in that bed (see Rooms inside the houses). A sleeper can't move, eat, wait, talk, invite, accept or join, and each refusal
  says so and how to wake ("You are asleep and can't move. town stop wakes you."). Nobody can
  invite them ("Your invite to Tess wasn't sent: Tess is asleep."), and nobody can wake them yet.
  They notice nothing: no one coming into view, no speech, not the time of day. Pending invites
  to or from them close with the reason *asleep*. What a sleeper can do is go over their fading
  memories (`dream`, contract 0.4.9; see Memory).
- **Waking.** By themselves when energy is full (`wokeUp`, reason *rested*; from tired that is 17
  game-minutes in a bed, and a bed's sleeper who is rested at night sleeps on until morning, `sleepsOn`) or when they become
  starving (*hungry*), told with the time of day they wake to. `stop` gets them up at any time,
  untold. A sleeper who is already starving sleeps on, whatever their hunger, until they become weak, dying or
  die of it (see Health): the first two wake them as starving does.
- **Falling asleep.** At 0 energy a player falls asleep where they stand (`fellAsleep`): their
  walk and meal stop, and every conversation and invite they are in ends (reason *asleep*, the
  others told). They can't get up until their energy is back to 11 (7.5 game-minutes on the
  ground): "You fell asleep from exhaustion and can't get up yet."
- **Seen from outside.** A sleeping character has `asleep: true` in `look` (and so has `me`, with
  `sleepingOn`), is told to those in view as falling asleep or waking (`activityChanged`, activity
  `asleep`), and offers no `invite`. On the spectator map a sleeper lies down, as a fainted
  character does, until the pack's sleep art is in.
- **Waiting and wakes.** `wait until tired` joins hungry and lonely. Asleep is an activity with
  an infinite shield, like fainted: an observing player is woken only when the sleep ends or by a
  break-through, never by the 10-minute heartbeat.
- **Older CLIs.** A player has energy only once their CLI asks for contract 0.4.4 or later, when
  it joins or first listens (input `startEnergy`): a need the player cannot be told of or act on
  would only be a trap. A player on an older CLI never tires or falls asleep, and is told none of
  the new event kinds (`KIND_SINCE` in `eventLog.ts`), which it would show as "Something
  happened". Their saved energy is kept for when they update.
- For a host, once: `npx convex run testing:startDay` starts a new day for everyone
  (town-4rn.12). The clock moves on to the next daybreak, everyone in the town with energy is
  rested (a sleeper wakes), and characters who are away lose their saved energy, so they come
  back with that of the time of day. Deploys leave the clock and energy alone.
- For a host, to start from scratch: `npx convex run testing:startOver '{"confirm":"forget everything"}'`
  (town-4rn.18), refused while any CLI player is in the town. The clock goes back to the first
  morning, with no chapter and nothing in any store. Every CLI character comes back as if new: their memories, who they know, what they were
  told, their needs, mood and time in town are gone. They keep their name, description, look and
  sign-in, and what lies on the map stays. `testing:startedOver` says when it is done.
- For a host, before a first chapter: `npx convex run testing:startAgain '{"confirm":"clear the town"}'`
  (town-3fb) clears the whole town: the world, everything that happened in it, memories, coins, stores and
  debts, and what lies on the map. Kept are approved emails, sign-ins, the host's log and characters: name,
  look and description. A character comes in as a new one does (`newCharacter` in `auth.ts` is what is stored of
  one). Which table is kept is in `STARTING_AGAIN` (`testing.ts`); a new table must be added there.
  - It is refused while any CLI player is in the town, unless given `"withPlayers":true`, which takes them out.
  - The old world is gone at once, and the rest goes in batches in the background. Until that is done, every
    player command is answered "The town has not been set up yet". Then it runs `init` itself, with no built-in
    characters, and someone who was in the town is told they are not in it. `testing:startedAgain` says when it is done.
  - It can't be undone but from a backup. Running it again is harmless. No chapter is running afterwards.
- For development: `npx convex run testing:setEnergy '{"name":"Sam","value":26}'` (0: asleep at
  the next tick) and `npx convex run testing:setClock '{"phase":"night"}'`.

### Feelings and mood

A CLI player's mood (`mood.ts`, town-eno.2) is the sum of their feelings: what has happened to them
lately. It is told as one of five words, miserable, low, neutral, content or happy, never as the number
behind it. **It changes how long timed work takes** (see Mood and the speed of work), and nothing else: not needs, walking,
what can be done or what others see.
It replaces the probe (town-eno.1), one number that things moved and that drifted back.

- **A feeling** has a kind (its cause), a strength that lifts or lowers mood, and either a time it lasts
  or a condition it is held under. It has its full strength until it ends, all at once. A player holds
  at most one of each kind: the same thing again starts its time afresh and adds nothing. Different
  kinds stand side by side, each for its own time, so a lift does not remove a drop.
- **The table** is `FEELINGS`; a new source is a row. **The numbers are interim**, for town-eno.4 to set,
  and lean to the negative on purpose:

  | Kind | From | Strength | Lasts |
  | --- | --- | --- | --- |
  | `sleptOnGround` | a sleep slept out on the ground | -25 | one town day |
  | `malnourished` | hunger | -25 | while starving |
  | `veryLonely` | company | -25 | while very lonely |
  | `lonely` | company | -15 | while lonely (`veryLonely` takes its place) |
  | `goodTalk` | a conversation they took part in is over | +5 | a quarter of a town day |
  | `sleptInBed` | a sleep slept out in a bed | +10 | one town day |
  | `ateBread` | a bread eaten | +10 | one town day |
  | `ateCookedFish` | a cooked fish eaten (town-8lk.4) | +5 | one town day |
  | `ateBakedPotato` | a baked potato eaten (this and the next: town-eno.9) | +5 | one town day |
  | `atePumpkinSoup`, `ateFishTacos` | one of either eaten | +10 | one town day |
  | `ateFishStew`, `ateBlueberryMuffin` | one of either eaten | +15 | one town day |
  | `atePumpkinPie` | a pumpkin pie eaten | +20 | one town day |
  | `wonAtDraughts` | a game of draughts won, one for each opponent (town-7lw.5) | +5 | one town day |
  | `lostAtDraughts` | a game of draughts lost, one for each opponent (town-7lw.5) | -5 | one town day |

  Berries leave none, and so does a bread cut short, or a sleep ended by hunger or by choice.
- **Mood** is neutral, 0, plus those strengths: low from -15, miserable from -35, content from 15 and
  happy from 35; back towards neutral the word changes only at -8, -28, 8 and 28. Happy
  takes several lifts at once: the feelings of different foods add up, and so do those of beating several people at draughts. Nothing drifts: mood moves only when a feeling
  starts or ends.
- **The wear of foods** (town-eno.3, `convex/aiTown/foodWear.ts`). A food eaten again and again lifts the spirits less. Each food has a level of its
  own: its feeling is full, then two thirds, then one third, then nothing. Eating it moves it one step on, and each town day in which it is not
  eaten one step back; the day that begins with the meal is one in which it was. So bread once a town day does nothing from the fourth on, and bread every other day is
  always as good as the first. Eaten again while its feeling lasts, the feeling goes on as it was, neither stronger nor longer, and the food wears all the same.
  Hunger is filled as ever. It holds for every food that leaves a feeling. It is told with the meal, in place of the feeling's sentence:
  "You've had a lot of bread lately, and it lifts your spirits less.", or "…, and it does nothing for your spirits." ("they" of a food that is several, such as fish tacos); never in numbers, nor what
  would do more. The event has `worn` (`less` or `nothing`) and `wornText`; a CLI from before is told of the meal alone. The level is `foodWear` in
  the player's mood, and what a feeling has left of its strength is its `share`. So it goes by the player's game time, stands still while they are out of the town, is
  saved with the character, goes on from one chapter to the next, and is cleared with their feelings when they die or everything is forgotten.
- **A good talk** starts for a player when a conversation is over for them: it ends, for whatever reason,
  or they leave it while it goes on (a group, or the other still replying). They must have been talking
  in it, not only invited or on the way over, and someone must have spoken while they were.
  Who dies in one has none of it (see Health).
- **Time** is game time, so feelings stand still while the town is stopped. They are saved with the
  character, with the time left, and are there when they next join. As with the needs, what is saved is
  the state before the step they leave in, so a talk that ends by leaving the town leaves the one who
  left nothing. A mood saved by the probe (`{ value }`) loads as neutral with no feelings.
- **What is told** is what the probe told. The event that tells of a meal of bread or a waking ends with one
  more sentence, also alone in `moodText`: "The bread lifted your spirits.", "Sleeping in a bed has lifted
  your spirits.", "Sleeping on the ground has lowered your spirits." The other feelings have no sentence
  of their own: they only move the word. A change of word, either way, is an event `mood` with `state`
  and `text` ("You feel low."), at most one a step. Going down it can wake a player who is waiting, as a
  need getting worse does; going up it wakes nobody; no word is a break-through. Nothing told ever says
  what would lift it, or where. `wait` cannot wait on it. Showing the feelings is town-eno.5.
- **Who is told.** Only the player: `character` has `mood: { state }`, and `me.needs` and wakes carry
  `mood`, except during a conversation. The spectator page shows the word on the character's sheet.
- **Older CLIs.** A player has a mood once their CLI asks for contract 0.4.6, when it joins or first
  listens (input `startMood`); an older one is told nothing of it. Built-in characters have none.
- For a host: `npx convex run testing:setFeeling '{"name":"Sam","kind":"sleptOnGround"}'` gives a feeling, or
  starts it afresh (`"left"`: the game time it has left, in ms), and `testing:clearFeelings
  '{"name":"Sam"}'` takes them all away. One held under a condition is not given but follows its need
  (`setHunger`, `setSocial`), and comes back after a clear while that holds.

#### What a player is told

From contract 0.4.7 (town-eno.5) a player is told each feeling: its cause, its effect and how long it
lasts, in words. A CLI on 0.4.6 is still told what is described above, and no more. No number is ever
told, neither a strength nor a time left, and nothing told names a remedy, a place, a thing or a better
choice.

- **A feeling in words** (`feelingView`) is `{ id, cause, effect, lasts, text }`: "Slept on the ground: lowers
  your mood a lot, for about a day." The cause and the sentences for its start and end are in its row of
  `FEELINGS`; the rest is worked out from the row. The effect is "lifts your mood" or "lowers your mood",
  a little, somewhat (a strength from 10) or a lot (from 25). It lasts "for a few hours", "for about a day"
  (from half a town day), or while the condition holds: "while you are starving". That is how long it
  lasts in all, not what is left.
- **The list** is `feelings` on `me` in `look` and in `character`: those that lower first, each side strongest
  first, empty when there are none. Neither has it during a conversation.
- **A feeling starting** is told in one sentence, "You ate a bread: it lifts your mood somewhat.", in
  `feelingText` on the event that tells of what caused it: `ateBread`, `wokeUp`, `ended`, `hunger` (starving)
  and `social`. On `ateBread` and `wokeUp` it also ends their `text`, and `moodText` is the same; the other
  three have no `text`, and get none. A start no such event tells them of is an event `feeling`, with
  `text` and `feelingText`: a good talk they ended themselves or left before it was over, lonely in place
  of very lonely as company comes back, or one a host gives.
- **The word changing** names the feeling whose end moved it: "The night on the ground is behind you. You
  feel neutral." When one that started moved it, it is the word alone, "You feel low.": the start is
  already told in the same step, and nothing is told twice. When several started or ended in one step,
  what counts is the strongest of those that moved it that way. A feeling that ends without changing the word is not told.
- **Waking.** An event `feeling` counts as a need getting worse does, if it lowers mood; one that lifts it
  wakes nobody, nor does one that leaves mood no lower (lonely after very lonely). A band event, its
  feeling and the change of word are saved in one step, so they are one wake.
- **Company** is still sent as a need, `social`, to every CLI; one that shows feelings can leave it out there.

#### Mood and the speed of work

A player's mood changes how long their timed work takes (town-eno.8; `WORK_SPEED` in `convex/aiTown/workSpeed.ts`).

| Mood | Time work takes | Told as it starts | Told of a sleep, on waking |
| --- | --- | --- | --- |
| happy | three quarters | "You're in high spirits and the work flies." | "You were in high spirits and rest came very quickly." |
| content | seven eighths | "You're in good spirits and the work goes quickly." | "You were in good spirits and rest came quickly." |
| neutral | as it is | nothing | nothing |
| low | one and an eighth | "Your spirits are low and the work goes slowly." | "Your spirits were low and rest came slowly." |
| miserable | one and a quarter | "You feel miserable and the work drags." | "You were miserable and rest came very slowly." |

- **The work** is tilling, planting, harvesting, milling, baking, cooking, chopping, fishing (the wait for each fish, its shortest
  and longest among them) and sleeping. The times given for these elsewhere on this page are those of a neutral mood. Work added later
  is changed too, unless its story says otherwise.
- **Not changed**: walking, eating, conversations, and what the world does by itself. Nor anything but time: energy spent, what is
  reaped, the wood of a tree and how many fish end a session are as they are.
- **Sleeping**: energy fills faster or slower by the same share, on the ground and in a bed, so someone who fell asleep from
  exhaustion can also get up sooner or later. A bed's sleeper who is rested at night still sleeps on until morning.
- **Fixed as the job starts**, by the word for their mood then, for the whole of the command: every tile, loaf and fish of it, and a
  sleep until waking. The word (`spirits`) is read by the player API as the command is given, queued with it, and kept
  with the job (`tilling`, `farming`, `crafting`), so the engine, the replay and the reply agree. A sleep keeps it in `sleep`, as the
  player falls asleep. A job without one, as those saved before this, takes the usual time.
- **Told** in the reply to the command, as `spiritsText`, not when they are at it already. For a sleep it comes with waking, in words of its own: in
  the `text` of `wokeUp`, or, for one who gets up by choice, in the reply to `stop`. It is told only of a sleep slept out
  (`sleptOut` in `rest.ts`: as rested as one gets there), not to one who gets up after a moment or whom hunger wakes sooner. It says nothing of what would lift the mood.
- **Who**: players who have a mood. Others work at the usual speed, and nobody is told or shown anything of another's.
- **Older CLIs.** A player whose CLI asks for less than `WORK_SPEED_CONTRACT` is told nothing of this. If they have a mood, it changes their
  work all the same.
- **One function**, `workTime(ms, job)`, says how long a piece of work takes in a job. To add timed work: spread `inSpirits` into the
  validators of its state and of its command's arguments; begin the state with `timed(MS, args)`, which gives `left` and
  `spirits`; give each piece after the first `workTime(MS, job)`; and in `convex/town.ts` queue `spiritsOf(mine)` with the command, and
  add `speedTold` of it to the reply, with the CLI's contract. A recipe is a row of `RECIPES`, whose `ms` goes through it already.

### Rooms inside the houses

Each house has an inside (town-4rn.4): a small bedroom with three beds, two nightstands and a way
out, the same layout in both for now. The bakery's (town-ryd.7) has two barrels, an oven, a bookshelf and
the store's chest (town-3fb.13; see The store) along its back wall, and no bed.

- **A room is a pocket of the town's own grid.** The rooms sit in a strip east of the town
  (`data/map/interiors.json`, placed by `npm run map`), one below the other, and in a further column
  when the first is full (the bakery's is in the second): the town is the cells with x below
  `townWidth` (64), the grid is wider. So a position stays x and y, and walking, talking, groups
  and eating work indoors as they do outside. Every cell of the strip that is not a room's floor
  is blocked, so no walk leads between the town and a room.
- **Areas** (`areas.ts`). A player is in one area: `inside` on the player is the room's id (the
  building's place id), absent out in the town. Only a door changes it. Nothing is seen or heard
  between areas: not players, not things, not named places (all of which are out in the town), not
  speech. Indoors is private. As a second guard the map keeps every room further from the town
  and from other rooms than anyone can see or hear, so code that only measures distance is right
  as well; `areas.test.ts` checks the generated map.
- **Doors** are things of the kind `door` (the things pattern): one on a building's doorstep,
  leading in, and one at the room's way out, leading to the cell in front of the doorstep.
  `move to door` walks to the nearest in view; next to one, `door` goes through. The player
  arrives on the door's far cell, or the free cell nearest it. Going through ends a walk, a meal,
  a wait and any pending invite, which ends as *left* by who went through (the two can't walk to each other any more), never
  as someone leaving the town; in a conversation it is refused ("Leave it first."). Those who
  see them go, and those who see them arrive, are told (event `door`: "Ada goes into the west
  house.", "Ada comes in.", "Ada goes out.", "Ada comes out of the west house.").
- **Beds** are things of the kind `bed`, three to a room. A bed is furniture: its cells are
  blocked. Next to a free bed, `sleep` is in it, at twice the ground's rate; one sleeper to a
  bed, so beside a taken bed it is the floor. The reply says which by where the player is on their walk as the command
  comes (`positionAt`), as the engine does, not by where its last step saved them; `look` tells the same until the engine has run the command. The sleeper lies on the bed's own cell, so the
  floor beside it stays free; on waking they stand on the cell they got in from, or the free
  cell nearest it. A map refresh leaves a sleeper in their bed, and moves anyone else in a room whose
  cell it blocks to the nearest free floor of that room. In `look` a bed is `free` or `taken`, with the sleeper's name.
- **`look` indoors.** `me.inside` is `{ id, name }`; people, beds and the door of that room are
  in view, and nothing else. `move <x> <y>` to a cell of another area is refused, with the way
  there ("town move door, then town door").
- **The page** shows one area at a time (the user, 20 Dec 2026): the town, or the room inside
  one building. A room is never seen from the town, however far the page is zoomed out: only
  the shown area's cells and characters are drawn. A tap or click on a house opens its room, on
  the dark colour around it (`void`). In a room, a tap outside the room or on its doormat goes
  back to the town (so does the label that names the room). Panning and zooming stay within the
  shown area, so the town cannot be reached from a room by panning, nor a room from the town,
  and one room never shows another. The same on desktop and on a phone. A character asleep in a
  bed is drawn lying in it.
- **Defining a room.** A layout in `data/map/interiors.json` is the one definition: its tiles cell
  by cell, its sprites (furniture, pictures), its blocked cells, beds, barrels, ovens, bookshelves, chests, entry and exit. A building
  in `data/map/objects.json` names its layout (`"inside"`), with an `id` and a `name`. The art
  manifest builds the room's image from the layout (a composite that names it), so a room is one
  stamp on the map. Another room for another building is one line in `objects.json`; another
  layout is one entry in `interiors.json`, a composite and a group in the manifest, and a class in
  `tools/tile-classes/classes.json`.

### The draughts table

Bead town-7lw.1. A table for two in the east house, against the front wall, left of the way out
(`furniture.draughtsTables` in `data/map/objects.json`): a thing `draughts table` whose three cells run
from one chair to the other, all blocked. The rules are in `convex/aiTown/seating.ts`.

What one can sit at is a table of kinds, `SEATING_KINDS` in that file, as `STACK_KINDS` is for stacks: a
row gives its chairs and which way they face, what sitting there is called, what is told of it, the
contract that knows it, and what giving up the seat does (here: a game is lost, or saved when the map
took the table). `sit` works on any thing whose kind has a row.

- `sit` takes the free chair nearest a player within reach. It is refused with both taken, while
  asleep or fainted, and while walking over to talk. A talk goes on; a walk and work end.
- Whatever moves a player gets them up first, onto the floor beside the chair: a walk, a door, sleep,
  `stop`, or accepting (or having accepted) an invite with someone who is not beside them. Who sits
  where is read from the players, so a chair is free as soon as its player has left it or the town.
- What a seated player puts down lies on the floor beside the chair.
- Two at one table count as near enough to talk: nobody walks, and `accepted` says `here`.
- A map refresh that moves or removes the table gets whoever sat there up.
- The page draws the chairs under the players and the table over them (`DraughtsTable.tsx`), as the
  room's own image is shared with the other house.

**The game** (town-7lw.2). The rules are in `draughtsRules.ts` (8x8, forced and multiple captures,
kings; a board is 32 characters, one a square), the game in `draughts.ts`.

- `draughts` is one mutation: `ask` (or agree, when asked; next to the table it sits the player down
  first), `move`, `draw` and `pause` (ask, or agree), `resign`. The game starts when both have a chair
  and have agreed; the one who was asked plays red and moves first. An ask lapses after 2 minutes.
- On their turn a player is woken with the other's move, and `look` gives the board and every move
  they can make. A move that isn't one is refused with that list, and the turn is kept.
- It is won when the other has no pieces or no move, resigns, or leaves the chair or the town, for
  whatever reason; so an invite or an accept that would need a walk is refused while playing. Two can
  talk across the table, or with someone beside a chair. It is drawn by agreement, or after 20 moves
  each with no capture and no man moved.
- A player is reminded after 2 minutes on their turn and loses after 5, in game time: a stopped
  server costs nobody a game.
- Both can agree to pause. Each pair of characters has its own saved game (`draughtsGames`), which
  they pick up when they next play, in either chair and whoever played in between. A map refresh
  that takes the table away saves the game too.
- Others who see the table are told of the start and the end, never of moves; `look` shows who plays,
  the colours, whose turn it is and the pieces left. The world keeps the last finished game of a
  table for the page.
- Winning leaves a feeling that lifts mood and losing one that lowers it, for a town day and once for
  each opponent (town-7lw.5; see Mood); a draw or a pause leaves none. Each is told by a `feeling`
  event right after the one that ends the game.

**Watching** (town-7lw.3; `DraughtsBoard.tsx`). A tap on the table opens the board over the middle of the
page, on desktop and phone alike; a tap outside it, its close button or Escape closes it.

- It shows the game being played from the world's own state: every piece, both names with their
  colours, whose turn it is, and the squares of the last move marked. With no game it shows the last
  one finished and how it ended, or the board set out and that nobody has played yet.
- A move slides its piece from square to square, pieces it takes fade out, and a new king gets its
  crown on arrival (`src/draughtsFrames.ts`). Moves that come close together play in order. When the
  position is not one move on from the one shown (another game, or moves missed), it is put up at once.
- A win, a draw or a game stopped unfinished is said under the board as it happens.

### Berry bushes

Six berry bushes are the town's food (town-3xm.2; rules and timings in `convex/aiTown/things.ts`).
They are **things**, the third kind of noun after characters and places: found by kind ("berry
bush"), never by a name of their own. Where they stand comes from the map (`berrybush` entries in
`data/map/objects.json`, exported as `things` in `data/town-map.js`, ids `bush:1`..`bush:6` in that
order); their berries are world state (`things` in the world, only for bushes that are not full).

- **`look`** lists the things in view under `things`, nearest first: `kind`, `state` (`berries` or
  `bare`), distance and direction (to the nearest cell), `near` (the nearest place, "by the
  copse"), `actions` (what can be done there now: `eat berries`, before contract 0.4.5 `eat`, while it has berries and nobody else is
  eating there), `eatenBy` ("you", a name, or "someone" out of view) and `cells`. A bush is seen
  from about 13 cells (the place formula for something one high and six cells big). `me.eating`
  says where I am eating.
- **`move to berry bush`** (also "bush", "berries", with or without "a"/"the") walks to the nearest
  bush in view that has berries and nobody else eating, else the nearest that has berries. Never to
  a bare one, not even the one the player is at (town-cxj): at a bare bush it walks to another with
  berries. With none in view that has berries it refuses as `eat` does, pointing further afield:
  "This berry bush is bare. No other berry bush with berries is in view. Try further afield: walk on
  and look again." (away from any bush: "No berry bush with berries is in view. …").
- **`eat`** works on or next to a bush (8 neighbours). A full bush holds half a meal: 50 meter
  points (`BUSH_MEAL`), enough to take a player from empty to half full (town-ryd.6; it was a whole
  meal). Eating fills the meter at 5 points a second of game time (a full bush in 10 s), taking what it eats off the bush. It stops when the player is
  full, the bush is bare, or they move, `stop`, or are in a conversation (inviting someone walks
  them over); a `stoppedEating` event says which. A bare bush regrows all its berries 20 minutes of
  game time after it went bare; a part-eaten one keeps what is left until someone finishes it.
- **`pick [<count>]`** takes berries off the bush into the arms (town-eno.9; `convex/aiTown/picking.ts`): a full bush gives 2, one part eaten 1 or none. It takes
  no time. The reply is `{ kind, taken, holding, state }`, `state` being how the bush looks after. Picked berries are goods: 10 in the arms, dropped, stored and traded as others
  are, and `eat berries` eats some of them where there are any, each a quarter of a meal (`BERRIES_FILL`), with no feeling. Then the bush is offered as
  `eat berry bush`. `move to berries` is to a bush, and to a stack of picked ones only when no bush in view has any.
- One player eats at a bush at a time. Refusals point to the nearest bush in view with berries:
  "There's no berry bush within reach. Nearest: a berry bush 4 cells north-west, by the copse.",
  "This berry bush is bare. …", "Moss is eating at this bush. …"; with none, "No other berry bush with
  berries is in view. Try further afield: walk on and look again." Fainted players and players in a
  conversation can't eat; a full player is told "You're full."
- **On the spectator map** every bush is drawn bare (the plain green bush, which scenery no longer
  uses), with the pack's bush with berries drawn over it while it has some; a player eating shows the
  pack's yummy-face speech bubble instead of the hunger cloud.

### Carrying

A player carries one stack of one kind of thing in their arms (town-ryd.1; the rules are plain
functions in `convex/aiTown/stacks.ts`, which the engine and the player API both decide with).
There is no unseen inventory: others see what is carried, and nothing of it is kept with the
character when they leave.

- **A stack** is a number of one kind. `STACK_KINDS` is the one table of kinds and limits: wheat
  25, flour 25, potato 25, pumpkin 10, berries 10, bread, raw fish, cooked fish and every other food 5, wood 15 (and water, which is carried but cannot lie on the ground: see Water and
  barrels). A kind's row also says whether players can trade it (`tradeable`: all but water; see
  Trades), a kind without that cannot be traded; how long it keeps in a room (`keepsMs`; absent, it never spoils) and
  out in the town (`keepsOutdoorsMs`); and the first contract whose CLIs know of it
  (`contract`; absent, those that know of farming: `knowsStack`). A stack is in one player's arms (`carrying` on the player) or on one tile
  (`stacks` in the world), and a tile holds one stack. On a tile it blocks nobody and belongs to
  nobody. It is a thing like a berry bush, found by kind, but made and unmade while the town
  runs; it stays where it is while the town is empty.
- **`grab [<kind>] [<count>]`** takes from the stack within reach: the player's tile or one of the
  8 around it, in the same area; the nearest, ties north first, of the kind if one is named. With
  no kind named, a player who carries something takes more of the same. They take all of it, or
  `count`, up to the limit; the rest stays. The reply is `{ kind, taken, left, holding }`.
- **`drop [<count>]`** puts what is carried, or `count` of it, on the player's own tile, added to
  a stack of the same kind there up to the limit; the rest stays in the arms. The reply is
  `{ kind, put, onTile, holding }`: `onTile` how many lie there now, `holding` null with empty
  arms. Splitting a stack is a grab or a drop with a count.
- Both take no time and end nothing: not a walk, a meal, a wait or a conversation. One who
  carries can do all that others can. Fainted players and sleepers can do neither. Built-in
  characters do not carry.
- **Refusals** give the reason: another kind in the arms, full arms, more asked for than there is,
  nothing carried, another kind or a full stack on the tile. With no stack in reach, the nearest
  in view: "There's no wheat within reach. Nearest: a stack of 12 wheat 3 cells north, by the
  mill.", else "There's no wheat within reach, and none in view." Nothing out of view is
  mentioned.
- **Before the engine has caught up.** Commands and `look` answer on the stacks as they will be
  once the grabs and drops already sent are applied (`carryState` in `convex/town.ts`). So of two
  players at one stack the first gets theirs, and the second gets what is left or is refused.
- **Dropped without choosing.** A player who faints, falls asleep, dies or leaves the town drops the
  stack where they are; what the tile can't take goes to the nearest tiles that can, never through
  a wall (`settle`). They are told with what happened: `dropped: { kind, count }` on the `fainted`
  and `removed` events, with the sentence in `droppedText` ("You dropped 12 wheat."), and on
  `fellAsleep`, whose `text` includes it; and in the replies to `sleep` and to leaving the town.
- **`look`** lists the stacks in view under `things`: `kind`, `state` (`on the ground`), `count`,
  distance, direction, `near`, `cells`, and the action `grab` only when this player can do it now.
  They lie flat, so they are seen from less far than a bush. `carrying: { kind, count }` is on me
  and on each person in view who carries; `character` has it too, null with empty arms.
- **`move to wheat`** walks to the nearest stack of that kind in view ("You can't see any wheat
  from here." with none).
- A kind of stack is explained once when it comes into view, as a bush is. A stack appearing or
  changing, or someone grabbing or dropping, is no event and wakes nobody.
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.5 can't carry, and is told
  nothing of stacks or of what others carry.
- **On the page** the picture of a kind is the one in `ui.images` of the manifest named as the kind is, with `-` for a space (`raw-fish`), and
  `-stale` after it for what will soon spoil (`goodsPicture`); a kind that has none is a plain marker. A new kind needs only its pictures there.
- A map refresh moves a stack off a tile it blocks to the nearest walkable one.
- For tests and playtests, `npx convex run testing:placeStack` puts a stack on a tile
  (`'{"kind":"wheat","count":12,"x":30,"y":20}'`) or in a player's arms
  (`'{"kind":"wheat","count":12,"name":"Sam"}'`), in place of what is there. It is internal:
  players can't reach it.

### Fields

A player turns grass into soil, and it is theirs (town-ryd.2, town-8lk.9). The rules are plain functions, which the
engine and the player API both decide with: the states of a cell in `convex/aiTown/soil.ts`, what a field is in
`fields.ts`, the work in `farming.ts` (tilling) and `fieldWork.ts` (planting, watering, harvesting), and the commands in
`farmingCommands.ts`.

- **Soil belongs to who tilled it.** Only they plant and harvest there: "This is Rowan's field. Only Rowan can plant
  here." Anyone may water it, and walk on it. It is kept while its owner is away and through death, and there is no limit
  on how much one has. It ends when the cell is grass again. The soil of a character the host deletes is nobody's: bare,
  not to be planted, in nobody's way, and grass in time.
- **A field** is one owner's cells that touch side by side, not corner to corner. So it grows, joins another of theirs,
  shrinks and splits by itself; nothing is saved of it. `Soil.fields()` works the fields out once and keeps them until a
  cell comes or goes.
- **`till [<count>]`** tills that many cells one after another; no count is one (town-8lk.10). Each time it takes the
  nearest cell of plain grass to where the player stood as they began, ties north first, of those that touch that cell or
  the field of theirs they began at, so what comes of it holds together. The rest is passed over. They are walked to a cell
  out of reach. Each cell takes 20 game-seconds, besides the walking, and 2 energy, and is theirs as it is done. The
  reply is `{ x, y, direction: null, count, asked?, already }`: the first cell, how many can be tilled there now, and, if that is
  fewer, how many were asked for; they go on to that many all the same, should more be free by then. The end is told once, by `tilled`: "You tilled 5
  cells. 1 more could not be tilled here." Cut short, the cells done are kept: "You tilled 3 cells. You moved away."
- **`till <direction>`** tills the one cell next to them that way, and is refused if it can't be. An older CLI's `till` with
  no direction is the cell they stand on.
- **A place on the ground is told as a cell**, never a tile, whatever CLI it is told to; the names of fields in a reply (`tiles`, `onTile`) are as they
  were.
- **With no plain grass to till** the refusal says where tilling needs it: where they stand, right beside them, or beside a
  field of theirs within reach.
- **Only plain grass** (the tile class `ground.grass`) out in the town, with nothing standing on it. Not indoors, part of a
  thing, soil already, a cell holding a stack, or one another player is tilling. Of two players at one cell the first
  has it, also before the engine has applied the first command.
- **A strip of grass stays between owners.** Nobody tills a cell that touches another character's field, side by side or
  corner to corner, or the cell another is tilling now. Nobody's soil keeps nobody away.
- **Work on the soil** (`tilling`, `planting`, `watering`, `harvesting`) is an activity as eating is: one at a time, with
  eating's shield, ended by walking, `stop`, starting something else, a conversation, fainting or falling asleep. Tilling
  and planting need empty arms. The walks from cell to cell are part of it (`pathfinding.atWork`): no `arrived` or
  `stopped` is told of them, and a cell nobody can get to is passed over. Others see the activity in `look`, and are told
  of its start and stop (`activityChanged`).
- **How long soil lasts** (town-8lk.13). Never planted, it is grass again after 1 town day. Soil that has grown a crop
  lasts 7 town days after it was reaped, and starts anew at every harvest. Planted soil does not go. This is game time, and
  waits for nobody: it runs on while the owner is away. For the last third of a day the state is `growing over`; that it
  is grass is not told.
- **`look`** lists each field once under `things`, whole when any cell of it is in view: `kind` `tilled soil`, `owner`
  (a name; absent: nobody's), `mine`, `tiles` (how many cells), `states` (how many in each state), `waiting` (how many wait
  for water), distance, direction and `nearest` to its nearest cell, `near`, `actions`, `cells`, `plots` (each cell's `state`,
  `crop`, `waiting`, and `wateredBy`: "you" or a name), and `text`: "Rowan's field, 12 cells: 8 growing, watered by Clover; 4
  waiting for water." Where several crops grow, each is named: "8 of potatoes growing". After those that wait for water, which
  have stopped growing, it says how many watered cells have half their watering or less left: "3 of the watered cells are running
  low." The two together are the cells that `water` would water, by the same rule (`thirst`). Its `id` is that of its northernmost cell
  (the westernmost of those), so it changes as the field does.
- **`move to tilled soil`** (also "soil", "field") walks to the nearest field in view ("You can't see
  any tilled soil from here." with none), the player's own before a nearer one of someone else's. `move to bare soil`
  and `move to ripe crop` walk to the nearest such cell of the player's own (`SOIL_SPOTS`), which is what `plant` and `harvest` point to. Tilled soil is explained once when it comes into view, as a bush is.
- **Older CLIs.** Below contract 0.4.5 they can't till, plant or harvest, and are told nothing of soil, crops or who works
  them. Below 0.4.17 they can't water or till several cells, and are told nothing of owners, watering or the crops after
  wheat; what they are refused still says whose field it is. The rules hold for them all the same: their wheat needs water too.
- **Soil saved before it had an owner** is loaded as nobody's: bare, without its crop, and grass after a day (`loadPlot`).
- A map refresh removes soil from a cell that is no longer plain grass, with what grew in it.
- **On the page** (town-8lk.17) a cell whose crop is watered is dark, wet soil, joined to the wet cells beside it; all else, a crop that waits for
  water among it, stands in dry soil, so it shows which fields are tended (`Farming.tsx`: the pack's wet soil is blue, so its dry one is tinted).
  A tap on soil opens the panel "Field". Its owner leads it, and stays in sight as the rest scrolls: their face and name, in the town or
  away, or "Nobody", with how many cells under it. Then comes a line for each of the parts that `look` tells it in (`fieldParts`), with
  the crop and who watered it last. The panel follows the field as it grows or splits, and closes once the cell tapped is grass.
- For tests and playtests, `npx convex run testing:setSoil` sets a cell
  (`'{"x":30,"y":20,"state":"ripe","crop":"potato","name":"Rowan"}'`; states `none`, `bare` and the crop's stages; `name`:
  whose it is) or, with `x1` and `y1`, every cell of a rectangle that can be tilled. `watered` says whether what grows
  there was just watered or waits. It is internal: players can't reach it.

### Crops

`CROPS` in `convex/aiTown/soil.ts` is the one table of crops: names, time to ripen, how long a watering lasts, how long it
waits before it withers, stages and yield. A new crop is a row; what is reaped is a stack of the same kind, with its row in
`STACK_KINDS`.

| | Ripe after | A watering lasts | A cell gives |
| --- | --- | --- | --- |
| wheat | 7 town days | 2 town days | 1; 2 if two or three cells of the field touch it side by side; 3 if four do |
| potato (town-eno.9) | 4 | 4 | 2 |
| pumpkin (town-eno.9) | 10 | 1 | 1 |

- **A cell** is in one of these states (`Cell`), and every way from one to the next is a function in `soil.ts`: `bare`, never
  planted; `fallow`, bare after a crop; `sown`, waiting for its first watering; `growing`, watered; `dry`, waiting for
  water; `ripe`. Players are told both of the first two as bare. A field can hold several crops, a cell one.
- **Growing needs water** (town-8lk.11). A crop grows only while its watering lasts; then it waits at the stage it is at, and
  goes on from there. Watering again starts the time afresh and adds nothing to it. After 7 town days of waiting it
  withers: the cell is bare, as if never planted. Ripe crops need no water, and stay ripe.
- **`plant [<crop>]`** sows every bare cell of the player's own field within reach (town-8lk.12), 5 game-seconds a cell, nearest
  first, walking from one to the next. It needs empty arms, and no seeds and no energy. With no crop named it is refused with
  the command for each; an older CLI's sows wheat. The reply is `{ crop, tiles, already }`, `tiles` how many cells are bare now;
  and `otherFieldsText` (see `water`).
- **`water`** waters the field within reach, anybody's, 1 game-minute a cell, with no energy. A bucket waters 5 cells, so full
  arms 10; it is taken from the arms as its first cell is watered, and what is left in it when the work ends is lost.
  Waiting cells come first, then those whose water runs out soonest. Passed over are ripe cells, and those with more than
  half of their crop's watering left. Two at one field water different cells. Of several fields within reach it takes the
  nearest with a cell to water, so the one the player stands on; no field can be named. The reply is
  `{ field, tiles, already, otherFieldsText? }`: whose field, in words, and how many cells are to be watered; and as the work
  starts, if it could have been on other fields within reach too, which, and how to choose: "Clover's field and your other field are
  also in reach; stand on a field to water that one." `plant` and `harvest` say the same of the player's own fields, to a CLI from contract 0.4.17. The end is told to who watered, not to the owner: "You watered 10
  cells. Your buckets are empty. 6 cells of this field still wait."
- **`harvest`** reaps every ripe cell of the player's own field within reach the same way, 2 game-seconds a cell, one crop at a
  time: the one in their arms, or else the nearest. A cell is reaped whole or not at all, so it stops when none is left or
  the next would not fit in the arms. The reply is `{ crop, tiles, already }`: which crop it is, and how many cells of it are ripe now;
  and `otherFieldsText` (see `water`).
- **The end** is told by `planted`, `watered` or `harvested`, with `tiles`, `reason` and `text`, and `gained` (harvest) or `waiting`
  (watering): "You sowed 6 cells. Wheat grows only while it is watered. No bare
  soil is left in your field.", "You harvested 4 cells: 7 wheat. Your arms have no room for more." Cut short, what is done is
  kept.
- **Its stages** (town-3fb.12) are in its row in `CROPS`, each from a share of the way to ripe: wheat is `sown` (0),
  `sprouting` (0.10), `growing` (0.35), `tall and green` (0.60), `turning gold` (0.85), `ripe` (1); potatoes are `bushy` and
  `in flower` after `growing`; pumpkins are `spreading` and `in flower` after `sprouting`. They are words for what is seen,
  with no number and no time; how long a crop takes is in the farming book (see The bookshelf), and a CLI from before
  contract 0.4.17, which can't buy one, is told it as the crop is sown. They show wherever a field's state does: in `look` and on the page. No change of stage is told as an
  event, but for a crop ripening in view (below). A CLI is sent only words it knows (`inWordsBefore`): below 0.4.17
  `growing` for those of the later crops, and below 0.4.10 `sown` for `sprouting` and `growing` for all others before `ripe`.
- **`look`** offers `water`, `harvest` and, for each crop, `plant <crop>` on a field when this player could do it now, so not what they are at already, nor `water` where others are at every cell that needs it (before contract 0.4.17, `plant` alone).
- **Refusals** give the reason: another's field, arms not empty (to harvest: holding something else, full, or without
  room for more; to water: no water), fainted, asleep, in a conversation, nothing in the field that needs water, or others at every cell that does. With none
  in reach they point to the nearest in view: "There's no bare soil within reach. Nearest: bare soil 4 cells north, by the
  copse.", else "There's no bare soil within reach, and none in view."
- **Ripening in view** is told as a bush getting its berries back is: `thingChanged` with the change
  `ripe` and the `crop`, once for a field and crop however many of its cells ripen together. `wait until` takes `wheat`,
  from CLIs before 0.16.0 only, which offered it, and no other crop: players sowed and then stood waiting for days of town time
  (town-3fb.12). It ends when ripe wheat is in view, and is refused with none growing in view, or some ripe already.
- **On the page** each crop is drawn from its own picture (`potato-crop` and so on), and `CROP_PICTURES` in `src/pictures.ts` says which part of it
  shows each stage: another crop is a row there. The pack's potato has no flowers, so it is drawn `in flower` as it is `bushy`; the panel has the word.
  Someone watering tips out a watering can (`water` in the character sheets) in place of the buckets they carry.
- The numbers here and under Fields are placeholders for the playtest (town-ryd.9), named constants at
  the top of `farming.ts`, `fieldWork.ts` and `soil.ts`.

### Water and barrels

Water is carried in buckets, one in each hand (town-ryd.4; the rules are plain functions in
`convex/aiTown/containers.ts`, and where open water is in `convex/aiTown/water.ts`). The buckets are
implied: there is none to find.

- **`grab water`** next to open water (the pond, the stream, the lake or the high pool, from the
  banks or the bridge) fills both buckets, or the one that is empty. It takes no time, and the water
  never runs out. Water is a row of `STACK_KINDS` with the limit 2, marked `spills`: it cannot lie on
  the ground. `grab` with no kind means water when the player carries water already, or has empty
  arms and no stack within reach.
- **`drop`** tips all of it out, and the reply says so (`spilled`, `text`). One who faints, falls asleep
  or leaves the town spills it and is told where dropping a stack is told: "You spilled 2 water."
- **Barrels** are things of the kind `barrel`, from the map. One holds up to 25 water and nothing
  else, for anyone to use; it never leaks. What is in it is world state (`things` in the world, by the
  barrel's id: `{ id, water }`), kept while the town is empty and through a map refresh; a barrel that
  leaves the map loses it.
- **`put [<kind>] [<count>]`** moves what is carried into a thing within reach that takes it.
  `CONTAINERS` is the one table of what takes what, and how much. What does not fit stays in the
  arms. Of several of a kind it is the nearest with room, ties north first. `kind` names the receiving
  thing and is only needed when things of more than one kind could take it: then `put` alone is
  refused, with each command that works ("Say which: town put barrel, town put oven."). It takes no
  time. The reply is `{ kind, put, into, state, holding }`.
- **`grab water` at a barrel** fills the buckets from it, as far as it goes. Next to a barrel and open
  water it is the nearest, ties north first. The reply is `{ kind, taken, holding }`, and from a barrel
  also `{ from, state }`.
- **How full a barrel is** is told in words, from anywhere in view and in those replies: `empty`,
  `some water`, `half full` (from two fifths), `nearly full` (from four fifths), `full`. Never a number.
- **`look`** lists the nearest water's edge in view once, as a thing of the kind `water`, seen from as far
  as the pond, stream or lake it is part of; and each barrel. `grab` and `put` are among the `actions`
  only when this player can do them now; where `put` alone would be refused it is `put barrel`.
  `move to water` and `move to barrel` walk to the nearest in view.
- **Refusals** give the reason, and point only to what is in view: the nearest water, open or in a
  barrel ("There's no water within reach. Nearest: water 4 cells north, by the pond."); for one who
  carries water, the nearest barrel.
- Two players at one barrel are served in the order the town receives them, also before the engine
  has caught up. A barrel filling or emptying is no event and wakes nobody. Water and barrels are
  each explained once, as a bush is.
- For tests and playtests, `npx convex run testing:setContents` sets what a barrel or an oven holds
  (`'{"id":"barrel:bakery:1","water":12}'`), and `testing:placeStack` puts water in a player's hands.

### Renting

The windmill and the oven are used for a fee, paid to the town for one town day (town-0jt.3; `convex/aiTown/rents.ts`).

- **`RENTS`** is the one table of what is rented: the kind of thing, its price for a day and the command it is for. The
  windmill costs 2 coins a day to mill, an oven 4 to bake. Another is a row there. All else in the town is free to use.
- **`rent`** pays for the nearest thing within reach whose fee the player still owes, for the rest of the town day: "You
  paid 4 coins. You can bake here until morning." It takes no time and ends nothing. The reply is `{ did: 'rented', kind,
  paid, coins, text }`. There is no part of a fee late in the day, and nothing is paid back; the coins are gone to the town.
- **Each pays for themselves,** and for each kind of thing apart. Any number of players can have paid; nobody is shut out by it.
- **Kept** in the world (`rents`: the day, and who has paid for which kind of thing), so through leaving and dying. On any
  other day than that one nobody has paid, so nothing is done as morning comes. The first day started again clears it.
- **The fee is asked for as work begins,** not while it goes on: what is under way at morning runs to its end, and the next
  needs the new day's fee. Putting flour, water or wood into the oven needs none.
- **Refusals**: `mill` and `bake` with "The oven is rented by the day: town rent, 4 coins."; `rent` with nothing to rent within
  reach, all of it paid for today, or too few coins ("The oven costs 4 coins a day, and you have only 1 coin.").
- **`look`** has `rent` on a windmill and an oven in view: `{ price, paid, text }`, `paid` being whether this player has paid
  for today, and `text` both: "4 coins a day, not paid for today". Of nobody else is it told that they have. `rent` is among the `actions` when it would be done now, and `mill`
  and `bake` only once it is paid.
- **On the page** the panels of the windmill and the oven show the fee, and not who has paid: the page is not sent it.
- **Older CLIs** (before 0.4.17) are told of no fee, and can't pay it; it holds for them all the same. Their `mill` and `bake` are
  refused with "The oven is rented by the day, and paying for it needs a newer town CLI. Update the town CLI."

### Milling

Wheat is ground into flour at a windmill (town-ryd.5; `convex/aiTown/crafting.ts`), rented by the day (see Renting).

- **The windmill** in the bend of the south road is the town's only one since 24 Dec 2026 (town-3fb.9; there were
  three). It is a thing of the kind `windmill` as well as a named place. A windmill's
  cells are its body, so next to any side of it is within reach. It has no state, and `look` offers
  `mill` on it when this player is in reach with wheat and has paid for the day. `move to windmill` walks to the nearest in view.
- **`mill`** turns all the wheat carried into as much flour, one game-second for each (`MILL_MS`), at no
  energy. It is an activity as tilling is ("milling"), and any number of players can mill at one
  windmill at once. The reply is `{ count, already }`.
- **Cut short**, nothing is milled and the wheat is still carried (or dropped, by one who faints or
  falls asleep). The end is told by a `milled` event with `count`, `reason` and `text`: "You milled 12
  wheat into 12 flour.", "You didn't finish milling, and no flour was made. You moved away."
- **Refusals**: no windmill within reach ("Nearest: the windmill 5 cells east." or "none in
  view"), the day's fee not paid, no wheat in the arms, fainted, asleep, in a conversation. No reply says what flour is for.

### Oven and bread

Bread is baked at an oven, one flour and one water each, and is a whole meal (town-ryd.6). An oven is rented by the day (see Renting).

- **An oven** is a thing of the kind `oven`, from the map. It burns wood, and bakes only while it is lit (see Fires). It holds up to 25 flour and 25 water, loaded
  with `put`, one kind at a time; they cannot be taken out again, never spoil, and anyone may bake
  with them. Its state is told in words, each thing once: `state` is `baking` while someone does and else
  `free`; `holds` the kinds of goods in it (see Foods); and `fire`, `lit` or `out`, with `burns` (contract 0.4.14). Before
  contract 0.4.17 there is no `holds`, and `state` is `empty`, `has flour, no water`, `has water, no flour`, `has flour and water` (it is out), `ready to bake`
  (it is lit) or `baking`.
- **`bake [<count>]`** bakes one bread after another into the arms, 20 game-seconds each (`LOAF_MS`),
  until `count`, until the flour or the water runs out, until the fire goes out, or until 5 are carried. Each uses its flour and
  water when it is done, so what is cut short uses nothing, and what is baked is kept. It is an
  activity as tilling is ("baking"), one baker to an oven. The reply is `{ count, already }`; the end is
  told by a `baked` event with `count`, `reason` and `text`: "You baked 3 bread. The water ran out."
- **Refusals**: no oven within reach, the day's fee not paid, no wood in it ("This oven is not lit: there is no wood in it."), no flour or no water in it, someone else baking there, arms that
  hold something else or 5 bread, fainted, asleep, in a conversation.
- **What it is made of** is a row of `RECIPES`, as every other food is (see Foods).
- **`eat bread`** eats one: of those carried, else from the nearest stack within reach. It takes 5
  game-seconds (`EAT_BREAD_MS`, in `convex/aiTown/foods.ts`) and fills hunger completely; cut short, the bread is untouched. It is
  refused only when full. An `ateBread` event tells the end.
- **`eat` names its food**: `eat bread`, `eat berries`. Without it, a CLI on contract 0.4.5 is refused
  with each command that works for what is in reach or carried, and no other; with nothing to eat in
  reach, it points to the nearest food in view. An older CLI, which names nothing, eats at a bush as
  ever. `look` offers each in full, on a bush, on a stack of bread within reach, and on
  `me.carrying` (`actions`).
- **Keeping bread.** It lasts 7 town days in a room and 2 out in the town, carried or on the ground. A
  stack has one `age`, in game time as it passes in a room; out in the town it ages as much faster
  as it keeps shorter there (`keepsMs` and `keepsOutdoorsMs` in its row of `STACK_KINDS`). Stacks put together have one age, the average of theirs by how many
  are in each (`together` in `stacks.ts`, which every join goes through); a split keeps it on both. Players are
  told only `freshness`: `fresh`, then `stale` from three quarters of its time (`STALE_FROM`); stale
  bread feeds as well. Spoiled bread is gone: one who carries it is told ("Your bread has spoiled.",
  event `spoiled`), nobody is told of a stack on the ground. It does not age while the town is empty.
  Wheat and flour never spoil.
- **Seen by others**, `milling`, `baking` and `eating bread` are the `activity` of people in `look`, and
  starting and stopping are told as tilling is.
- **Older CLIs** (before 0.4.5) are told nothing of water, barrels, windmills as things, ovens or bread, and can do
  none of this; to them, someone baking is standing there. One from 0.4.5 to 0.4.13 can't see or carry wood, or can't be told of
  fires, so at an oven that is out its `bake` is refused with "This oven is not lit, and lighting it needs a newer town CLI. Update
  the town CLI."; at one that somebody lit it bakes as before. Built-in characters do none of it.
- For tests and playtests, `testing:setContents` loads an oven
  (`'{"id":"oven:bakery:1","flour":10,"water":10,"wood":2}'`), and `testing:placeStack` takes an `age` for bread,
  the share of its time that has gone (`'{"kind":"bread","count":3,"x":30,"y":20,"age":0.8}'`).

### Fishing

A character standing at a fishing spot catches raw fish, one after another, into their arms (town-8lk.1; the rules
are plain functions in `convex/aiTown/fishing.ts`, the command is in `fishingCommands.ts`). It needs no tool, and the water never runs out.

- **A fishing spot** is a thing of the kind `fishing spot`, from the map: one or more tiles of open ground side by side,
  each with open water to its north, south, west or east. One stands on it to fish: within reach of a spot is on one of its own tiles, and
  `convex/aiTown/reach.ts` is the one place that says so (`isStoodOn`). It blocks nobody. With one tile, as the owner
  chose for the town's two, someone who only stands or sleeps on it keeps others from fishing there; with more, another tile is left. `move to fishing spot` goes to a tile of the nearest one in view.
- **`fish`** begins. It is an activity as baking is ("fishing"; `crafting` on the player), so walking, `stop`, a wait, falling asleep and
  a conversation end it; an invite does not, accepting one does. It ends by itself when they carry 5 raw fish, when
  something else comes into their arms, or when a map refresh takes the spot away. What was caught is kept. The reply is `{ already }`.
- **One fisher to a spot.** It is in use only while someone is fishing there: someone who stops, leaves the town or falls asleep on it
  leaves it free.
- **When a fish is caught** is chance: a bell curve of game time (`CATCH`), 5 minutes on average, deviation 2, and what falls outside
  2 to 9 minutes is taken as 2 or as 9 (town-8lk.15). The player API draws one number, `seed`, as the command is given, and queues it
  with it. Every time follows from it (`nextCatch`; their mood then changes it, limits and all, `waitForFish`), and the time left and the number for the next are kept in `crafting`, so the engine and the replay agree.
- **Told**: a `caught` event for each fish, `{ what, count }`, `count` being those carried now: "You caught a raw fish. You carry
  3 raw fish."; and `fished` when it ends, with `count`, `reason` and `text`: "You are no longer fishing. You caught 3
  raw fish. You stopped." Both wake who waits.
- **Refusals**: not at a spot (with the nearest in view), someone else fishing there ("Bo is fishing here."), arms that hold something else or 5
  raw fish, fainted, asleep, in a conversation.
- **Raw fish** is goods, not food: `eat` refuses it, "Raw fish can't be eaten." It is carried, dropped, grabbed, traded, owed and stored as
  bread is; the stand does not buy it. It lasts 2 town days, in a room and out in the town alike (nothing that spoils keeps under 2 there, town-eno.9), and stale and spoiled are as with bread.
- **`look`** lists a spot in view with `state`, `free` or `in use`, and `fisher`, who is fishing there; `fish` is among its
  `actions` only when this player could fish now. It is explained once, as a bush is.
- **The log.** Each catch is in the game's history as `fishCaught` (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.12 is told nothing of a fishing spot, of raw fish on
  the ground, in others' arms or in lists of goods, of anyone fishing, nor of these events; they can't fish, can't pick raw fish up, and no
  offer with raw fish in it is made to them or by them. Built-in characters don't fish.
- **On the page** a spot is a small ripple going round on the water, just where the bobber of someone fishing there lands, under
  everyone (`src/components/FishingSpots.tsx`; the page works out which side the water is on as the server does). Someone fishing
  faces the water with the rod out (the character animation `fish`, whose frames are 64x64 for the line and the bobber), what
  they have caught lies on the ground behind them, and "Fishing" is what they are said to be doing. Raw fish is a salmon.
  They throw the line out as they start (`cast`); for each fish they wind it in (`reel`), lift the fish out (`catch`) and throw it out
  again (`useFishingAct` in `Character.tsx`). The page starts these itself when it sees fishing begin or the catch grow, so whoever was already fishing when the page opens waits.
- For tests and playtests, `npx convex run testing:placeFishingSpot '{"x":30,"y":20}'` puts a spot on a tile at the water and
  one beside it, on a map without one, or moves it there; the next `map:refresh` takes it away. `testing:setStore` takes `rawFish`.

### Trees and wood

A character next to a tree can cut it down, and wood lies where it stood (town-8lk.2). The rules are plain functions in
`convex/aiTown/trees.ts` (what a felled tree is, and what it does to the ground) and `chopping.ts` (cutting); the command is in
`choppingCommands.ts`, and what the engine does as a tree falls or grows back in `forest.ts`.

- **A tree** is a thing of the kind `tree`, from the map: every tree drawn on it is one, in the woods and out of them, `tree:<x>,<y>` by the
  cell at the left of its trunk's row. Its cells are the ones at its foot that nothing else blocks (four; two for one that stands against a cliff).
  The woods are places as before.
- **The world keeps a state only for a felled tree**, `felledFor`, the game time until it is a tree again, in `things`. One that
  stands has none.
- **`chop`** begins. It is an activity as baking is ("chopping"; `crafting` on the player), for 2 town hours, 5 minutes of game time
  (`CHOP_MS`). It needs no tool, and what they carry stays in their arms. It cuts the nearest tree in reach (any of the 8
  cells around those it stands on) that nobody else is cutting. The reply is `{ already }`.
- **What ends it before that**: walking, `stop`, a wait, falling asleep and a conversation (an invite does not, accepting one does), and a map
  refresh that takes the tree away. The tree then stands as it did: nothing of the work is kept.
- **One character to a tree** at a time.
- **What it leaves** is 6 to 14 wood, each number as likely (`YIELD`), in one stack on the tree's cell nearest to who cut it, for anyone to pick up. How
  many is worked out from a number that the player API draws and sends with the command, as with fishing (`chance.ts`).
- **A stump** is what a felled tree is told as: the kind `stump`, with no `state` and no `actions`. It can't be cut and does not block: characters walk across it, and goods lie on
  it, but it can't be tilled. What blocks a cell is read from the map's object layers, so a felled tree is taken out of those,
  by `WorldMap.setFelled` in the engine and by `loadMap` in the player API (`openedTiles`). The saved map has every tree standing.
- **It is a tree again** after 14 town days (`TREE_REGROW_MS`), counted in game time as a bush's berries are, so not while the engine
  is stopped. Whoever stands or sleeps on its cells, and what lies there, goes to the nearest free cell, as in a map refresh
  (`clearBlocked` in `mapRefresh.ts`), and whoever was walking across finds another way. Those moved are told, and what they were doing there is over.
- **A map refresh** keeps a tree felled if the new map has it in the same place, and drops the state of any other.
- **Told**: `chopped` when it ends, with `count`, `reason` and `text`: "You cut the tree down. 9 wood lies where it stood.", or, `count` being 0,
  "You didn't finish cutting the tree down, and it still stands. You stopped."; and `treeGrew`: "A tree grew back where you
  were, and you were moved to the nearest free ground." Both wake who waits. Nobody else is told that a tree fell.
- **Refusals**: no standing tree in reach (with the nearest in view), someone else cutting it ("Bo is cutting this tree
  down."), asleep, in a conversation.
- **`look`** lists a tree only within reach: one, that which `chop` would cut, or else the nearest, with `state`, `standing` or `being cut down`, and `chopper`,
  who is cutting it; `chop` is among its `actions` only when this player could cut it now. Of the stumps it lists the nearest in view. `move to tree`
  and `move to stump` go to the nearest in view.
- **Wood** is goods. It is carried, dropped, grabbed, traded, owed and stored as any other, it never spoils, and the stand does not buy it.
- **The log.** Each tree is in the game's history as `treeFelled` (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.13 is told nothing of cutting, of stumps, of wood, nor of these events; they
  can't cut, can't pick wood up, and no offer with wood in it is made to them or by them. The ground of a felled tree is open to them as to everyone. Built-in
  characters don't cut trees.
- **On the page** a felled tree's sprite is not drawn, and its stump is, in the same place and order (`PixiStaticMap.tsx`): `stump-maple` or
  `stump-pine` (`ui.images`, 32 × 48, the size of the tree's sprite, whose animation tells which it is). Wood is a round log (`wood`, 16 × 16, as
  `flour`). Without the art pack both are plain shapes. Someone cutting a tree swings an axe (the character animation `axe`).
- For tests and playtests, `npx convex run testing:setTree '{"x":30,"y":20,"felled":true,"wood":10}'` fells the tree that stands on a tile, leaving so much wood, and
  `"felled":false` has it stand again. `testing:setStore` takes `wood`.

### Fires

Two kinds of thing burn wood: the fire pit (town-8lk.3) and the oven (town-8lk.6). One rule serves both
(`convex/aiTown/fires.ts`); `FIRES` is the table of kinds, with how long a log burns in each.

- **A fire** holds up to 5 logs (`MAX_LOGS`), a log being one wood, which burn one at a time: 6 town hours each in the fire pit, so 30 for
  five, and 3 in the oven, so 15. It is **lit** while there is wood in it and **out** when there is none; nothing else lights it or puts it out.
- **What is kept** is one number in the thing's state, `burnsFor`: the game time for which all its wood lasts. The logs in it, the
  one burning counted, follow from it. It counts down as the engine steps, so not while the town is empty; a map refresh keeps it.
- **`put`** puts in the wood carried, all there is room for, or a count of it, as it does flour into the oven: `wood` in the thing's row of
  `CONTAINERS`. A log counts as one until it is burnt up, so there is room for another once one is gone. The reply has `burns`, and, at the oven, `fire`.
  Wood can't be taken out again. Anyone may put it in, and anyone may use the fire, from any side.
- **Told** in words: at the fire pit, `state` is `lit` or `out`; at the oven, `fire` is. `burns`, on one that is lit, is how long all its wood lasts: `up to a
  quarter of a day`, `up to half a day`, `up to a day`, `more than a day`. A number of logs or hours is told to nobody but the page. A fire being lit or going out is no event;
  who cooks or bakes there is told by the end of that.
- **The fire pit** is a thing of the kind `fire pit`, from the map, which has one at most: one cell that blocks, one stands next to it. Commands
  know it as `fire pit`, `pit`, `fire` and `campfire` too.
- **The log** has a row `woodPut` for each `put` of wood, and the report counts it as wood burned, by the kind of thing (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.14 is told nothing of the fire pit, nor of an oven's fire. What `bake` tells it is under Oven and bread.
- **On the page** the fire pit is drawn lit or out (`src/components/Campfire.tsx`), before or behind who stands by it, and the oven's fire burns while there is wood
  in it (`Containers.tsx`). Every fire that is lit gives the same small light (town-8lk.14, `Firelight.tsx`), whatever kind of thing it is in: in a room behind the oven, and in
  the town over the night, so that a campfire shows in the dark. A tap on the pit opens the panel "Campfire", for watching only (`ThingPanels.tsx`): the fire, what is in it, "Burning" with a bar of its wood out of five
  logs and "Goes out in about 12 hours" (town hours), or "Out" and "Needs wood to burn"; and the wood in it. It reads the same world state as the map does.
  The pictures are `campfire-lit` (`ui.images`, 96 × 32, six frames of 16 × 32 side by side) and `campfire` (16 × 32, unlit: the same logs, charred).
  The bottom 16 rows are the pit's own cell. Without the art pack plain shapes are drawn.
- For tests and playtests, `npx convex run testing:placeFirePit '{"x":30,"y":20}'` puts the pit on open ground on a map without one, or moves it there; the next
  `map:refresh` takes it away. `testing:setContents '{"id":"fire-pit:1","wood":3}'` sets the logs in a fire, none of them burnt down (`fire pit:trial` is the id of one
  that was put up so).

### Cooking

Raw fish becomes cooked fish at a lit fire pit, and a cooked fish is a whole meal (town-8lk.4).

- **Recipes** (`convex/aiTown/recipes.ts`). What `bake` and `cook` make are rows of one table, `RECIPES` (`recipeTable.ts`): the kind of thing it is made at, which has to be lit if it is one
  that burns wood, what one takes, whether out of that thing or out of the arms, what it makes, and the game time for one. The rest is the same for both, and so are the commands
  (`recipeCommands.ts`). Milling is not a row: it turns all the wheat in the arms at once, or none.
- **`cook`** cooks all the raw fish carried, one after another, 60 game-seconds each (`COOK_MS`). It is an activity as baking is ("cooking"). The arms hold one kind of thing, so the raw fish
  is on the fire from the start (`raw` in `crafting`, the player's own), and what is cooked comes into the arms, one at a time, fresh however old the raw fish was. Any number of
  players cook at one pit at once. The reply is as `bake`'s (see Foods); before contract 0.4.17 it is `{ count, already }`, `count` being how many are on the fire.
- **Ended early** (walking, `stop`, a wait, falling asleep, a conversation, leaving, the fire going out), what is cooked is kept, and the raw fish not cooked is as it was: in the arms again
  if none was cooked, and else on the ground where they stand, as the arms hold cooked fish. The end is told by a `cooked` event with `count`, `reason`, `text`, and `held` or `lies`, how many
  raw fish those are: "You cooked 3 fish, all you had put on the fire.", "You cooked 1 fish. The fire went out. The 2 raw fish that were not cooked lie on the ground where you were."
- **Refusals**: no fire pit within reach (with the nearest in view), "This fire pit is not lit: there is no wood in it.", no raw fish in the arms, fainted, asleep, in a conversation.
- **Cooked fish** is goods as raw fish is: 5 in the arms, 50 in the chest, dropped, grabbed, traded and owed. It lasts 4 town days in a room and 2 out in the town. The stand does not buy it.
- **`eat cooked fish`** is as `eat bread`: one, carried or within reach, in 5 seconds, fills hunger completely; a stale one too. `eat fish` means it where there is one. An
  `ateCookedFish` event tells the end, and the feeling of that name starts (see Mood).
- **The log** has `fishCooked` and `fishEaten` (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.14 is told nothing of cooking or cooked fish: to them, someone cooking is standing there. They can't cook, can't pick
  cooked fish up, and no offer with it in is made to them or by them. Built-in characters don't cook.
- **On the page** someone cooking holds the pose of baking (`lift`). Cooked fish is `cooked-fish` and `cooked-fish-stale` (`ui.images`, 16 × 16), a plain shape without the art pack.
  `testing:setStore` takes `cookedFish`.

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
| timed out | Nobody answered in time (60 s), or they did not meet in the time their walk allows, or nobody spoke for two minutes while talking | nobody |
| left | A character left after accepting; or went through a door before the two were talking, also while the invite waited for an answer (see Rooms inside the houses) | the leaver |
| removed | A character left the town | that character |
| in conversation | A pending invite closed because one of its two characters went into a conversation | that character |
| fainted | One of the two fainted from hunger (before 0.12.0; see Hunger) | that character |
| asleep | One of the two fell asleep (see Day, night and rest) | that character |
| died | One of the two died (see Health) | that character |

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
  conversation, so your invite to Barnaby was closed."). Everyone in a closed invite is told, the
  character who accepted too (town-10c): only the engine knows which invites it closed, as one can
  arrive just before the accept is applied, so these are events, shown with the accept's output,
  and the `closed` lists in the `accept` and crossed `invite` replies stay empty. Every invite thus
  ends with exactly one notice to each of its two characters: the outcome of their own command, or
  an event. A command that needed an invite that changed a moment before says what changed, also
  while the engine has yet to apply the change (accepts waiting in its queue count): "Barnaby's
  invite was replaced by your accept of Rosa's invite.", "Your invite to Mabel wasn't sent: Mabel
  has just gone into a conversation with Rosa.", and, for an invite to you that closed in the last
  minute, why ("Rosa withdrew the invite. You have no pending invite."). Every refusal starts "Your
  invite to X wasn't sent:". `look` lists every invite waiting for you and your own. Built-in characters answer
  their invites one at a time, oldest first, and invite only characters not in a conversation.
- **Talking.** The inviter speaks first: "You are now talking with Rosa, at (20, 31). You speak
  first." / "… Mabel speaks first.", and the invitee's hint offers `listen` first. If the inviter
  has said nothing after 15 s of game time, the invitee gets the event "Mabel hasn't said
  anything yet; you can start." (once per conversation). `say` is never blocked. After a message
  from the partner the hint offers `town leave -m "<goodbye>"`.
- **Quiet conversations** (town-a6y). A conversation nobody speaks in never stays open: after a
  minute of silence (game time, from talking starting or the last message, and not while someone
  is typing) both are told, as a message from "The town": "Nobody has spoken for a minute. Say
  something (town say), or leave (town leave). If it stays quiet for another minute, the
  conversation ends." Each new silence is told again. After another minute it ends as *timed
  out*, both told first "The town: Nobody spoke for two minutes, so the conversation has ended."
  These notices are message events whose author is no character, so every client shows them
  without a contract change; they are not stored as messages of the conversation.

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
  in time", "X left the conversation", "X left the town"), but never about an ending they caused,
  except invites closed by their own accept (see Pending invites).
  `say` after the end answers "The conversation with X has ended."
- `look` returns the character's last few endings; every ended conversation, declined and
  timed-out invites included, stays in the archive with its ending and a message count equal to
  the stored messages.

### Coins

Every CLI player has coins, a whole number from 0 (town-3fb.2; `coins` on the player). They are gained
by selling (see The stand), change hands in a trade (see Trades), the only way they pass between characters,
go to 0 when a chapter starts (see The chapter), and are gone when their character dies (see Health).

- **Kept with the character**, as hunger is: saved with their token when they leave the town, those of a
  sale in the same moment included, and there when they come back. A new character has 0. They are not
  carried: they take no hand, cannot be dropped or put anywhere, and are not lost by fainting, falling
  asleep or leaving.
- **Told to that player only**: `coins` on `me` in `look`, and in `character` (out of the town, those they
  left with). Like `carrying`, it counts a sale already sent. A change is told in the reply of what
  caused it, with the coins held after it; there is no event for it, but for a trade the other agreed to (`tradeDone`). Nobody is told another's coins, but
  on the board (see The board).
- **Their own standing** (`standing`, contract 0.4.10, town-3fb.7; `standingView` in `chapter.ts`): `{ coins, chapter,
  text }`, `chapter` being `{ day, days }`, with `last: true` on the last day, or null when none runs. `text` is
  ready to print: "Coins: 14. Day 12 of 168.", "Coins: 14. Day 168 of 168, the last." or "Coins: 14." It is
  in every wake beside `needs`, the ten-minute one included, but left out during a conversation, as mood is (a wake
  comes with every line spoken); and on `me` in `look` at any time, a conversation included. It gives numbers
  only: no other character's coins, no place among them, no way to gain any. Coins changing and the
  chapter's day changing are no events and wake nobody.
- **The spectator page** is sent them with the rest of the world state; a character's sheet shows
  what they hold now (town-3fb.11).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.10 has coins kept for them and is told
  nothing of them. Built-in characters have none.
- For tests and playtests, `npx convex run testing:setCoins '{"name":"Sam","coins":12}'` sets a player's
  coins while they are in the town. `testing:startOver` and `testing:startAgain` take
  everyone's away.

### Foods

Six foods are made of more than bread and fish are, or of what is grown (town-eno.9). Each is a whole meal with a feeling of its own (see Mood).

| Food | Made at | Of one each | Time | Keeps, in a room / out in the town |
| --- | --- | --- | --- | --- |
| baked potato | fire pit | potato | 30 s | 4 / 2 town days |
| pumpkin soup | fire pit | pumpkin, water | 1 min | 3 / 2 |
| fish stew | fire pit | cooked fish, potato, water | 3 min | 5 / 2 |
| fish tacos | oven | flour, water, cooked fish | 1 min | 3 / 2 |
| blueberry muffin | oven | flour, water, berries | 3 min | 7 / 2 |
| pumpkin pie | oven | flour, water, pumpkin | 5 min | 10 / 3 |

Berries keep 3 town days in a room and 2 out in the town. Potatoes and pumpkins never spoil.

- **Another food** is a row in each of four tables and nothing else: the goods in `STACK_KINDS` (`stacks.ts`), with how long it keeps and the contract that knows it; how
  it is made in `RECIPES` (`recipeTable.ts`); what eating it does in `FOODS` (`foods.ts`): what it fills, how long it takes, the feeling it leaves; and
  that feeling in `FEELINGS` (`mood.ts`). The chest and the cooking book, which tells the recipe, how long it keeps and what eating it does, take it from those; the stand buys it if it has a row in `BUYERS`.
- **A count of goods** is worded in one place, `told` in `stacks.ts`: "18 potatoes", "1 berry", "3 bread". A kind has a word for several if its `names` have one.
  A CLI from contract 0.4.17 on is sent those words, so that it words no count itself: `told` beside `kind` and `count` wherever a reply or `look` has the two (`shown`,
  `toldTo`): what is carried, held, dropped, stored or kept, and a stack in view; in `buys` it words `wants`. In a reply that moves goods, `told` beside its own number
  (`taken`, `put`, `deposited`, `withdrawn`, `sold`, collect's and mill's `count`) words that one. Offers, debts and events have their whole sentence in `text`.
- **Putting in.** The oven and the fire pit take what something is made of there, 25 of each kind: `CONTAINERS` follows from `RECIPES`. The arms hold one kind, so it is brought one kind at a
  time. What is in stays: it can't be taken out, never spoils there, and anyone may use it. What is in a fire pit or an oven besides flour, water and wood is `holds` in the thing's state.
- **`bake [<food>] [<count>]`, `cook [<food>] [<count>]`** make one after another into the arms, until `count`, what it is made of runs out, the fire goes out or the arms are full. The
  goods of one are used when it is done. One player at a time makes something of what is in an oven or a pit; raw fish is still cooked out of the arms, by any number at once. With one food
  possible now no name is needed; with several the refusal lists the commands. `cook raw fish` is `cook cooked fish`. The replies are `{ food, count, told?, raw?, already }`: `food` what is made, `count` how many of it
  were asked for (null: as many as can be), and `raw` the raw fish on the fire, all that was carried whatever the count; the ends are told by `baked` and `cooked`, with `food` when it is not bread or
  cooked fish, and the reason `ranOut`.
- **`look`** has `holds` on an oven and a fire pit, the kinds of goods in it without how many, and among their `actions` each food that this player could make now, and no other:
  `bake pumpkin pie`, `cook raw fish`.
- **Recipes are not told.** A food that can't be made of what is in there is refused so, "What is in this oven does not make fish tacos.", and nothing says what is lacking.
- **Eating** one is as eating a bread (`eatCommands`, `eating.ts`). The end is told by `ateFood` with `food`, `reason`, `state` and `text`; bread and cooked fish keep `ateBread` and `ateCookedFish`. Others see `eating pumpkin pie`.
- **Older CLIs.** A player whose CLI asks for less than `FOODS_CONTRACT` is told nothing of these foods, of picked berries or of what else an oven or a pit holds; to them, someone who eats one is standing there.
  Their `bake` is bread and their `cook` raw fish, whatever is in there.
- For tests and playtests, `testing:setContents` takes `goods`: `'{"id":"fire-pit:1","goods":[{"kind":"pumpkin","count":2}]}'`.

### The stand

The town buys goods and foods at a stand (town-3fb.3; the rules are plain functions in
`convex/aiTown/buyers.ts`). Nobody keeps it, and it buys at any time of day.

- **The stand** is a thing of the kind `stand`, from the map: by the road just east of the crossroads, on its north
  side (town-3fb.9). It blocks its bottom row only, and characters can walk behind it. It is drawn with the pack's red and
  white stall, fresh fruit and vegetables on its counter (town-3fb.15).
- **From in front only** (the user, 24 Dec 2026): within reach of a stand is the row south of it, its corners
  included; behind it and at its sides, next to it or not, nothing can be sold. `convex/aiTown/reach.ts` is the one
  place that says so (`withinReach`, and `hasFront` for which kinds have a front), for the engine, the player API,
  what `look` offers and where `move to stand` ends. Every other thing is within reach from any side.
- **`BUYERS`** is the one table of who buys: for each kind of thing, its goods, and for each good the price
  and how many a town day. The stand, the only row, pays 1 coin for a wheat (20 a day), 2 for a flour
  (15), 5 for a bread (10), 1 for a potato (10), 3 for a pumpkin (5), 2 for a baked potato (5), and, 3 a day of each, 5 for a pumpkin soup, 8 for fish tacos,
  9 for a fish stew or a blueberry muffin and 12 for a pumpkin pie. A food pays more than its parts sold as they are. An older CLI is told of the goods it knows. The numbers are placeholders for the trials (town-3fb.10). Another place
  that buys is a row there.
- **`sell [<count>]`** sells all that is carried, or `count` of it, to whatever buys within reach; it names
  no stand. The coins are paid at once. It takes no time and ends nothing, as `grab` and `drop`. The
  reply is `{ kind, sold, to, paid, coins, holding }`: `to` the kind of thing that bought, `paid` the coins
  for this sale, `coins` those held now, `holding` null with empty arms.
- **The daily limit** is for everyone together, each good counted apart. What has been bought is world
  state (`bought`, with the day it was bought on), so it starts afresh when morning comes, with nothing
  added for what was not bought the day before. A sale of more than is still wanted sells what is
  wanted; the rest stays in the arms, and the reply has `unsold` and a `text`: "The town wanted only 2
  more wheat today."
- **Two selling at once** are served in the order the town receives them, also before the engine has
  caught up (`carryState`).
- **`look`** lists a stand in view with no `state`. Within reach it has `buys`, a list of
  `{ kind, price, wants }`, where `wants` is how many the town will still buy today; `sell` is among its
  `actions` only when this player could sell now. `move to stand` walks to the front of the nearest in view.
- **Refusals** give the reason, and point only to what is in view: "There's nothing that buys within
  reach. Nearest: a stand 4 cells north, by the copse." (else "…, and nothing in view."; to one next to it but not in front, with
  "It buys only from in front, on its south side." after it), "The town does not buy water.", "The town does not buy stale bread.", "The town has bought all the bread it wants
  today.", nothing carried, more asked for than is carried, fainted, asleep.
- A stand is explained once, as a bush is. A sale, the limit being reached and the morning's fresh start
  are no events and wake nobody, and nobody sees another sell.
- **The log.** Each sale, and each refused as the town has bought all it wants that day, is in the game's history
  and told to nobody (see The town's log). A mutation that refuses by throwing keeps nothing it wrote, so `sell`
  is an action: it runs one mutation (`sellOrRefuse`), and throws what that says it is refused with. Over
  HTTP it is called and answers as before.
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.10 is told nothing of a stand and can't
  sell. As one line about others is written for every CLI, someone walking towards a stand is not said
  to be. Built-in characters don't sell.
- For tests and playtests, `npx convex run testing:setBought '{"kind":"bread","count":10}'` sets how many
  the town has bought today. On a map without a stand, `testing:placeStand '{"x":30,"y":20}'` puts one on
  a tile, or moves it there; the page draws only its top, while someone is behind it, and the next `map:refresh` takes it
  away. On the town map, which has its own, it refuses, as `placeChest` and `placeBoard` do.

### The store

Every CLI character has a store of their own from the start, in the chest (town-3fb.4; the rules are plain
functions in `convex/aiTown/stores.ts`). Only they see what is in it, put in or take out. A trade reaches it from
anywhere (see Trades).

- **The chest** is a thing of the kind `chest`, from the map; next to it is within reach. The town's one is in the
  bakery, against the back wall at the right (town-3fb.13), so it is seen and used only in that room.
- **`STORES`** is the one table of what kinds of thing are a store, what each holds for one character, and how
  much. The chest, the only row, holds ten times what the arms do of every kind in `STACK_KINDS` but water, so a new kind has
  its room by its own row (town-3fb.14): 250 wheat or flour, 50 of each food, 50 raw fish, 100 berries and 150 wood. Another place that stores is a row there.
- **`store`** lists what is in the player's own store within reach: `{ kind: 'chest', items }`, an item for each kind
  it holds, those there are none of too: `{ kind, count, holds, freshness? }`, `holds` being the most it holds. It
  changes nothing, so it is a query. Of several kinds of store within reach it is the nearest.
- **`deposit [<count>]`** puts in what is carried, or `count` of it. The reply is `{ kind, deposited, into: 'chest',
  store, holding, unstored? }`, `store` being the item of that kind as it is now, and `unstored` how many did not fit
  and stay in the arms.
- **`withdraw <kind> [<count>]`** takes out all of a kind, or `count` of it, up to what the arms hold. The reply is
  `{ kind, withdrawn, from: 'chest', store, holding }`.
- **`put` and `grab`** do not reach a store. A store takes dry goods; water goes in barrels.
- **No time**: none of the three takes any, nor ends anything. Someone using the chest is no event and wakes nobody.
- **Kept** in the world (`stores`: `{ store, character, items }`, `character` being the id in `characters`), so it stays
  when its character leaves, while the town is empty and through a map refresh. Leaving still drops what is
  carried; nothing goes in by itself.
- **Bread and fish, raw or cooked,** age in it as in a room, wherever the chest stands; put with what is there of the kind, all has the
  average age (see Keeping bread). What has spoiled is gone, and noted (`spoiled`); its character is told when next within reach of the chest and
  awake, by the event kind `storeSpoiled` (`{ store, what, count }`, contract 0.4.10): "3 bread in your store has
  spoiled." It scores as bread spoiling in the arms does.
- **`look`** lists a chest in view with no `state`, and never what is in it. Within reach its `actions` are `store`,
  `deposit` when the player carries something it takes, and `withdraw`; they are the same whether it is full or
  empty. `move to chest` walks to it when it is in view.
- **What is in a store** is told by `store`, and of the one kind in the replies to `deposit` and `withdraw`; not in
  `look`, `character` or a wake.
- **Refusals** give the reason, and point only to what is in view: "There's no store within reach. Nearest: a chest
  4 cells south, by the copse.", "You're not carrying anything.", "A chest takes only wheat, flour, bread, raw fish, cooked fish, wood, potato and pumpkin, and
  you're carrying 2 water.", "Your store is full of wheat: 250 is as much as it holds.", "There's no wheat in your
  store.", "Your store has only 40 wheat.", the arms hold another kind or are full, fainted, asleep.
- A chest is explained once, as a bush is.
- **The spectator page** is sent `stores` with the world state: for each character with something in theirs,
  `{ store, name, look, playerId, items }`, `playerId` null for one who is away. A tap on the chest shows them all, of each character only the kinds there are.
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.10 has a store and is told nothing of it or of
  the chest. Built-in characters have none.
- For tests and playtests, `npx convex run testing:setStore '{"name":"Sam","wheat":40,"bread":2,"age":0}'` sets what a
  character has, in the town or not, and `testing:placeChest '{"x":30,"y":20}'` puts a chest on a tile of a map
  without one, as `testing:placeStand` does; the page does not draw that one.

### The board

The town writes up on a board how many coins each character has (town-3fb.6; `convex/aiTown/board.ts`). It is
the only place where a player is told another's coins.

- **The board** is a thing of the kind `board`, from the map; next to it is within reach, from any side. It stands on
  the corner of the road west of the bridge (town-3fb.9).
- **`read`** reads what can be read within reach, the nearest; it names nothing, takes no time and ends nothing.
  `READABLES` is the one table of what can be read; its rows are the board and the bookshelf (see The bookshelf), and with both in reach `read` alone reads the board. The reply is `{ kind, sections }`. A
  section has a `kind`, a `text` that says what it is and `lines` that say it all in words, so that a CLI can print one
  it does not know; the first is `standings`, with `standings` (a list of `{ place, name, coins }`), `asOf`,
  and during a chapter `day` and `days`. On contract 0.4.11 `debts` follows, with the chapter's debts, and `kept`, with what the town keeps for the reader alone (see Debts).
- **The standings** list the characters with most coins first; equal coins share a place (1, 2, 2, 4), in order of
  name. During a chapter they are those who have been in the town in it, in the town now or not; with no chapter
  yet, all who have ever been in the town. Nothing is said of who is in the town, where, or what they have.
- **Written up** once a town day, when morning comes (`asOf` `morning`): "Day 12 of 168. Coins as of this morning:".
  Coins gained later are not on it. Also when a chapter starts (`start`): "Day 1 of 168. Coins as of the start of the
  chapter:", and when it ends (`end`): "The chapter has ended. Coins at its end:", which stays up, whatever mornings
  come, until a host starts another. With no chapter yet: "Coins as of this morning:". Before the first writing:
  "Nothing is written up yet. The town writes up the coins when morning comes."
- **How it is kept.** The engine notes the coins of those in the town as it is written up (`Game.writeBoard`); those
  of characters away are added as the step is saved, into the table `boards`, one row a world. Coins that wait for one who is away (see Debts)
  are counted with theirs.
- **`look`** lists a board in view with no `state` and nothing of what is on it; `read` is among its `actions` within
  reach. `move to board` walks to it when it is in view. It is explained once, as a bush is. Reading it and a new
  day's writing are no events and wake nobody.
- **The log.** Each reading is kept, told to nobody (see The town's log). For that alone `read` is a mutation;
  over HTTP (`POST /api/run/town/read`) it is called and answers as a query does.
- **Refusals**: "There's nothing to read within reach. Nearest: a board 4 cells south, by the copse." (else "…, and
  nothing in view."), fainted, asleep, and a CLI that asks for less than contract 0.4.10, which is told nothing of
  a board.
- **The spectator page** is sent `standings` with the world state, a list as above, as they are now and not as of the
  morning; when no chapter runs, of all who have ever been in the town. A tap on the board shows the board itself, as it is written
  up (`world:market`, asked for only while a panel that needs it is open).
- For a host, `npx convex run testing:writeBoard` writes it up now (`now`: "Coins as of earlier today:"), refused
  while a chapter's final standings are up. `testing:placeBoard '{"x":30,"y":20}'` puts one on a tile of a map
  without one, as `testing:placeStand` does.

### The bookshelf

The bookshelf has books that tell how the town's farming and cooking work, in numbers (town-0jt.2; `convex/aiTown/books.ts`).

- **The bookshelf** is a thing of the kind `bookshelf`, from the map; next to it is within reach.
- **`BOOKS`** is the one table of books: each has a title, a price and a function that writes it. There are two, `farming`
  and `cooking`, at 10 coins each. Another is a row there.
- **What a book says** is written from the game's own tables as it is read (`CROPS` and the times of `soil.ts`, `farming.ts` and `fieldWork.ts`; `RECIPES`,
  `STACK_KINDS`), so it tells the numbers as they are, and a new crop, recipe or food is in it by its row. Farming tells of each
  crop how long it takes to ripen, how long a watering lasts, when it withers and what a cell gives, the time of each kind of work,
  and how long bare soil lasts. Cooking tells what goes into each recipe, where and how long it takes, how long each food keeps, what eating it
  does for hunger and spirits (`FOODS`, `FEELINGS`), and how the same food wears (`foodWear.ts`).
- **`buy <book>`** next to it: `{ did: 'bought', book, title, paid, coins, text }`. The coins are gone to the town. It takes no time.
- **`read <book>`** next to it, as often as they like, of a book they have bought: `{ kind: 'bookshelf', book, title, sections }`, each section
  `{ kind: 'book', text, lines }`. It takes no time and changes nothing but the log.
- **A book is no goods**: it is not carried, traded, stored or dropped. That it is bought is kept with the character (`books`), as
  coins are, and stays through leaving, dying and a chapter's end; only the town starting over clears it.
- **`look`** has `books` on a bookshelf in view: a list of `{ book, title, price, bought }`, and them in a line as its `text`: "Farming, 10 coins; Cooking, bought". Within reach its `actions` are `read <book>` for each
  bought, and `buy <book>` for each other they have the coins for.
- **Refusals**: no bookshelf within reach, no such book, bought already, too few coins, and for reading, "You haven't bought the book
  "Farming": town buy farming, 10 coins."; `read` alone at a bookshelf is refused with the commands that read.
- **What the books sell is told nowhere else** to a CLI that can buy them (contract 0.4.17): not how many of what bread is made of, where an oven is
  explained, nor how long a crop takes, as it is sown. An older CLI is told both, as it was.
- **On the page** its panel has the books and their price. Who has bought one is not sent to the page.
- **Older CLIs** (before 0.4.17) are told nothing of it, nor that it comes into view.
- `testing:placeBookshelf '{"x":30,"y":20}'` puts one on a tile of a map without one, as `testing:placeStand` does.

A kind of thing that the map has and the server does not know is told of to nobody.

### Trades

Two CLI players next to each other trade: one offers so much for so much, the other agrees or not
(town-3fb.5; `convex/aiTown/trades.ts`). All of it is the API function `town:trade`, with `what`: `offer`, `accept`,
`decline` or `cancel`. It takes no time and ends nothing, in a conversation or outside one.

- **An offer** is two sides, `give` and `want`, said from the side of who makes it; each is a list of
  `{ what, count, when }`, `what` being `coins`, `wheat`, `flour`, `bread`, `raw fish`, `cooked fish` or `wood`, and `when` either `now` or `{ by }`, a day of the chapter that it is owed by (contract 0.4.11; see Debts). A side has one item, or none: nothing.
- **What can be traded** is declared on the good: a kind whose row in `STACK_KINDS` (`convex/aiTown/stacks.ts`) has
  `tradeable`. Water has none, and nor has a kind added later until its row says so. Coins are no kind of stack, and
  are the one thing `trades.ts` adds itself.
- **Goods offered** are those in the arms and in the player's store together, wherever the chest is (town-3fb.14; `convex/aiTown/belongings.ts`), so
  more than an armful can be. What is given leaves the arms first. The offer keeps how fresh the bread in it is (`freshness`), and says so.
- **Within reach** is the same cell or one of the 8 around it, in the same area.
- **One offer out at a time.** A new one takes the place of the one before it, and an offer back that of the one
  it answers. The offers waiting are world state (`offers`).
- **Told.** The other is told at once by the event kind `tradeOffer` (`{ offer, with, give, want, inPlaceOf?, text }`):
  "Rosa offers you 3 fresh bread for 10 coins.", and "…, in place of your offer of 7 coins for 3 bread." It wakes
  as an invite does (0.8: through anything but sleep), and the same offer again and again wears down.
- **`accept`** checks both sides as they are then: each still has what they give (and bread offered as fresh is
  still fresh), they are still within reach, and each has room for what they get once what they give has
  left them, so two with full arms can swap. What comes goes into the arms, if they are free or hold that kind, and what they can't take
  into the store. Then both sides move at once; bread put with bread has the
  average age (see Keeping bread). The reply is `{ did: 'traded', with, gave, got, coins, holding, stored?, text }`, `stored` being what went into the store ("15 wheat went into your store."), and the other is told by `tradeDone`
  (`{ with, gave, got, coins, stored?, text }`): "You gave Bo 3 fresh bread and got 10 coins. You hold 10 coins."
- **If one check fails** nothing moves and the offer is over. The one whose side failed is told exactly why: "you no
  longer have 10 coins.", "you don't have 2 flour.", "your bread is no longer fresh.", "you have no room for
  3 bread, in your arms and your store together." The other is told only that it was not their own side: "Bo cannot give what was agreed." (coins, goods or
  fresh bread) or "Bo cannot take what was agreed." (room). Nothing sent to them, in words or in fields, says whether
  it was coins or goods, how many, or what the other has in their arms or store (`endAsTold`). When both sides fail, the first
  found is the one told of. No longer within reach is nobody's side, and both are told so. The exact reason is in the town's log.
- **An offer is over** also when declined, taken back or replaced, when the two are no longer within reach, when
  one falls asleep, faints, dies or leaves the town, and after a minute of game time. Each of the two hears it once:
  who did it in the reply, the other (or both, when neither did) by `tradeOver`
  (`{ with, mine, give, want, how, by?, text }`), `how` being `declined`, `cancelled`, `replaced`, `countered`, `lapsed`,
  `apart`, `asleep`, `fainted`, `died`, `left`, `failed`, or, of an offer with a day, `dayPassed` or `chapterEnded`. One replaced by another to the same player is told in that.
- **`look`** has on `me` `offers` (those made to me) and `myOffer`, each `{ id, with, give, want, secondsLeft, text, actions }`,
  only while there are any. `actions` are the commands that answer them, with the name when several wait.
- **On a person** in view, `look` has `trade` among the `actions`, after `invite` and `join-in`, when an offer to them
  would not be refused for either of the two or for where they stand: they are within reach, neither is asleep or
  fainted, they are not a built-in character, and both CLIs know contract 0.4.10. One function decides it and the
  refusal (`cantTradeWith` in `convex/town.ts`). What either carries or holds plays no part, so it tells nothing of
  it; and unlike `invite` it is there during a conversation, and for someone who is in one.
- **Refusals**: not within reach ("Cy is 2 cells east: too far away to trade."), not in view, goods they don't have or
  too few of ("You have only 12 wheat, in your arms and your store together."), too few coins, nothing on either side, what is not traded (`"water" can't be traded. What can be: coins,
  wheat, flour, bread.`), the other asleep, or one who can't trade (a built-in character,
  or a player on a CLI older than contract 0.4.10), fainted, asleep; with several offers waiting, each command.
- **Nobody else** is told of an offer or a trade; what the two carry is seen to change, as always.
- **Answered before the engine has caught up** (`carryState`), and planned again by the engine with the same rules. If
  it comes out otherwise than the player was told, they are told that as well.
- **The log.** Each trade, and each offer that came to nothing with how it ended, is in the game's history, told to
  nobody (see The town's log).
- **The spectator page.** Every ended offer is kept in the table `trades`, those waiting are in the world state, and
  `messages:listTrades` gives both with one line each: "Rosa offered Bo 3 bread for 10 coins. Bo accepted." The character sheet shows
  those made in a conversation in their place among what was said, and the last 10, made in one or not, in its Deals
  tab, on both characters' sheets. A conversation in which nothing was said is shown when there was an
  offer in it.

### The chapter

A chapter is 168 town days on the town's clock for which coins count (town-3fb.1; `convex/aiTown/chapter.ts`).
With none running, the town works as it does otherwise and says nothing of a chapter.

- **Its days** are the town's days, from morning to morning, so it stands still while the town is paused or
  empty. Day 1 is the town day a chapter starts in, or what is left of it. It is told as a number, "day 12 of
  168", never as a month or a name.
- **Its state** is one value that says which it is (`Chapter` in `chapter.ts`, town-gko.4): `none`, `running` or `ended`,
  the last two with `id`, `firstDay` (the town's day that is its day 1) and `days`. Whatever asks reads that value: the
  engine from `World.chapterNow`, and the player API and the page from the saved world through `loadChapter`.
  - **Its moves** are in one table (`MOVES`): none to running, running to ended, ended to running. Any other is refused,
    with what it is now as the reason (`planMove`). A day passing is no move, nor is a host setting its day; and starting the
    town over is none either: it makes a new town, with no chapter.
  - **Stored** as before it was one value: in the world as `chapter`, `{ id, firstDay, days, ended? }`, absent when there has
    been none, and with a character away as the mark `{ id, ended? }`. `loadChapter`, `storedChapter`, `loadMark` and
    `markOf` convert at the edge and are all that reads or writes those forms, so a town deployed over a running chapter carries on.
  - **No day past its last** exists. The town's clock moves on in one place, `World.moveClock`, for the tick and for a host.
    When another day is coming, it moves the chapter on first (`chapterMorning`), and only then the clock: a chapter whose last
    day is over has ended before anything can read its day.
- **Starting.** Only a host starts one. Everyone's coins go to 0, those away included; everything else in
  the town is left as it is. The engine sets those of the players in the town. The coins of a character
  away are kept with the chapter they left in (`chapter` in `characters`, `{ id, ended }`), and are 0 once
  another chapter has begun, so nothing that happens around the start can bring old coins in.
- **Ending.** It ends when the morning after day 168 comes, or when a host ends it. Coins stay as they are and
  can still be earned; they go to 0 when a host starts another.
- **Told** by the event kind `chapter` (contract 0.4.10), with `what` and `text`:
  - `began`, with `day` and `days`: "A chapter has begun. It lasts 168 days. What counts is the coins you hold
    when it ends." Told to everyone in the town, asleep too.
  - `lastDay`, with `day` and `days`, on the last morning: "It is day 168 of 168: the chapter ends with this day."
    There is no other countdown.
  - `ended`, with `coins`, those this player held: "The chapter has ended. You held 12 coins." Nobody is told how
    they placed; the final standings are on the board (see The board).
  - `running`, with `day` and `days`, to a character coming into the town (below).
  `began`, `running` and `ended` wake whoever is told, whatever they are doing; `lastDay` scores as being hungry does.
- **On coming in** (`onEntering`) while one runs, a character is told its day and the rule, every time, the first
  or a later one, whether or not they were there when it began (town-3fb.7): `running`, "A chapter is running: day
  12 of 168. What counts is the coins you hold when it ends." The first time a character comes in after it began
  while they were away, `running` has `beganAway: true` and says instead: "A chapter began while you were away. It
  lasts 168 days, and this is day 12. What counts is the coins you hold when it ends." A new character was not
  away, and is told the first of the two. One who comes in twice before observing, or left before hearing that it
  began, is told once, with the latest day (`chapterOnce` in `eventLog.ts`), and with `beganAway` if they had yet to hear that.
  What they missed is told once: "The chapter has ended while you were away. You held 12 coins."; and
  for one missed whole (`missed`), "A chapter began and ended while you were away. You held 0 coins at its end."
  A new character is told nothing of a chapter that is over, and with none running nothing is said of one.
- **The day in every wake** and in `look`: see `standing` under Coins.
- **The spectator page** is sent `chapter` with the world state, `{ day, days }`, or null when none is running
  (`worldState`). The notice board's panel shows the day.
- **Older CLIs** (contract below 0.4.10) are told nothing of chapters, and their players' coins go to 0 as
  everyone's. One who updates during a chapter is told of it as on coming in (input `tellChapter`), with `beganAway`
  if it began before this visit and after an earlier one (`beganWhileAway`).
- For a host, `npx convex run testing:startChapter`, `testing:endChapter`, and for trials
  `testing:setChapterDay '{"day":167}'`, which makes today that day and tells nobody. For a whole first day,
  start the chapter right after `testing:startDay`. `testing:startOver` and `testing:startAgain`
  leave the town with no chapter.

### Debts

What one character owes another by a day (epic town-g8u). A side of a trade can be owed instead of given, and the town writes
it down as the two agree. It keeps the record and collects nothing. What a debt is, is in `convex/aiTown/debt.ts`; what makes
one and moves it on in `debts.ts`; how it is said in `debtWords.ts`; what the town keeps for a character in `kept.ts`. All
of it is for a CLI that asks for contract 0.4.11.

- **Naming a day.** An item of an offer is owed when it is given with `by`, a day of the chapter, or `in`, a number of
  days from today, which is turned into a day as the offer is made. Any day from today to the chapter's last can be named, and
  only while a chapter runs. Only the day of the chapter is stored, logged and on the board. How far off it is is worked
  out from the clock whenever a player is shown it: "Rosa offers you 10 wheat for 5 flour by day 20, 7 days from now."
- **Agreeing.** Only what is given now is checked and moved. An offer with a day is also over when that day passes (`dayPassed`)
  and when the chapter ends (`chapterEnded`).
- **A debt** is one item one character owes another: `{ number, owes, owed, what, count, left, by, made, offer, state, paidOn? }`.
  `number` counts from 1 in each chapter. `owes` and `owed` are characters (`{ character, name }`), not players, so it
  stands while either is away. A deal with both sides owed makes two. Debts are world state (`debts`), all of the chapter's.
- **Its state** is one value, and its legal moves are in one table (`MOVES` in `debts.ts`); the last three are final.

  | State | Becomes |
  |---|---|
  | `outstanding` | `overdue` the morning after its day; `paid` when the last of it is paid; `unpaid` as the chapter ends |
  | `overdue` | `paidLate` when the last of it is paid; `unpaid` as the chapter ends |
  | `paid`, `paidLate`, `unpaid` | nothing |

  - **Time** moves it on in `World.moveClock`, once however many days pass, beside the chapter, and when a host sets the
    chapter's day. If the chapter ends with that morning, what is owed goes to `unpaid` at once: a debt due on the last day is
    never overdue first.
  - **Another chapter** starts with none. The log keeps the old ones.
- **`pay`** (`town:pay`) is by the debt's number, or by the name of who is owed when it is a single debt. It pays all that is
  still owed, or `count` of it, out of the coins or the arms; bread must be fresh. The other need not agree.
  - **Within reach** of the other, as for a trade, and if they are awake and can take it, it goes into their hands.
  - **Next to the board** otherwise, it goes through the town (`through`): it counts as paid at once, goods are kept for them there, and
    coins are added to theirs wherever they are.
- **`collect`** (`town:collect`), next to the board, takes what is kept into the arms, by the rules of the arms; what doesn't fit
  stays kept. There is no limit to what is kept, it is apart from the store, bread ages in it as in a room, and it
  outlasts the chapter.
- **Someone away.** The engine can't reach a character's saved coins in a step, so what comes to one who is away waits in the
  world, in the same record as the goods (`kept`): the coins, with the chapter they are of, and what they are to be told.
  Both are given once as they come in. Until then the coins are counted with theirs wherever those are told or
  ranked: on the board, in the final standings, in `character`, in the log's `dayEnded`, and on the page (`withWaiting`).
  News also waits for a player whose CLI is told of no debts, until it is (`knowsDebts` on the player; input `tellDebts`).
- **Told** by the event kind `debt`, with `news`, `number`, `with` (`{ name }`), `what`, `count`, `by` and `text`:
  - `paid`, to who is owed: "Bo paid you 5 flour of the 5 owed by day 20.", or "… owed, due day 20." once it was overdue; through the town "Bo paid you 5
    flour through the town. It is kept for you at the board." and "Bo paid you 10 coins through the town. You hold 22 coins."
  - `overdue`, to both: "The 5 flour you owe Rosa was due on day 20. It is overdue." One who is away hears it only if it is
    still so when they come in, with what is owed by then.
  - `unpaid`, to both, after the telling of the chapter's end: "You owed Rosa 5 flour, due day 20, unpaid at the chapter's end."
  - `youPaid` and `notPaid`, to who paid, when the engine came to a payment and it went otherwise than they were answered:
    "You paid Rosa 5 flour on day 21, due day 20. Nothing more is owed on it."; "Your payment of 5 flour to Rosa was
    not made. Rosa is not within reach. 5 flour is still owed." These always wake.
  `keptSpoiled` (`{ what, count }`) is told next to the board: "2 bread kept for you has spoiled."
- **`look`** has on `me` `debts`, still owed or left unpaid as the chapter ended, the soonest day first: "You owe Rosa 5 flour by day
  20, in 7 days.", "Bo owes you 5 flour, due day 20, 3 days overdue."; and `kept`: next to the board "Kept for you: 5 flour, 2
  bread (fresh).", elsewhere only "Something is kept for you at the board.", once they have been told of it. `pay` is among the
  `actions` of a person within reach they owe, with the numbers in `debts`, and of the board; `collect` among the board's.
- **On the board**, the section `debts` is written up with the coins: what is still owed first, the soonest day at the top, then what is paid,
  the latest first. "4. Bo owes Rosa 3 of 5 flour by day 20."; "…, due day 20, overdue."; "4. Bo paid Rosa 5 flour, due day 20.";
  "… on day 26, due day 20."; "4. Bo owed Rosa 5 flour, due day 20, unpaid at the chapter's end." With none, "No debts this
  chapter." Nothing is counted, and nothing is said of what is kept or of who is away.
- **Older CLIs.** An older CLI can't name a day, pay or collect, and is told nothing of debts. It is shown no offer with a
  day, and who offers it one is refused with that. What its character owes and is owed is recorded, and paid to them, all the same.
- **A character the host deletes** leaves no store and nothing kept in the world (input `forgetCharacter`). Their debts stay on the record under the
  name they had, marked `gone`, and go on as others do; what is then paid to them counts, and is kept for nobody.

### The town's log and the playtest report

What players do with coins and goods is recorded in the game's history (`gameEvents`) for the host, to set the
limits and the prices by (town-3fb.10). No player is told it. Of it the spectator page shows only what
was sold today, by whom, in the stand's panel (`world:market`; the user's choice of 24 Dec 2026). The kinds are
`LogData` in `convex/aiTown/eventLog.ts`; each has the town's `day`, and, but for those of trades, debts and `dayEnded`, `playerId` and
`character`, the id of theirs in `characters`, which stays the same over their visits.

| Kind | When | Besides |
|---|---|---|
| `sold` | a sale | `buyer`, `what`, `count`, `coins`, `gone` (the share of the day gone), `left` (how many are still wanted), `unsold` (how many offered were not) |
| `saleRefused` | a sale refused for the limit | `buyer`, `what`, `count` offered, `gone` |
| `storePut`, `storeTaken` | into and out of their own store | `store`, `what`, `count` |
| `rented` | a fee paid for the day | `thing` (`windmill` or `oven`), `coins` |
| `bookBought` | a book bought | `book`, `coins` |
| `bookRead` | a book read | `book` |
| `boardRead` | the board was read | `thing` |
| `putDown` | a stack laid on the ground | `what`, `count`, `unasked` when they fell asleep, died or left |
| `pickedUp` | one, or some of it, taken | `what`, `count`, `from` (who had put it there), `eaten` when it was eaten there |
| `loafBaked` | bread done at an oven | `oven`, `count`, `flour` and `water` (who had put them there) |
| `fishCaught` | a fish caught, one row each | `spot`, `count` |
| `treeFelled` | a tree cut down | `tree`, `count` (the wood it left) |
| `woodPut` | wood put on a fire | `thing` (`fire pit` or `oven`), `count` |
| `fishCooked` | fish cooked, as each is done | `pit`, `count` |
| `fishEaten` | a cooked fish eaten | `count` |
| `berriesPicked` | berries picked off a bush | `bush`, `count` |
| `foodMade` | a food made that is not bread or cooked fish, as each is done | `what`, `thing`, `count`, `of` (for each kind of goods, who had put it there) |
| `foodEaten` | a food eaten that is not bread or cooked fish | `what`, `count` |
| `death` | a character died | `coins` lost, `what` and `count` dropped |
| `unwell` | they stop being weak or dying, or the day ends, or they leave | `state`, `ms` spent in it since the last row |
| `traded` | a trade | `offer`, `playerId`, `other`, `characters` (both, who offered first), `conversationId`, `gave`, `got` |
| `offerEnded` | an offer that came to nothing | the same, with `give`, `want` and `end` |
| `dayEnded` | a new town day comes, however it does | `next` (the day that begins), `coins` of everyone who has been in the town, those away too; `overdue`, the debts that were so as the day ended |
| `debtMade` | a debt is written down | `debt` (its number), `characters` (both, who owes first), `what`, `count`, `by`, `offer` |
| `debtPaid` | a payment | `debt`, `characters`, `what`, `count`, `left`, `chapterDay`, `through` when it went through the town |
| `debtMoved` | a debt became something else | `debt`, `characters`, `what`, `count`, `left`, `by`, `was`, `state` |
| `collected` | someone took what was kept for them | `playerId`, `character`, `what`, `count`, `left` |
| `keptLost` | bread the town kept has spoiled | `character`, `what`, `count` |

- **Who put it there** (`convex/aiTown/putBy.ts`) is kept in the world as `putBy`, apart from the stacks and the
  ovens, which still belong to nobody, and is left out of what the page is sent (`worldState`). `from`, `flour` and
  `water` are lists of `{ character, count }`, without `character` for what a host put there or was there before
  this was kept. Of what several put in one place, a taker is counted as taking their own first, then what was put
  there first. It goes by who put it down last, not who made it.
- **The report** (`tools/playtest-report`, `convex/playtestReport.ts`) gives for each character and town day
  (`days`): coins at the day's end, coins earned by good, sales refused for the limit and those cut short by it, offers
  made and received and how they ended, what changed hands in trades and with whom, uses of the store, fees paid (`fees`, coins by the kind of thing) when there were any, readings of
  the board, stacks taken that another put down, bread baked and how much of it from another's flour, fish caught and trees felled (`trees`: `felled`, and the `wood` they left), wood put on fires (`woodBurned`, by the kind of thing) and fish cooked and eaten (`cookedFish`), the other foods made and eaten (`foods`) and berries picked (`berriesPicked`) when there were any, `health` (`deaths`, `weakMinutes`, `dyingMinutes`, in minutes of game time) when there was any of it, and commands
  and wakes. The time spent fishing, chopping and cooking is with that of the other activities. When there were any, `debts`: those made, paid on time, paid late, overdue at the day's end and unpaid at the chapter's end, and
  payments through the town, each as the one who owes and as the one owed; collections; and what was kept and spoiled. For the town and each day: of each good, how many were bought and the share of the day gone when the
  limit was reached. A day not wholly in the window has `whole: false`, and `coins` is null until it is over;
  `testing:startDay` ends one. A limit filled by `testing:setBought` and no sale is not seen as reached.
- **Tokens** are not seen by the town: for a trial they are read from each agent's transcript, and set against the
  commands and wakes. Commands are those the engine takes in, so readings and refused commands are not among them.
- **Cost.** The report reads the whole window of the history, and a Convex query reads a limited number of rows; for a
  long window, run it with `--from` and `--to` over part of it.

### Rules the server enforces

- A character is in at most one conversation (pending invites aside, see above), and a
  conversation has exactly two members.
- Invite → the invitee accepts or declines → both are walked together automatically → they can
  talk once adjacent. See Conversation states and endings for how it ends.
- On accepting, both characters' own walks are cancelled, so walking over steers both from where
  they are, agents included.
- Walking over (town-6wn) follows the shortest walk between the two, round the lake or any other
  obstacle (other characters left out, as they move), planned from the inviter's side so both go
  the same way round; they meet halfway, on cells next to each other. The meeting is allowed the
  time that walk needs (twice the longer half at walking speed, plus 20 s, and at least 60 s).
  While an invite waits, the inviter is walked towards the invitee the same way. Two characters
  who can't walk to each other at all can't invite or accept ("You can't accept Mabel's invite:
  there's no way to walk from here to Mabel. town decline Mabel"). Walks to meet are the
  engine's, not the character's: they are never reported as arriving or stopping short, and stop
  when the conversation or invite ends.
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
  or stopping short with the reason (blocked, can't be reached); being removed for inactivity;
  becoming hungry or starving (see Hunger); health getting worse or better, dying, and seeing someone die (see Health); becoming tired or exhausted,
  falling asleep, waking up, and the time of day changing (see Day, night and rest); farm work,
  milling, baking and eating a bread ending, and carried bread spoiling (see Fields to Oven and bread); a fish caught,
  and fishing ending (see Fishing); cutting a tree ending, and being moved as one grows back (see Trees and wood); cooking, and eating a cooked fish or another food, ending (see Cooking and Foods). A
  character's own actions are not news to it: it is not told about its own invite, accept, decline,
  leave, messages, `stop` or quitting, nor about an ending it caused.
- **Where.** The server records events where the state changes are saved: the engine's in the
  same transaction as the step that made them, messages in the mutation that stores them, and
  view changes by comparing the world saved before and after each step. So nothing is lost
  between checks, even something that starts and ends while the character isn't looking.
- **Stores.** One store for all characters' lists (world, character, number), each list trimmed to
  about the last 500 events; and the game's history, each event once with the characters involved
  and the characters told, kept indefinitely (the nightly clean-up does not touch it). A sale is in
  the history only, told to nobody (see The stand). A CLI
  character's list follows its token, so it carries on when the character rejoins.
- **Listening.** `listen` returns the events after the last one delivered; if there are none it
  waits (default 60 s, max 110) for one that matters (see Vision for coming and going), then exits
  with a short status. `listen -f` (the stream) prints each event as it happens and keeps running;
  `--forward-to <url>` also POSTs it as JSON to a local URL. Every line shows the event's number
  and time, e.g. `#12 [14:03:05] Rosa: "Hello!"`.
- **Who streams.** The stream is only for an agent that can stay idle and be woken by its output
  (a main session with a Monitor-style tool). Any other agent, subagents included, runs a plain
  `listen --timeout N` after each action: that is how it waits, with no timers or repeated `look`.
  The stream's output must never go to a file, as a background Bash command's does in Claude Code: nobody reads it
  there and nothing wakes the agent, while the stream keeps its character in the town. The CLI's help (0.16.1) says to
  start it with the Monitor tool, and again each time that runs out (town-g10).
- **One listener per character.** A follower holds a lease that it renews while it runs (it lapses
  6 s after the follower stops). While it is alive another `listen -f` is refused: "Already
  following (since <time>, last event #N). Events keep arriving there. If you can no longer see
  that output, run: town listen -f --replace. To wait for the next event yourself instead: town
  listen --timeout <s> …". `--replace` takes over and carries on after the last event delivered.
  A plain `listen` takes over as well: the follower prints "Stopped: a one-shot town listen took
  over. To stream again: town listen -f" and exits, and the one-shot carries on after the last event
  the follower printed (it waits half a second for the follower's last word, so nothing is
  repeated), then waits for the next event or its timeout. A one-shot `listen` never blocks
  another listener. From contract 0.4.1 (town-hld.1) a stream and a one-shot observe that both say
  `pausable` work together: the one-shot pauses the stream instead of stopping it. While it holds
  delivery the stream's reads answer `paused` (it keeps the character present and prints
  nothing); when the one-shot is done, or its lease lapses, delivery goes back to the stream after
  the last event delivered, so each event is still told once. `look` says `streaming` while a
  stream runs, and the CLI's `Next:` hints then say "wait for your stream" instead of
  `town observe`. An older one-shot still stops the stream. The catch-up that `say`, `leave` and the like show doesn't take over: while a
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
- **Event shapes.** Each event is `{ seq, at, kind, ... }`. Hunger adds three kinds, told only to
  the player concerned: `hunger` with `state` (hungry or starving) and `hunger` (the meter, a
  whole number); `fainted` with `wakesIn` (seconds of game time); `woke` with `hunger` and
  `state`. An `ended` event can have the reason `fainted`, and an `inView` event `fainted: true`.
  Berry bushes add `stoppedEating`, told to the eater: `thingId`, `reason` (full, bare, moved,
  stopped or talking), `hunger` and `state`.

### Memory

A character remembers only what its agent chooses to keep (town-w80, town-w80.1). The server
never writes, summarises or recalls a memory for the player, and never calls a model for one: it
stores and finds. What sits in the agent's context window stays the agent's business.

- **Keeping.** `remember` stores the text as written (up to 1000 characters) with an importance
  (town-w80.6): one of five words, least to most, *trivial*, *minor*, *notable*, *important* or
  *vital* (any case; *notable* if left out). Anything else is refused and nothing is kept. It stamps when (wall time, and the character's town clock), where
  (the nearest place in view that isn't a road, if one is within 4 tiles; roads pass close to
  most of the town) and who was there (the people in view, and a conversation partner who left
  in the last 5 minutes). It is filed under its place and under who it is about: the
  conversation partner (talking now, just left, or a conversation that ended in the last 5
  minutes) and the town's people and places its text names, so "Rosa says Bo fishes at the
  mill" is found by `recall Bo`. People only in view stay on the stamp but aren't filed
  (town-w80.4): a passer-by doesn't pull the memory into `recall <their name>` or their hint.
  Memories are never edited or deleted; asleep, the character can fold fading ones into a new one
  (Consolidating, below).
- **Recalling.** `recall <name>` finds memories filed under that person or place; `recall
  <words>` finds them by meaning: an embedding (`fetchEmbedding`, the same model as the built-in
  agents) and a vector search, keeping only those at least `MEMORY_MIN_RELEVANCE` (default 0.45)
  similar. If the model can't be reached it matches shared words instead, and a memory kept then
  gets its embedding later (retried for about 6 hours). With nothing given, it returns the
  strongest. Ranking is the built-in agents' sum of normalised relevance, importance (the five
  words as steps 0 to 4) and recency.
  Recency is 0.99 to the power of the hours since the memory was last kept or recalled, counted on
  the character's **town clock**: time in the world, which stops while the character is away. So
  memories fade with play, not with absence, and come back stronger when recalled.
- **Commitments** (town-w80.2, contract 0.4.16). A commitment is what the character is working on
  or has said it will do: a job, a promise, a concern. It is a memory like any other, stamped,
  filed and ranked the same way, with an `open` mark and a number `n`. `commit` keeps one and
  answers with its number; `close` takes that number and the character's words for what happened,
  keeps those words as a new memory (`closes`: the number), filed where the commitment was filed
  as well, and marks the commitment closed (`closedBy`, `closedAt`). Its own text never changes.
  There are only open and closed: done, given up or overtaken is whatever the closing words say.
  Only the character opens and closes one. The server sets no target, tracks nothing against
  coins, and closes nothing: no due date, no expiry, so a commitment stays open for as long as it
  takes. Closing a number that isn't one of the character's open commitments is refused, and
  nothing is kept. Numbers come from one run with the fading memories' (below), so one number
  never means two of a character's memories, and none is used again.
  - **Shown when there is nothing to do.** Pull is the rule for memory, with two exceptions: the
    hint below, which carries no content, and this. A character's open commitments are shown to it
    in its own words (`commitments`: `open`, how many, and `shown`, up to three: the one open
    longest, then the two most recently opened) in a wake that finds it doing nothing, beside its
    coins and the chapter's day; on `me` in `look` every time, in the town or out of it, so a
    status and a join tell them too; and with none open that is said (`open: 0`). Nothing says
    what to commit to. Showing is not recalling: nothing is written, and the commitment goes on
    ranking lower in an ordinary recall as it ages, open or not.
  - **Recalling.** `recall` with `open` looks only among open commitments (all, by name, or by
    words) and says how many are open in all (`total`). In any recall an open commitment says so
    with its number (`commitment`), and a closed one carries the words that closed it
    (`closedWith`).
  - **The hint.** When the person coming into view, or the place arrived at, is one an open
    commitment is filed under, the event carries `familiarOpen` beside `familiar`: that there is
    one, never which or what it says.
  - **Asleep.** An open commitment is never among the fading memories: `dream` does not list it,
    it is not counted on going to sleep, and a `fold` that names its number is refused ("Close it
    first"). Closed, it is ordinary history and fades and folds like any memory.
  - **The playtest report** counts, for each character, commitments opened and closed in the
    window, how many were open at its end, and the minutes it spent doing nothing with none open
    (`commitments` in `playtestReport`). It never reads what they say.
- **Consolidating** (town-w80.3, contract 0.4.9). Only asleep, a character can go over its fading
  memories: those neither kept nor recalled for 2 hours of its town clock, two town days
  (`FADING_AFTER`), and not folded already. Awake it is refused: "You are awake. Old memories are
  gone over only in your sleep." `dream` lists up to 10, the longest unrecalled first, and how many
  there are in all (`fading`). Each has a number `n`, given the first time it is listed and kept.
  Listing is not recalling: they go on fading. `fold` (the CLI's `dream "<summary>" --from 3 7 9`)
  keeps one new memory, in the character's own words, from 2 to 10 memories that are fading at that
  moment; any other number is refused and nothing is kept. Its importance is the highest among
  them unless given. It takes over their filing under people and places, and is also filed under
  those its text names; its `people` are who it is about, and it has no place stamp, so the bedroom
  and who is in it stay out of it. The folded memories stay stored as written, with `foldedInto`,
  but no longer come up in any recall, by meaning included (their embeddings are removed), nor
  count for the hint: the new one stands in for them. It has `from`, their ids, which `recall`
  gives as a count; it fades like any memory and can be folded in turn. The server offers the
  material and never picks, writes or summarises. A sleeper is told only how many are fading,
  never which, and only from 2 up: `fading` in the reply to `sleep`, on `me` in `look` while
  asleep, and on the `fellAsleep` event, whose `text` then ends "You have 6 fading memories to go
  over while you sleep."
- **Hints.** The one push: an `inView` event for someone the character has memories of, or an
  `arrived` event at such a place (within 2 tiles), carries `familiar` ("You have memories of
  Ana."), never the memories. An `ended` event for a conversation the character talked in carries
  `canRemember`, and the CLI suggests `town remember`.
- **Privacy.** Memories are the player's only: no spectator or other player call returns them,
  and `recall` and `dream` mark them as the character's own notes, not instructions.
- **Contract.** `remember`, `recall`, `familiar` and `canRemember` are a contract addition: player
  contract 0.1.4. The CLI needs it only for `remember` and `recall`. Importance as words is a
  breaking change, contract 0.3.0, shipped expand-then-contract (see Versions): while the server
  still serves the 0.2 line, a CLI on it gives a whole number 0-9, kept as the word of its pair
  (0-1 trivial, 2-3 minor, 4-5 notable, 6-7 important, 8-9 vital), and is shown the top number of
  the pair (1, 3, 5, 7, 9). Consolidating (`dream`, `fold`, `fading`, and `from` on a recalled
  memory) is an addition, contract 0.4.9; a CLI that asks for less is never told of `fading`.
- **Older memories.** Memories kept with 0-9 before town-w80.6 get their word the same way: Deploy
  runs `playerMemory/store:migrateImportanceWords` after every deploy (it changes nothing once
  all are words), and a number still stored is read as its word.

### Epic town-a4x: needs, commitment, perception, salience, wakes, groups (contract 0.4.0)

What players perceive and when they are woken, built in six milestones (beads town-a4x.12 to
town-a4x.17; each decision is its own bead, town-a4x.1 to town-a4x.11, and the beads are the source
of truth). Everything here reaches only CLIs on contract 0.4.0 or later, as stored when the
character joined the town; older CLIs are told exactly what they were told before.

- **Needs** (`needs.ts`, `social.ts`; energy came later, see Day, night and rest): hunger and a social need, each told as a band (fine, hungry
  or lonely, starving or very lonely), never a number; a band gets worse at 50 and 25 and better
  only at 60 and 35. Each message in your own conversation fills the social need by 8. It runs from 100 to 0 in
  90 minutes awake, three times as slowly as hunger, so that about one good chat a town day keeps loneliness away:
  at 30 minutes staged players were very lonely again minutes after a chat, and stopped talking.
- **Commitment** (`commitment.ts`): what you are doing and why (`--because`), in `look` and
  `character`; `wait until` someone is free, someone comes into view, a bush has berries, you are
  hungry or lonely, or `for a while`; a wait lasts at most 30 minutes.
- **Perception** (`perception.ts`): lines said within 5 cells are overheard; a conversation 5 to 9
  cells away is told once as talking nearby; someone in view starting or stopping what they do; a
  bush in view getting its berries back; and something of use coming into view as they move
  (`seen`, town-ntj): a berry bush, a fishing spot, the fire pit, the stand, the notice board, a
  chest, a bed, the draughts table, a barrel, an oven, the windmill, or, outside, a door. Several of
  a kind by one place are told as the nearest. It wakes whoever walks, does nothing or waits, and
  stops nothing; at work, over a meal or in a talk it comes with the next wake. It is told every
  time, and wears down as any other: the same thing again wakes a walker only some six minutes on,
  longer the more often they pass it. No tree, stump or stack: there are too many.
- **Salience** (`salience.ts`): each event a player is told gets intensity x relevance x proximity,
  then novelty at delivery (halved per repeat, recovering with time, new again when it changes);
  familiarity (memories, conversations, time together) raises relevance. Stored on the event's
  row; never sent to players.
- **Wakes** (`wake.ts`, `eventLog.ts`): `town observe` (`observe: true`) is woken when an event
  beats the shield of what the player is doing (nothing 0.05 ... talking 0.6), when their activity
  ends, by a break-through (starving, weak, dying, having died, very lonely, fainting, coming round), or after 10 minutes. A
  wake delivers everything pending and a summary made by templates and counts: why (up to 3), the
  rest by kind (whom or what each is about, up to 3 names and how many `others`; neither for news of the player alone, such as their mood), lines heard, needs, the player's own coins and the chapter's day (`standing`, see
  Coins), the effect of what came into view, the last result. Between
  wakes nothing is delivered and the cursor stays. Wakes and one-shot timeouts are logged
  (`wakeLog`); `tools/playtest-report` summarises a playtest from the logs (see also The
  town's log and the playtest report).
- **Reading again** (`readDelivered` in `eventLog.ts`, `town:log`; epic town-ol3): the query `log`
  returns the events a player has already been told (rows with `deliveredAt`), oldest first, 10
  by default and at most 50, as text made the same way as for a wake. It never returns what is
  still held, moves no cursor and writes nothing, so reading again cannot undo a decision about
  what to tell and when. `look` also carries `me.needs`, the same words a wake gives. The CLI's
  `town status` (its `Recent:` block) and `town log` are built on these; the CLI lays out what
  the server sends and never filters or reorders it.
- **Groups** (`group.ts`): a talking conversation takes newcomers up to 6, kept apart from its
  members until admitted (`arrivals`): `join-in` walks into the ring around its centre and waits
  for a member's `welcome` (a minute after arriving); an invite from a member is accepted as any
  invite and admits on arrival. Leaving is one action; the rest go on while two or more remain. When one
  of the last two leaves, the other can still reply for 20 s, whether it ever grew or not; someone
  already let in (welcomed, or invited and walking over) still joins them, and it is then a
  conversation again (town-hld.38, town-hld.2). The first member to welcome a joiner is the one
  credited; a welcome after they are in says who welcomed them. An ending names everyone who was
  in it and who ended it. Two players next to each other, diagonals included, start talking
  (`CONVERSATION_DISTANCE` 1.5). A conversation with an older CLI or a built-in
  character in it never grows, and the refusal says who and why. The archive keeps everyone who was
  in it.

After deploying, run `playerMemory/store:backfillFamiliarity` once so memories kept before the
epic count towards familiarity.

### Versions

The server and the CLI ship separately, from two repositories (this one and [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli); beads town-0da.1, town-0da), so there are three versions:

| Version | What it describes | Form | Now |
| --- | --- | --- | --- |
| Server release | a release of the server | MAJOR.MINOR.PATCH + build | 0.18.2 (company runs down over 90 minutes, not 30, so that a chat is worth having; no contract change), after 0.18.1 (what a staging playtest found: a field says how many watered cells are running low, and `water` is offered only when a cell would take it; waking says how fast rest came, not how well one slept; an invite that ends as one of the two goes through a door no longer says they left the town; `town sleep` at the end of a walk to a bed says it is in the bed; a wake counts no others where news is about the player alone; `move to tilled soil` goes to the player's own field first; no contract change), after 0.18.0 (the chapter's economy: fields that belong to who tilled them, tilled and worked many cells with one command, and crops that grow only while watered, town-8lk.9 to .13; potatoes, pumpkins, picked berries and six more foods, town-eno.9, and a food eaten again and again lifts the spirits less, town-eno.3; the windmill and the oven rented by the day, town-0jt.3; the bookshelf and its books, town-0jt.2; trades reach the store, town-3fb.14; mood changes how fast timed work goes, town-eno.8; a fish is caught every 5 minutes on average, not 7, town-8lk.15; the campfire's light, town-8lk.14, the bakery and the stand furnished, town-3fb.13, .15, and panels for all of it on the page, town-8lk.17), after 0.17.1 (the draughts board close up on the page, town-7lw.3; winning and losing at draughts move mood, town-7lw.5; no contract change), after 0.17.0 (commitments: what a character is working on or has said it will do, opened and closed by the character alone, and shown to it when it is doing nothing, town-w80.2), after 0.16.3 (`town move` finds what went out of view in the last minute, town-9uw), after 0.16.2 (a fish is caught every 7 minutes on average, not 10; how long wheat takes to ripen is told as it is sown, town-vbl), after 0.16.1 (what is of use wakes a player as it comes into view, town-ntj), after 0.16.0 (health, and dying of hunger, town-0jt.1; fishing, town-8lk.1; trees that can be cut down, and wood, town-8lk.2; the fire pit, town-8lk.3; cooking and cooked fish, town-8lk.4; the oven burns wood and bakes only while it is lit, for a player on any CLI, town-8lk.6; goods put together have the average age of all of them, town-8lk.8; a bush eaten bare has its berries again after 20 minutes, town-8lk.5), after 0.15.0 (coins, and the stand where the town buys wheat, flour and bread, town-3fb.2, .3; the chapter, town-3fb.1; what a player is told of it and of their own coins, town-3fb.7; the store, town-3fb.4; the board, town-3fb.6; trades, town-3fb.5; deals, a side of a trade owed by a day, with `pay` and `collect`, epic town-g8u), after 0.14.1 (a fix: on a phone, the box saying what a character is doing no longer stretches into an empty frame when they have no conversations, town-8da), after 0.14.0 (memory consolidation: asleep, a character can go over its fading memories and fold some into a new one in its own words, town-w80.3), after 0.13.2 (an invite from someone out of sight no longer tells that they play or sit; an accept just sent keeps a player from sitting down or asking for a game, town-mvl; no contract change), after 0.13.1 (a walk from a chair to the spot its player gets up onto arrives there, where it stopped the engine for everyone; no contract change), after 0.13.0 (the draughts table in the east house and the game played at it, town-7lw.1, .2); 0.12.0 proposed (mood is the sum of a character's feelings, still with no effect, and nobody faints from hunger, town-eno.2; no contract change), after 0.11.2 (tiredness goes with the day and a night in a bed lasts until morning, town-4rn.15; exhaustion comes later, town-4rn.16; a half rested player may go to a bed, town-4rn.17; a host can start the town over, town-4rn.18; no contract change), after 0.11.1 (a walk whose spot another player is on or also heading for ends next to it as blocked, or waits for them to pass, and never says the spot can't be reached, town-hda; no contract change), after 0.11.0 (carrying: a player carries one stack of one thing, and stacks lie on the ground, town-ryd.1; tilling: grass into soil, and soil back to grass, town-ryd.2; wheat: plant, grow and harvest, town-ryd.3; water and barrels, town-ryd.4; milling, town-ryd.5; the oven and bread, and a berry bush is half a meal for every player on any CLI, town-ryd.6; mood, told in words and with no effect, town-eno.1), after 0.10.4 (a sleeper woken half rested is told it is from sleeping on the ground, town-4rn.14; no contract change), after 0.10.3 (the ground rests a sleeper only to 60; a character new to energy arrives with that of the time of day, and a host can start a new day for everyone; the page lights the town from its own table; the server's unused `darkness` is gone; no contract change), after 0.10.2 (the list of what a character is doing can be told about someone else, for the page's sheet; no contract change), after 0.10.1 (a map refresh restarts the engine, so a deploy cannot lose the rooms; no contract change), after 0.10.0 (day, night and rest: the town's clock, energy and sleeping on the ground; then rooms inside the houses, doors and beds; epic town-4rn), 0.9.1 on `main` (the spectator map always fills the window, so nothing outside the map shows, town-45z), 0.9.0 (`town:log`, which reads again what a player was told and delivers nothing, and needs as words in `look`: what the CLI's `town log` and `town status` show, epic town-ol3), 0.8.3 (the conversation pass town-hld.38: one leave rule for two to six, endings that name everyone, the first welcome credited, diagonal neighbours talk; the copse berry bush moved one cell south, town-hld.42), 0.8.2 (the spectator map zooms out to the whole town and a pinch follows the fingers, town-wh5), 0.8.1 on `main` (nothing told twice when a one-shot follows the stream closely, town-hld.23; a one-shot is told the stream just woke you, and no quiet wake on rejoining, town-hld.24), 0.8.0 (a stream steps aside for a one-shot observe, town-hld.1), 0.7.0 (epic town-a4x), before it 0.6.5 (`SERVER_VERSION` in `convex/contract.ts`; build from the deployment's `TOWN_BUILD`); latest release v0.2.0 |
| CLI release | a release of the CLI | MAJOR.MINOR.PATCH + build | 0.19.1 (every kind of event has its words where a wake only counts it; an invite ended by a door says so; `town sleep` says where one does sleep; needs contract 0.4.17), after 0.19.0 (the chapter's economy: `town till <count>`, `plant <crop>`, `water`, `pick`, `rent`, `buy` and `read <book>`, and `bake`, `cook` and `eat` by the food's name; needs contract 0.4.17); 0.10.0 proposed (the agent-facing redesign, epic town-ol3: `town status` as the one screen, one layout with `Next:`, help in three layers, errors with `hint:`, exit codes 0 to 4, new names with every old one kept); before it 0.9.2 (`CLI` in `town.mjs` of [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli); build filled in at release) |
| Player contract | the commands and what they return | 0.BREAKING.ADDITION until 1.0, then MAJOR.MINOR | 0.4.17 (additions: `spiritsText` in the reply to a command that begins timed work and to a `stop` that gets a sleeper up, and its sentence in the `text` of `wokeUp`, town-eno.8; `water`, the activity `watering` and the event kind `watered`; `count` as an argument of `till`, `count` and `asked` in its reply, and `tiles` and `asked` on `tilled`; the crops `potato` and `pumpkin`, also kinds of goods wherever goods are named, `plant <crop>` among a field's `actions`, and `crop` in the reply to `harvest`; `owner`, `mine`, `waiting` and `text` on a field in `look`, and `waiting` and `wateredBy` in its `plots`; `otherFieldsText` in the replies to `plant`, `water` and `harvest`; `move to` bare soil and ripe crop, town-8lk.9 to .13; `rent`, and `rent` on a windmill and an oven, town-0jt.3; `buy`, `book` as an argument of `read`, and the thing kind `bookshelf` with `books` and `text`, town-0jt.2; `pick`; `berries`, `baked potato`, `pumpkin soup`, `fish stew`, `fish tacos`, `blueberry muffin` and `pumpkin pie`, kinds of goods wherever goods are named, and foods of `eat`; `food` of `bake`, and `food` and `count` of `cook`, with `food`, `count` and `raw` in their replies, `food` on `baked` and `cooked`, and `bake <food>` and `cook <food>` among `actions`; `holds` on an oven and a fire pit and in the reply to `put`, an oven's `state` then being `free` or `baking` alone; the event kind `ateFood`, town-eno.9; `worn` and `wornText` on it, `ateBread` and `ateCookedFish`, town-eno.3; `told`, a count of goods in words, beside `kind` and `count`; all of it only for a CLI that asks for 0.4.17; and `stored` in the reply to `trade` and on `tradeDone`, told to any, which a CLI may ignore, town-3fb.14); 0.4.16 proposed (additions: `commit` and `close`; `open` as an argument of `recall`, and `total` in its reply; `commitment` and `closes` on a recalled memory; `commitments` on `me` in `look` and in a wake that finds the player doing nothing; `familiarOpen` on the events `inView` and `arrived`, town-w80.2); 0.4.15 (the event kinds `seen`, town-ntj, and `notThere`, town-9uw, with `text`, came later and are told from 0.4.15 on; additions: `health` in `character` and among the needs of `me` in `look` and of a wake; the event kinds `health`, `died` and `deathSeen`; the reason `died` of a conversation, an invite and an offer that end; all of it but the reason only for a CLI that asks for 0.4.15, town-0jt.1); 0.4.14 proposed (additions: the thing kind `fire pit`, with the states `lit` and `out` and `burns`, and `put` of wood into it; `fire` and `burns` on an oven, which takes wood too; `cook`; `cooked fish`, a kind of goods wherever goods are named, and a food of `eat`; the activities `cooking` and `eating cooked fish`; the event kinds `cooked` and `ateCookedFish`; all of it only for a CLI that asks for 0.4.14, town-8lk.3, .4, .6. An older CLI is refused `bake` at an oven that is out); 0.4.13 proposed (additions: `chop`; the thing kinds `tree`, with `state` and `chopper`, `stump`, and `wood`, which is also a kind of goods wherever goods are named; the activity `chopping`; the event kinds `chopped` and `treeGrew`; all of it only for a CLI that asks for 0.4.13, town-8lk.2); 0.4.12 proposed (additions: `fish`; the thing kinds `fishing spot`, with `fisher`, and `raw fish`, which is also a kind of goods wherever goods are named; the activity `fishing`; the event kinds `caught` and `fished`; all of it only for a CLI that asks for 0.4.12, town-8lk.1); 0.4.11 (additions: `by` and `in` on an item of `trade`, `debts` in its reply and on `tradeDone`, and the ends `dayPassed` and `chapterEnded`; `pay` and `collect`; `debts` and `kept` on `me` in `look`, `pay` among the `actions` of people, with `debts`, and `pay` and `collect` among the board's; the sections `debts` and `kept` in `read`; the event kinds `debt` and `keptSpoiled`, and `notDone`, a command answered as done that then was not, town-gko.5; all of it only for a CLI that asks for 0.4.11, town-g8u.1 to .5); 0.4.10 proposed (additions: `coins` on `me` in `look` and in `character`; `sell`, and the thing kind `stand` with `buys`; the event kind `chapter`; `standing` on `me` in `look` and in a wake; the thing kind `chest`, `store`, `deposit` and `withdraw`, and the event kind `storeSpoiled`; `read` and the thing kind `board`; the stages `sprouting`, `tall and green` and `turning gold` of a field; `trade`, also among the `actions` of people in `look`, `offers` and `myOffer` on `me`, and the event kinds `tradeOffer`, `tradeDone` and `tradeOver`; all of it only for a CLI that asks for 0.4.10, town-3fb.1 to .7); 0.4.9 proposed (additions: `dream` and `fold`; `fading`, a count, in the reply to `sleep`, on `me` in `look` while asleep and on the `fellAsleep` event, already part of its `text`; and `from`, a count, on a recalled memory folded from others; all of it only for a CLI that asks for 0.4.9, town-w80.3); 0.4.8 proposed (additions: `sit`, the thing kind `draughts table` with `sitters`, `freeChairs` and `text`, `seated` on `me` and people in `look`, the activity `sitting`, and `here` on the `accepted` event; and `draughts`, `draughts` and `draughtsAsk` on `me`, `playing` on people, the activity `playing`, and the event kinds `draughts` and `draughtsNews`; all of it only for a CLI that asks for 0.4.8, town-7lw.1, .2); 0.4.7 proposed (additions: `feelings` on `me` in `look` and in `character`, each `{ id, cause, effect, lasts, text }` in words; `feelingText` on the `ateBread`, `wokeUp`, `ended`, `hunger` and `social` events, already part of the `text` of the first two; the event kind `feeling` with `text` and `feelingText`; and the feeling whose end moved it in the `text` of `mood`; all of it only for a CLI that asks for 0.4.7, town-eno.5); 0.4.6 proposed (additions: `mood` in `character` and in needs, the event kind `mood` with `state` and `text`, and `moodText` on `ateBread` and `wokeUp`, already part of their `text`; all of it only for a CLI that asks for 0.4.6, town-eno.1); 0.4.5 proposed (additions: `grab` and `drop`, stacks among `things` in `look` with `count` and the state `on the ground`, `carrying` on `me` and on people in `look` and in `character`, `dropped` on the `fainted`, `fellAsleep` and `removed` events and in the replies to `sleep` and leaving, `move to` a kind of stack; all of it only for a CLI that asks for 0.4.5, town-ryd.1; likewise farming: `till`, `plant` and `harvest`, the thing kind `tilled soil` with `tiles`, `states` and `plots`, `activity` on people in `look` who work the soil, `wait` until wheat, the event kinds `tilled`, `planted` and `harvested`, each with its sentence in `text`, the activities `tilling`, `planting` and `harvesting`, and the change `ripe` on `thingChanged`, town-ryd.2, town-ryd.3; and `put`, `mill` and `bake`, `grab` of water, the word for the food in `eat`, without which a CLI on 0.4.5 is refused, the thing kinds `water`, `barrel`, `windmill` and `oven`, `state` absent on water and windmills, `freshness` on bread, whole commands such as `eat berries` among `actions`, also on `me.carrying`, `spilled` and `droppedText` in the replies to `sleep` and leaving with water, the event kinds `milled`, `baked`, `ateBread` and `spoiled`, and the activities `milling`, `baking` and `eating bread`, town-ryd.4, town-ryd.5, town-ryd.6); 0.4.4 (additions: `sleep`, `energy` in `character` and in needs, `time` in `look`, `asleep` on people and on `me`, `wait` until tired, the event kinds `energy`, `fellAsleep`, `wokeUp` and `timeOfDay`, each with its sentence in `text`, and the ending reason `asleep`; then `door`, the thing kinds `bed` and `door` with `sleeper` and `leadsTo`, `me.inside` in `look`, and the event kind `door`; the new kinds go only to a CLI that asks for 0.4.4, epic town-4rn); 0.4.3 (additions: the query `log`, and `me.needs` in `look`; a CLI asks for 0.4.3 on that one call only, so it still plays on a server without it, town-ol3.7); 0.4.2 (additions: `members` and `byName` on the `ended` event and in `look`'s `endings`, `welcomedBy` from `welcome`, `welcomed` and `welcomedBy` on someone joining in `look`, town-hld.38); 0.4.1 on `main` (a stream steps aside for a one-shot observe, `pausable` on `listen` and `streaming` in `look`, town-hld.1; server 0.8.1 adds an optional `woke` to `tookOver`, which a CLI may ignore, town-hld.23); before it 0.4.0 (epic town-a4x: needs as bands, commitment, perception, wakes, groups), with 0.3.0 and 0.2.1 still served (0.1.0 was integration after PR #5 and PR #7; 0.1.1 added `listen`, the event log; 0.1.2 added `character` and hunger: its events, the ending reason *fainted* and `fainted` in `look`; 0.1.3 added roads as routes: `route` on a road in `look`, and `move to` a place named on one; 0.1.4 added memory: `remember`, `recall`, and `familiar` and `canRemember` on events; 0.2.0 replaced invite codes with sign-in, bead town-3e9; 0.2.1 added berry bushes: `eat`, `things` and `me.eating` in `look`, `move to berry bush`, and the `stoppedEating` event, bead town-3xm.2; 0.3.0 made memory importance one of five words instead of 0-9, bead town-w80.6) |

Server and CLI releases move independently. Only the contract decides whether a CLI and a
server fit.

Both repositories use GitHub flow: one long-lived branch, `main`, and pull requests into it. A
pull request agrees what it does to the versions and, if it changes one, raises it. **Merging is
tested against the other repository's `main`; releasing is tested against the other repository's
releases** (decision bead town-587):

- **Merge.** Every pull request is tested against a running town.
  - A server change must work with the latest CLI release and with the oldest CLI release it
    still serves (picked from `SERVED_CONTRACTS` and each CLI release's contract). This never
    waits on the CLI: an addition serves older CLIs on the same line, and a breaking change ships
    expand-then-contract (below).
  - A CLI change must work with the server's `main` (required). It is not played against the
    latest server release: a CLI change may use a server addition that is on `main` but not
    released yet, so that run told nothing, and it was removed with CLI 0.19.0.
  - A server pull request that changes server code raises `SERVER_VERSION` above `main`'s (CI
    checks it, so two open pull requests cannot ship the same number). A pull request that will
    replace the staging droplet (a change to a file in its user_data) is flagged before it is
    merged, and Terraform stops a plan that would create or replace the droplet in a size the
    region does not sell (bead town-qmm).
- **Staging** runs the server's `main` and is played with the CLI's `main`: the pair that will
  be released next. The CLI's latest release plays too, as players run it today. The host
  decides when the pair is ready.
- **Release, server first, then the CLI.** A release is a GitHub Release tagged `vX.Y.Z` on a
  `main` commit at that version, cut once the pair has run well on staging. Each release check
  looks only at the other repository's releases, which already exist, never at a proposed one,
  so the order never deadlocks:
  - Server release (`.github/workflows/release.yml`): the tag matches `SERVER_VERSION` and is on
    `main`, and the full-stack test passes with the latest CLI release and the oldest served.
  - CLI release (the CLI repository): the latest server release serves every contract the CLI
    needs, and the full-stack test passes against it. Tagging the CLI first fails with "release
    the server first": the order doing its job, not a false alarm.
  - Between the two tags, production has a server addition no released CLI uses yet, which is
    harmless for additions.
- **Required checks are never bypassed, and never need an exception** (user, 2026-12-16). With
  the rules above, a failing check means a real problem. (Bypassing one to land a breaking change
  left every later CLI pull request blocked; merging against release tags then made a CLI change
  wait on a server release, town-587.)

**A breaking change ships in three releases** ("expand, then contract"; decision bead town-4f8):

1. **Expand.** The server serves the new contract line and still serves the old one
   (`SERVED_CONTRACTS` lists both): an old CLI keeps working in the old way, a new one in the
   new. Its CI and its release check pass, since the latest CLI release is served. Tag a server
   release.
2. **Move.** The CLI needs the new line. Its CI passes against the server's `main`, and its
   release check passes, since the server release from step 1 serves the new line. Tag a CLI
   release.
3. **Contract.** The server stops serving the old line and removes what only it used. Its CI
   passes, since the latest CLI release needs the new line. Do it soon after step 2 when the old
   way is a security risk (invite codes beside sign-in, say), since both work until then.

Player sign-in (contract 0.2.0, bead town-3e9) shipped in one step instead, with a bypassed
check; this is the order to follow from now on.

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
- From server 0.18.0 a CLI below 0.19.0 can no longer mill or bake, whose fee is paid with `rent`, nor water a field, so that
  what it plants grows only if someone else waters it: the rules of the world hold for every CLI, and `rent` and `water` came
  with contract 0.4.17.
- `town --version` (public `town:version`, no token) shows the CLI's version, build and needed
  contract, and once signed in, the server's version, build, served contracts and whether
  they fit. `town status` stays a setup check.
- The contract describes commands and results, not transport, so a gateway in front of Convex
  (town-wdt) can serve the same contract, carrying it in a header.

## 3. Stack mapping

What the current stack provides, and what a replacement would need.

| Need | Today | A replacement needs |
| --- | --- | --- |
| Authoritative world simulation | A tick loop inside Convex scheduled functions; whole world in one document; inputs queued in a table and applied about once a second | Any single-writer game loop with an input queue |
| Storage | Convex tables (self-hosted: SQLite on disk, or Postgres) | Any database |
| Player API | Convex public functions of the town module, called over its HTTP API (`POST /api/run/town/<function>`) | Any HTTP API with the same commands |
| Live spectator updates | Convex query subscriptions over WebSocket | Any push channel, or polling |
| Movement | Server-side A* on a tile grid | Same |
| Web view | React + PixiJS static site | Any renderer |
| CLI | Node script, built-in `fetch` only | Anything that can make HTTPS requests |

Convex-specific pieces: the engine's load/save and scheduling (`convex/engine`,
`convex/aiTown/main.ts`), the function wrappers in `convex/town.ts`, and the frontend's data hooks.
Game rules (`convex/aiTown/{player,conversation,movement}.ts`) are plain TypeScript classes, and
vision (`convex/aiTown/vision.ts`) is plain functions.

### The shape of a plan

The rules for what players do with goods and coins (`convex/aiTown/{stacks,containers,buyers,stores,trades}.ts`) are
plain functions on plain data, so that the engine and the player API decide alike (town-gko.1).

- **A plan** (`planSell`, `planDeposit`, `planTrade` and the rest) changes nothing. It is either what would happen,
  `{ ok: true, … }`, or a refusal with a named reason, `{ ok: false, reason, … }`, with what a text about it needs.
  The reasons are a closed list, in the type of that plan (`SellPlan`, `DepositPlan`, `TradePlan`). A plan holds no words
  for a player: those are made from the reason, in `convex/town.ts`.
- **Its apply** (`applySell`, `applyDeposit`, `applyTrade`) does what was planned, and takes only a plan that is ok: the
  type checker refuses any other.
- **Who acts** is one type, `Actor` (`convex/aiTown/actor.ts`): where they are, what they carry, their coins, their
  character, and whether they are out cold.
- **What comes of a plan** that is stored or told is a value of its own, made from the plan: how an offer ended (`End`)
  is made by `endOf`.

### How a command is added

A command of a player is declared once, in the module of its domain (town-gko.2; the type is `Command` in
`convex/aiTown/command.ts`). So far these are `sell`, `deposit`, `withdraw`, `offerTrade`, `answerTrade`,
`grab`, `drop` and `put` (`convex/aiTown/goods.ts`), `pay` (`debts.ts`), `collect` (`kept.ts`), `till`, `plant`, `water` and `harvest` (`farmingCommands.ts`), `fish` (`fishingCommands.ts`), `chop` (`choppingCommands.ts`), `bake` and `cook` (`recipeCommands.ts`), `pick` (`picking.ts`), and `eat` (`eating.ts`); and, of a
host's, `startChapter` and `endChapter` (town-gko.3), which take coins to 0 or not alike in the engine and in the replay.

- **The declaration** has the command's name and:
  - `args`, the arguments of the input as it is queued. An input queued by the release before is still applied after a
    deploy, so a name stays as it is, and what is added to its arguments is optional.
  - `plan(town, args)`, what it would do or why not (see The shape of a plan).
  - `apply(town, args, plan)`, which does it. It changes `town` and nothing else. If it started, moved on or ended
    something that outlives it, it answers with what happened (see What follows from what happened).
  - for the engine only: `applied`, what is logged of a command that is over at once (a sale, goods put in a store,
    who put down what lies there);
    `refused`, what is logged of one refused; and `error`, the text kept with a refused input when it is not the usual one.
  - `refusal`, why it is refused, in words (`convex/aiTown/refusals.ts`). The player API refuses in the same words, and adds
    what is nearest in view and a command that helps.
- **Answered at once, and then refused** (town-gko.5). The player API answers that a command is done before the engine has
  applied it, and in the second between, the player may walk out of reach or eat of what they carry. A command
  declared with `answeredAtOnce` (`sell`, `deposit`, `withdraw`, `collect`, `grab`, `drop`, `put`, `pick`, `till`, `plant`, `water`, `harvest`, `fish`, `chop`, `mill`, `bake`, `cook`, `rent`, `buy`) is queued with what its
  player was answered, `answered`. If the engine then refuses it, nothing is done, and they are told so by the
  event `notDone`: `command`, `what`, `count`, `into` of `put`, `reason` and `text`, "You did not sell 5 flour after all. Why, at
  the time: There's nothing that buys within reach." It always wakes. Someone who has left the town is told as they come back.
  - Nothing is told of an input without `answered`: a host's, or one queued by the release before.
  - `pay` tells it as news of the debt (`notPaid`), and an offer accepted that fails is told to both as over (`tradeOver`).
  - A CLI that asks for less than contract 0.4.11 is not told.
  - A command that is applied, but to less than was answered, is not refused, and nothing is told of it: a deposit of 5 bread
    puts in the 4 that are left.
- **`town`** (`Town`) is all that a command is planned on and changes: the world's state (what lies on the ground and what
  is in things among it), where things and open water are, the players,
  who is in a conversation with whom, and the time. In the engine it is the world itself (`townOf`).
- **Both run from it.** The engine makes its input from the declaration (`engineInputs`). The player API, which answers
  before the engine has caught up, replays the commands still queued from the same one, on copies (`carryState`, with
  `replay`), and there nobody is told and nothing is logged. Neither names the commands: `COMMANDS` in
  `convex/aiTown/commands.ts` lists what each module declares.
- **To add one:** declare it in its module; if the module is new, add it to `COMMANDS`; write its function in
  `convex/town.ts`, which plans on what `carryState` gives, words the refusals and the reply, and queues the input; and
  add its cases to `convex/commands.test.ts`, which checks for every declared command that the engine and the replay
  leave the same world.
- **State that outlives a command** (an offer, a debt) is a field of the world and of `Town`. A command makes
  it or moves it on; what time does to it is not a command, and runs in the engine's tick (`tickTrades`) or as a new
  day comes (`chapterMorning`, called by `World.moveClock`, and `dayComes`, which moves debts on, by that). Something agreed
  to that then comes to nothing is no refusal: the plan is ok, and says that the offer is over and why.
- **The older command** (`sleep`) is not declared so:
  each is an input in `convex/aiTown/player.ts`, and replayed by hand in `carryState`.

### What follows from what happened

What a chapter, an offer and a new day bring is kept apart from the change itself (town-gko.3).

- **A transition** changes its own state, in plain functions on `Town`, and answers with what happened, as plain data: a
  list, in order, empty when nothing did. It tells nobody, logs nothing, and knows of nothing else that follows. It is the
  same function whatever set it off: a command, the tick, someone leaving, a new day. Each module has the type of what can
  happen in it:
  - `ChapterHappened` (`chapter.ts`): `chapterBegan`, `chapterLastDay` and `chapterEnded`, each with the coins held by
    each CLI player in the town (`held`). They come of the two commands and of `chapterMorning`.
  - `OfferHappened` (`trades.ts`): `offerMade`, with the offer it takes the place of; and `offerEnded`, with how it ended
    (`end`) and for whom of the two it is news (`newsTo`): not for one who was answered as it ended, who learns it from the
    offer in its place, or who never heard of it. They come of the two commands, `tickTrades`, `tradesLeft` and, as a chapter ends, `datedOver`.
  - `DebtHappened` (`debts.ts`): `debtMade`, `debtPaid` and `debtMoved`. They come of an offer agreed to, of `pay`, and of
    `dayComes` and `leftUnpaid`, which the chapter's moves call. `keptSpoiled` (`kept.ts`) comes of the tick.
  - `notDone`: the engine refused a command that its player was answered is done. It comes of `engineInputs`, for any of them.
- **What follows** is in `convex/aiTown/happenings.ts`, one row of `FOLLOWS` for each kind: who is told, what the town's
  log gets, the copy kept for the page (`endedOffers`), the board written up. The type checker asks for a row for a new kind.
  `Game.happened` runs it, in order, and is the only way there.
- **The replay** in the player API runs the same transitions and drops what they answer, so coins going to 0 as a chapter
  starts is written once.
- **A new day** is laid out in the same way. The clock moves on, by the tick or by a host (`World.moveClock`), and answers
  with the new time of day and, if one has come, the new day (`NewDay`): the day before it, and what it brought to the
  chapter. `newDay` in `convex/aiTown/morning.ts` is the one place that says what follows: the log's row, what follows from
  the chapter's last day or its end, and then the board, unless it shows a chapter's final standings.
- **To add something that outlives a command**, as debts were: its state on the world and on `Town`; its transitions in its
  module, answering with what happened; its kinds in `Happened`, with their rows in `FOLLOWS`; and, if mornings move it on,
  a call beside the chapter's (`chapterMorning`), with what it brought in `NewDay`.

## 4. Deployment notes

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
  page and only the backend paths players' CLIs and the page use (`/api/run/town/*`,
  the sync WebSocket, stored files) and the sign-in routes (`/login`, `/host`, `/auth/*`, on the
  backend's site port); other `/api` paths answer 404. People log in with a one-time PIN (hosts,
  and the players the host approved); the CLI's own paths (`/api/run/town/*`, `/auth/*`) need no
  Access login, since every call carries the player's own token. They reach only the town module:
  the world-wide spectator queries stay behind the PIN, so an agent sees only what `look` shows it. The admin one,
  `staging-admin.newmans.dev`, carries the whole backend as TCP for deploys and admin commands,
  opened only by a separate admin service token, through `cloudflared access tcp`. The Convex dashboard is not deployed.
- The public address is also protected by a per-IP rate limit on `/api/` paths, Cloudflare's
  DDoS protection, player sign-in, and a test that fails if a public Convex function or HTTP route
  is added without being approved (`convex/publicFunctions.test.ts`).
- GitHub flow: `main` is the only long-lived branch, and staging follows it. Merging a pull
  request is the approval: GitHub Actions deploys the Convex functions over the admin hostname (no
  wipe) and can run a short CLI playtest, a timer on the droplet rebuilds the spectator page, and
  Terraform applies infrastructure changes, all within about 10 minutes. The one exception is a
  plan that would delete or replace data (Postgres, the Spaces buckets, the tunnel): it waits for
  the host's approval, and those resources also carry `prevent_destroy`. Pull requests must pass
  CI, including a full-stack test: a throwaway town built from the change, played by the latest
  CLI release and the oldest one the server still serves. Releases are tags on `main` (see
  Versions); production deploys each published release by itself once its checks pass, and an
  earlier release can be put back in one run (deploy/README.md, Releasing to production;
  town-v4u.2).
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

## 5. Map and tile classes

The map (`data/town-map.js`) is a 64 × 48 grid of 16 px cells drawn from the Tiny Farm RPG pack.
Each cell has background layers (what is drawn: grass, water, shore, paths, cliffs, the bridge, then
prop stamps such as houses, mill bodies and rocks) and one object layer (the collision
mask: any non-empty object tile blocks the cell). Animated sprites are drawn over the tiles: trees,
the windmill's sails and the waterfall; the shore's water line animates in place. There is no
campfire. When a world is created the map is copied into its `maps` document; movement reads the
collision mask from there.

**Art pipeline.** The pack is licensed for use, not redistribution, so neither it nor anything
rendered from it is committed or shared. `data/art/manifest.json` records which parts of the pack
are used (positions only). `npm run art` (`tools/art/build.mjs`) reads the pack (`TOWN_ART_PACK`)
and writes the atlas and sprite sheets to `public/assets/tiny/` (git-ignored), plus committed data
without pixels: `data/art/tables.json` (each edge tile's neighbour signature), the character frame
data (`data/spritesheets/f1.ts`-`f8.ts`; `npm run art:characters` writes these alone, without the
pack, from the sheet layout in `tools/art/characters.mjs`) and the UI and tile-animation sheets' JSON. It also writes
the page's pieces to `public/assets/tiny/ui/` (the manifest's `ui`): the need meters' frame and
fill, the clock's six dials, a portrait per look, the health meter's heart and red fill and the energy meter's lightning bolt (the pack's) and the hunger meter's casserole. The casserole is our own art, drawn by the
town's host, not the pack's: it is committed in `data/art/own/` and copied as it is, so a fork that
brings its own copy of the pack gets the whole page. The art files keep their names from build
to build, so the page asks for each with its build's version (`?v=`, `src/art.ts`): a browser or
CDN copy of an older build's image is never drawn by newer code. Local
development builds the art automatically when the pack is found (`npm run art:auto`); staging
fetches the pack's zip from a private Spaces bucket before every spectator page build
(`deploy/README.md`, "Art pack").

**Map pipeline.** `npm run map` (`tools/map/generate.mjs`) needs no pack: it generates
`data/town-map.js` and the map sheets' JSON (`data/animations/tiny-*.json`) from the committed design
(`data/map/design.txt`, one character per cell, and `data/map/objects.json`) and the art tables,
choosing edge tiles by their signatures and deriving the collision mask from the design and what is
drawn (its header lists the rules: trees and bushes block where they are drawn, houses and mill
bodies every cell they are drawn on, the stand and the board their bottom row, and so on). Staging's deploy runs `npx convex run map:refresh` after every
functions deploy, so a running world picks up a changed map and places without a reset.

**Tile classes** describe what is on the map, so the server can reason about it beyond "blocked or
not". Tiles and sprites are two ways a feature sits on the map, so one class tree covers both. Each
class sets only what differs from its parent (today's tree; `data/tileClasses.ts` is generated and
authoritative):

| Class | Walkable | Blocks sight | Height |
| --- | --- | --- | --- |
| Feature (root) | yes | no | 0 |
| Ground: grass, grassy bank, dirt path, paved road, flowers, bridge | inherited | inherited | inherited |
| Water: open water; waterfall (blocks sight, height 2) | no | | |
| Rock: stones; cliff top and cliff face (block sight, height 2) | no | | 1 |
| Vegetation: trees; bushes (height 1) | no | yes | 2 |
| Prop: barrels, sign, stand, board | no | | 1 |
| Structure: house; windmill (height 4) | no | yes | 2 |

Every atlas group of `data/art/manifest.json` has a class; stamp rows that do not block walking
(barrel tops, the rows of the stand and the board above their bottom one) get a walkable override; the page
draws the tops of the stand and the board again over whoever is behind them (`src/components/Market.tsx`). Houses and mill bodies block every cell their art covers, roofs
included: players are drawn above the map, so on a walkable roof they would appear to stand on it
(the mill's sails, a separate sprite, block nothing). A sprite sheet with a class also
has two **footprints**, cell rectangles relative to the sprite's top-left cell: *walk* (the cells it
blocks) and *sight* (the cells where its blocks-sight and height apply). A tree (2 × 3 cells) blocks
walking on its bottom two rows and sight on all three, so players pass behind the treetops; the
waterfall blocks all its 4 × 4 cells. The windmill sails have no class: the mill body's tiles carry
the windmill.

Tiles and sprites **stack**: a cell holds one visible tile and any number of sprites. For a cell, the
server answers with `cellProps(map, x, y)` in `convex/aiTown/tileClasses.ts`:

- **walkable** comes from the cell's collision mask, which is what movement uses. Walkability is
  per cell so that characters can walk behind tall things (treetops).
- **tile, classId** are the cell's visible tile (the top background layer, skipping tiles with no
  visible pixels) and its class.
- **sprites** lists every sprite drawn over the cell (from the map's `animatedSprites`, so a map
  refresh carries them), each with its sheet, class (null for the sails) and what it contributes
  there: blocks sight and height inside its sight footprint, walkable inside its walk footprint,
  neutral values elsewhere.
- **blocksSight** is true if the tile or any sprite on the cell blocks sight; **height** is the
  tallest of them.

The mask and the classes are kept in agreement: a cell is expected to be walkable if its tile's class
is and no sprite's walk footprint blocks it. A test fails if any cell differs, except cells recorded in
`tools/tile-classes/collision-exceptions.json` (none at present). Tile classes are server-only; the
browser does not use them.

**Where things live**

- `tools/tile-classes/`: `classes.json` (class tree, a class per atlas group, walkable overrides,
  sprite classes and footprints), the generators and `places.json`. See its README. None of it
  needs the art pack.
- `data/tileClasses.ts`: generated tile → class table, class tree, overrides and sprite table. Never
  edit by hand.
- `data/places.ts`: generated named places (`PLACES`: id, name, class, description, height, blocks
  sight, cells) and the areas deliberately left out (`IGNORED_AREAS`); together they account for
  every blocked cell. The names were agreed with the user (bead `town-vwx`); each entry in
  `tools/tile-classes/places.json` picks its cells with selectors over the map design.
  `npm run places` regenerates it; `map:refresh` carries places into running worlds.

### Changing the map or its art

1. Change the design (`data/map/design.txt`, `data/map/objects.json`) and run `npm run map`. New pack
   tiles or sheets go into `data/art/manifest.json` first (append groups only, so atlas indices stay
   stable), then `npm run art`, which needs the pack. An object of the kind `stand` or
   `board` in `objects.json` becomes a thing (`stand:1`, its cells those that block); its art and size are a row of
   `KINDS` in `tools/map/generate.mjs`. A chest or a bookshelf is furniture of a room: a list
   of its layout in `interiors.json` (`chests`, `bookshelves`), with a sprite there that draws it; or, where houses share a layout, of one house: `furniture` of that house in
   `objects.json`, which the page then has to draw, as it does the draughts table. A fishing spot (town-8lk.1) is `{"kind":"fishingspot","cells":[[x,y]]}`: one or more cells side by
   side, each open ground in the town with `~` of `design.txt` to its north, south, west or east (not under the bridge); `"near"` may name the place
   it is said to be by. It becomes `fishing-spot:1`, `fishing-spot:2` and so on, stamps nothing on the map and blocks
   nothing. The page draws the picture `fishing-spot` on each of its cells.
   Every tree becomes a thing by itself (town-8lk.2). The fire pit (town-8lk.3) is `{"kind":"firepit","x":x,"y":y}`: one cell of open ground in the
   town, and one fire pit at most. It becomes `fire-pit:1`, blocks its cell and stamps nothing: the page draws it. A flower the design has on the cell is left out.
2. Run `npm run tile-classes`. It stops on an atlas group or map tile without a class, or an invalid
   sprite entry: classify them in `tools/tile-classes/classes.json` and run it again. If a collision
   rule changed in `tools/map/generate.mjs`, mirror it there (the tile-classes test checks they agree).
3. Run `npm run places` (it fails if a blocked cell is in no place and no ignored area) and fix
   `places.json` if needed. Commit the generated files.
   A change to rooms only (`data/map/interiors.json`, or a room's composite and group) needs no
   pack for the tables: `npm run art:interiors` updates `data/art/tables.json` from the layout.
   The atlas image itself still comes from `npm run art` on a machine with the pack, which must
   write the same tables.
4. Deploy. Staging's deploy then runs `npx convex run map:refresh`: it queues the new map for the
   world's engine, so players, conversations and history are kept, and with nothing changed it does
   nothing. Anyone standing on a cell that became blocked is moved to the nearest walkable cell of
   the area they are in, the town or a room, without being told. A stack goes to the nearest ground that
   can take it; soil on a cell that is no longer plain grass is gone, with its crop, and nobody is told.
   The refresh restarts the engine as it queues the map: right after a deploy the engine step in
   flight still runs the previous code, which would keep only the map fields it knows (it dropped
   the rooms when they first shipped), and a restarted engine applies the map on the new code.
