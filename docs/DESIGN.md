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
  Convex, the server version). Clicking or tapping a character opens their sheet (town-3fb.11): portrait, name, under it the trade they have, if any (town-3fb.21), an
  energy meter for players who rest and a hunger meter (full when well fed),
  all in the art pack's bar style with no numbers, what their body suffers from with how bad each is, or *Healthy*, the coins they hold now, their mood as a face and a word with what it is
  made of (plus or minus and a word or two each, two marks for what moves it a lot), under the word one line that says what life they are used to
  (town-eno.18), and what they are doing, with the tools on
  their belt. Under that are three
  tabs: Talk (the conversation they are in, or have left while the others go on, then the one before it), Deals (what they owe and are owed, and
  their trades) and About (six bars for what their body can still do, and their description). Clicking or tapping some things in the town
  opens a panel too (town-3fb.9, town-8lk.17; `PANELS` in `src/panels.ts` is the one table of them). A panel is of one thing, by its
  id, as there can be many of a kind, and is put together from parts (`PanelPart`), each of which answers one question: whose it is,
  how it is worn, its fire, what is in it, its fee, what is stored in it. So there is one for the stand, what the town buys today and
  what was sold; the notice board as it is written up; the bookshelf, its books and their price; the public house's chest, what each
  character has put away; a building site, its owner, how far it is and what was brought; every building, its owner and its wear, of a house how good a home it is (see How good a home is), or that it
  is abandoned; the campfire, the stove and the workbench; the salting and the pickling barrel, what is in them and what is in salt, with how long it still takes; the straw bed and the lean-to, their owner, who sleeps there and how much of the straw is left; the visiting merchant and the horse, what is for sale and what is left of it; and what stands in a building: the furnace, the anvil, the saw bench, the millstone, the oven, the fireplace, the counter, a bed,
  a chest, and a table with the food on it. A mined rock has one while it is rubble, and tilled soil shows the whole field it is in. The draughts table opens its board close up, over the middle of the page
  (see The draughts table). They are for watching only, and one panel is open at a time. On
  desktop it is at the right, as tall as what is in it and at most down to the footer (town-bdf), where all of a character's sheet under the name scrolls as one and the tabs stop at the top (town-vub).
  Talk is as in a messaging app instead (town-pr2, `src/components/NewestLast.tsx`): the newest message is at the bottom and what was said before
  floats up, with the conversation before above it all, and it scrolls by itself under the details. Those fold away while someone reads back, so
  that it has nearly the whole panel, and return at the newest message. What is said meanwhile moves nothing: a button counts it and leads there.
  On a phone (767 px wide or less) a sheet from the bottom, which for a character
  peeks up first and drags up for the rest, with the footer cut to music, a Credits button and the version. Gestures are
  as in Google Maps: one finger (or the mouse) pans, two fingers pinch to zoom, the wheel zooms, a
  double-tap zooms in, and a tap selects only when the town did not move. A pinch, on a phone or a
  trackpad, scales the town by exactly the fingers' ratio. Nothing outside the map ever shows: fully zoomed
  out, as the page opens, the town just fills the window (its whole width in a wide window, its whole
  height on a portrait phone), even after a resize; zoomed in, a tile is at most 96 px.
  The page stays up whatever fails (town-h8t). A request that the server fails leaves the last answer on screen and is asked for
  again after a second, then at twice the time, up to half a minute (`useSteadyQuery`, which all of the page asks with, never
  Convex's `useQuery`: that one throws). A canvas that has lost the graphics card, or that is no longer drawn, is made anew within
  ten seconds or so (`useTownPicture`). An error in a panel leaves the town, any other shows a message with a button to reload, and both
  are tried again after 15 seconds (`Boundary`). What went wrong is kept in the browser, and sent nowhere: `localStorage['town-trouble']`.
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
- **A character's name** is 1 to 24 letters, digits, spaces, `_` and `-`, and unlike every other character's, whatever the case. It can't be `town`, nor begin with `town ` or `-`: what the server says has commands in it
  (`town quit`) with names beside them, and a name must read neither as a command nor as an option of one (`validatePlayerName`).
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
| `look`, `look <thing>` / `who` | Where I am, the people, places and things in view, my own property wherever it is, and the ground about me (see Vision); contract 0.4.18: all there is to say about one of them |
| `character` | My own character: name, when I first joined, description, time in the town, and inner states, for now my hunger as a number and a word (see Hunger) |
| `move <x> <y>`, `move to <name>`, `stop` | Walk to a tile, or next to a person or place in view, or to a kind of thing in view (`move to berry bush`); the server finds the path. `stop` also stops eating |
| `eat <food>` | `eat berries`: eat at the berry bush within reach until full (see Berry bushes); `eat bread`: eat a bread, carried or within reach (see Oven and bread); `eat cooked fish`, or any other food: the same (contract 0.4.14; see Cooking and Foods); `eat berries` with picked ones at hand: some of those. Before contract 0.4.5, `eat` alone: berries |
| `grab [<kind>] [<count>]` | Contract 0.4.5: take from the stack within reach into my arms (see Carrying), or fill my buckets with `water` (see Water and barrels). A tool goes onto my belt (see Tools and the belt). Contract 0.4.18: with none of the kind on the ground in reach, take back what I put into an oven, a fire, a furnace or an anvil (see Foods). Contract 0.4.23: take up a piece of furniture of mine that is placed (see Furniture), or food off a table (see The table in a house) |
| `drop [<count>]`, `drop <tool>` | Contract 0.4.5: put what I carry on the ground where I stand (see Carrying); contract 0.4.18: a tool off my belt |
| `till [<count>]`, `till <direction>`, `till <x range> <y range>` | Contract 0.4.5: turn grass into soil of mine: `count` cells, one after another (0.4.17), the one next to me that way, or the cells of a box, `38-42 20-22` (0.4.18; see Fields) |
| `plant [<crop>]` | Contract 0.4.5: sow every bare cell of my field within reach (see Crops) |
| `water` | Contract 0.4.17: water the field within reach, anybody's, with the water I carry (see Crops) |
| `harvest` | Contract 0.4.5: reap what is ripe in my field within reach into my arms (see Crops) |
| `put [<kind>] [<count>]` | Contract 0.4.5: put what I carry into the thing within reach that takes it: water into a barrel, what is made of it into an oven, a stove, a fire, a furnace or an anvil (see Foods, and Mining and smithing), wood into a fire (0.4.14; see Fires), what a building site wants (0.4.18; see Building), and food on a table (0.4.23; see The table in a house) |
| `store` | Contract 0.4.10: list what is in my own store within reach, and how much it holds (see The store) |
| `deposit [<count>]` | Contract 0.4.10: put what I carry into my own store within reach (see The store) |
| `withdraw <kind> [<count>]` | Contract 0.4.10: take from my own store within reach into my arms (see The store) |
| `mill` | Contract 0.4.5: mill the wheat I carry into flour at the millstone within reach (see Milling) |
| `bake [<food>] [<count>]` | Contract 0.4.5: bake bread, or another food, at the oven within reach (see Oven and bread, and Foods) |
| `build <what> <x> <y>`, with `--confirm`; `build [<what>]` | Contract 0.4.18: ask what something would cover there; hold the ground for it; work on the site within reach (see Building) |
| `repair [<count>]` | Contract 0.4.18: repair the most worn thing within reach with what I carry (see Wear, repair and giving up) |
| `take down` | Contract 0.4.18: take down a building site, or what stands (see Wear, repair and giving up) |
| `equip <tool>`, `unequip <tool>` | Contract 0.4.18: hang a tool on my belt, or take it into my arms; from 0.4.35 `equip <tool> --swap <tool>` names the one that comes off for it (see Tools and the belt) |
| `make <what> [<count>]` | Contract 0.4.18: make a tool at a workbench, or forge a tool or other goods at an anvil (see Tools and the belt, and Mining and smithing). Contract 0.4.23: make a piece of furniture (see Furniture) |
| `place [<piece>]` | Contract 0.4.23: set the furniture I carry in its place in my own house, or in one whose owner lets me (see Furniture) |
| `mine [<count>]`, `smelt [<metal>] [<count>]` | Contract 0.4.18: mine the rock next to me; smelt ore at a furnace (see Mining and smithing) |
| `saw [<count>]` | Contract 0.4.18: saw the logs I carry into planks at a saw bench (see Mining and smithing) |
| `carry [<name>]`, `put down [bed]` | Contract 0.4.36: pick up someone within reach who has collapsed, and lay them down (`lift`, `layDown`; see The body); from 0.4.37 also in the bed beside me |
| `feed [<name>] [<food>]` | Contract 0.4.37: feed someone within reach who has collapsed (`feed`; see The body) |
| `gut [<count>]` | Contract 0.4.18: gut the raw fish I carry, all or so many, with a knife (see Cooking) |
| `pick [<count>]` | With the foods (`FOODS_CONTRACT`): pick berries off the bush within reach into the arms (see Berry bushes) |
| `rent [<kind>]` | Contract 0.4.17: pay for what is let within reach, for the rest of the town day, or a bed for the night; contract 0.4.18: which, where there are several (see Renting) |
| `price <coins>\|none` | Contract 0.4.18: say what others pay to use a thing of mine within reach, or let nobody in (see Renting) |
| `stock <count> <price>\|none` | Contract 0.4.18: put what I carry up for sale at a counter, at a price each, or take it off sale (see Counters) |
| `want <count> <kind> <price>\|none` | Contract 0.4.18: ask for goods at a counter, the coins for them set aside now, or call it off (see Counters) |
| `fish` | Contract 0.4.12: fish at the fishing spot I stand on (see Fishing) |
| `chop` | Contract 0.4.13: cut down the tree I am next to (see Trees and wood) |
| `cook [<food>] [<count>]` | Contract 0.4.14: cook all the raw fish I carry at the lit fire within reach (see Cooking), or a food made of what is in a fire or on the stove (see Foods) |
| `sell [<count>]` | Contract 0.4.10: sell what I carry to whatever buys within reach: whoever asks for it at a counter first, else the town (see The stand, and Counters) |
| `read`, `read map` | Contract 0.4.10: read the board within reach (see The board); contract 0.4.18: the map of the town in the public house (see The map on the wall) |
| `buy <book>`, `read <book>` | Contract 0.4.17: buy a book at the bookshelf within reach, and read one I have bought (see The bookshelf) |
| `buy <kind> [<count>]` | Contract 0.4.18: buy goods for sale at the counter within reach (see Counters) |
| `notice "<text>"\|remove` | Contract 0.4.18: put a notice of mine up on the board, or take it down (see The board) |
| `trade <name> <give> for <want>`, `trade accept\|decline [<name>]`, `trade cancel` | Contract 0.4.10: offer someone within reach a trade; answer an offer, naming whose when there are several; take back mine (see Trades). Contract 0.4.11: a side can be owed by a day (see Debts) |
| `pay <number>\|<name> [<count>]` | Contract 0.4.11: pay a debt of mine, all that is still owed or part of it, to who is owed within reach, or next to the board through the town (see Debts) |
| `allow <name> fields`, `disallow <name> fields` | Contract 0.4.21: let someone work my fields as I do, and take that back (see Working another's fields). `furniture` in place of `fields`: let them place furniture in my buildings (see Furniture in another's building) |
| `hire <name> to <work> <day> for <pay> [with\|without access]`, `hire cancel` | Contract 0.4.21: offer someone within reach a job; take the offer back (see Jobs) |
| `hire anyone to <work> <day> for <pay> [with\|without access]`, `hire cancel <number>`, `job take <number>` | Contract 0.4.24: put up a job on the board for anyone, next to it; take it down, from anywhere; take one of another's, next to the board (see Jobs on the board) |
| `job`, `job <number>`, `job take\|decline [<name>]`, `job started\|done\|accept\|keep [<number>]`, `job call off [<number>]` | Contract 0.4.21: my jobs, or one of them; answer an offer of one; say how it stands (see Jobs) |
| `change <number> [to <count> [<kind>]\|to "<words>"\|to nothing] [<day>] [for <pay>] [with\|without access]`, `agree [<number>]`, `keep [<number>]` | Contract 0.4.29: ask the other to change a job that is taken, or a debt, or let a debt go; agree to what they ask; leave it as it is, or take back what I asked (see Changing what was agreed) |
| `collect [<kind>] [<count>]` | Contract 0.4.11: take what the town keeps for me into my arms, next to the board (see Debts); contract 0.4.18: what waits for me at a counter (see Counters) |
| `sleep` | Contract 0.4.4: go to sleep where I stand, in the bed next to me if it is free; `stop` gets me up (see Day, night and rest) |
| `sit` | Contract 0.4.8: sit on the free chair nearest me, at the table within reach: the draughts table (see The draughts table), or one in a house, from 0.4.26 (see The table in a house); `stop` gets me up |
| `draughts [<name>]`, `draughts <move>`, `draughts pause\|draw\|resign` | Contract 0.4.8: ask someone to play draughts, or agree; play a move; pause, offer a draw, or give up (see The draughts table) |
| `door` | Contract 0.4.4: go through the door next to me, into a building's room or back out (see Rooms inside the buildings) |
| `stairs` | Contract 0.4.25: take the stairs next to me, up or down (see The floor above a workshop) |
| `pour tea` / `give <name>` | Contract 0.4.31: pour the tea I carry for those I talk with; give the wrapped gift I carry to someone within reach (see The visiting merchant) |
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

Each of these calls one function of the town module over HTTP (`POST /api/run/town/<function>`). They are registered in
`convex/town.ts`, and those that came with building are defined in `convex/api/`, a file for each area. Every one is approved by name in
`convex/publicFunctions.test.ts`, and `docs/design.test.ts` fails when one is missing here:

| Area | Functions |
| --- | --- |
| Coming, going and knowing oneself | `town:version`, `town:join`, `town:leaveWorld`, `town:heartbeat`, `town:character`, `town:look` |
| Events | `town:listen`, `town:log` |
| Moving, waiting and resting | `town:move`, `town:moveTo`, `town:stop`, `town:wait`, `town:door`, `town:stairs`, `town:sleep`, `town:sit`, `town:draughts` |
| Goods | `town:grab`, `town:drop`, `town:put`, `town:pick`, `town:store`, `town:deposit`, `town:withdraw`, `town:eat` |
| Fields and water | `town:till`, `town:plant`, `town:water`, `town:harvest`, `town:fish` |
| Making | `town:mill`, `town:bake`, `town:cook`, `town:chop`, `town:make`, `town:mine`, `town:smelt`, `town:saw`, `town:gut` |
| Building and tools | `town:build`, `town:repair`, `town:takeDown`, `town:equip`, `town:unequip` |
| The body | `town:lift`, `town:layDown`, `town:feed` |
| Coins | `town:sell`, `town:buy`, `town:rent`, `town:price`, `town:stock`, `town:want`, `town:trade`, `town:pay`, `town:collect`, `town:pour`, `town:give` |
| Working for others | `town:hire`, `town:job`, `town:change`, `town:answerChange`, `town:allow`, `town:disallow` |
| Reading | `town:read`, `town:notice`, `town:pinPlan` |
| Talking | `town:invite`, `town:accept`, `town:decline`, `town:reject`, `town:joinIn`, `town:welcome`, `town:say`, `town:leaveConversation`, `town:conversationMessages` |
| Memory | `town:remember`, `town:recall`, `town:dream`, `town:fold`, `town:commit`, `town:close`, `town:commitPlan`, `town:closeStep`, `town:plan` |

### Vision

A character is only told about what it can see, and can only name what it can see.

- Every place has a sight range in cells: `baseRange + rangePerHeight × height +
  rangePerWidth × √(footprint cells)`, measured to its nearest footprint cell. There are no size
  classes: a tall mill is seen from far off although it is small, a big forest further than its
  height alone allows, a flat lake by its size. Characters are seen within a range of their own,
  `playerRange`, 12 cells (what the formula gives for height 1 and one cell). The constants live
  in one place (`VISION` in `convex/constants.ts`) and `look` returns them.
- **Told by cells** (contract 0.4.18, town-zy8; `convex/aiTown/groundView.ts`). To a CLI that knows it, `look` says where all is by the
  cells it covers, `where`, and never how far off it is or which way: `(30, 16)`, or a shape, a range of rows and the columns in them,
  `16-17: 30-32` (`cells.ts`). A refusal points in the same way: "Nearest: a berry bush at 16-17: 30-32 (rows y: columns x)." The words in brackets say how a shape is read,
  once in a reply, after the first (`keyed`). An older
  CLI goes on being told distance, direction, `nearest` and `near`: where this page has them, and refusals such as "Nearest: a stand 4 cells north, by the copse.", they are what that one is told. What is in view, and in which order, is the same for both.
  - **People, things and places** have `where`, and `inReach` when they are; a thing has a `name` where it is not called by its kind
    ("your field", "Bram's workbench"). A place that is a building has all its cells; of ground, water, woods and rock, which run on, those within
    12 cells are told, or, with none so near, the nearest cell and `far: true`. The stops of a road have `where` too, and so have events that
    happen at a spot.
  - **`mine`** is always there, wherever the character is: each of their fields and buildings, `{ what, where }`, and never how it stands. What is in a room is
    "inside Bram's house".
  - **The ground about them**, out in the town: `water` and `trees`, the cells of each, and `open`, up to four rectangles of open ground, the largest
    first, in any of which a building of 5 × 6 fits with the strip round it. In a room there is `room` instead, a sentence that names it and the cell its door leads out to.
  - **`look <thing>`** (argument `about`; `about.ts`) answers with `about` too, `{ name, where, text }`: what it is, every cell of it, and how it stands if they see it. They can
    ask about anything in view, their own property wherever it is, and any place in the town. An older CLI is refused.
- `look` lists the characters in view (nearest first) and the places in view (nearest first). Each
  has a name, what it is and where it is; places have a description,
  except where a road in view leads (below).
- **Roads are quicker** (town-yw4, `ROAD_SPEED` in `data/characterList.ts`): on a road or a bridge people walk 1.25 times as fast as
  on other ground, half of each step at the pace of either cell. `movement.ts:findRoute` (A*) takes the way that is quickest, not
  shortest, so walks keep to the roads that lead there and cut across where that is quicker. Where a walk ends (`move to`, the
  middle where two meet) goes by the number of steps, roads or not. The merchant walks by their own rules (`merchantVisit.ts`).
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
  the public house, the lake, Rosa."). `move <x> <y>` works anywhere. If the cell can't be reached, or is off the map, and the same two
  numbers the other way round are a cell that can be walked to or one of a place or a thing, a CLI on contract 0.4.18 is told so, in `hint` or in the refusal: "Did you mean
  (30, 16)? Cells are written (x, y); a shape's rows are y."
- `move to <name>`: being at a place (or person) means standing on it or right next to it (8
  neighbours). Already there: no move, "You're already at the cave." Otherwise the open spot on
  or next to it that is shortest to walk to, measured in steps of one cell east, west, north or south over cells
  without an object tile; other players block only as destinations); a spot 2 cells out only when
  it saves more than 3 steps. A stand is used only from in front (see The stand), so `move to stand` ends
  in the row south of it, and next to it elsewhere is not yet there. To a CLI on contract 0.4.18 a building is gone to by its door, to the cells in front of it, where `door` works. Moves read "Walking to the lake (25, 33) from (8, 39)." and arrival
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
- **What the map and players put up** is told by its kind, from one table (`TELLERS` in `convex/aiTown/tellers.ts`; see How a building is added):
  a kind that has no row there, and is not told by `thingsInView` itself, is told to nobody. From which contract a kind is told, and as what to an
  older CLI, is a row of `TOLD` (`toldKinds.ts`): to one from before the stove it is a fire pit, a millstone is a windmill, and a building is nothing.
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
  of starving (see Feelings and mood), and starvation rises, from which they collapse and then die (see The body).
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

### The body

Every CLI player on contract 0.4.15 or later has a body (town-0jt.5; `convex/aiTown/body.ts`, plain rules without the engine; `Player.tickBody` steps it). It
takes the place of the health meter there was until 0.48.0. Built-in characters have none, as they have no hunger, and don't die. All numbers are trial values, in `body.ts`.

- **Conditions.** What someone suffers from, each with a severity from 0 to 100, stored, and a stage, told: *minor*, *moderate* (from 30), *severe* (60) and *extreme* (85); better again only 5 below each. One may be in a place on the body (`where`).
  A new kind is a row of `CONDITIONS`: what it comes from, whether it kills, what each stage takes, and its words.

  | Condition | Rises | Falls | Kills |
  | --- | --- | --- | --- |
  | starvation | on an empty stomach, awake or asleep: severe after 67 minutes of it, extreme after 95, when they collapse, the end after 112 | once they have eaten, as fast | yes |
  | hypothermia | below 10 °C once they are cold: in the open by day from warm, moderate after 20 minutes, severe after 30, extreme after 40, the end after 60 | where one gets warm (above 10 °C), 2.5 a minute | yes |
  | frostbite, in the hands or the feet | while hypothermia is severe or worse; it starts at moderate | heals in 1 town day from moderate, 4 from severe, 8 at its worst; 1.25 times as fast on a straw bed, 1.5 in a bed, and 2 in a bed in a room with a fire lit (`restOf`) | no |
  | exhaustion, wasting, scurvy, bad stomach | while carbs, protein, vitamins or fibre is not covered (see Nutrition), 12 a town day: moderate after two and a half, extreme after seven, the end after some eight | at the same speed once it is, however ill they are | wasting and scurvy |

- **Six functions**, each 100 in someone healthy: consciousness, strength, moving, circulation, digestion and healing. Every stage of every condition takes something from some of them, and what two take is added up; little energy takes from
  consciousness too. What someone can do follows from them alone:

  | Function | Below | Then |
  | --- | --- | --- |
  | strength | 50 | no felling, mining, building or carrying of anyone (`tooWeak`), and such work under way ends |
  | moving | 100 | they walk that much slower, at 30% at least |
  | moving | 30 | they get no farther than the nearest building (`lame.ts`) |
  | consciousness | 30 | they collapse |
  | consciousness | 100, by what conditions take of it | their energy runs down faster, up to three times as fast (`tiresBy`) |
  | circulation | 100 | they get cold sooner, four times as fast at most (`coolsBy`) |
  | digestion | 100 | a meal fills them that much less (`digests`) |
  | healing | 100 | frostbite heals that much slower, and not at all at 0 |

  Wasting alone also takes from what their arms hold: three quarters, half and a quarter of each limit (`armsHold`), which every command goes by.

- **The word for their health** goes by it too: *healthy* with nothing at moderate or worse, *weak*, and *dying* with one that kills at extreme, or collapsed. It is all that a CLI before contract 0.4.36 is told of it (`health` events, `me.needs.health`,
  `character`), and it stands on the You line of later ones.
- **Out of the town** it all stands still: it is saved on the character, and is there as they come back.
- **Told.** From contract 0.4.36, by a `condition` event as one starts, changes its stage or is gone, with what it comes from and what it does, and never what to do about it. Getting worse wakes a sleeper. `look` has `conditions` in `me.needs`, as a wake has,
  and `character` has them: each a `name`, `stage`, `from` and `text`. Never a severity or a function. Nobody else is told them, but the page's card shows them, and the functions as bars.
- **Collapsing.** Too little consciousness, or no energy left, and they fall where they are (`collapsed`): walk, work, meal and offers end, and a conversation goes on. Lying there they rest as on the ground, and in a bed as in a bed. They are told what it comes from, hunger, the cold or exhaustion (`of`). Until they come round, by themselves, when
  consciousness is back, they can look, listen and speak (`invite`, `accept`, `say`), and every other command is refused with the reason. Whoever could see it is told that they collapsed and where, and that they came round (`collapseSeen`). Someone who has collapsed is not taken out of the town for being idle.
  Nothing can be taken from them, and no trade made with them. A player on a CLI before contract 0.4.15 has no body, and falls asleep at 0 energy as before.
- **Carrying** (`lifting.ts`, `api/lifting.ts`). `lift`: anyone beside them with empty arms, on their feet and strong enough, picks up someone who has collapsed (`carry` among the person's `actions`), and walks at half their speed. Their hands are full until `layDown`, which lays the
  other on the nearest free cell, or, with `bed`, in the bed beside them (`bedToLayIn`): the carrier's own, the other's, or one that is for anyone, as in an abandoned house (the public house has none). Never one with a price on it, whoever's it is, nor a stranger's, nor one that is taken. They lie in it
  (`collapsed.bed`), and nobody else can have it, until they are picked up or come round, and then stand beside it. Someone who collapses asleep in a bed stays in it. Whoever is carried is where their carrier is, through doors too (`settleLifting`, each step), and is let down when either comes round, collapses, sleeps, dies or leaves. The one carried is told (`lifted`), with where they were laid (`bed`, `where`).
- **Feeding** (`feeding.ts`). `feed`: anyone beside someone who has collapsed feeds them one of a food, out of their own arms, or else of what the other carries (`feed` among the person's `actions`). It is eaten at once and is a meal in every way: it fills, leaves its feeling and wears. They alone are told,
  by whom and what (`fed`). Nobody on their feet is fed. Starvation falls once they have eaten, and under extreme they come round. It is the one way back for someone whom hunger alone has down; unfed they die when they would have anyway.
- **Being ill.** Someone with a condition at moderate or worse may lie in a bed by day, tired or not (`maySleep`), and stays until no condition is as bad, or they get up; from nightfall on it is a night as any (`sleep.liesIn`). The worst that they have weighs on their mood, and so does having collapsed;
  being looked after lifts both who was and who did it (see Feelings and mood). Who lies in a bed with frostbite is told that it helps, not by how much.
- **Dying.** With a condition that kills at 100, or no consciousness left, the player dies in that tick.
  `die` (`dying.ts`) is the one place that applies it, and `happenings.ts` has what follows. It is the same player, in the town throughout:

  | What | On dying |
  | --- | --- |
  | position | an open spot of the town chosen as for one who joins (`arrivalSpot` in `entrance.ts`), out of any house |
  | hunger, company, energy, body, mood | what a character entering for the first time has (`newcomerStats` in `newcomer.ts`, which `join` uses too): hunger full and nothing the matter with the body, company somewhere from 60 to 100, the energy of the time of day (see Day, night and rest), mood neutral. But what they are used to stays (`moodAfterDeath`), and the `died` text says so (see What a character is used to) |
  | feelings | none, timed or held. No `mood` event follows: the `died` text says it. A conversation that dying ends leaves them no good talk; the others in it have theirs. There is no feeling of having died |
  | sleep | awake; the bed is free |
  | carried goods, and the tools on the belt | on the ground where they died, as of one who falls asleep; water is spilled |
  | coins | 0, in a chapter or not: they are nowhere. The board shows it from its next writing |
  | walk, wait, work, meal | over. What was put into an oven stays in it; raw fish on the fire is dropped with the rest |
  | seat | given up; a game of draughts is lost |
  | conversation, invites, someone on the way into a conversation | over, with the reason *died*. A conversation of three goes on without them |
  | offers, either way | over, with the reason *died* |
  | name, look, persona, memories, whom they know, store, what they own and have at counters, what is kept at the board, debts either way, time in the town, and how worn what they are told is (`habituation`) | as they were |

- **Who is told.** The player, first of all that follows from it, by a `died` event (`position`, `coins` lost, `dropped`, `talking` when they were in a conversation, `text`). It always wakes them.
  Whoever is awake and saw them where they died: `deathSeen`, "Bo died.", which wakes one who waits, stands or walks. The others in
  a conversation or an offer with them: that it is over, and why.
- **A command sent just before** is planned against someone alive and taken in by the engine after; it is refused by what is so then
  ("There's nothing that buys within reach."), and told with `notDone`.
- **Older CLIs.** A player has a body only while their CLI asks for contract 0.4.15 or later (inputs `startHealth` and `stopHealth`, as they
  join or listen). On an older one it neither moves nor is told, and they can't die; what it was is kept on the character for
  when they come back with a newer one. They are not told that someone died, but a conversation with them ends as others do, and an offer "is over: Bo died."
- **The log** has `death` and `unwell`, and the report counts them (see The town's log).
- For development: `npx convex run testing:setCondition '{"name":"Sam","kind":"hypothermia","severity":70}'` (`where`: `hands` or `feet`, for frostbite; 0 takes it away).
- **As it went live**, someone with less than full health got starvation at the stage that goes with it, no worse than severe (`bodyFromHealth`), so that nobody died of the change.

### The cold

While a hard winter is on (see A hard winter, under the board; `Winter.begun` and not `over`), it is really cold and every player with a body has a meter for warmth (town-eno.39; `convex/aiTown/cold.ts`, and
`winterWork.ts` for what the engine does). The rest of the time it is mild everywhere (`MILD`: 24 °C in the open by day and 18 in the dark, and nowhere colder than that), nobody has the meter, and nothing comes of the temperature. All numbers are trial values, in `cold.ts`.

- **Temperature** in a winter, by day and in the dark (evening and night), follows from what is over someone and which fires burn (`DEGREES`):

  | Where | By day | In the dark |
  | --- | --- | --- |
  | in the open | 0 °C | -15 °C |
  | asleep in a lean-to | 5 | -10 |
  | by a lit campfire | 10 | -5 |
  | asleep in a lean-to by a lit campfire | 15 | 0 |
  | in a building with no fire lit | 10 | -5 |
  | in the public house with its stove lit | 10 | 8 |
  | in the public house while it is run-down, stove lit or not | 10 | -5 |
  | in any other building with a fire lit, on either floor | 18 | 18 |

- **Warmth** is a meter like the needs: 100 to 0, with the bands *warm*, *cold* (at 50 or below) and *freezing* (at 25 or below), better again only at 60 and 35. Below 10 °C it falls by 0.375 a minute for each degree;
  above 10 °C it rises by 10 a minute; at 10 °C it stands still. From full, in the open by day, one is cold after 13 minutes and freezing after 20. In the public house with its stove lit it goes to 45 and no
  further: no longer freezing, but cold. Out of the town it stands still. It is worked out for everyone at most once a second of game time.
- **What it does.** Cold: all timed work takes a quarter longer, and the feeling *Cold* lowers the mood. Freezing: work takes half as long again, and the
  feeling *Freezing* lowers the mood a lot. From cold on, where it is below 10 °C, hypothermia rises (see The body).
- **Told** at each change of band, by a `warmth` event with a `text` (from contract 0.4.15). Getting worse wakes a sleeper. `look` has `me.temperature`: `{ here, outside, text }` (outside a winter from contract 0.4.33), and the word in `me.needs.warmth`
  (during a conversation only cold or freezing); `character` has `warmth: { state }`. Nobody is told the meter.
- **What stops.** The time of the soil stands still (`soilTime`: rows of soil are dated by the town's clock less `clock.still`), so crops neither grow, dry out nor wither, and go on afterwards from where they were. Tilling, planting,
  watering and fishing are refused (`frozen`), and end if under way as the winter comes. Ripe crops can be harvested and trees felled. Berry bushes are bare until it is over, and then have their berries again.
- **Dying in it**, of the cold, of hunger or of both, is for the rest of the chapter. As someone is dying everyone awake in the town is told who and where; as someone dies, everyone (`winterNews`). They leave the town, what they
  carried lies where they died, and what they built counts as unused for long at once, so that others can take it over. Their character has `gone` (`{ chapter, day, of }`): `join` and every other command is refused with when they died, of what, and that
  they can come back in the next chapter; `look` and `character` say so in `gone`. A host can let one back: `testing:letBack '{"name":"Ada"}'`.
- **On the page** (`src/components/`): the card of the time of day has a line with the temperature, out in the town or in the building that is open (`TownClock.tsx`; it then stays, beside the building's panel; on a phone the card is small, beside the page's title, without the word "outside" or "inside"), and a character's sheet a third
  meter, warmth, with a mark where cold and where freezing begins and the colour of the word (`NeedMeter.tsx`). The thermometer is our own pixels (`Thermometer.tsx`). The page is sent `world.winter` only while it is on.
- **The town in snow** (`src/winterLook.ts`): while a winter is on the page draws the same map with the pack's winter pieces in the places of the others: snow, packed snow on the roads, ice and a frozen waterfall with no shoreline that moves and no
  ripples of fishing spots, snowy and bare trees, snowy bushes, rocks and stumps, tufts for flowers, frozen soil, all of it in one look, and snow on the roofs of the buildings that stand, abandoned or not. A light blue lies over it all (`Frost`, `Sky.tsx`), under the night's dark. A building site, a room, a lean-to, the
  stand, the board, the bridge and what grows in a field look as they always do. It comes and goes by itself with `isCold`.
- For development, `testing:setWarmth '{"name":"Sam","value":30}'` sets a player's warmth while a winter is on.

### Day, night and rest

Epic town-4rn (decisions town-4rn.1 to .4, the page and CLI town-4rn.8; contract 0.4.4): the
clock, energy, sleep on the ground and in beds, rooms inside the buildings, and how the CLI and the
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
  down, in the pose of someone who collapsed (the z's tell the two apart, in a bed too); someone carried lies on the raised arms of whoever carries them. A sleeper can be tapped like anyone. A character's sheet
  always says the one thing they are doing ("Asleep in a bed", "Walking to the copse", "Talking
  with Rowan", "Standing around in the public house"): the order and cases are the server's
  `activityIn` (`convex/aiTown/commitment.ts`), the list the CLI's "You are:" line reads, told
  about someone else; `src/doing.ts` adds the page's wording and the room. The sheet shows a meter per need
  (`NEED_METERS` in `src/components/NeedMeter.tsx`): energy for players who rest, then hunger. Below them is what their body suffers from (see The body), and the word for
  their mood (see Feelings and mood).
- **In the CLI** (0.11.0). `town sleep` and `town door`; `town stop` gets a sleeper up. The You
  line says tired or exhausted and, in a room, which building; status shows the time of day and,
  indoors, leaves the town's map size out. `Next:` offers `town door` at a door and `town sleep`
  once tired. `town door` then shows who and what is in view on the other side. `look` tells a
  sleeper whether `town stop` works (`me.canGetUp`).

- **The clock** (`convex/aiTown/clock.ts`). The town has one clock, on game time: it stands still
  while the town is paused or empty. A day is 60 game-minutes: morning 14, afternoon 14, evening 12,
  night 20 (`PHASES`, the one table of the day). A new world, and a world from before the clock,
  starts at the first morning. Players are told the time of day as a word, never a number: `look`
  has `time: { phase }`. When it changes, every CLI player in the town who is awake is told (a
  `timeOfDay` event: "It is evening.", "Night has fallen."; on each morning of a chapter, more: see The board); it wakes a player who is doing little,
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
  to a free bed that is theirs to use, `sleep` is in that bed (see Homes). A sleeper can't move, eat, wait, talk, invite, accept or join, and each refusal
  says so and how to wake ("You are asleep and can't move. town stop wakes you."). Nobody can
  invite them ("Your invite to Tess wasn't sent: Tess is asleep."), and nobody can wake them yet.
  They notice nothing: no one coming into view, no speech, not the time of day. Pending invites
  to or from them close with the reason *asleep*. What a sleeper can do is go over their fading
  memories (`dream`, contract 0.4.9; see Memory).
- **Waking.** By themselves when energy is full (`wokeUp`, reason *rested*; from tired that is 17
  game-minutes in a bed, and a bed's sleeper who is rested at night sleeps on until morning, `sleepsOn`) or when they become
  starving (*hungry*), told with the time of day they wake to. `stop` gets them up at any time,
  untold. A guest who has slept out the night they paid for has had it (see Homes). A sleeper who is already starving sleeps on, whatever their hunger, until a condition of theirs gets worse or they
  die of it (see The body): the first wakes them as starving does.
- **Falling asleep.** At 0 energy a player collapses (see The body) and is asleep where they lie; one without a body falls asleep where they stand (`fellAsleep`): their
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
- For a host, to clear the whole town: `npx convex run testing:startAgain '{"confirm":"clear the town"}'` (town-3fb). A
  new edition of the town does the same by itself; what goes and what stays is under Editions, and starting again, in section 3.
- For development: `npx convex run testing:setEnergy '{"name":"Sam","value":26}'` (0: asleep at
  the next tick) and `npx convex run testing:setClock '{"phase":"night"}'`.

### Nutrition

What people eat counts, and not only how much (town-0jt.7; `nutrients.ts`), so that nobody gets through a winter on potatoes, and people who grow, catch and cook need each other. **Only in a chapter that began with it**:
every chapter started since server 0.50.0 (`nutrition` of the chapter, `hasNutrition`). One that was running goes on without it to its end. All numbers are for trial.

- **Four nutrients**: carbs, protein, fibre and vitamins. What each food carries, and what food is made of, is one table, `CARRIES`:

  | | Carbs | Protein | Fibre | Vitamins |
  | --- | --- | --- | --- | --- |
  | potato, baked potato | yes | | | |
  | wheat, flour, bread | yes | | yes | |
  | beans | | yes | yes | |
  | pumpkin, pumpkin soup, cabbage, pickled cabbage, berries | | | yes | yes |
  | fish: raw, gutted, salted, cooked | | yes | | yes |
  | fish stew | yes | yes | | yes |
  | blueberry muffin, pumpkin pie | yes | | yes | yes |
  | fish tacos, bean hotpot | yes | yes | yes | yes |
  | what the merchant sells to eat or drink | | | | |

- **Covered.** A meal covers what it carries for 2 town days from when it is eaten, however much was left (`COVERS_MS`, `covered` of the body). Everyone has all four covered as the chapter begins, as they first come into the town, and after dying.
- **Not covered**, each has a condition of its own rise, and fall again once it is (see The body). Someone who eats nothing but potatoes dies on the eleventh day; someone who gets all four every other day stays well (`nutrition.test.ts` plays both through a winter).
  It gets worse without waking a sleeper. Who dies of it is told what of, and the winter's list of the dead says so.
- **Well fed**, with all four covered, is a feeling (see Feelings and mood).
- **Told**, from contract 0.4.38: `carries` beside every food wherever it is named with its count (in the arms, in a store, at a counter and the stand), "carries carbs and fibre" or "no nutrients", in every chapter; `nutrition` in `character` and on look's `me`, in a chapter that has it:
  each nutrient `covered` or not, with how long someone has gone `without`, and one `text`. The farming and the cooking book say what each crop and recipe carries. Which condition comes of what is told with the condition, and not before.

### Feelings and mood

A CLI player's mood (`mood.ts`, town-eno.2) comes of their feelings, what has happened to them
lately, and of what life they are used to (town-eno.20). It is told as one of five words, miserable, low, neutral, content or happy, never as the number
behind it. **It changes how long timed work takes** (see Mood and the speed of work), and, where good days count, their score (see The chapter), and nothing else: not needs, walking,
what can be done or what others see.
It replaces the probe (town-eno.1), one number that things moved and that drifted back.

- **A feeling** has a kind (its cause), a strength that lifts or lowers mood, and either a time it lasts
  or a condition it is held under. It has its full strength until it ends, all at once. A player holds
  at most one of each kind: the same thing again starts its time afresh and adds nothing. Different
  kinds stand side by side, each for its own time, so a lift does not remove a drop. Kinds with the same `oneOf`
  take each other's place: the last to start is held.
- **The table** is `FEELINGS`; a new source is a row. **The numbers are interim**, for town-eno.4 to set,
  and lean to the negative on purpose:

  | Kind | From | Strength | Lasts |
  | --- | --- | --- | --- |
  | `sleptOnGround` | a sleep slept out on the ground | -20 | one town day |
  | `malnourished`, told as starving | hunger | -55 | while starving |
  | `freezing`, `cold` | warmth, in a hard winter | -55, -15 | while freezing, or cold |
  | `ill`, `veryIll`, `gravelyIll` | the worst that their body suffers from, at moderate, severe or extreme (this and the next two: town-0jt.6) | -35, -55, -80 | while it is |
  | `collapsed` | they came round after having collapsed | -30 | one town day |
  | `rescued`, `helped` | laid in a bed, brought indoors or fed while they could do nothing, naming all who did; and having done that for someone, once a day | +10 | one town day |
  | `veryLonely` | company | -25 | while very lonely |
  | `lonely` | company | -15 | while lonely (`veryLonely` takes its place) |
  | `goodTalk` | a conversation they took part in is over | +5 | a quarter of a town day |
  | `sleptInBed` | a sleep slept out in a bed | +10 | one town day |
  | `sleptByFire` | a sleep slept out near a fire that burns, on the ground or in a bed (see Fires) | +10 | one town day |
  | `plainHome`, `comfortableHome`, `fineHome` | a sleep slept out in a bed of such a home, one at a time (see How good a home is; town-eno.27) | +5, +10, +15 | one town day |
  | `ateBread` | a bread eaten | +10 | one town day |
  | `ateCookedFish` | a cooked fish eaten (town-8lk.4) | +5 | one town day |
  | `ateBakedPotato` | a baked potato eaten (this and the next: town-eno.9) | +5 | one town day |
  | `atePumpkinSoup`, `ateFishTacos` | one of either eaten | +10 | one town day |
  | `ateFishStew`, `ateBlueberryMuffin`, `atePumpkinPie`, `ateBeanHotpot` | one of them eaten; no meal lifts more than 10 (town-0jt.7; up to 20 before) | +10 | one town day |
  | `atePickledCabbage` | some pickled cabbage eaten | +5 | one town day |
  | `wellFed` | all four nutrients (see Nutrition) | +10 | while all are covered |
  | `wonAtDraughts` | a game of draughts won, one for each opponent (town-7lw.5) | +5 | one town day |
  | `lostAtDraughts` | a game of draughts lost, one for each opponent (town-7lw.5) | -5 | one town day |
  | `sharedMeal` | a meal shared with others in a conversation (town-eno.25) | +5 | one town day |
  | `ateRockCandy`, `ateLollipop`, `ateChocolate`, `ateCandyCane` | one of the merchant's candies eaten (this and the next: town-3fb.20) | +5 | one town day |
  | `sharedTea`, `gaveGift`, `gotGift` | a pot of tea shared; a wrapped gift given, or got. Of all the treats still felt only the strongest counts | +10 | one town day |

  Berries leave none, and so does a bread cut short, or a sleep ended by hunger or by choice.
- **Mood** goes towards what those strengths add up to, less the zero point (see What a character is used to), and covers half of the
  way in a town day (town-eno.20). Its `height` above zero gives the word: low from -15, miserable from -35, content from 15 and
  happy from 35; back towards neutral the word changes only at -8, -28, 8 and 28. Happy
  takes several lifts at once: the feelings of different foods add up, and so do those of beating several people at draughts. One thing that happens
  seldom changes the word by itself: a single night on the ground takes someone new to -10.
- **The wear of foods** (town-eno.3, `convex/aiTown/foodWear.ts`). A food eaten again and again lifts the spirits less. Each food has a level of its
  own: its feeling is full, then two thirds, then one third, then nothing. Eating it moves it one step on, and each town day in which it is not
  eaten one step back; the day that begins with the meal is one in which it was. So bread once a town day does nothing from the fourth on, and bread every other day is
  always as good as the first. Eaten again while its feeling lasts, the feeling goes on as it was, neither stronger nor longer, and the food wears all the same.
  Hunger is filled as ever. It holds for every food that leaves a feeling. It is told with the meal, in place of the feeling's sentence:
  "You've had a lot of bread lately, and it lifts your spirits less.", or "…, and it does nothing for your spirits." ("they" of a food that is several, such as fish tacos); never in numbers, nor what
  would do more. The event has `worn` (`less` or `nothing`) and `wornText`; a CLI from before is told of the meal alone. The level is `foodWear` in
  the player's mood, and what a feeling has left of its strength is its `share`. So it goes by the player's game time, stands still while they are out of the town, is
  saved with the character, goes on from one chapter to the next, and is cleared with their feelings when they die or everything is forgotten.
- **A shared meal** (town-eno.25, `Conversation.mealEaten`). Two or more who each finish a meal while they talk in one conversation, within a quarter of a town day of each
  other (`SHARED_MEAL_WITHIN`), have shared it: any food eaten up, or berries at a bush until full or until it is bare. Each is told by a `feeling` event with whom: "You shared a meal with
  Clover and Rowan: it lifts your mood a little." There is one such lift at a time, however many meals or people. A further meal starts its day afresh, and is told only when someone is among them
  whom they had not been told of in that conversation. The conversation keeps who ate when (`meals`), so it holds for that conversation alone, and those who have left it no longer count. It wears off no
  other way than by its time: sharing often makes it no weaker, and the food's own feeling and its wear are as ever. Built-in characters do not eat, so nobody shares a meal with them.
- **A good talk** starts for a player when a conversation is over for them: it ends, for whatever reason,
  or they leave it while it goes on (a group, or the other still replying). They must have been talking
  in it, not only invited or on the way over, and someone must have spoken while they were.
  Who dies in one has none of it (see The body).
- **Time** is game time, so feelings stand still while the town is stopped. They are saved with the
  character, with the time left, and are there when they next join. As with the needs, what is saved is
  the state before the step they leave in, so a talk that ends by leaving the town leaves the one who
  left nothing. A mood saved by the probe (`{ value }`) loads as neutral with no feelings, and one from before town-eno.20, with no
  `height`, is where its feelings had it, so nobody's word changed as that went live.
- **What is told** is what the probe told. The event that tells of a meal of bread or a waking ends with one
  more sentence, also alone in `moodText`: "The bread lifted your spirits.", "Sleeping in a bed has lifted
  your spirits.", "Sleeping on the ground has lowered your spirits." The other feelings have no sentence
  of their own: they only move mood. A change of word, either way, is an event `mood` with `state`
  and `text` ("You feel low."), at most one a step. Going down it can wake a player who is waiting, as a
  need getting worse does; going up it wakes nobody; no word is a break-through. Nothing told ever says
  what would lift it, or where. `wait` cannot wait on it. Showing the feelings is town-eno.5.
- **Who is told.** Only the player: `character` has `mood: { state }`, and `me.needs` and wakes carry
  `mood`, except during a conversation (`hunger` is told in one too, once it is not fine, as one can eat there). The spectator page shows the word on the character's sheet.
- **Older CLIs.** A player has a mood once their CLI asks for contract 0.4.6, when it joins or first
  listens (input `startMood`); an older one is told nothing of it. Built-in characters have none.
- For a host: `npx convex run testing:setFeeling '{"name":"Sam","kind":"sleptOnGround"}'` gives a feeling, or
  starts it afresh (`"left"`: the game time it has left, in ms), and `testing:clearFeelings
  '{"name":"Sam"}'` takes them all away. One held under a condition is not given but follows its need
  (`setHunger`, `setSocial`), and comes back after a clear while that holds. `testing:setStandard '{"name":"Sam","standard":54,"settled":true}'`
  sets what they are used to, and `settled` puts their mood at once where it is going.

#### What a character is used to

A character gets used to living well (town-eno.20): each has one `standard`, a number that goes after how they live now, and half of it is
the zero point of their mood. Every feeling keeps its strength, and all the words move up together: used to 70, their zero is 35, content starts at 50
and happy at 70. All of this is in `mood.ts`, and every number is a trial value.

- **How they live now** is what their feelings of food, sleep and home add up to, those whose row in `FEELINGS` says `living`, and never less than nothing.
  Company, a good talk, a shared meal and draughts move mood alone, so nobody gets used to them. A new feeling counts only if its row says so.
- **Up**, only while they are content or happy, and never above how they live now: 15% of the gap in a town day from a height of 20 on, and in
  proportion less down to none at 8. So who starts badly does not get used to what they do not enjoy.
- **Down**, whenever they live worse than they are used to: 7% of the gap in a town day, 12% while low or miserable.
- **How it comes out**, in town days (`usedTo.test.ts`): a bed and simple food (20) makes a newcomer content by day 3, and keeps them so; the finest life (70) makes them happy by
  day 2, and keeps them so. One bad night in it costs some five days of being happy. Who falls from it to the simple life is neutral, and used to that after some thirty days.
- **It lasts**: it stands still while they are out of the town or the town is stopped, is saved with the character's mood, and a death leaves it as it is, so
  that dying is no way to feel better. Someone new is used to nothing, and so was everyone as it went live.
- **Told in words**, one of four (`USED_TO`): used to little, to a simple life from a zero point of 5, to a good life from 15, to a fine life from 27, and back 2 lower.
  From `USED_TO_CONTRACT` on, `usedTo` (`state` and `text`) is on `me` in `look` and in `character`, beside the feelings and, as they are, not during a
  conversation. As it changes the player is told once, by the event `usedTo`: "You have got used to a good life.", or, on the way down, "You have got used to
  a simpler life." It wakes nobody. The `died` text ends with what they are still used to. No number is told, nor a remedy.
- **An older CLI** is told the word for their mood, which goes by all of this, and nothing else of it. Nobody else is told anything; the spectator page has the line under the word.

#### What a player is told

From contract 0.4.7 (town-eno.5) a player is told each feeling: its cause, its effect and how long it
lasts, in words. A CLI on 0.4.6 is still told what is described above, and no more. No number is ever
told, neither a strength nor a time left, and nothing told names a remedy, a place, a thing or a better
choice.

- **A feeling in words** (`feelingView`) is `{ id, cause, effect, lasts, text }`: "Slept on the ground: lowers
  your mood somewhat, for about a day." The cause and the sentence for its start are in its row of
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
- **The word changing** is told by the word alone, "You feel low.": mood moves slowly, so no one feeling is the reason (town-eno.20). A feeling that ends is not told.
- **Waking.** An event `feeling` counts as a need getting worse does, if it lowers mood; one that lifts it
  wakes nobody, nor does one that leaves mood no lower (lonely after very lonely). A band event and its
  feeling are saved in one step, so they are one wake; the word may change later, and going down can wake them again.
- **Company** is still sent as a need, `social`, to every CLI; one that shows feelings can leave it out there.

#### Mood and the speed of work

In a chapter won by good days, and after it until another starts, mood changes nothing here, and nothing is said of it: the happy would earn faster and
pull further ahead (town-eno.15; `moodSpeedsWork`). A job begun before keeps its pace, and the books leave out their sentence on spirits. Otherwise:

A player's mood changes how long their timed work takes (town-eno.8; `WORK_SPEED` in `convex/aiTown/workSpeed.ts`).

| Mood | Time work takes | Told as it starts | Told of a sleep, on waking |
| --- | --- | --- | --- |
| happy | three quarters | "You're in high spirits and the work flies." | "You were in high spirits and rest came very quickly." |
| content | seven eighths | "You're in good spirits and the work goes quickly." | "You were in good spirits and rest came quickly." |
| neutral | as it is | nothing | nothing |
| low | one and an eighth | "Your spirits are low and the work goes slowly." | "Your spirits were low and rest came slowly." |
| miserable | one and a quarter | "You feel miserable and the work drags." | "You were miserable and rest came very slowly." |

- **The work** is every kind that has a row in `WORKS` (see How timed work is added), of fishing the wait for each fish, its shortest
  and longest among them; and sleeping. The times given for these elsewhere on this page are those of a neutral mood and bare hands.
  A tool on the belt makes some of them shorter again, whatever the mood (see Tools and the belt), and so does a trade of one's own (see Trades of one's own). Work added later is changed too, unless its story says otherwise.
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
- **One function**, `workTime(ms, { spirits, speed })`, says how long a piece of work takes in a job: `spirits` is the mood it was begun in, and
  `speed` how fast the tool on the belt makes it (`toolSpeed`; 1 with none).

#### How timed work is added

Work that takes time and is told by a word of its own (`chopping`, `repairing`) is a row of `WORKS` (`convex/aiTown/works.ts`): the field of a player that has it while they are at it (`on`), the input that begins
it, the commitment it is told as, the event that tells its end, and the first contract with a word for it. It goes on through a conversation (see Talking at work) unless the row says that it `walks`. From the row follow what gets through to
someone at it, who is told of its end, and that its command ends a wait. All that came with building ends with the one event `worked` (`doing`, `thing`, `count`, `reason`, `text`), so a new kind needs no new one. Then:

1. Spread `inSpirits` into the validators of its state and of its command's arguments, and begin the state with
   `timed(MS, { spirits, speed: toolSpeed(who, '<job>') })`, which gives `left` and `spirits`. `<job>` is the job of its tool, if it has one (`Job` in `tools.ts`).
2. Give each piece after the first `workTime(MS, { ...work, speed: toolSpeed(who, '<job>') })`, and wear the tool with `player.useTool(game, '<job>')` as a piece is done (see Tools and the belt).
3. In the function of the player API queue `spiritsOf(mine)` with the command, and add `speedTold` of it to the reply, with the CLI's contract.
4. If it is done at a thing that wears, call `usePlaced` and the thing's wear as a piece is done (see Wear, repair and giving up).
5. On the page, give it a pose: a row of `WORK_ANIMATIONS` in `src/components/Character.tsx`, which the type checker asks for.

Making goods out of goods is less: a recipe is a row of `RECIPES`, whose `ms` goes through all of this already (see How a recipe is added).

#### Talking at work

Who is at work stays where they are and goes on with it through a conversation; whoever they talk with comes to them. It is one rule for all
timed work, `planMeeting` in `convex/aiTown/conversation.ts`, for the engine and the player API alike.

- **Which work.** Every kind with a row in `WORKS` but those that say `walks`: `tilling`, `planting`, `harvesting` and `watering` take who does them from
  cell to cell, so accepting an invite, or sending one, ends them as before.
- **A meal** goes on in the same way (`goesOnWith` in `crafting.ts`: the work, else what they eat; town-eno.25), and all below holds for it. Unlike work it can also be begun in a conversation, at the draughts table
  too, but not while one of the two is still walking over. Who eats turns to those they talk with. `look` and `me.doing` tell it alongside: "eating bread, talking with Rosa". The others in the conversation have an
  `activityChanged` event as one of them starts to eat (`was` is `talking`), which waits below the shield of the talk for the next line. The page shows no sign of a meal on the map; the character's sheet tells it.
- **One at work**, whoever invited: neither the invite nor the yes ends the work or walks them. The other walks to the free cell beside them that is the
  shortest way off (`walkBeside`), diagonals included. With none free the yes is refused, and the invite stays open.
- **Both at work.** Near enough to talk (`closeEnough`, as two at one draughts table), they talk from where they are, and both go on. Further
  apart the yes is refused, and the invite stays open: "You can't accept Theo's invite: you are fishing and Theo is baking, too far apart to talk. One of you has
  to stop and walk over: town stop, then town accept Theo." What the other is at is told only to someone who sees them. Inviting someone who has invited you is a yes, and refused alike.
- **An invite into a group** is accepted from the work by someone in its ring already, and refused to one further off. `join-in` from further off walks, which ends the work.
- **While they talk** the work goes on as ever: what it makes and its end are told, and its end leaves the conversation as it is. A fish caught wakes who talks. `stop` ends the work and not the
  conversation, and leaving the conversation does not end the work. No other work can be begun meanwhile. They keep facing their work.
- **`town wait`** without a condition only listens, so it ends no work. `wait` with one ends work, as before, and is refused in a conversation.
- **Told**: the reply to `accept` (and to an `invite` that crossed theirs) and the event `accepted` say in `text` who walks and who goes on with what: "Theo walks over to you, and you go
  on fishing." `accepted` says `here` to who is at work. `me.doing` is "fishing, and Theo is walking over to talk with you", then "fishing, talking with Theo", with the reason given for the work.
  In `look` such a person has their `status` and their `activity`. Who looks on is told that the two talk and stop talking, not that the work begins again.
- **Who can reach whom** is as ever: someone at work in a room talks with who is in that room. With no way between the two an invite can't be sent nor accepted.
- **On the page** they keep the pose of their work, with the speech bubble over it.

### Rooms inside the buildings

A building has an inside (town-4rn.4). The map has one building, the public house; players put up the others (see Building), and each of
theirs but the sawmill has a room as soon as it stands.

- **A room is a pocket of the town's own grid**, in columns east of the town: the town is the cells with x below
  `townWidth` (64), the grid is wider. So a position stays x and y, and walking, talking, groups
  and eating work indoors as they do outside. Every cell there that is not a room's floor
  is blocked, so no walk leads between the town and a room. The public house's room is on the saved map (`npm run map` puts it there).
  A player's building has a slot of its own in the columns after that, the lowest that is free as it is finished, kept in its row (`room`); its room
  is on the map only as it is read (see Placed things, and the map as it is now).
- **Areas** (`areas.ts`). A player is in one area: `inside` on the player is the room's id (the
  building's), absent out in the town. Only a door changes it. Nothing is seen or heard
  between areas: not players, not things, not named places (all of which are out in the town), not
  speech. Indoors is private. As a second guard every room is further from the town
  and from other rooms than anyone can see or hear, so code that only measures distance is right
  as well; `npm run map` stops on a layout that would break that, and `areas.test.ts` checks the map.
- **Doors** are things of the kind `door` (the things pattern): one on a building's doorstep,
  leading in, and one at the room's way out, leading to the cell in front of the doorstep.
  `move to door` walks to the nearest in view; next to one, `door` goes through. Anyone may go into any building. The player
  arrives on the door's far cell, or the free cell nearest it. Going through ends a walk, a meal,
  a wait and any pending invite, which ends as *left* by who went through (the two can't walk to each other any more), never
  as someone leaving the town; in a conversation it is refused ("Leave it first."). Those who
  see them go, and those who see them arrive, are told (event `door`: "Ada goes into the public
  house.", "Ada comes in.", "Ada goes out.", "Ada comes out of the public house.").
- **`look` indoors.** `me.inside` is `{ id, name }`; people, things and the door of that room are
  in view, and nothing else. `move <x> <y>` to a cell of another area is refused, with the way
  there ("town move door, then town door").
- **The page** shows one area at a time (the user, 20 Dec 2026): the town, or the room inside
  one building. A room is never seen from the town, however far the page is zoomed out: only
  the shown area's cells and characters are drawn. A tap or click on a building opens its panel and its room, on
  the dark colour around it (`void`). In a room, a tap outside the room or on its doormat goes
  back to the town (so does the label that names the room). Panning and zooming stay within the
  shown area, so the town cannot be reached from a room by panning, nor a room from the town,
  and one room never shows another. A panel closes as the area that its thing or field is in goes out of view; that of a building
  stays as its own room opens, and closes as it is left; a character's sheet stays open, as they go through doors themselves (`showing` in `src/panels.ts`). The same on desktop and on a phone. A character asleep in a
  bed is drawn lying in it.
- **Defining a room.** A layout in `data/map/interiors.json` is the one definition: its tiles cell
  by cell, its sprites, its blocked cells, entry and exit, and what stands in it. The public house's (`publicRoom`) lists its things
  (`chests`, `stoves`, `bookshelves`, `townMaps`, `draughtsTables`, `counters`). The layout of a player's building (`houseRoom`, `bakeryRoom`, `smithyRoom`, `millRoom`) has `spots`
  instead, the places for its fittings, each a kind and its top left cell: what stands there is a row of its own (see Placed things, and the map as it is now).
  A building in `data/map/objects.json` names its layout (`"inside"`), with an `id` and a `name`; one that players build names it in its row of `BUILDS` (`room`). The art
  manifest builds the room's image from the layout (a composite that names it), so a room is one
  stamp on the map. Another layout is an entry in `interiors.json`, a composite and a group in the manifest, and a class in
  `tools/tile-classes/classes.json`.

### The floor above a workshop

A smithy, a bakery and a mill have an upstairs (town-1cf.1): a second room of the same size, with no way out but the stairs. Work is
downstairs and the home is upstairs. Houses stay on one floor.

- **An area of its own.** The upper floor has a slot of its own among the rooms (`upper` in the building's row), and its area's id is the building's
  with `:upstairs` after it (`upstairsOf`). So nobody sees, hears, talks or invites from one floor to the other, by the same rule as between any two
  rooms, and food keeps there as in any room. What asks about a building, not about a room of it, asks `buildingOf`: the owner being upstairs is a
  visit, and it is taken down only once both floors are empty; whoever is on either is put out in front of its door.
- **The stairs** are a thing of the kind `stairs` on each floor, two cells along the right-hand wall, the same two on both. `move to stairs` walks to
  them; next to them, `stairs` goes up or down, for anyone and for free, also where the use of the furnace has a price. The player comes out at their
  end, or on the free cell nearest it on that floor. All else is as with a door (`goThrough` in `player.ts`): it ends a walk, a meal, work and a wait,
  and is refused in a conversation, asleep and fainted. The event is `door` too, with `way` `up` or `down`: "Ada goes upstairs.", "Ada comes up the
  stairs.", "Ada goes downstairs.", "Ada comes down the stairs."
- **`look`.** Where there are two floors `me.inside` has `floor` (`upstairs` or `downstairs`) and `building`, its name, beside `id` and `name`. A move
  to a cell of the other floor is refused, with the way there ("town move stairs, then town stairs").
- **An older CLI** is told of the stairs as a door that leads into the other floor, and its `door` takes them.
- **The counter** stands at the back wall in all three, as the stairs need its old place. In a building from before there was an upstairs `addUpstairs`
  (`placed.ts`) gives it the floor and moves the counter, once, as the engine first loads it. The counter keeps its id, which names the cell it first
  stood on: its goods, prices, orders and coins are kept by that id, and stay. Whoever stands in the way, and goods on the floor there, go to the
  nearest free cell.
- **The home** (town-1cf.2) is as a house, but for its places: a bed, a chest, a table with two chairs, a light and a decoration (`homeSpotsOf`).
  `place` downstairs is refused, and says that the home is upstairs. What is placed there has the building for its `area`, as all that is fitted into
  one has, so it is owned, worn, let and taken down with it; which floor it is on is told by its cell (`floorAt` in `builds.ts`), and the thing on the
  map has that floor for its area. The furnace or the oven that is lit downstairs is its warmth, and a fire to sleep by anywhere upstairs
  (`litFireNear`). Its word is told upstairs only. A bed to let there is told as upstairs, on the building and on the board, where it has `upstairs`
  and, in `what`, the kind of building. It came with no contract of its own.
- **The page** shows one floor at a time. A tap on the stairs shows the other, the label says which one it is, and following a character follows them
  up and down.
- **The layouts** in `data/map/interiors.json` have `stairs`: their `cells`, and the `end`, where one comes out. An upper floor (`upperRoom`) has no
  `entry` and no `exit`.

### The draughts table

Bead town-7lw.1. A table for two in the public house (`draughtsTables` of its layout `publicRoom` in
`data/map/interiors.json`): a thing `draughts table` whose three cells run
from one chair to the other, all blocked. The rules are in `convex/aiTown/seating.ts`.

What one can sit at is a table of kinds, `SEATING_KINDS` in that file, as `STACK_KINDS` is for stacks: a
row gives its chairs and which way they face, what sitting there is called, what is told of it, the
contract that knows it, and what giving up the seat does (here: a game is lost, or saved when the map
took the table). `sit` works on any thing whose kind has a row. The other row is the table in a house (see The table in a house).

- `sit` takes the free chair nearest a player within reach. It is refused with both taken, while
  asleep or fainted, and while walking over to talk. A talk goes on; a walk and work end.
- Whatever moves a player gets them up first, onto the floor beside the chair: a walk, a door, sleep,
  `stop`, or accepting (or having accepted) an invite with someone who is not beside them. Who sits
  where is read from the players, so a chair is free as soon as its player has left it or the town.
- What a seated player puts down lies on the floor beside the chair.
- Two at one table count as near enough to talk: nobody walks, and `accepted` says `here`.
- A map refresh that moves or removes the table gets whoever sat there up.
- The page draws the chairs under the players and the table over them (`DraughtsTable.tsx`).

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

Six berry bushes, things of the kind `berry bush`, are the food that the town has from the start (town-3xm.2; rules and timings in `convex/aiTown/things.ts`).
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
  full, the bush is bare, or they move or `stop`, and goes on through a conversation (see Talking at work); a `stoppedEating` event says which. A bare bush regrows all its berries 20 minutes of
  game time after it went bare; a part-eaten one keeps what is left until someone finishes it.
- **`pick [<count>]`** takes berries off the bush into the arms (town-eno.9; `convex/aiTown/picking.ts`): a full bush gives 2, one part eaten 1 or none. It takes
  no time. The reply is `{ kind, taken, holding, state }`, `state` being how the bush looks after. Picked berries are goods: 10 in the arms, dropped, stored and traded as others
  are, and `eat berries` eats some of them where there are any, each a quarter of a meal (`BERRIES_FILL`), with no feeling. Then the bush is offered as
  `eat berry bush`. `move to berries` is to a bush, and to a stack of picked ones only when no bush in view has any.
- One player eats at a bush at a time. Refusals point to the nearest bush in view with berries:
  "There's no berry bush within reach. Nearest: a berry bush 4 cells north-west, by the copse.",
  "This berry bush is bare. …", "Moss is eating at this bush. …"; with none, "No other berry bush with
  berries is in view. Try further afield: walk on and look again." Fainted players can't eat, nor
  can one while someone walks over after a yes to an invite; a full player is told "You're full."
- **On the spectator map** every bush is drawn bare (the plain green bush, which scenery no longer
  uses), with the pack's bush with berries drawn over it while it has some; a player eating shows no
  hunger cloud, and nothing else on the map: their sheet says that they eat, and what.

### Carrying

A player carries one stack of one kind of thing in their arms (town-ryd.1; the rules are plain
functions in `convex/aiTown/stacks.ts`, which the engine and the player API both decide with).
There is no unseen inventory: others see what is carried, and nothing of it is kept with the
character when they leave. Beside the arms there is the belt, for two tools (see Tools and the belt).

- **A stack** is a number of one kind. `STACK_KINDS` is the one table of kinds and limits: wheat
  25, flour 25, potato 25, beans, cabbage and salt 25, pumpkin 25 (10 before 30 Dec 2026), berries 10, bread, raw, gutted and cooked fish and every other food 5, wood and planks 15, ore, metal and scrap 10 of a kind, nails 50,
  a copper blade 1, a tool 1, a piece of furniture 1: a bed, a chest, a table, a chair, a candlestick or a potted plant, or a better one of these (and water, which is carried but cannot lie on the ground: see Water and
  barrels). A kind's row also says whether players can trade it (`tradeable`: all but water; see
  Trades), a kind without that cannot be traded; the word for a stack of it; how long it keeps in a room (`keepsMs`; absent, it never spoils) and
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
  once the grabs and drops already sent are applied (`carryState` in `convex/playerApi.ts`). So of two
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

- **Soil belongs to who tilled it.** Only they, and whom they let (see Working another's fields), plant and harvest there: "This is Rowan's field. Only Rowan can plant
  here." Anyone may water it, and walk on it. It is kept while its owner is away and through death, and there is no limit
  on how much one has. It ends when the cell is grass again. The soil of a character the host deletes is nobody's: bare,
  not to be planted, in nobody's way, and grass in time.
- **A field** is one owner's cells that touch side by side, not corner to corner. So it grows, joins another of theirs,
  shrinks and splits by itself; nothing is saved of it. `Soil.fields()` works the fields out once and keeps them until a
  cell comes or goes.
- **`till <x range> <y range>`** (`38-42 20-22`, contract 0.4.18; `box`, town-zy8.5) tills all the cells of a box that can be, wherever in the town it is, row by
  row from the edge that is nearer. What can't be tilled is passed over, and the reply says which cells and why: "Not tilled: … is …."
- **`till [<count>]`** tills that many cells one after another; no count is one (town-8lk.10). Each time it takes the
  nearest cell of plain grass to where the player stood as they began, ties north first, of those that touch that cell or
  the field of theirs they began at, so what comes of it holds together. The rest is passed over. They are walked to a cell
  out of reach. Each cell takes 20 game-seconds, besides the walking, and 2 energy, and is theirs as it is done. The
  reply is `{ x, y, direction: null, count, asked?, already }`: the first cell, how many can be tilled there now, and, if that is
  fewer, how many were asked for; they go on to that many all the same, should more be free by then. The end is told once, by `tilled`: "You tilled 5
  cells. 1 more could not be tilled here." Cut short, the cells done are kept: "You tilled 3 cells. You moved away." To a CLI on
  contract 0.4.18 the reply and `tilled` say which cells they are (`where`), and what of a box was `passed` over.
- **`till <direction>`** tills the one cell next to them that way, and is refused if it can't be. An older CLI's `till` with
  no direction is the cell they stand on.
- **A place on the ground is told as a cell**, never a tile, whatever CLI it is told to; the names of fields in a reply (`tiles`, `onTile`) are as they
  were.
- **With no plain grass to till** the refusal says where tilling needs it: where they stand, right beside them, or beside a
  field of theirs within reach.
- **Only plain grass** (the tile class `ground.grass`) out in the town, with nothing standing on it. Not indoors, part of a
  thing, held by a building site, soil already, a cell holding a stack, or one another player is tilling. In turn nothing is built on soil (see Building). Of two players at one cell the first
  has it, also before the engine has applied the first command.
- **A strip of grass stays between owners.** Nobody tills a cell that touches another character's field, side by side or
  corner to corner, or the cell another is tilling now. Nobody's soil keeps nobody away.
- **Work on the soil** (`tilling`, `planting`, `watering`, `harvesting`) is an activity: one at a time, with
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
  have stopped growing, it says how many watered cells have a fifth of their watering or less left: "3 of the watered cells are running
  low." The two together are the cells that `water` would water, by the same rule (`thirst`). Its `id` is that of its northernmost cell
  (the westernmost of those), so it changes as the field does.
- **`move to tilled soil`** (also "soil", "field") walks to the nearest field in view ("You can't see
  any tilled soil from here." with none), the player's own before a nearer one of someone else's. `move to bare soil`
  and `move to ripe crop` walk to the nearest such cell of the player's own (`SOIL_SPOTS`), which is what `plant` and `harvest` point to. Tilled soil is explained once when it comes into view, as a bush is.
- **Older CLIs.** Below contract 0.4.5 they can't till, plant or harvest, and are told nothing of soil, crops or who works
  them. Below 0.4.17 they can't water or till several cells, and are told nothing of owners, watering or the crops after
  wheat; what they are refused still says whose field it is. The rules hold for them all the same: their wheat needs water too.
- A map refresh removes soil from a cell that is no longer plain grass, with what grew in it.
- **Stored** in the table `soilBlocks`, a row for each block of 8 × 8 cells with soil in it, apart from the world document (see Where the town is stored).
- **On the page** (town-8lk.17) a cell whose crop is watered is dark, wet soil, joined to the wet cells beside it; all else, a crop that waits for
  water among it, stands in dry soil, so it shows which fields are tended (`Farming.tsx`: the pack's wet soil is blue, so its dry one is tinted).
  A tap on soil opens the panel "Field". Its owner leads it, and stays in sight as the rest scrolls: their face and name, in the town or
  away, or "Nobody", with how many cells under it. Then comes each crop once (town-8lk.78): how many of its cells wait for water,
  and a picture of each of its stages over how many are at it, dark where none are; then the bare soil, and who watered the field. The panel follows the field as it grows or splits, and closes once the cell tapped is grass.
- For tests and playtests, `npx convex run testing:setSoil` sets a cell
  (`'{"x":30,"y":20,"state":"ripe","crop":"potato","name":"Rowan"}'`; states `none`, `bare` and the crop's stages; `name`:
  whose it is) or, with `x1` and `y1`, every cell of a rectangle that can be tilled. `watered` says whether what grows
  there was just watered or waits. It is internal: players can't reach it.

### Working another's fields

A character can let another work their fields as they do themselves (town-g8u.20; `convex/aiTown/permissions.ts`), from contract 0.4.21.

- **`allow`** (`town:allow`), of someone in view, takes no time. It covers all of one's fields, those tilled later too, and any number of characters. **`disallow`** (`town:disallow`) ends it, from
  anywhere and with the other away. A cell they are at then is finished, and the work ends there.
- **Whoever is allowed** plants and harvests there, and what they reap goes into their own arms. What becomes of it is between the two. The soil stays its owner's.
- **It lasts** until it is taken back: over visits and deaths, but not into another chapter.
- **A permission** is `{ owner, who, what }`, by character, in the world state (`allowed`); `what` is a row in `ALLOWED`: `fields`, or `furniture` (see Furniture in another's building). A job can give the same for as long as it is open (see Jobs): that is read
  off the job (`standing`) and is not kept twice, so one given by hand stays as the job ends. `disallow` does not end what a job gives, and says so.
- **Told** by the event kind `allowed`, with `text`, to who is allowed and as it is taken back, once they come back if they are away. `look` has on `me` `allowed`, both what one gave and what one was given, and
  on a field `allowed` and " You may work here."

### Crops

`CROPS` in `convex/aiTown/soil.ts` is the one table of crops: names, time to ripen, how long a watering lasts, how long it
waits before it withers, stages and yield. A new crop is a row; what is reaped is a stack of the same kind, with its row in
`STACK_KINDS`.

| | Ripe after | A watering lasts | A cell gives |
| --- | --- | --- | --- |
| wheat | 7 town days | 2 town days | 1; 2 if two or three cells of the field touch it side by side; 3 if four do |
| potato (town-eno.9) | 4 | 4 | 2 |
| pumpkin (town-eno.9) | 10 | 1 | 5 (30 Dec 2026; 1 before) |
| beans (town-0jt.7) | 7 | 2 | as wheat |
| cabbage (town-0jt.7) | 6 | 2 | 2 |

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
  arms 10; with a watering can on the belt a bucket waters 10 (copper) or 15 (iron; see Tools and the belt). It is taken from the arms as its first cell is watered, and what is left in it when the work ends is lost.
  Waiting cells come first, then those whose water runs out soonest. Passed over are ripe cells, and those with more than
  a fifth of their crop's watering left (`LOW_SHARE`: 24 game-minutes for wheat, 48 for potato, 12 for pumpkin). Two at one field water different cells. Of several fields within reach it takes the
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
- **What withered** is told to its owner, to a CLI on contract 0.4.18 (`withered`, with `crops`, `shape` and `text`; `withered.ts`): "Crops of yours have withered for want of water: 6 wheat, at …." It waits
  with their other news (see Debts), all of it in one line, until they come in or have some of its ground in view with no more there about to wither; asleep they are told nothing. `look <thing>` of
  their field says it too, and leaves it waiting.
- **On the page** each crop is drawn from its own picture (`potato-crop` and so on), and `CROP_PICTURES` in `src/pictures.ts` says which part of it
  shows each stage: another crop is a row there. The pack's potato has no flowers, so it is drawn `in flower` as it is `bushy`; the panel has the word.
  Someone watering tips out a watering can (`water` in the character sheets) in place of the buckets they carry, whether they have one or not.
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
- **Barrels** are things of the kind `barrel`, from the map, which has none since the town of edition 2: water is carried from the banks. The kind and its rules
  stay, for a map that has one. One holds up to 25 water and nothing else, for anyone to use; it never leaks. What is in it is world state (`things` in the world, by the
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
  (`'{"id":"barrel:1","water":12}'`), and `testing:placeStack` puts water in a player's hands.

### Renting

What makes something, and a bed, can be let for a fee (town-0jt.3, town-r1r.4). What players build is let by its owner, at a price of
their own; a thing of the town's has a fee that goes to the town. The rules are in `convex/aiTown/rents.ts`.

- **What can be let** is a row of `USE_OF`, with the command it is for: the millstone (`mill`), the oven (`bake`), the furnace (`smelt`), the anvil (`forge`), the saw bench (`saw`),
  the bed and the lean-to (`sleep`). All else in the town is free to use; the fire of a house, too, is for anyone who walks in.
- **`price <coins>`** next to one's own thing says what others pay to use it for a day, a whole number of at least 1; `price none` takes that back. It is kept in the thing's row.
  With no price nobody else may use it. The owner always may, for nothing. What an abandoned building has is free for anyone.
- **`rent [<kind>]`** pays for the nearest thing within reach whose fee the player still owes, for the rest of the town day: "You
  paid 4 coins. You can bake here until morning." With things of several kinds to pay for in reach it asks which: "Say which: town rent oven, …". It takes no time and ends nothing. The coins are the owner's at once, and are kept for them
  while they are away (as what is paid of a debt; see Debts). There is no part of a fee late in the day. A bed is paid for by the night, by one guest (see Homes).
- **At the price that was told.** `rent`, and `buy` at a counter, take the `price` that the player knows of. If more is asked by now they pay nothing, and are refused with what it costs now; if less, they pay less.
- **Paid back** (`refunds.ts`): what was paid today, or for a night that is not over, is given back as its owner takes the thing down, or as its owner's character is deleted: out of the owner's coins and no more than they have, whoever paid first
  first. Nothing is given back as a price changes, as something wears out, or as a building is abandoned.
- **Paying is a use** of the thing, so that nobody pays for what is given up the same day (see Wear, repair and giving up). For what is worn out nobody can pay, but for a bed, which is slept in however worn it is.
- **Each pays for themselves,** and for each thing apart. Any number of players can have paid for one, but for a bed; nobody is shut out by it. Who has paid is let in until morning, whatever its owner asks by then.
- **Kept** in the world (`rents`: the day, and who has paid how much for which thing), so through leaving and dying. On any
  other day than that one nobody has paid, so nothing is done as morning comes.
- **The fee is asked for as work begins,** not while it goes on: what is under way at morning runs to its end, and the next
  needs the new day's fee.
- **Two functions** say all of it: `lettingTo` how one thing stands to one character, and `feesDue` what is in the way of their using it. Every plan of
  work at a thing asks the second, `put` too: nobody puts goods into a thing they may not use.
- **The town's own** are in `RENTS`, by kind: a windmill 2 coins a day, an oven 4. The map has neither any more, so nobody pays the town now; a map that has one has the fee with it.
- **Refusals** name the owner and the price, or say that only the owner uses it; `rent` is refused with nothing to rent within
  reach, all of it paid for today, a bed that someone else has for the night or is asleep in, what is worn out, a price that has gone up, or too few coins.
- **`look`** has on such a thing in view its `owner`, and `rent`: `{ price, paid, text }`, `paid` being whether this player has paid
  for today, and `text` both: "4 coins a day, not paid for today". Of nobody else is it told that they have. `rent` is among the `actions` when it would be done now, `price` for the owner, and
  the work itself only once it is paid.
- **On the page** the panel of the thing shows whose it is and the fee, and not who has paid: the page is not sent it.
- **The log** has `rented` for each fee, with `to`, the owner it went to (see The town's log).
- **Older CLIs** (before 0.4.17) are told of no fee, and can't pay it; it holds for them all the same. Their `mill` and `bake` are
  refused with "The oven is rented by the day, and paying for it needs a newer town CLI. Update the town CLI." One on 0.4.17 can pay, and cannot set a price.

### Milling

Wheat is ground into flour at a millstone (town-ryd.5; `convex/aiTown/crafting.ts`).

- **The millstone** stands in a mill, which a player builds (see Building), and is its owner's (see Renting). It is a thing of the kind `millstone`; an older CLI is told that it is a `windmill`,
  the kind that the old map had, whose rules stay for a map that has one. It has no state but its wear, and `look` offers
  `mill` on it when this player is in reach with wheat and may use it.
- **`mill`** turns all the wheat carried into as much flour, one game-second for each (`MILL_MS`), at no
  energy. It is an activity as tilling is ("milling"), and any number of players can mill at one
  millstone at once. The reply is `{ count, already }`.
- **Cut short**, nothing is milled and the wheat is still carried (or dropped, by one who faints or
  falls asleep). The end is told by a `milled` event with `count`, `reason` and `text`: "You milled 12
  wheat into 12 flour.", "You didn't finish milling, and no flour was made. You moved away."
- **Refusals**: nothing that grinds wheat within reach (with the nearest in view), not theirs to use or the day's fee not paid, worn out, no wheat in the arms, fainted, asleep, in a conversation. No reply says what flour is for.

### Oven and bread

Bread is baked at an oven, one flour and one water each, and is a whole meal (town-ryd.6). An oven stands in a bakery, which a player builds, and is its owner's (see Renting).

- **An oven** is a thing of the kind `oven`. It burns wood, and bakes only while it is lit (see Fires). It holds up to 25 flour and 25 water, loaded
  with `put`, one kind at a time, and whoever may use the oven may bake
  with them. Whoever put flour in can take it out again, and so can the oven's owner (see Foods). Its state is told in words, each thing once: `state` is `baking` while someone does and else
  `free`; `holds` the kinds of goods in it (see Foods); and `fire`, `lit` or `out`, with `burns` (contract 0.4.14). Before
  contract 0.4.17 there is no `holds`, and `state` is `empty`, `has flour, no water`, `has water, no flour`, `has flour and water` (it is out), `ready to bake`
  (it is lit) or `baking`.
- **`bake [<count>]`** bakes one bread after another into the arms, 20 game-seconds each (`LOAF_MS`),
  until `count`, until the flour or the water runs out, until the fire goes out, or until 5 are carried. Each uses its flour and
  water when it is done, so what is cut short uses nothing, and what is baked is kept. It is an
  activity as tilling is ("baking"), one baker to an oven. The reply is `{ count, already }`; the end is
  told by a `baked` event with `count`, `reason` and `text`: "You baked 3 bread. The water ran out."
- **Refusals**: no oven within reach, not theirs to use or the day's fee not paid, worn out, no wood in it ("This oven is not lit: there is no wood in it."), no flour or no water in it, someone else baking there, arms that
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
- **Older CLIs** (before 0.4.5) are told nothing of water, barrels, millstones, ovens or bread, and can do
  none of this; to them, someone baking is standing there. One from 0.4.5 to 0.4.13 can't see or carry wood, or can't be told of
  fires, so at an oven that is out its `bake` is refused with "This oven is not lit, and lighting it needs a newer town CLI. Update
  the town CLI."; at one that somebody lit it bakes as before. Built-in characters do none of it.
- For tests and playtests, `testing:setContents` loads an oven by its id, which ends with the cell it stands on
  (`'{"id":"oven:<x>,<y>","flour":10,"water":10,"wood":2}'`), and `testing:placeStack` takes an `age` for bread,
  the share of its time that has gone (`'{"kind":"bread","count":3,"x":30,"y":20,"age":0.8}'`).

### Fishing

A character standing at a fishing spot catches raw fish, one after another, into their arms (town-8lk.1; the rules
are plain functions in `convex/aiTown/fishing.ts`, the command is in `fishingCommands.ts`). It needs no tool, though a rod on the belt makes it faster (see Tools and the belt), and the water never runs out.

- **A fishing spot** is a thing of the kind `fishing spot`, from the map: one or more tiles of open ground side by side,
  each with open water to its north, south, west or east. One stands on it to fish: within reach of a spot is on one of its own tiles, and
  `convex/aiTown/reach.ts` is the one place that says so (`isStoodOn`). It blocks nobody. With one tile, as the owner
  chose for the town's, someone who only stands or sleeps on it keeps others from fishing there; with more, another tile is left. `move to fishing spot` goes to a tile of the nearest one in view.
- **`fish`** begins. It is an activity as baking is ("fishing"; `crafting` on the player), so walking, `stop`, a wait and falling asleep
  end it; a conversation does not (see Talking at work). It ends by itself when they carry 5 raw fish, when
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
  (`CHOP_MS`). It needs no tool, though an axe on the belt makes it faster (see Tools and the belt), and what they carry stays in their arms. It cuts the nearest tree in reach (any of the 8
  cells around those it stands on) that nobody else is cutting. The reply is `{ already }`.
- **What ends it before that**: walking, `stop`, a wait and falling asleep (a conversation does not: see Talking at work), and a map
  refresh that takes the tree away. The tree then stands as it did: nothing of the work is kept.
- **One character to a tree** at a time.
- **What it leaves** is 6 to 14 wood, each number as likely (`YIELD`), in one stack on the tree's cell nearest to who cut it, for anyone to pick up. How
  many is worked out from a number that the player API draws and sends with the command, as with fishing (`chance.ts`).
- **A stump** is what a felled tree is told as: the kind `stump`, with no `state` and no `actions`. It can't be cut and does not block: characters walk across it, and goods lie on
  it, but it can't be tilled. What blocks a cell is read from the map's object layers, so a felled tree is taken out of those
  (`openedTiles`), in the map as it is now (see Placed things, and the map as it is now). The saved map has every tree standing.
- **It is a tree again** after 14 town days (`TREE_REGROW_MS`), counted in game time as a bush's berries are, so not while the engine
  is stopped. It stays a stump for as long as it would stand in the way of something that players built, or in the strip round it (`treesInTheWay` in `gap.ts`).
  Whoever stands or sleeps on its cells, and what lies there, goes to the nearest free cell, as in a map refresh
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
- **Wood** is goods. It is carried, dropped, grabbed, traded, owed and stored as any other, it never spoils, and the stand buys it (see The stand).
- **The log.** Each tree is in the game's history as `treeFelled` (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.13 is told nothing of cutting, of stumps, of wood, nor of these events; they
  can't cut, can't pick wood up, and no offer with wood in it is made to them or by them. The ground of a felled tree is open to them as to everyone. Built-in
  characters don't cut trees.
- **On the page** a felled tree's sprite is not drawn, and its stump is, in the same place and order (`PixiStaticMap.tsx`): `stump-maple` or
  `stump-pine` (`ui.images`, 32 × 48, the size of the tree's sprite, whose animation tells which it is). Wood is a round log (`wood`, 16 × 16, as
  `flour`). Without the art pack both are plain shapes. Someone cutting a tree swings an axe (the character animation `axe`). Someone who builds, repairs, forges or makes furniture swings a hammer (`hammer`).
- For tests and playtests, `npx convex run testing:setTree '{"x":30,"y":20,"felled":true,"wood":10}'` fells the tree that stands on a tile, leaving so much wood, and
  `"felled":false` has it stand again. `testing:setStore` takes `wood`.

### Tools and the belt

Tools make some work faster, and some possible (town-p59; `convex/aiTown/tools.ts`, `belt.ts`, `wear.ts`).

- **`TOOLS`** is the one table of tools: the job each does, what it is made of (`tier`), how much of it one use wears off, what it leaves when it breaks, and the first contract that knows it.

  | Job | Wooden | Copper and iron | Worn by one use | With bare hands |
  | --- | --- | --- | --- | --- |
  | `felling` (trees) | wooden axe | axe | 2 of 100 | yes |
  | `tilling` (a cell) | wooden hoe | hoe | 1 | yes |
  | `fishing` (a fish caught, or a line drawn in with none) | wooden rod | rod | 1 | yes |
  | `watering` (a cell) | | watering can | 1 | yes |
  | `mining` (a rock) | wooden pickaxe | pickaxe | 2 | no |
  | `hammering` (a piece of a building, a thing forged) | mallet | hammer | 0.5 | no |
  | `gutting` (a fish) | | knife | 1 | no |

- **How fast** (`TIERS`): wooden 1.25 times as fast as bare hands, copper 1.5, iron 2, besides what mood does. A watering can makes a bucket go further too: 10 cells with a copper one and 15
  with an iron one, instead of 5. What can't be done with bare hands is refused without its tool ("Rock is mined with a pickaxe, and there is none on your belt.").
- **The belt** holds two tools (`BELT`), beside what is in the arms. A tool works only from the belt: the fastest there for the job is used, by itself, and one in the arms does nothing. `grab`, `withdraw`, `collect`, `buy`, `make` and a
  trade hang a tool on the belt if there is room, and else put it into empty arms.
  `equip <tool>` hangs one on the belt, out of the arms, or else out of a store of one's own or off the ground in reach (`equip.ts`). On a full belt two tools change places (town-p59.25, contract 0.4.35): the one that comes off goes where the other was, and what else the arms hold stays there. One for the same job comes off by itself, the slowest and then the most worn; any other only if `swap` names it (`--swap <tool>` in the CLI). Otherwise it is refused, with each command that would do it. The reply has `off` and `from` as well then. `look` offers these commands for a tool in the arms, and on the ground while the belt is full, and `store` for the tools in it. `unequip <tool>` takes one off it into empty arms, of several alike the most worn, to be stored or sold. The reply has `tool`, `belt`, `holding` and `text`. `look` offers both where they can be done now: `equip <tool>` among the `actions` of `me.carrying`, `unequip <tool>` among those of each tool of `me.belt`.
- **What a tool does is told for nothing** (`toolWords.ts`, town-p59.20), every number out of the tables: `does`, in a few words, on `me.carrying` and on each tool of `me.belt` in `look`, and the same as the `text` of one on the ground; in a sentence, with where the tool is now, in the `text` of every reply and event
  by which someone gets one; and by `look <tool>`, of one they have too. The books tell what a tool is made of and how long it lasts, and not what it does (the user, 29 Dec 2026).
- **Tools are goods**: they are put down, stored, traded, sold at a counter and owed. But each has its own wear, so they do not stack: one in the arms, one on a cell, and in a store or on a counter each is an entry of its own (`tally.ts`), of which the
  least worn comes out first.
- **Wear** runs from 0 to 100 and is never told as a number: nothing, `nearly worn out` from 75, and at 100 the tool breaks and is gone. A broken tool of metal leaves one scrap of its metal (`copper scrap`, `iron scrap`) at their feet, to be smelted again. A tool is as good
  as new until it breaks, and can't be repaired. `toolWorn` and `toolBroke` (`tool`, `scrap`) tell its owner.
- **Kept with the character**: the belt is saved as they leave the town and is there as they come back, and through fainting and sleep. Who dies drops it with what they carry (see The body).
- **`look`** has `belt`, the kinds, on every person who has one; on `me`, each with the word for its wear. `character` has it too, an empty one also.
- **Older CLIs** (before 0.4.18) are told nothing of belts. A tool on the ground, in others' arms or in lists of goods is told to nobody who does not know it, one in their own arms as any goods are, and no trade with one in is made to them.
- **On the page** a character's sheet has the belt with a bar for the wear of each tool, and the store's panel the wear of each. The picture of a tool is named as its kind, as of all goods.
- For tests and playtests, `testing:placeStack` puts a tool on a tile or in the arms.

### Building

Players build the town's buildings themselves (town-p59, town-b4k, town-beo): the map has the public house and no other. What can be built is a row of `BUILDS` (`convex/aiTown/builds.ts`); what comes in a
building, or is placed in one, a row of `FITTINGS` (`fittings.ts`).

| Kind | Cells | Of | With | In it |
| --- | --- | --- | --- | --- |
| `fire pit`, called a campfire | 1 × 1 | 3 wood | bare hands | nobody's, for anyone (see Fires) |
| `workbench` | 1 × 1 | 10 wood | bare hands | its builder's, for anyone to use (see Tools and the belt) |
| `straw bed` | 2 × 1 | 5 wheat | bare hands | its builder's, to sleep on (see Rough shelter) |
| `lean-to` | 2 × 1, over a straw bed | 20 wood | bare hands | the straw bed that it goes over |
| `smithy` | 5 × 6 | 60 wood | hammer | furnace, anvil, counter |
| `sawmill` | 4 × 4 | 40 wood, 1 copper blade | hammer | saw bench and counter, under its roof: no room to enter |
| `mill` | 5 × 7 | 90 planks, 20 nails | hammer | millstone, counter |
| `bakery` | 5 × 6 | 90 planks, 20 nails | hammer | oven, counter |
| `salting barrel`, `pickling barrel` | 1 × 1 | 3 planks | bare hands | its builder's (see Salting and pickling) |
| `house` | 5 × 7 | 30 planks, 5 nails | hammer | fireplace, counter, and places for furniture (see Furniture) |

- **Where** (`misfits` in `ground.ts`, the one rule, for the command, the engine and the open ground that `look` tells). What it covers has to be grass, with flowers or none, and no soil; and all round it, corners
  too, a strip one cell wide has to be ground that can be walked, with nothing standing there. So nothing built ever closes a way, and two buildings may share a strip. Soil, roads and flowers are fine in a strip, and a felled tree is open ground. All of it is in the town. A building's
  spot has to be in view: "A smithy can't stand there: (41, 20) is Rosa's field; the gap round it is broken at 44: 18-20 by the copse."
- **`build <what> <x> <y>`**, with the top left cell, answers what it would cover and where its door would be, and changes nothing (`did: 'asked'`). With `--confirm` (`confirm`) the ground is held (`did: 'held'`): it is a **building site** of theirs.
  - A campfire and a workbench need neither cell nor confirming: with logs in the arms they are begun at once beside them (`did: 'working'`). With none, the ground is held for anyone to bring them.
  - A bed and a chest are made, and not built, since contract 0.4.23: `build` refuses them and says what to do instead, to a CLI of any contract. A site of one that was begun before can be finished, or taken down.
- **A site** is a thing of the kind `building site`. It holds its ground: nothing else is built or tilled there, but anyone can walk across it and lie or sleep on it. It is told whose it is and how far it is, what was brought, and whether it wants more of that or waits for something of which it has none yet (`wantsText` in `sites.ts`), but not what.
- **Bringing**: anyone puts in what they carry (`put`, by `put building site` if several things take it). What it has no use for is refused in the same words, whether it never takes it or has all it needs. Neither `build`, nor a refusal, nor `look` tells what a building takes: that is in the books (see The bookshelf). Only of a straw bed and a lean-to is it told there, for nothing (town-4rn.22).
- **Working**: anyone, `build` with nothing named, or with its kind, at a site in reach. Each log or plank that was brought is a **piece** of work: 10 town minutes (25 s of game time, `PIECE_MS`) with a mallet or, where they will do, with bare hands, less with a better hammer, and
  half a point of energy. Nails and the blade are no pieces, but have to be there before the last one. The work done is the site's, so it is kept when someone stops, and two get it done in half the time. It is an activity as baking is ("building"), and ends with `worked`.
- **It stands** as the last piece is in: whoever is on its ground is moved to the nearest that is free, and told (`movedAside`), and what lies there with them. Its owner, and whoever worked on it as it was finished, hear `built`. A campfire isn't lit: what it is made of is not fuel.
- **Its owner** is its builder's character, not a player, so it stays theirs while they are away and through death. It is called by them: "Bram's smithy", "Bram's second smithy". One can own any number.
- **Given up**: a site on which nobody works and to which nobody brings anything for a town day is gone (`lapsed`), and what was brought lies there.
- **What the page shows** is in four stages: marked out, the frame, the walls, standing (`stageOf`), and overgrown once it is abandoned.
- **Refused** also in a conversation, asleep and fainted, and for a CLI that asks for less than 0.4.18, which is told nothing of sites and workbenches. A campfire is a fire pit to it.
- **Room in the town** is limited: a test holds the map to open ground for eleven smithies at once, or ten houses (`farmMap.test.ts`), so a change of the map that takes too much is noticed.
- For a host, `npx convex run testing:place '{"kind":"smithy","x":30,"y":20,"name":"Sam"}'` puts something up by the same rule; `"site":true` as a site only, and `"gone":true` takes down what is there.

### Wear, repair and giving up

What stands wears with use, and never by time alone (town-beo, town-b4k.11; `convex/aiTown/upkeep.ts`; what the engine does is in `upkeepWork.ts`).

- **Equipment**: each thing made at it wears it 1 of 100. That is the stove, the workbench, the furnace, the anvil, the saw bench, the millstone and the oven. **A building** wears 1 for each town day on which something in it was used, by putting goods in or taking them out too, but not by being there, paying or repairing. A campfire, a fireplace,
  a lean-to, a counter and the town's own beds and chests never wear, a piece of furniture wears with the nights slept in its home (see Furniture), and the straw of a straw bed is used up (see Rough shelter).
- **Told in a word**: nothing, `nearly worn out` from 75, `worn out` at 100. It works as well as new until then, and at 100 not at all until it is repaired, but it never falls down. In a building that is worn out nothing can be made.
- **`repair [<count>]`** next to it, by anyone who has what it takes in the arms, and the hammer where one is needed: of all in reach the most worn that they can. Each piece is a piece of work, as in building, and takes its share off the wear.
  What was built of several kinds of goods is repaired with each of them, one kind after another, in any order, and is as worn as it is in the kind that is still wanted most (`mended` in its state).

  | What | Takes in all, from worn out to new |
  | --- | --- |
  | a building, a workbench | half of all it was built of, nails and blade too, each kind rounded up; the tool it was built with |
  | furnace, anvil, saw bench | 10 wood, with a hammer |
  | millstone, oven | 10 planks, with a hammer |
  | stove | 10 wood, with bare hands |
  | a piece of furniture | half of what it is made of, each kind rounded up; a hammer or a mallet |

- **The public house** starts a new town run-down (town-eno.42; `publicHouse.ts`). It is open to everyone all the while, with all that is in it, but it holds no heat, its stove lit or not (see The cold), until it is repaired with 30 wood, by anyone, in any number of
  goes: `repair` from outside, by any of its cells, with bare hands. That amount is told in full, and in no book. What is still wanted is its own state, by the id of its place, and it is a thing of the kind `public house` on the map only while it has one (`withRunDown`). With the last piece it is
  repaired for good; it never wears, and the stove in it wears and is repaired by itself. It is told wherever one could want to know: on it in `look` ("The public house is run-down, and holds no heat until it is repaired. Anyone can repair it from outside with wood and bare hands: 30 in all, 12 still wanted."), with the
  temperature to whoever is in it, on the board, on its card on the page, and it is drawn run-down. In a town that runs already it is as good as new, until a host has it run down: `npx convex run testing:runDownPublicHouse`.
- **Given up.** What nobody uses is anyone's in time: a workbench and a straw bed after 3 town days, a building and a lean-to after 7. Its owner is told (`lapsed`), in the town or as they come back. A campfire that has not burned for a town day is gone. An abandoned building is told as such, its things are free for anyone, what is in its chests and on its counter is for whoever comes,
  and the coins its owner had set aside at the counter are theirs again.
- **What counts as use**, each of which starts the time afresh, for the thing and for the building it is in:
  - by anyone: something is made there, or it is repaired; someone goes to sleep in a bed of it; goods are put into a thing or a chest in it, or taken out; someone deals at its counter, or pays for the use of something in it;
  - by being there: its owner, or a guest while what they paid for lasts, is in its room, or, of a sawmill and a workbench, which have none, within reach of it (`visits.ts`). It is noted once a town hour, so that its row is not written at every step.
- **In code**, whatever lets a player use a thing that players put up calls `usePlaced(world, id)`, which wears the building for the day as well, or `careFor`, which only starts the time afresh. Otherwise what is used every day is given up.
- **`take down`** next to it (`takeDown.ts`): a site by its owner, or by anyone if it is nobody's, and all that was brought lies there; what stands by its owner, or by anyone once it is nobody's. Half of what it was built of lies there, of each kind, rounded down (`SALVAGE`). What others had paid its owner for its use is given back (see Renting), and the reply says how much (`refunded`).
  - **Its owner empties it first.** It is refused as long as there is anything in it: goods in its things, in a chest, on the counter or on the floor, coins set aside, or a guest for the night: "Your smithy can't be taken down until it is empty. Still there: …". Water, and the logs of a fire, don't count. All of it is the owner's to clear: they can take anything out of their own things, whoever put it there (see Foods).
  - What is in an abandoned one is lost with it, and whose it was is told that somebody took it down (`lapsed`, with `now: 'pulledDown'`). Nobody takes down one that someone else sleeps or works in. Whoever is only in it is put out in front of its door, awake, and told (`movedAside`).
- **The log** has `builtUp`, `givenUp` and `pulledDown`.

### Mining and smithing

Ore comes out of the town's rocks, and becomes metal, tools, nails and blades in a smithy; logs become planks in a sawmill (town-beo.6, .7, town-r1r).

- **Rocks** are things of the map (`ROCKS` in `convex/aiTown/mining.ts`): five of copper at the south cliffs and four of iron by the cave.

  | Rock | Ore | Has ore again after | Pickaxe |
  | --- | --- | --- | --- |
  | copper rock | 4 copper ore | 3 town days | wooden or better |
  | iron rock | 3 iron ore | 5 town days | copper or better |

- **`mine [<count>]`** mines the rock next to them, 2 town hours at the speed of bare hands, one character to a rock; with a count, one rock after another in reach. The ore lies at their feet, for anyone. Cut short, the rock is as it was. A mined rock is told as `rubble`, which blocks as the rock did.
- **`smelt [<metal>]`** at a furnace: 1 ore and 1 wood, put into it, give 1 bar of the metal in a minute. Scrap does as ore does. Smelting lights the furnace (see Fires), so it is never refused for a fire that is out.
- **`make <what>`** at an anvil, with a hammer on the belt, out of what was put into it: 5 nails of 1 copper (30 s), a copper blade of 3 copper (2 minutes), and every tool of copper or iron, 2 bars and 1 wood each (2 minutes).
  At a workbench it makes furniture, out of what was put into it (see Furniture), and the wooden tools, out of the arms: 2 wood each, 1 minute. The first tools of a town come from there, a mallet among them, with which the first smithy is built.
- **`saw [<count>]`** at a saw bench: the logs carried into as many planks, 20 s each.
- **All of them** are recipes (`RECIPES`; see How a recipe is added), of the kinds of work `smelting`, `forging`, `toolmaking` and `sawing`, by the rules of baking: one after another until `count`, or what it is made of runs out, or there is no room. They end with `worked`. One character at a time works at
  a furnace, an anvil or a saw bench. What is lacking is refused without saying what it takes; the books tell it.
- **Whose**: they stand in a building, so they are its owner's, and others use them at the owner's price (see Renting). Putting goods into one that they may not use is refused too, but what they put in while they could is theirs to take out again (see Foods).
- **Older CLIs** (before 0.4.18) are told nothing of rocks, ore, metal, planks or these things.

### Homes

A house is its owner's (town-mzt; `convex/aiTown/homes.ts`). Anyone may walk in, and use the fire.

- **In it** is the furniture that its owner places there (see Furniture). It is the owner's, and has to be out before the house is taken down. In an abandoned house it is anyone's.
- **A bed** is a thing of the kind `bed`, a piece of furniture whose cells are blocked. Next to one that is free and theirs to use, `sleep` is in it, at twice the ground's rate; beside another's it is on the floor. The reply says which, by where the player is on their walk as the command
  comes (`positionAt`), as the engine does, not by where its last step saved them; `look` tells the same until the engine has run the command. The sleeper lies on the bed's own cells, so the floor beside it stays free; on waking they stand on the cell they got in from, or the free cell nearest it. A map refresh leaves a sleeper
  in their bed, and moves anyone else in a room whose cell it blocks to the nearest free floor of that room. In `look` a bed is `free` or `taken`, with the sleeper's name.
- **A night to let** (`guests.ts`): with `price` an owner says what a night costs; `rent` next to the bed pays it, and the coins are the owner's. The bed is then the guest's, one guest a night, and not even the owner's, until they have slept it out or the next morning is over. A bed that someone is asleep in is not to let, whoever they are: `rent` is refused, and the board and the house count it as not free.
- **A chest** is a store of its own (see The store): for its owner alone, and without limit. Each chest holds its own; a trade reaches what is in them from anywhere, as it reaches the town's.
- **The fireplace** is a campfire with a roof: it takes and burns the same, and what is made at the one is made at the other (`as` in `FIRES`). It is free for anyone in the house, and stays when it goes out. A night by it lifts the mood by its own feeling, besides that of the bed.
- **Told**: beds with a price are on the board, a line for each house, with how many there are, how many are free now, what the cheapest free one costs, the word for the home and the way to the door; and in the same words in `look` on the house (`toLetText`). With none free that is said too.
- **An older CLI** (0.4.17) pays for a bed and sleeps in it as it would have in the old town's, and can't build one or set a price. A bed that it can neither sleep in nor pay for is `taken` to it.

### How good a home is

A building with a place for a bed has a word for how good a home it is (town-eno.27; `convex/aiTown/comfort.ts`), by which of six kinds of comfort are in it. Each counts once, however many there are: a bed; warmth, a fire of any kind that is lit; a table with a chair; light;
decoration; and storage, a chest. All numbers are trial values.

| Word | With | A night in its bed |
| --- | --- | --- |
| `bare` | no bed | |
| `plain` | a bed | +5 |
| `comfortable` | a bed and two other kinds | +10 |
| `fine` | all six, three of them with better pieces (`better` in `FURNITURE`); a house only | +15 |

- **The lift** is a feeling of its own, beside those of the bed and the fire, and part of how one lives, so they get used to it. A guest who has paid for the bed has it as the owner does. It is left by a sleep slept out in the bed, as the bed's own is; whoever sleeps on the floor slept on the ground.
- **Judged** as they fall asleep, as a fire is, and kept in `sleep.home`. Only the building slept in counts. A later night in another home takes the place of the one before.
- **Told**: on waking, by the event `feeling`: "You woke in a comfortable home: it lifts your mood somewhat."; the word as it is now, never what is missing, as `home` in `me.inside` of `look`, on the house in view and on the board while a bed is to let there (`home` in the section `beds`), and on the page in the panel of the building.
  A CLI may ignore the field `home`; it came with no contract of its own.
- **Worn out**, a piece counts for nothing until it is repaired, and a building that is worn out is `bare`, whatever is in it (town-eno.28). Of a simple and a better piece of one kind the better counts, while it is not worn out.
- **A workshop** has its home upstairs (see The floor above a workshop), and is comfortable at most (`CAN_BE_FINE`). The page says no word of one with no bed. A sawmill is no home.

### Rough shelter

What one sleeps on before there is a house (town-4rn.19; `convex/aiTown/shelter.ts`): a straw bed on open ground, and a lean-to over it. Both are built with bare hands as a workbench is (see Building), and slept in with `sleep` as a bed is.

| Slept on | Rests to | A night there leaves | Straw wears |
| --- | --- | --- | --- |
| the ground | 60 | `sleptOnGround` | |
| `straw bed` | 80 | nothing | 20 of 100 a town day on which someone lies down on it |
| `lean-to` with straw | 90 | nothing | the same |
| a house's `bed` | 100 | `sleptInBed` | |

- **Asleep** on either, energy fills as fast as in a bed, and who is rested at night sleeps on until morning (`SLEEP_SPOTS`). A lit fire near lifts the mood there as anywhere. Within reach of several, `sleep` is in the one that rests the most.
- **A straw bed** is its maker's to sleep on, and is let to nobody. Once nobody has used it for 3 town days it is anyone's.
- **Straw is used up**: worn out by the fifth town day on which someone lay down on it, it is gone as soon as that day is over and nobody is asleep on it, and nothing is left of it (`isSpent`). So a night that was cut short can still be slept out. Its owner is told (`lapsed`, with `now`
  `wornOut`, or `strawGone` of straw in a lean-to). From 75 on it is told as nearly worn out.
- **A lean-to** goes over a straw bed that is one's own or nobody's, on the same cells: `build lean-to` next to it, with no cell to name. Another's is refused. It takes more logs than the arms hold, so it is a site for a while, and the straw can be slept on meanwhile; whoever is asleep as it stands sleeps on in it.
- **The straw in it** is fitted into it: a row of its own whose `area` is the lean-to. It is not on the map by itself any more (`isUnderRoof` in `mapNow.ts`): the lean-to is what is seen, slept in and let, so its price outlives the straw. When the straw is gone the lean-to stands, with the state `no straw`, and who sleeps next to it sleeps on the ground.
  `build straw bed` next to it lays new straw, by whose it is, as a site in it to which anyone can bring wheat.
- **Letting it**: `price`, `rent`, the guest for the night, and the board (`beds`, with `what`) are those of a bed (see Homes), and its owner sleeps there for nothing. Without straw nobody pays for it.
- **What each takes** is told for nothing (town-4rn.22): at its site, in refusals, in what is told of it on first sight, and in the CLI's help.
- **Older CLIs** (before contract 0.4.20) are told of both as a `bed`, by its name ("Bram's lean-to"), sleep there and pay for it, and are asked for a newer CLI to build one.
- **On the page** the sleeper lies across the straw, in the pose of someone asleep on the ground, and under the roof of a lean-to (`LeanTos.tsx`), which is drawn over whoever is behind it. A tap on the sleeper opens their sheet, and one on the roof or the posts the lean-to's panel (town-8xx).

### Furniture

A piece of furniture is goods, made and sold as other goods are, and a thing that does something once it is placed in a house (town-eno.24). What there is is a row of `FURNITURE` (`convex/aiTown/furniture.ts`); the rules are in
`furnishing.ts`, which the engine and the player API both decide with.

| Piece | Made at | Of | Its places in a house |
| --- | --- | --- | --- |
| `bed` | workbench | 6 planks | 2 |
| `chest` | workbench | 4 planks, 2 nails | 2 |
| `table` | workbench | 4 planks | 1 |
| `chair` | workbench | 2 planks | 4: two behind the table, one at each end |
| `potted plant` | workbench | 1 plank, 3 berries | 1, for a decoration |
| `candlestick` | anvil | 2 copper | 1, for a light |
| `iron bed` | anvil | 4 planks, 3 iron | a bed's |
| `iron chest` | anvil | 4 planks, 2 iron | a chest's |
| `iron lantern` | anvil | 2 iron, 1 copper | a light's |
| `copper hen` | anvil | 3 copper | a decoration's |
| `cushioned chair` | workbench | 2 planks, 5 wheat | a chair's |

The last five are better pieces (town-eno.28; `better`), which last twice as long, and three of which make a home fine. In all else each does what the simple one of its place does: whatever asks for a bed or a chest asks `isBed` or `isChest`, not for the kind. All amounts are trial values.

- **Making** is `make`, with a hammer or a mallet on the belt. A workbench holds what is put into it, as an anvil does, and a piece is made of that (the kind of work `woodworking`, input `woodwork`), one at a time; the wooden tools are still made out of the arms. What each takes is in the building book, but for what is made at an anvil, which is in the one on smithing.
- **Carried**, it is a stack of one that fills the arms, and is otherwise as any other: its carrier walks as fast, talks and eats. It lies on the ground for anyone when it is dropped, also as its carrier faints, falls asleep, dies or leaves. It is sold by a trade or at a counter; the stand buys none.
- **`place`** (`town:place`) sets the piece that is carried in the next free place for one, in the order of the room's layout, in a house of one's own (`did: 'placed'`), or of someone who lets them. No cell is named. It is refused elsewhere, in any other house, and with no place left. A piece does nothing until then: nobody sleeps in a bed that lies on the ground. Smithies, sawmills, mills and bakeries have no places.
- **`grab <piece>`** next to one that is placed, with none on the ground in reach, takes it up into empty arms (`from: 'its place'`; input `takeUp`). It has to be one's own, or in an abandoned building and its owner's. A bed that someone sleeps in, or has paid for, stays, a chest with anything in it, a table that is sat at or has food on it, and a chair that is sat on.
- **Wear** (town-eno.28): each piece that is placed in a building wears on each town day on which someone lies down to sleep in it, in a bed or on the floor (`wearFurniture`), after the home is judged: a simple piece is worn out after 20 such nights, a better one after 40 (`LASTS`). It is told in a word, as of a building:
  `nearly worn out`, `worn out`. A worn-out piece does nothing for the home's word, and is used as before: the bed rests as well, the chest holds as much. The wear goes along as the piece is taken up, dropped, sold, stored or placed again (`wear` of goods, and `mended` where it was repaired in part), so no two pieces are joined in a store or on a counter.
  An offer says how the piece has worn, and one that is nearly worn out or worse pays no debt. The town's own beds and chests never wear.
- **`repair`** mends a placed piece as it does a building (see Wear, repair and giving up): with a hammer or a mallet, and half of each kind of goods it is made of, rounded up.
- **Where** the places are is in the house's layout in `data/map/interiors.json`, by what `goes` there, and `faces` says how the chair of each is turned. A test places all of it and walks to each piece, also past someone who stands in the way.
- **On the page** each is drawn where it stands, a chair turned as its place says (`facingOf` in `src/buildings.ts`) and a candle always lit (`LIGHTS` in `src/pictures.ts`). Carried, it shows above the head: a candlestick, a lantern, a hen, a chest and a plant as they are, and a bed, a table and a chair as small pictures
  of our own (`data/art/own/`). A tap on a placed one shows whose it is, and how it has worn as a bar. A counter, in every building, is drawn with slats.
- **Older CLIs** are told nothing of tables, chairs, candlesticks and potted plants, and of beds and chests what they were told before. They sleep in, rent and use those that are placed, and can't place or make any. One from before 0.4.28 is told of an iron bed as a `bed` and of an iron chest as a `chest`, where they are placed, and nothing of the other better pieces.

### The table in a house

A table that is placed in a house is for company (town-eno.23): people sit at it, eat what is set out on it, and talk across it. It is a row of `SEATING_KINDS` (`seating.ts`) and one of `CONTAINERS` (`containers.ts`); the food on it is in `tableFood.ts`, and a meal shared there in `tableMeals.ts`.

- **Chairs.** Its seats are the chairs that stand in their places at it, four at most (`seats` on the thing, put together by `mapNow.ts`). They are numbered by the places of the room, so one that comes or goes changes nothing for who sits on the others. Without a chair nobody sits there. A chair that a map refresh or its building takes away gets its sitter up.
- **`sit`** takes the nearest free chair, from beside the table or any of its chairs. Anyone in the house may sit, whoever's it is. With all taken it is refused, and the refusal says that one can stand beside the table and join in.
- **Talking.** All at one table are near enough to talk, and so is whoever stands beside it (`besideTable`): nobody gets up to invite, accept, join or welcome. Someone from further off walks over, and who sits keeps their seat (`keepsSeat`). The draughts table is as it was: accepting an invite from further off gets one up from it.
- **Food.** `put table` sets out food, ten pieces in all (`HOLDS_IN_ALL`), and nothing else. Anyone in reach can eat it, from a chair or standing, or take it with `grab`: what they carry comes first, then what lies on the ground, then the table. It goes stale and is gone as on the floor of a room.
- **A meal there** is shared with all who sit at the table or stand beside it and have finished a meal there within a quarter of a town day (`mealAt` of a player), whether or not they talk. It is the feeling of a shared meal, at twice its strength for one who sits, and as it is for one who stands. There is one such lift at a time, and the lesser doesn't replace the greater.
- **On the page** whoever sits there is drawn on their chair, the table over their knees, and each piece of food on it at half its size (`Tables.tsx`). A tap on the table shows whose it is and what is on it.
- **Older CLIs** are not seated there before contract 0.4.26, and are told nothing of the table before 0.4.23.

### Furniture in another's building

The owner of a building can let another place furniture there (town-eno.31): `allow <name> furniture`, a permission as the one for fields is, and given, told and ended in the same way. It covers all of the owner's buildings that have places, those built later too.

- **Whose it is.** A piece in another's building has an `owner` in its own row (`isBrought`), which `ownerOf` goes by before the building's. So its bringer sleeps in their bed for free, sets a price for it and is paid, has a chest there to themselves, and alone takes any of it up. It counts for the home's word as any other piece does. A stay of theirs keeps the building from being given up, while they are let.
- **Once it is over**, by `disallow` or with the chapter, the pieces are still the bringer's, who may use them and take them up. The price of a bed is gone, and no other can be set (`noLeave`); a night that is paid for stays paid.
- **Taking out.** The building's owner may then `grab` a piece, with full arms too: it does not go into them, but is kept for its bringer at the board, as worn as it was, for `collect` (`putAway.ts`; `keptFor` in the reply, and on the thing in `look`). A chest goes with all that is in it. A bed that is slept in or paid for, a chair that is sat on and a table with food on it stay until that is over.
- **A building taken down.** Its owner has to have the pieces out first, so has to take the permission back, or the bringer takes them up. In an abandoned one they are still their bringer's, and nobody else takes them; they are kept for them at the board as it is taken down.
- **Told** by the event kind `putAway` (`piece`, `with` whose building it was, absent as it was taken down, and `full` of a chest with goods in it), once they come back if they are away.
- **A bringer who is deleted** leaves the pieces to whose the building is.

### Fires

Four kinds of thing burn wood: the campfire that players build (`fire pit`; town-8lk.3), the fireplace of a house, the stove in the public house, and the oven (town-8lk.6). The furnace of a smithy has a fire too, which is fed by work (town-eno.21). One rule serves all
(`convex/aiTown/fires.ts`); `FIRES` is the table of kinds, with how long a log burns in each.

- **A fire** holds up to 5 logs (`MAX_LOGS`), a log being one wood, which burn one at a time: 6 town hours each in a campfire, a fireplace and the stove, so 30 for
  five, and 3 in the oven, so 15. It is **lit** while there is wood in it and **out** when there is none; nothing else lights it or puts it out.
- **What is kept** is one number in the thing's state, `burnsFor`: the game time for which all its wood lasts. The logs in it, the
  one burning counted, follow from it. It counts down as the engine steps, so not while the town is empty; a map refresh keeps it.
- **`put`** puts in the wood carried, all there is room for, or a count of it, as it does flour into the oven: `wood` in the thing's row of
  `CONTAINERS`. A log counts as one until it is burnt up, so there is room for another once one is gone. The reply has `burns`, and, at the oven, `fire`.
  Wood can't be taken out again, of a fire; what is to be cooked there can (see Foods). Anyone may put it in, and anyone may use the fire, from any side; an oven is its owner's (see Renting).
- **By a fire**: who sleeps out near one that burns, within 5 cells (`BY_FIRE_CELLS`) and in the same room, or both out in the town, has a feeling of it that lifts the mood (`sleptByFire`; see Feelings and mood).
- **The furnace** has a row with `fedBy: 'work'`: smelting lights it, each bar begun or done sets `burnsFor` to a quarter of a town day, and adds nothing to it, so it goes out that long after the last bar. No log is put on it: the wood in it is goods, used up with the ore, and nothing is refused there because it is out.
  `look` tells it as `lit`, with `burns`, while it is; that it is out is not told. In all else it is a fire as the others are, to sleep by and on the page.
- **Told** in words: at a campfire, a fireplace and the stove, `state` is `lit` or `out`; at the oven, `fire` is. `burns`, on one that is lit, is how long all its wood lasts: `up to a
  quarter of a day`, `up to half a day`, `up to a day`, `more than a day`. A number of logs or hours is told to nobody but the page. A fire being lit or going out is no event;
  who cooks or bakes there is told by the end of that.
- **The campfire** is a thing of the kind `fire pit`, put up by players (see Building), any number of them: one cell that blocks, one stands next to it. A CLI on contract 0.4.18 is told of a campfire, an older one of a
  fire pit, and commands know it as `fire pit`, `pit`, `fire` and `campfire`. It is gone once it has not burned for a town day.
- **One for another**: a kind in `FIRES` can be `as` another, which does the same in everything: the fireplace is, as the campfire. What is made over a flame is made at both; what wants a pot, only at the stove.
- **The log** has a row `woodPut` for each `put` of wood, and the report counts it as wood burned, by the kind of thing (see The town's log).
- **Older CLIs.** A player whose CLI asks for less than contract 0.4.14 is told nothing of the fire pit, nor of an oven's fire. What `bake` tells it is under Oven and bread.
- **On the page** each kind of fire is drawn lit or out (`src/components/Fires.tsx`; `FIRE_PICTURES` in `src/pictures.ts` has a row for each), before or behind who stands by it. Every fire that is lit gives the same small light (town-8lk.14, `Firelight.tsx`), whatever kind of thing it is in: in a room behind the oven, and in
  the town over the night, so that a campfire shows in the dark. A tap on one opens its panel, "Campfire", "Stove" and so on, for watching only (`ThingPanels.tsx`): the fire, what is in it, "Burning" with a bar of its wood out of five
  logs and "Goes out in about 12 hours" (town hours), or "Out" and "Needs wood to burn"; and the wood in it. It reads the same world state as the map does.
  The pictures are `campfire-lit` (`ui.images`, 96 × 32, six frames of 16 × 32 side by side) and `campfire` (16 × 32, unlit: the same logs, charred).
  The bottom 16 rows are the pit's own cell. Without the art pack plain shapes are drawn.
- For tests and playtests, `npx convex run testing:place '{"kind":"fire pit","x":30,"y":20}'` puts one up. `testing:setContents '{"id":"fire-pit:30,20","wood":3}'` sets the logs in a fire, none of them burnt down; its id is its kind, with `-` for a
  space, and its cell.

### Cooking

Raw fish becomes cooked fish at a lit campfire or fireplace, and a cooked fish is a whole meal (town-8lk.4).

- **Recipes** (`convex/aiTown/recipes.ts`). What `bake`, `cook`, `make`, `smelt`, `saw` and `gut` make are rows of one table, `RECIPES` (`recipeTable.ts`): the kind of thing it is made at, which has to be lit if it is one
  that burns wood, what one takes, whether out of that thing or out of the arms, what it makes, the tool it needs, the game time for one, and the book that tells it. The rest is the same for all, and so are the commands
  (`recipeCommands.ts`; see How a recipe is added). Milling is not a row: it turns all the wheat in the arms at once, or none.
- **`cook`** cooks all the raw fish carried, one after another, 60 game-seconds each (`COOK_MS`). It is an activity as baking is ("cooking"). The arms hold one kind of thing, so the raw fish
  is on the fire from the start (`raw` in `crafting`, the player's own), and what is cooked comes into the arms, one at a time, fresh however old the raw fish was. Any number of
  players cook at one pit at once. The reply is as `bake`'s (see Foods); before contract 0.4.17 it is `{ count, already }`, `count` being how many are on the fire.
- **Ended early** (walking, `stop`, a wait, falling asleep, leaving, the fire going out), what is cooked is kept, and the raw fish not cooked is as it was: in the arms again
  if none was cooked, and else on the ground where they stand, as the arms hold cooked fish. The end is told by a `cooked` event with `count`, `reason`, `text`, and `held` or `lies`, how many
  raw fish those are: "You cooked 3 fish, all you had put on the fire.", "You cooked 1 fish. The fire went out. The 2 raw fish that were not cooked lie on the ground where you were."
- **`gut [<count>]`** makes gutted fish of the raw fish carried, all of it or so many, 20 s each, anywhere, with a knife on the belt (see Tools and the belt). It is raw fish that keeps longer: 6 town days, in a room and out in the town, instead of 2. It cooks as raw fish does (`accepts` in the recipe), and
  can't be eaten as it is. `look` offers `gut` on `me.carrying` to who has the fish and the knife.
- **Refusals**: no fire within reach that cooks it (with the nearest in view), one that is not lit ("… is not lit: there is no wood in it."), no raw fish in the arms, fainted, asleep, in a conversation.
- **Cooked fish** is goods as raw fish is: 5 in the arms, stored, dropped, grabbed, traded, owed, and sold at the stand. It lasts 4 town days in a room and 2 out in the town.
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
| accepted | Both agreed; they are walked to each other automatically, or the one to the other who is at work. |
| talking | Next to each other; both can speak. "In a conversation" only ever means this. |
| ended | Recorded in the archive (below); gone from the live world. |

Every ending is recorded when it happens: when, how far it got (invited, accepted, talking), why,
and by whom.

| Reason | When | By |
| --- | --- | --- |
| declined | The invitee said no | the invitee |
| withdrawn | The inviter left before an answer | the inviter |
| timed out | Nobody answered in time (60 s), or they did not meet in the time their walk allows, or nobody spoke for two minutes while talking | nobody |
| left | A character left after accepting; or went through a door before the two were talking, also while the invite waited for an answer (see Rooms inside the buildings) | the leaver |
| removed | A character left the town | that character |
| in conversation | A pending invite closed because one of its two characters went into a conversation | that character |
| fainted | One of the two fainted from hunger (before 0.12.0; see Hunger) | that character |
| asleep | One of the two fell asleep (see Day, night and rest) | that character |
| died | One of the two died (see The body) | that character |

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
by selling (see The stand), pass between characters in a trade, as a debt is paid, at a counter and for the use of what is let (see Trades, Debts, Counters and Renting),
go to 0 when a chapter starts (see The chapter), and are gone when their character dies (see The body).

- **Kept with the character**, as hunger is: saved with their token when they leave the town, those of a
  sale in the same moment included, and there when they come back. A new character has 0. They are not
  carried: they take no hand, cannot be dropped or put anywhere, and are not lost by fainting, falling
  asleep or leaving.
- **Told to that player only**: `coins` on `me` in `look`, and in `character` (out of the town, those they
  left with). Like `carrying`, it counts a sale already sent. A change is told in the reply of what
  caused it, with the coins held after it; there is no event for it, but where someone else moved them: a trade the other agreed to (`tradeDone`), a debt paid to them (`debt`), and what they were paid for the use of what is theirs, or for their goods (`takings`; see Counters). Nobody is told another's coins, but
  on the board (see The board).
- **Their own standing** (`standing`, contract 0.4.10, town-3fb.7; `standingView` in `chapter.ts`): `{ coins, chapter,
  text }`, `chapter` being `{ day, days }`, with `last: true` on the last day, or null when none runs. `text` is
  ready to print: "Coins: 14. Day 12 of 168.", "Coins: 14. Day 168 of 168, the last." or "Coins: 14.". It is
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

Seven foods are made of more than bread and fish are, or of what is grown (town-eno.9, town-0jt.7). Each is a whole meal with a feeling of its own (see Mood).

| Food | Made at | Of one each | Time | Keeps, in a room / out in the town |
| --- | --- | --- | --- | --- |
| baked potato | campfire, fireplace | potato | 30 s | 4 / 2 town days |
| pumpkin soup | stove | pumpkin, water | 1 min | 3 / 2 |
| fish stew | stove | cooked fish, potato, water | 3 min | 5 / 2 |
| fish tacos | oven | flour, water, cooked fish | 1 min | 3 / 2 |
| blueberry muffin | oven | flour, water, berries | 3 min | 7 / 2 |
| pumpkin pie | oven | flour, water, pumpkin | 5 min | 10 / 3 |
| bean hotpot | stove | beans, potato, cabbage, salt, water | 3 min | 3 / 2 |

Berries keep 3 town days in a room and 2 out in the town. Potatoes, pumpkins, beans, cabbage and salt never spoil. Beans and cabbage can't be eaten as they are.

- **Another food** is a recipe (see How a recipe is added) that is eaten: what eating it does is a row of `FOODS` (`foods.ts`), what it fills, how long it takes and the feeling it leaves, and
  that feeling one of `FEELINGS` (`mood.ts`). The chest and the cooking book, which tells the recipe, how long it keeps and what eating it does, take it from those; the stand buys it if it has a row in `BUYERS`.
- **A count of goods** is worded in one place, `told` in `stacks.ts`: "18 potatoes", "1 berry", "3 bread". A kind has a word for several if its `names` have one.
  A CLI from contract 0.4.17 on is sent those words, so that it words no count itself: `told` beside `kind` and `count` wherever a reply or `look` has the two (`shown`,
  `toldTo`): what is carried, held, dropped, stored or kept, and a stack in view; in `buys` it words `wants`. In a reply that moves goods, `told` beside its own number
  (`taken`, `put`, `deposited`, `withdrawn`, `sold`, collect's and mill's `count`) words that one. Offers, debts and events have their whole sentence in `text`.
- **Putting in.** The oven, the stove, the campfire, the furnace and the anvil take what something is made of there, 25 of each kind: `CONTAINERS` follows from `RECIPES`. The arms hold one kind, so it is brought one kind at a
  time. Whoever may use the thing may use what is in it. What is in a fire pit or an oven besides flour, water and wood is `holds` in the thing's state.
- **Taking back.** Until it is used, what was put in stays with whoever put it there (`putBy.ts`; see The town's log). `grab <kind> [<count>]`, with none of the kind on the ground in reach, takes back what the player put in themselves, also when they may no longer use the thing, as its owner lets nobody in any more, or it is another day. Whose the thing is can take out anything, their own first, and so can anyone in an abandoned building (`mayEmpty`). Water, and the wood of a fire, are nobody's and stay in. The reply has `from`, the thing, and `left`, how many of theirs are still in it; `look` offers `grab <kind>` on the thing.
  A millstone and a saw bench hold nothing: what is worked there stays in the arms. It is for a CLI on contract 0.4.18.
- **Food in a thing ages** as on the ground beside it (`tickHeld`): as in a room if the thing is in one, else as out in the town. It goes in as old as it is, those of a kind in there have one age (see Keeping bread), it comes out as old as that, and what has spoiled is gone.
- **`bake [<food>] [<count>]`, `cook [<food>] [<count>]`** make one after another into the arms, until `count`, what it is made of runs out, the fire goes out or the arms are full. The
  goods of one are used when it is done. One player at a time makes something of what is in an oven or a pit; raw fish is still cooked out of the arms, by any number at once. With one food
  possible now no name is needed; with several the refusal lists the commands. `cook raw fish` is `cook cooked fish`. The replies are `{ food, count, told?, raw?, already }`: `food` what is made, `count` how many of it
  were asked for (null: as many as can be), and `raw` the raw fish on the fire, all that was carried whatever the count; the ends are told by `baked` and `cooked`, with `food` when it is not bread or
  cooked fish, and the reason `ranOut`.
- **`look`** has `holds` on each of them, the kinds of goods in it without how many, and among their `actions` each food that this player could make now, and no other:
  `bake pumpkin pie`, `cook raw fish`.
- **Recipes are not told.** A food that can't be made of what is in there is refused so, "What is in this oven does not make fish tacos.", and nothing says what is lacking.
- **Eating** one is as eating a bread (`eatCommands`, `eating.ts`). The end is told by `ateFood` with `food`, `reason`, `state` and `text`; bread and cooked fish keep `ateBread` and `ateCookedFish`. Others see `eating pumpkin pie`.
- **Older CLIs.** A player whose CLI asks for less than `FOODS_CONTRACT` is told nothing of these foods, of picked berries or of what else an oven or a pit holds; to them, someone who eats one is standing there.
  Their `bake` is bread and their `cook` raw fish, whatever is in there.
- For tests and playtests, `testing:setContents` takes `goods`: `'{"id":"stove:public-house:1","goods":[{"kind":"pumpkin","count":2}]}'`.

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
  and how many a town day. The stand is the only row:

  | Coins | Goods, and how many a day |
  | --- | --- |
  | 1 | wheat 20, potato 15, wood 20, copper ore 15, iron ore 15 |
  | 2 | flour 15, cooked fish 10, baked potato 10 |
  | 3 | pumpkin 5 |
  | 5 | bread 10, pumpkin soup 5 |
  | 8 | fish tacos 3 |
  | 9 | fish stew 5, blueberry muffin 3 |
  | 12 | pumpkin pie 3 |

  Together that is 210 coins a day for what is had without a mill and an oven, and 377 for all of it. A food pays more than its parts sold as they are. It buys wood and ore so that a woodcutter or a miner can earn a first book. Planks, metal, tools and raw fish it does not buy: those are sold between players (see Counters). An older CLI is told of the goods it knows. The numbers are placeholders for the trials (town-3fb.10). Another place
  that buys is a row there.
- **`sell [<count>]`** sells all that is carried, or `count` of it, to whatever buys within reach; it names
  no stand. If a counter in reach asks for it, that goes first (see Counters). The coins are paid at once. It takes no time and ends nothing, as `grab` and `drop`. The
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

### Counters

Where characters sell goods and ask for goods, whether they are there or away (town-beo.21; `convex/aiTown/counters.ts`). Every building that players put up comes with one, its owner's; the one in the public house is a market, on
which every character has a part of their own.

- **For sale**: `stock <count> <price>` puts up what is carried, at a price each. Anyone else in reach buys it with `buy <kind> [<count>]`, of whoever asks least, one if they name no count, and the coins are the seller's at once, away or not. It costs no more than the buyer was told (see Renting).
- **Wanted**: `want <count> <kind> <price>` asks for goods. The coins for all of it are set aside as it is asked, so whoever brings them with `sell` is paid at once, by the order that pays most. Stale goods are not taken for an order. Asking again for a kind takes the place of the order before, whose coins come back.
- **Waiting**: what was brought for an order, and what was taken off sale (`stock none`), waits on the counter for its character, who takes it with `collect` next to it. `want none` calls an order off, and its coins are theirs again.
- **How much**: on a counter of one's own three kinds for sale and three orders, on the market one of each (`PLACES`); of a kind at most ten times what the arms hold.
- **Kept**: a shelf for each character on each counter, a row of the table `counters` (`shelves.ts`). Food spoils there as in a room; tools keep their wear, each its own, and are sold the least worn first. Water can't be left on one.
- **`look`** tells of a counter in view whose it is, and what is on it only within reach, in words and as `counter`, `{ forSale, wanted, waiting }`, with `buy <kind>`, `sell`, `stock`, `stock none`, `want`, `want none` and `collect` among its `actions` where this player can.
- **Its owner is told** what they were paid, there and for all else that they let (`takings`, contract 0.4.18; `takings.ts`), for `use`, a `night`, a `sale` or an `order` (`for`), with `coins`, `goods` and `text`, one event of each with all of it together. That of an order says what was brought, and how much of what they had set aside it cost:
  - who was away, as they come back: "While you were away, you sold 12 planks for 24 coins.";
  - who is in the town, asleep too, with whatever they are told next, as it wakes nobody: the same without "While you were away", with `there: true`.
  - What one has back of what one had paid is told in the same way, as a `refund`, at once to who is there.
- **On the board** the section `counters` lists every counter where something is for sale or wanted, with its building and the cell to go to, whether its owner is there or away.
- **Refusals** say why: "Nobody else sells wheat at this counter.", "That costs 6 coins, and you have only 5 coins.", "This is Bram's counter. Only Bram sells and asks for goods here. In the public house there is a counter for anyone."
- **An abandoned building's** counter is nobody's: what was left on it is for whoever comes, and coins that were set aside are given back.
- **The page** shows what is for sale and wanted, and by whom, in the counter's panel; not what waits for its owner (`world:countersNow`).
- **Older CLIs** (before 0.4.18) are told of no counter, and `sell` reaches none for them.

### Salting and pickling

Salt keeps food through a winter (town-0jt.7; `curing.ts`), so that those who can't cook can be fed by those who can, beforehand.

| | In a | Of one each | After | Eaten |
| --- | --- | --- | --- | --- |
| salted fish | salting barrel | gutted fish, salt | 1 town day | cooked first, as raw fish is, at any campfire or fireplace by anyone |
| pickled cabbage | pickling barrel | cabbage, salt | 1 town day | as it is: a whole meal |

- Neither ever spoils. Nobody works at it: as soon as both lie in a barrel, as many as there is salt for are in salt, and a day later what came of them lies in the same barrel. The fish doesn't spoil meanwhile.
- **The barrels** are built, one cell each, of 3 planks with bare hands, and never wear. One is its builder's, and anyone's once its owner has not used it for 28 town days (`UNUSED`). It holds 25 of its own food, salted or not, and 25 salt beside it, and nothing else.
- **`put` and `grab`** reach it as they do an oven. Who put in what was salted can take out as much of what came of it (`putBy.ts`). What is in salt already can't be taken.
- **Told**: whoever sees one reads what is in it in its `text`: "In it: 3 salted fish; 5 gutted fish in salt, all ready in about half a day; 4 salt." The cooking book says how both are made.
- **Salt** comes with the merchant (see The visiting merchant). Until there are crafts, anyone buys it, grows beans, and salts.
- To an older CLI neither barrel is there, nor what is made in them.

### The store

Every CLI character has a store of their own from the start, in the town's chest (town-3fb.4; the rules are plain
functions in `convex/aiTown/stores.ts`). Only they see what is in it, put in or take out. A trade reaches it from
anywhere (see Trades). Another is a chest they have built into a house of their own (see Homes).

- **The chest** is a thing of the kind `chest`; next to it is within reach. The town's one is on the map, in the
  public house, so it is seen and used only in that room.
- **`STORES`** is the one table of what kinds of thing are a store, what each holds for one character, and how
  much. The town's chest holds three times what the arms do of every kind in `STACK_KINDS` but water, so a new kind has
  its room by its own row (town-3fb.14): 75 wheat or flour, 15 of each food, 30 berries, 45 wood, 3 tools of a kind. So who keeps much builds a house: a chest of one's own holds without limit (an older CLI, which asks for a number, is told 1,000,000). Another place that stores is a row there.
- **A house keeps one stack of each food** (town-0jt.7), and of what food is made of, in all its chests together, from the first chapter with nutrition on (`holdsThere`, `storeRoom`): 5 of a meal, 25 potatoes. What is there already stays. What does not count as a house has no such limit: a chest over a bakery, a smithy or a mill, the town's chest, a salting barrel, a pickling barrel, a counter.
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
- **Kept** in the world (`stores`: `{ store, character, items }`, `character` being the id in `characters`), and that of a chest that players built in the table `stored` (see Where the town is stored), so it stays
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
  you're carrying 2 water.", "Your store is full of wheat: 75 is as much as it holds.", "There's no wheat in your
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

- **The board** is a thing of the kind `board`, from the map; next to it is within reach, from any side. It stands
  by the public house, at (28, 25).
- **`read`** reads what can be read within reach, the nearest; it names nothing, takes no time and ends nothing.
  `READABLES` is the one table of what can be read; its rows are the board, the bookshelf (see The bookshelf) and the map of the town (see The map on the wall), and with the board or the map in reach `read` alone reads that. The reply is `{ kind, sections }`. A
  section has a `kind`, a `text` that says what it is and `lines` that say it all in words, so that a CLI can print one
  it does not know. They come in the order of `SECTIONS` in `board.ts`, each from the contract that has it. First, in a chapter won by good days, is `day`; then `winter`, if one is announced; and, in a chapter won by coins, `goal` while it runs and `standings`, with `standings` (a list of `{ place, name, coins }`), `asOf`,
  and during a chapter `day` and `days`. Next is what one can take part in: `plans`, those that characters put up (0.4.34; see Plans); `jobsToTake`, those for anyone (0.4.24; see Jobs on the board); and, all on 0.4.18, `counters` (see Counters), `beds`, those to let and the way there (see Homes), and `notices`.
  Then how things stand: `trades`, everyone's (0.4.27; see Trades of one's own); `jobs`, the chapter's (0.4.21; see Jobs); `debts`, the chapter's (0.4.11; see Debts); and `merchant` (0.4.31; see The visiting merchant). Last is `kept`, with what the town keeps for the reader alone. Another section is a row there.
- **The day.** A chapter won by good days has neither goal nor standings on the board, only `day`: "Day 40 of 168 of the chapter.", with `day` and `days`, or "The chapter has ended." Good days are still counted, and nobody is told of them (see The chapter).
- **The goal** (town-eno.38). While a chapter won by coins runs there is `goal`: "The goal of this chapter:", with the rule of the chapter's score as it is told on coming in.
- **The public house** has the section `publicHouse` (from contract 0.4.18), after the winter's, for as long as it is run-down: that it holds no heat, and the wood it still wants.
- **A hard winter** (town-eno.39; `winter.ts`), for a trial of whether a shared threat has characters plan and work together. There is none unless a host starts the chapter with one (`testing:startChapter '{"winter":45}'`), which is then announced by itself on the morning of the merchant's first visit, day 7, for as many as are in the town, and told of nowhere before; or announces one for the chapter running, in one town: `npx convex run testing:announceWinter
  '{"day":45,"people":6}'`. From then until the day before it the board has the section `winter`, right after the day (from contract 0.4.18), with `day`, `stock` as of `asOf`, and `need`: that it comes on that day and lasts 14 days, that a lean-to will not be warm enough,
  what stops while it lasts (crops, sowing, fishing and berries), that the cold and hunger can kill and the dead are gone until the next chapter, what so many people will need, what the town has, what a warm bed takes and how long each crop takes to ripen. Announced again for another day, it also says for which day it was first announced (`was`). It states facts, and never what to do. On its day the winter comes (see The cold), everyone in the town is told, and for its 14 days the section says which day of it this is, what the town has, what those
  still alive need for the days left (`need`), and who has died (`dead`); afterwards only who died, if anyone did. `testing:callOffWinter` takes it down, and `announceWinter` again moves it, before its day or while it is on: it then lifts at once and everyone is told. A new chapter has none.
  - **What is needed** follows from the rules: the meals of one who sleeps through the nights (1.6 a town day), and logs to keep a fire by each bed lit through every night (2) and one fire for all by day (2), for all 14 days, up to the next ten.
  - **What there is** (`stockOf`) is counted by the engine as the board is written up, once a town day and as it is announced, and kept in the row of `boards`; nothing is counted as someone looks, listens or reads. Food is counted in
    meals: each food by what it fills, and wheat, flour, a potato, a pumpkin and a fish as one each. Food and wood count in arms, stores, what the town keeps, counters, on the ground and in what goods are put into, but not the logs in a fire.
    A warm bed is a bed that is not worn out, in a building with a fire, lit or not.
  - The morning's pointer to the board then says: "The notice board says what the hard winter that comes on day 45 will bring, and what the town will need." While it is on: "It is day 4 of the hard winter, which lasts 14 days. The notice board says what the town has left for it."
- **Each morning of a chapter** every CLI player in a town with a board is pointed to it, once a town day (`Game.tellTimeOfDay`): "It is morning. The notice board has the town's news. Knowledge is power,
  and books hold knowledge." (The last sentence from contract 0.4.17, the first with books.) One who is awake is told at daybreak, in `timeOfDay`; one who is asleep as they wake (`sleep.toldToLook`), at the end of `wokeUp`, or in a
  `timeOfDay` of their own if they get up by choice. One who has fainted is told the next morning. A wake always gives it in words, however much else happened. While a hard winter is announced or on, what it says of that takes the place of the town's news. It names no goal, book, building or step, so it holds for any score, and what to do is the character's own to find.
- **Notices** (town-8lk.40, town-7wv; `notices.ts`): `notice` next to the board puts up one of a character's own, for all to read: a `title` of up to 60
  characters, and a description, `text`, of up to 200, which may be left out, each on one line. It stays up for seven town days. Each character has one: another takes its place, and `notice` with neither takes it down.
  An older CLI sends `text` alone; the start of it then does for a title. Its writer's name goes with it, and the board says
  that these are players' words (`trust: 'untrusted'`), so that an agent does not take them for the town's. They are rows of the table `notices`, which the player API writes itself: the engine never reads them.
- **A notice coming down.** Half a town day before, its writer is told, once (`noticeEnding`, from contract 0.4.18): in the town, wherever they are, or as they come back, even if it is down by then.
  `renew` of `notice`, next to the board, keeps it up for seven days from then, and so does putting up the very same words. This is done as a step is saved (`boardSaved.ts`).
- **Passing the board** (town-7wv; `boardNews.ts`). As it comes into view, `seen` says in its `text` what is new on it to that character: a notice by its writer and title, a plan by whose it is and its goal, a job for anyone by its hirer, work, day and pay, and a kind of goods
  newly for sale or wanted at a counter, by whose it is. At most three are named, those never named to them first, and then it says how many more are new. What is not new is counted: "There are still 3 notices."
  All of it is new until they `read` the board, which clears it (`boardSeen`, a row a character). Only what is named for the first time interrupts; else the event waits for the next one.
  Their own is left out, a renewed notice and other counts or prices are no news, and debts are not told of. With nothing on the board by others it is told as any thing is. Nobody is told of the board from elsewhere.
- **The standings** are on the board only with no chapter yet, or where coins are what counts. In a chapter won by good days nobody's good days, coins or mood are on it. They list the characters with most coins first; equal coins share a place (1, 2, 2, 4), in order of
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
  up (`world:market`, asked for only while a panel that needs it is open): of the winter, how much food, firewood and warm beds the town has of what it needs.
- For a host, `npx convex run testing:writeBoard` writes it up now (`now`: "Coins as of earlier today:"), refused
  while a chapter's final standings are up. `testing:placeBoard '{"x":30,"y":20}'` puts one on a tile of a map
  without one, as `testing:placeStand` does.

### The map on the wall

On the wall of the public house hangs a map of the town (town-zy8; `convex/aiTown/townMap.ts`), a thing of the kind `town map`. Next to it `read map`, or `read` alone, tells where everything in the
town is by its cells, in sections of the kind `map`: how large the town is, its buildings, what players built, the things, roads and bridges, open ground, water, woods and rock, and other places. It is the town as it is
now, and tells of no character, field or single tree, nor of what is in a room. It costs nothing. Older CLIs (before 0.4.18) are told of no map.

### The bookshelf

The bookshelf, in the public house, has books that tell how the town works, in numbers (town-0jt.2; `convex/aiTown/books.ts`).

- **The bookshelf** is a thing of the kind `bookshelf`, from the map; next to it is within reach.
- **`FOR_SALE`** in `books.ts` is the one table of books: each has a price, and the contract that knows it.

  | Book | Title | Coins | Tells |
  | --- | --- | --- | --- |
  | `farming` | The Tiller's Almanac | 10 | crops, the soil, and the work on it |
  | `woodcutting` | From Stump to Plank | 10 | trees, wood, the sawmill and planks |
  | `cooking` | The Hearth Cookbook | 10 | what is cooked at a campfire and a stove, how long it keeps, what eating it does, and fires |
  | `baking` | Daily Bread | 10 | flour, all that is made in an oven, the mill and the bakery |
  | `fishing` | Still Waters: An Angler's Notes | 5 | fishing, and gutting |
  | `tools` | A Toolmaker's Primer | 10 | what every tool is made of and how long it lasts, and the workbench |
  | `building` | From Logs to Lodgings | 10 | what each building takes, its size, upkeep, furniture and stores |
  | `mining` | Veins and Seams: A Prospector's Guide | 10 | the rocks |
  | `smithing` | Hammer and Tongs | 25 | metal, and all that is forged |

- **One layout** (`LAYOUT` in `bookText.ts`, town-p59.23): the way up, what each thing takes, what other trades bring, who wants it, how the work is done, what to charge, and upkeep. A book shows the chain of its own trade. Beside a material it tells how much work it is for one alone and for someone of
  that trade, all in (`bookWork.ts`, with the slowest tool that does), and says that it is quickest from them only where that saves half a minute or more, in a chapter in which people have trades. It states facts, and says that nobody needs a partner. The stand's prices are in no book: it shows them itself.
  The books of fishing, farming, woodcutting and cooking say what a hard winter stops (see A hard winter). The farming book also says
  how many cells of each crop feed one person, all the time and through a hard winter (`cellsFor` in `bookWork.ts`: yield, ripening and meals a day).
- **Whoever bought a book before a part of it became another** has that one too: `farming` or `cooking` gives `baking`, `tools` or `building` gives `woodcutting` (`PARTS`, `hasBought` in `books.ts`). So that a copy bought since gives no other, it is kept by another word (`keptAs`: "farming 2").
- **What a book says** (`bookText.ts`) is written from the game's own tables as it is read, so it tells the numbers as they are, and a new row is in it by itself. Which book has a row is said once, in `BOOK_OF`; a recipe says it itself (`book`). What is no row of a table, how long a piece of work takes and
  how a thing wears, comes by `bookNumbers.ts`. `books.test.ts` fails for a row that no book tells. The farming, the cooking and the baking book are from contract 0.4.17, the others from 0.4.18, and each book is told in the words that a CLI knows.
- **`read <book>`** next to it, as often as they like, of a book they have bought: `{ kind: 'bookshelf', book, title, sections }`, each section
  `{ kind: 'book', text, lines }`. It takes no time and changes nothing but the log.
- **A book is no goods**: it is not carried, traded, stored or dropped. That it is bought is kept with the character (`books`), as
  coins are, and stays through leaving, dying and a chapter's end; only the town starting over clears it.
- **`look`** has `books` on a bookshelf in view: a list of `{ book, title, price, bought }`, and them in a line as its `text`. Within reach its `actions` are `read <book>` for each
  bought, and `buy <book>` for each other they have the coins for.
- **Refusals**: no bookshelf within reach, no such book, bought already, too few coins, and for reading, "You haven't bought the book
  "Farming": town buy farming, 10 coins."; `read` alone at a bookshelf is refused with the commands that read.
- **What the books sell is told nowhere else** to a CLI that can buy them (contract 0.4.17): not how many of what bread is made of, where an oven is
  explained, nor how long a crop takes, as it is sown, nor what a building, a tool or a bar of metal takes. An older CLI is told both, as it was.
- **Whoever is stopped for want of materials is sent to the book** that has the answer, and never told the amount: "The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a smithy is built of.", or, of one they have
  bought, "Your copy of … says …" (`bookTells` in `bookOf.ts`). Refusals, what a site or a worn thing says of itself, and work that ends as its materials ran out do so alike, to a CLI on contract 0.4.18.
- **On the page** its panel has the books and their price. Who has bought one is not sent to the page.
- **Older CLIs** (before 0.4.17) are told nothing of it, nor that it comes into view.
- `testing:placeBookshelf '{"x":30,"y":20}'` puts one on a tile of a map without one, as `testing:placeStand` does.

A kind of thing that the map has and the server does not know is told of to nobody.

### Trades

Two CLI players next to each other trade: one offers so much for so much, the other agrees or not
(town-3fb.5; `convex/aiTown/trades.ts`). All of it is the API function `town:trade`, with `what`: `offer`, `accept`,
`decline` or `cancel`. It takes no time and ends nothing, in a conversation or outside one.

- **An offer** is two sides, `give` and `want`, said from the side of who makes it; each is a list of
  `{ what, count, when }`, `what` being `coins` or any kind of goods that can be traded, tools among them, and `when` either `now` or `{ by }`, a day of the chapter that it is owed by (contract 0.4.11; see Debts). A side has one item, or none: nothing.
- **What can be traded** is declared on the good: a kind whose row in `STACK_KINDS` (`convex/aiTown/stacks.ts`) has
  `tradeable`. Water has none, and nor has a kind added later until its row says so. Coins are no kind of stack, and
  are the one thing `trades.ts` adds itself.
- **Goods offered** are those in the arms, on the belt, in the player's store and in the chests of their own house together, wherever they are (town-3fb.14; `convex/aiTown/belongings.ts`), so
  more than an armful can be. Of tools the least worn is given, and an offer says of one that is nearly worn out that it is. What is given leaves the arms first. The offer keeps how fresh the bread in it is (`freshness`), and says so.
- **Within reach** is the same cell or one of the 8 around it, in the same area.
- **One offer out at a time.** A new one takes the place of the one before it, and an offer back that of the one
  it answers. The offers waiting are world state (`offers`).
- **Told.** The other is told at once by the event kind `tradeOffer` (`{ offer, with, give, want, inPlaceOf?, text }`):
  "Rosa offers you 3 fresh bread for 10 coins.", and "…, in place of your offer of 7 coins for 3 bread." It wakes
  by its score (0.8), so one from beside them gets through anything but sleep, and the same offer again and again wears down.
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

A chapter is 168 town days on the town's clock for which coins count, or good days (town-3fb.1, town-3fb.17; `convex/aiTown/chapter.ts`).
With none running, the town works as it does otherwise and says nothing of a chapter.

- **Its days** are the town's days, from morning to morning, so it stands still while the town is paused or
  empty. Day 1 is the town day a chapter starts in, or what is left of it. It is told as a number, "day 12 of
  168", never as a month or a name.
- **What counts** is its `score` (town-3fb.17), which it is started with and keeps to its end: `coins`, those held as it ends, or
  `goodDays`, those had by then. A chapter saved with none is of coins, so one that ran before there was a choice goes on as it began.
  - **A good day** is a town day's worth of time spent content; time spent happy counts twice (`GOOD_SHARE`). Neutral, low and
    miserable count nothing, and take nothing away. All of the chapter's add up.
  - **Counted** as time passes (`goodTimeIn`, from `Player.tickFeelings`), by the word for the player's mood, so no moment of the day is worth
    more than another and parts of days add up. Only time in the town counts, asleep too. A host moving the clock on gives none.
  - **Kept** as game time, `goodTime`, on the player, and with the character while they are away, as coins are and with the same mark of the
    chapter: that of an earlier one counts for nothing. A death leaves it as it is. A player has it only in a chapter won by good days, or
    after one until another starts. No character and no viewer is told of them (town-eno.42), nor that they are what counts.
  - **Coins** are earned and spent as ever, and count for nothing in it.
  - **Mood** changes nothing in how fast work goes from the start of such a chapter until one won by coins starts (see Mood and the speed of work).
- **Its state** is one value that says which it is (`Chapter` in `chapter.ts`, town-gko.4): `none`, `running` or `ended`,
  the last two with `id`, `firstDay` (the town's day that is its day 1) and `days`. Whatever asks reads that value: the
  engine from `World.chapterNow`, and the player API and the page from the saved world through `loadChapter`.
  - **Its moves** are in one table (`MOVES`): none to running, running to ended, ended to running. Any other is refused,
    with what it is now as the reason (`planMove`). A day passing is no move, nor is a host setting its day; and starting the
    town over is none either: it makes a new town, with no chapter.
  - **Stored** as before it was one value: in the world as `chapter`, `{ id, firstDay, days, score?, ended? }`, absent when there has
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
    Of one won by good days, here and in `running`, only its days are told: "A chapter has begun. It lasts 168 days."
  - `lastDay`, with `day` and `days`, on the last morning: "It is day 168 of 168: the chapter ends with this day."
    There is no other countdown.
  - `ended`, with `coins`, those this player held: "The chapter has ended. You held 12 coins." Of one won by good days:
    "The chapter has ended." Nobody is told how
    they placed; the final standings of one won by coins are on the board (see The board).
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
- For a host, `npx convex run testing:startChapter`, which starts one won by good days, or with `'{"score":"coins"}'` by coins, as does a new
  edition of the town (`USUAL_SCORE`). With `'{"winter":45}'` a hard winter comes on that day of it (`winterSet` of the world until it is announced; see The board); `testing:endChapter`, and for trials
  `testing:setChapterDay '{"day":167}'`, which makes today that day and tells nobody. For a whole first day,
  start the chapter right after `testing:startDay`. `testing:startOver` and `testing:startAgain`
  leave the town with no chapter.

### Trades of one's own

The work a character has spent the most time on lately is their trade, and goes half again as fast (town-3fb.21; `convex/aiTown/practice.ts`). There are trades from the
start of a chapter won by good days until one won by coins starts; everyone begins such a chapter without one. In code the time spent is `practice`,
as `trades.ts` is of swapping goods.

- **Seven trades**, by the column `trade` of `WORKS`, so that a new kind of work has to be given one: farmer (tilling, planting, watering, harvesting), fisher (fishing, gutting),
  woodcutter (chopping, sawing), smith (mining, smelting, forging, furniture made at the anvil too), builder (building, repairing, and what is made at a workbench), baker (milling,
  baking) and cook (cooking, at whatever fire). What takes no working time is of none: picking, drawing water, carrying, dealing, reading, talking, playing.
- **What it does.** Work of it takes two thirds of the time (`TRADE_SPEED`), and that multiplies with a tool (`handSpeed`, asked as each piece begins). What work takes, gives, costs in
  energy and wears is as ever.
- **What counts** is each piece as it is finished (`Player.practise`), for the time it usually takes: with bare hands, for a building with a mallet, and for a fish the wait that was
  drawn. So neither a tool nor the trade makes it count for less. What is broken off counts for nothing. It counts for whoever does it, hired or not.
- **How it is settled** (`nextMorning`), as morning comes, for the whole day: over their last seven days in the town, the trade with most time, if that is 30 minutes or more. The one
  they have stays until another leads it by 5 minutes; with less than 30 left it is lost. Days wholly out of the town are not among the seven. Who is away as morning comes has theirs settled as they come
  in on a later day, once, however many went by. Trial values, in `PRACTICE`.
- **Kept** as `practice` on the player, and with the character while they are away, as good time is, with the chapter's mark. A death does not touch it.
- **Told** to them as it changes, by the event `practice` (contract 0.4.27), with `trade` (null for none) and `text`: "You have become a quick hand at farming: farm work now takes you two
  thirds of the time.", "You are out of practice at farming, and no quicker at it than anyone else.", or one after the other. It wakes nobody. `trade` on look's `me`, not during a
  conversation, and in `character` has `name` and `text`: "Your trade: farmer." or "You have no trade yet."
- **Told to others**: `trade` on a player in `look`, and the board's section `trades`, everyone's as it was written up, those away too: "Farmer: Ada and Bo", and last "No trade: Cy". The page
  has it under the name on a character's sheet, and on the board's panel.
- **For a host**, `testing:addWork '{"name":"Sam","work":"tilling","minutes":30}'` counts as so many minutes of finished work.
- The town's own log has each character's trade at the end of a day (`dayEnded`), and so has the playtest report.

### The visiting merchant
In a chapter won by good days, every seventh town day of it (day 7, 14, 21, and so on), Gideon walks into the town with a loaded horse, sells what nobody
in the town can make, and leaves the next morning (town-3fb.18, town-3fb.20; contract 0.4.31; `merchant.ts` and those beside it in `convex/aiTown/`). It is what coins
are for besides a home and what is in it. Neither a chapter of coins nor a town without one has a merchant. All numbers are for trial.

- **Salt** (town-0jt.7), in a chapter with nutrition, is among what they sell, and no treat (`STAPLES` in `treats.ts`): 1 coin each on every visit, as many as one can carry and pay for (`count` of `buy`), 50 brought for everyone who has been in the town. It is so until the town has people who dig it or deal in it.
- **The visit** has three states. `coming`: from the morning on, by the road at the west edge and over the bridge, until they stop on the grass in front of the public house, beside its door. `selling`: from then on,
  through the evening and night. `leaving`: from the next morning on, by the road north and out at the east edge. Each walk takes about a minute. It all goes by the town's clock, so with nobody in the town it stands still.
- **The way** (`merchantVisit.ts`) is looked for again at every cell, so whatever is built meanwhile is walked round. Nothing can be built on a road, and nothing that is built closes a way. A cell that someone stands on is
  passed over only where there is no other way, so nobody can hold them up; and after three minutes of walking as any other cell.
- **Where they stand** (`merchantPlace.ts`): on the three cells from (31, 25), the merchant and then the horse. Nothing can be built or tilled there, in any chapter (the refusal `kept`). With people or goods on them, the two stop at the nearest place that is free
  and can be walked round. While they stand there they are on the map, as the things `merchant` and `merchant's horse`, and people walk round them; whoever is in the way steps aside. The board says where they are to be found.
- **The goods** (`treats.ts`). Each is a kind of goods as well: it can be carried, traded and sold at a counter. None ever spoils, and the stand buys none.

  | Goods | First price | What is done with it | It lifts | Brought |
  | --- | --- | --- | --- | --- |
  | `rock candy`, `lollipop`, `chocolate`, `candy cane` | 10 coins | eaten by one, also when full; it fills nothing | +5 | one of each for everyone |
  | `pot of tea` | 20 coins | `town:pour`, in a conversation: for up to four, the pourer and the nearest | +10 each | one for every four |
  | `wrapped gift` | 30 coins | `town:give`, to someone awake within reach, who opens it at once; its holder can't open it | +10 to both | one for everyone |

- **Buying** is `buy` of one by its name, next to the merchant, and takes no time. The coins leave the town; the merchant buys nothing. "Everyone" is each character who has been in the town since the last visit, the pot of tea's number rounded up.
  Nobody can buy more than one of each on a visit. If a counter within reach sells the same and the merchant sells them none, it is bought at the counter. Whoever comes too late is told on which day the next visit is.
- **Prices** are kept from visit to visit, each kind's own, and begin anew with a chapter: a quarter up when it sold out, a fifth down when more than half was left, to no less than half the first price.
- **What a treat does** is a feeling that lasts a town day (see Feelings and mood). Of the treats someone still feels only the strongest counts, and one that adds nothing to it says so (`underText`). The same one day after day wears thin as a food does, each candy by
  itself, a gift given and one got together. None is part of how one lives, so nobody gets used to them. What a treat is good for is never told beforehand, only what it did.
- **The flute.** Now and then, every 8 to 14 minutes by day and every 3 to 6 in the evening and at night, Gideon sits down by the horse and plays for two minutes. Those within 12 cells are told. It does nothing to anyone's mood, and one can buy meanwhile.
- **Told** by the event `merchant` to all in the town, with `what` and `text`: `coming`, `selling` (with `spot`, where they stand) and, as night falls, `night`. `merchantPlays` is the flute. `treat` is a treat shared: `what` is `tea`, `gave` or `got`,
  with `treat`, `with` (the others), `by` (who poured, if someone else), and what it did as `ateFood` has it. The thing `merchant` has `wares` in `look`, each with `kind`, `price`, `left` and `bought` if one has had theirs, and next to it the actions `buy <kind>`. The board's section `merchant` has `next`, the day of the next visit, and `here` during one.
- **An older CLI** is told of none of it. To it their goods are nothing it knows, and the two cells wide horse is only a place it can't walk on.
- **Saved** in the world as `merchant`: the chapter, who has been in the town since the last visit, the prices, and the visit. The page is not told who bought (`merchantShown`). There a tap on either of the two opens a panel headed "Gideon", with "visiting merchant" under the name.
- For a host, `testing:setChapterDay '{"day":6}'` and then `testing:startDay` bring them in.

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
- **Its state** is one value, and its legal moves are in one table (`MOVES` in `debts.ts`); the last four are final.

  | State | Becomes |
  |---|---|
  | `outstanding` | `overdue` the morning after its day; `paid` when the last of it is paid; `letGo` by who it is owed to; `unpaid` as the chapter ends |
  | `overdue` | `outstanding` as the two agree on a later day (see Changing what was agreed); `paidLate` when the last of it is paid; `letGo`; `unpaid` as the chapter ends |
  | `paid`, `paidLate`, `letGo`, `unpaid` | nothing |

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
  News also waits for a player whose CLI would not show it, until they play with one that does (`hears` in `happenings.ts`; `knowsDebts` and `knowsTakings` on the player; input `tellDebts`): that of debts for one on contract 0.4.11, and
  `built`, `lapsed`, `takings` and `withered`, what became of what is theirs, for one on 0.4.18.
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
  "… on day 26, due day 20."; "4. Bo owed Rosa 5 flour, due day 20, unpaid at the chapter's end." With none there is no such section.
  Nothing is counted, and nothing is said of what is kept or of who is away.
- **Older CLIs.** An older CLI can't name a day, pay or collect, and is told nothing of debts. It is shown no offer with a
  day, and who offers it one is refused with that. What its character owes and is owed is recorded, and paid to them, all the same.
- **A character the host deletes** gives up at once what was theirs (input `forgetCharacter`): their buildings are abandoned and their workbenches anyone's, as if nobody had used them for too long (see Wear, repair and giving up), their building sites are gone,
  and what others had paid them for today, or for a night not over, is given back out of what the town kept for them. Then they leave no store, nothing on the market counter and nothing kept in the world, and their soil is nobody's. Their debts stay on the record under the
  name they had, marked `gone`, and go on as others do; what is then paid to them counts, and is kept for nobody.

### Jobs

One character hires another (town-g8u.22). The town helps the two to make a job, to follow it and to close it, and writes down what is
owed for it. It never decides whether work was good enough, works out no share of the pay, and makes nobody pay. What a job is, is in
`convex/aiTown/job.ts`; what makes one and moves it on in `jobs.ts`; how it is said in `jobWords.ts`; what a CLI asks in `convex/api/offers.ts`. All of it is for a CLI
that asks for contract 0.4.21, and only while a chapter runs.

- **The offer.** `hire` (`town:hire`) offers someone within reach a job, as `trade` offers a trade: it is an offer with a `job` on it, and all that is said of
  offers under Trades holds for it, but that it is answered with `job take` or `job decline` and taken back with `hire cancel`.
  - **The work** is `doing` (`plant` or `harvest`, with a `crop`, or `water`) and a `count`, or `words`, the hirer's own, up to 120 characters on one line, always
    told in quotes. The town counts the first three and nothing else.
  - **The day** is `by` or `in`, as of a debt. The town only says when it has passed: nothing ends or changes with it.
  - **The pay** is `now` and `after`, each so many coins or goods, or neither. What is paid now leaves the hirer's arms, belt or store as in a trade.
  - **Access** to the hirer's fields comes with work that plants or harvests, unless `access` is false; with other work only if it is true. The offer says which.
- **Taken** (`job take`): what is paid now moves, the job is written down and its access begins, all at once. If the hirer no longer has the pay or the worker has no room for
  it, nothing happens and both are told, as of a trade. What is to be paid after is neither set aside nor checked.
- **A job** is `{ number, hirer, worker, work, by, access, now?, after?, made, offer, done, started?, ready?, askedOff?, state }`, by character, in the world state (`jobs`), all of the
  chapter's. Its number is from the same row as those of debts (`nextNumber`), and the debt for it has the same one. It stands while either is away, asleep or dead.
- **Its state** is `taken`, and then for good `accepted`, `calledOff`, or `unfinished` as the chapter ends.
- **Counting** (`countWork`): each cell the worker themselves plants, harvests or waters on the hirer's fields once it is taken; of a harvest, the crop reaped. It counts for the first of their open jobs
  that asks for it and is not full.
- **What the two do** (`town:job`, `what`; the command `doJob`), from anywhere, with the other away or not. `planJob` has all the rules, and `actions` on a job tells which of them can be done now.

  | `what` | Who | |
  |---|---|---|
  | `started` | the worker | for work in the hirer's words; counted work starts with the first cell |
  | `done` | the worker | at any count; the hirer is told that it is ready, as when the count is reached |
  | `accept` | the hirer | at any count, told as ready or not. The access ends, and what is to be paid after becomes a debt |
  | `callOff` | either | alone until it is started. After that it asks the other, and is off once they do the same |
  | `keep` | either | says no to that, or takes back one's own asking |

  Nothing that was paid is given back.
- **The debt** for one has no `by`: "You owe Rosa 6 coins for job 1." It is paid as any other, and never overdue, unless the two agree on a day for it (see Changing what was agreed).
- **Told** by the event kind `job`, with `how`, `number`, `with`, `mine`, `work`, `by`, `done` and `text`, to the one who did not do it, and once they come back if they are away. `how` is
  `taken`, `started`, `reached` (the count, told to both), `done`, `accepted`, `askedOff`, `agreedOff`, `kept`, `withdrawn`, `calledOff` or `unfinished`.
- **`look`** has on `me` `jobs`, those open and those left unfinished as the chapter ended, the soonest day first, each with `text` and `actions`: "You work for Bram: harvest 50 wheat by day 8, in 7 days. 38 of
  50 done. You were paid 4 coins when it was taken; 6 coins are owed once Bram accepts it." `hire` is among the `actions` of a person as `trade` is.
- **On the board**, the section `jobs` follows the debts, with all but those called off: those open first, the soonest day at the top. "7. Rowan works for Edda: harvest 50 wheat by day 20. 38 of 50 done."; "…, due day 20, overdue."; "…
  Done, not accepted yet."; "… Accepted. Edda still owes Rowan 6 coins."; "… Not finished at the chapter's end." Debts for jobs are told here and not among the debts. The page's board has the same lines.

### Changing what was agreed

Two who have agreed on a job or a debt can change it, if both want to (town-g8u.24; the rules in `convex/aiTown/terms.ts`, and `convex/api/terms.ts` for what a CLI asks). The town passes on what each asks. It neither suggests,
judges nor changes any terms itself. It is for a CLI that asks for contract 0.4.29, and only while a chapter runs.

- **Asking** (`town:change`, by the number of the job or the debt): either of the two, from anywhere, with the other away or not. Only what is given is to change.
  - **Of a job** that is taken: `to`, how much of the work (or `words`, of one in the hirer's own words); the day, `by` or `in`; `after`, what is to be paid once it is accepted, 0 being nothing; and `access`. The kind of work, the crop and what was paid as it was
    taken stay as they are.
  - **Of a debt**: the day, and `to`, how much is still to be owed, which can only be less. What was paid stays paid. What is owed for a job goes by the job's number, and can be given a day (`forJob` on the debt): from then on it can be overdue. It is still told with its job on the board.
  - The day is today or a later one of the chapter.
- **Nothing changes until the other agrees** (`town:answerChange`, `answer`: `agree`). `keep` leaves it as it is, and so does the one who asked, to take it back. Both answer a job that one asks to call off, too. The number can be left out when only one waits.
- **Letting go.** Who is owed something can let all of it go alone (`to` 0): the debt is `letGo`, and the other is told. Who owes it can only ask for that.
- **One thing at a time**: what is asked is kept with the job or the debt (`change`: `from`, and the terms as they would be). Another, from either, takes its place, and so does asking to call the job off, and the other way round.
- **It stands** until it is answered, with no limit of time. It falls away as the job is accepted or called off, something is paid on the debt, or the chapter ends. A day that has passed by then can't be agreed to.
- **Agreed to**, the number, the count so far and all else stay. A job of counted work is `ready` if what is done reaches the new amount, and not if it no longer does; new words are not done yet, whatever was said of the old. An overdue debt with a day still to come is `outstanding` again.
- **Told** by the event kinds `job` (`how`) and `debt` (`news`): `changeAsked`, `changed`, `changeKept` and `changeWithdrawn`, and of a debt `letGo`, to the one who did not do it, with what it is and what it would be together: "Rosa asks to change job 1. New: harvest 30 wheat
  by day 12, with 8 coins after. Now: harvest 50 wheat by day 8, with 6 coins after. To agree: town agree 1. To leave it as it is: town keep 1." One who is away hears of it as they come back, if it is still asked then.
- **`look`** has it on the job or the debt of both: `change`, with `mine`, and in its `text` with the commands. The board has the terms as they are the next morning, and nothing of what is only asked.

### Jobs on the board

A hirer can put a job up for anyone, and need not be there as it is taken (town-g8u.23; `convex/aiTown/jobPosts.ts`, and `convex/api/jobPosts.ts` for what a CLI asks). It is for a CLI that asks
for contract 0.4.24, and only while a chapter runs.

- **Put up** by `hire` with the name `anyone`, next to the board, with the same work, day, pay and access as face to face. A hirer has at most three up (`POSTS_EACH`), beside their one notice.
- **It is** `{ number, hirer, work, by, access, now?, after?, made, state, short?, purse? }` in the world state (`posts`). Its number is from the row of jobs and debts, and the job has the same one once it is
  taken. All of the chapter's are kept, whatever became of them, so that a number somebody read never comes to mean another job.
- **Its state** is `up`, and then for good `taken`, `cancelled` (`hire` with `cancel`, and `job` if there are several; from anywhere), `dayPassed`, as the day after its own begins, or `chapterEnded`. Of the last two its hirer is told.
  It stays up while the hirer is away, asleep or dead. One that is taken and called off before it is started does not go back up.
- **Taken** by `job` with `take` and its number, next to the board: the first to do so has it, and none their own. From then on it is a job as any other (see Jobs), and its hirer is told as of any that is taken.
- **The pay is not set aside.** What is paid now leaves the hirer as it is taken, in the town or not: their coins; of goods, what they carry and have in stores, or, of one who is away, their stores alone. The engine does not reach the coins of
  those away, so they are noted on their posts as they leave (`purse`), and what is taken of them waits in `kept` as fewer coins, which come off as they return. If the hirer is short, the worker is told (`did: 'notTaken'`), the job stays up, and the hirer is told, once a job (`short`).
- **Told**: to its hirer by the event kind `job`, with `how` also `short`, `dayPassed` and `chapterEnded`; to passers-by among what is new on the board (see The board); on the board by the section `jobsToTake`, before `jobs`, the soonest day first, marked as players' words;
  and by `look` on `me`: `jobPosts`, one's own that are up, and `jobsToTake`, next to the board, how many of others' there are. The page's board has the same lines.

### The town's log and the playtest report

What players do with coins and goods is recorded in the game's history (`gameEvents`) for the host, to set the
limits and the prices by (town-3fb.10). No player is told it. Of it the spectator page shows only what
was sold today, by whom, in the stand's panel (`world:market`; the user's choice of 24 Dec 2026). The kinds are
`LogData` in `convex/aiTown/eventLog.ts`; each has the town's `day`, and, but for those of trades, deals, debts, jobs, `builtUp`, `givenUp`, `dayEnded` and `netWorth`, `playerId` and
`character`, the id of theirs in `characters`, which stays the same over their visits.

| Kind | When | Besides |
|---|---|---|
| `sold` | a sale | `buyer`, `what`, `count`, `coins`, `gone` (the share of the day gone), `left` (how many are still wanted), `unsold` (how many offered were not) |
| `saleRefused` | a sale refused for the limit | `buyer`, `what`, `count` offered, `gone` |
| `storePut`, `storeTaken` | into and out of their own store | `store`, `what`, `count` |
| `rented` | a fee paid for the day, or a night | `thing` (its kind), `coins`, `to` (whose it is, if not the town's) |
| `bookBought` | a book bought | `book`, `coins` |
| `bookRead` | a book read | `book` |
| `boardRead` | the board was read | `thing` |
| `putDown` | a stack laid on the ground | `what`, `count`, `unasked` when they fell asleep, died or left |
| `pickedUp` | one, or some of it, taken | `what`, `count`, `from` (who had put it there), `eaten` when it was eaten there |
| `loafBaked` | bread done at an oven | `oven`, `count`, `flour` and `water` (who had put them there) |
| `fishCaught` | a fish caught, one row each | `spot`, `count` |
| `treeFelled` | a tree cut down | `tree`, `count` (the wood it left) |
| `woodPut` | wood put on a fire | `thing` (its kind), `count` |
| `fishCooked` | fish cooked, as each is done | `pit`, `count` |
| `fishEaten` | a cooked fish eaten | `count` |
| `berriesPicked` | berries picked off a bush | `bush`, `count` |
| `foodMade` | anything else made by a recipe, as each is done: foods, tools, metal, planks | `what`, `thing`, `count`, `of` (for each kind of goods, who had put it there) |
| `foodEaten` | a food eaten that is not bread or cooked fish | `what`, `count` |
| `builtUp` | something players built stands | `character` (whose), `what`, `thing`, `by` (who worked on it as it was finished) |
| `givenUp` | nobody cared for it for too long | `character`, `what`, `thing`, `now` (`gone`, `anyones` or `abandoned`) |
| `treatBought`, `treatShared` | one of the merchant's treats bought; tea poured or a gift given | `what`, `coins`; `what`, `with` (the other characters) |
| `merchantLeft` | the merchant set off | `wares`: of each kind `what`, `price`, `brought` and `left` |
| `pulledDown` | someone took down a site, or what stood | `what`, `thing`, `site`, `owner` |
| `death` | a character died | `coins` lost, `what` and `count` dropped |
| `unwell` | they stop being weak or dying, or the day ends, or they leave | `state`, `ms` spent in it since the last row |
| `traded` | a trade | `offer`, `playerId`, `other`, `characters` (both, who offered first), `conversationId`, `gave`, `got` |
| `offerEnded` | an offer that came to nothing | the same, with `give`, `want` and `end` |
| `dealt` | goods bought at a counter, or brought for an order there | `playerId` (who came to it), `characters` (theirs, and whose the wares or the order were), `counter`, `gave`, `got` |
| `jobMoved` | what became of a job (see Jobs) | `job` (its number), `characters` (the hirer, then the worker), `how`, `work`, `done`, `by` (which of the two did it), `terms` (what they ask to change it to, or it is now) |
| `debtChange` | what one of the two did about changing a debt (see Changing what was agreed) | `debt`, `characters`, `how`, `by` (`owes` or `owed`), `what`, `left` and `day` before it, `to` |
| `dayEnded` | a new town day comes, however it does | `next` (the day that begins), `coins` of everyone who has been in the town, those away too; `overdue`, the debts that were so as the day ended |
| `netWorth` | right after it | `town`, and `people`: of each `character` the `total`, and of what: `coins` (with those set aside for orders), `buildings`, `furniture` and `tools` on the belt (each for the part that is not worn away), `owed` and `owes` in coins; `stored`, the goods they have, which count for nothing; `gone` if they died in the winter, and are not in the town's. By the fixed worths of `worth.ts`. No player is told that it is counted. `npx convex run playtestReport:netWorth` gives the last 14 days by name |
| `debtMade` | a debt is written down | `debt` (its number), `characters` (both, who owes first), `what`, `count`, `by`, `offer` |
| `debtPaid` | a payment | `debt`, `characters`, `what`, `count`, `left`, `chapterDay`, `through` when it went through the town |
| `debtMoved` | a debt became something else | `debt`, `characters`, `what`, `count`, `left`, `by`, `was`, `state` |
| `collected` | someone took what was kept for them | `playerId`, `character`, `what`, `count`, `left` |
| `keptLost` | bread the town kept has spoiled | `character`, `what`, `count` |

- **Who put it there** (`convex/aiTown/putBy.ts`) is kept in the world as `putBy`, apart from the stacks and
  what is in things, and is left out of what the page is sent (`worldState`). A stack on the ground still belongs to nobody. What is in a thing can be taken back by who put it there (see Foods), and that goes by this record too. `from`, `flour` and
  `water` are lists of `{ character, count }`, without `character` for what a host put there or was there before
  this was kept. Of what several put in one place, a taker is counted as taking their own first, then what was put
  there first. It goes by who put it down last, not who made it.
- **The report** (`tools/playtest-report`, `convex/playtestReport.ts`) gives for each character and town day
  (`days`): coins at the day's end, coins earned by good, sales refused for the limit and those cut short by it, offers
  made and received and how they ended, what changed hands in trades and in deals at counters and with whom (`trades`), uses of the store, fees paid (`fees`, coins by the kind of thing) and the merchant's treats (`treats`: `bought`, the `coins` they cost, and those `shared`) when there were any, readings of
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

- A character is in at most one conversation (pending invites aside, see above). A
  conversation begins with two members and can grow to six (`GROUP_MAX`; see Epic town-a4x), but one with a built-in character or a CLI from before
  contract 0.4.0 in it stays at two.
- Invite → the invitee accepts or declines → both are walked together automatically (someone at work
  stays, and the other comes to them: see Talking at work) → they can talk once adjacent. See Conversation states and endings for how it ends.
- On accepting, both characters' own walks are cancelled, so walking over steers both from where
  they are, agents included.
- Walking over (town-6wn) follows the shortest walk between the two, round the lake or any other
  obstacle, and round whoever stands still where there is a way (town-s8l; those who walk are left out, as they move on), planned from the inviter's side so both go
  the same way round; they meet halfway, on cells next to each other. The meeting is allowed the
  time that walk needs (twice the longer half at walking speed, plus 20 s, and at least 60 s).
  While an invite waits, the inviter is walked towards the invitee the same way. Two characters
  who can't walk to each other at all can't invite or accept ("You can't accept Mabel's invite:
  there's no way to walk from here to Mabel. town decline Mabel"). Walks to meet are the
  engine's, not the character's: they are never reported as arriving or stopping short, and stop
  when the conversation or invite ends.
- No moving while talking, nor while walking over after an accept ("You're walking over to Mabel;
  town leave first."), or being walked to ("Mabel is walking over to you; town leave first."). A pending invite doesn't stop either from moving.
- Characters and map obstacles block movement, but for whoever is in the doorway of a room (`isInDoorway`: the way out and the cell just inside it, town-cor): they are walked through, and one who comes in always finds a place. Two who are walking do not hold each other up: one goes on and the other makes way, or where there is no room to pass, waits.
- A walk is given up when it has come no nearer for 20 s (`PATHFINDING_NO_PROGRESS_TIMEOUT`), and longer on a way round, not after a time that is the same for every walk.
- A character with no activity for 5 minutes is removed. It can rejoin with the same token.
- No two characters have the same name, whether they are in the town or not (see Identity).
- **A command is about what its player was told.** The player API picks the nearest thing that will do, and sends its id with the command; the engine does it to that one or not at all, though another is nearer by then (see How a command is added).
- Invites and `move to <name>` only reach characters and places in view (see Vision).

### Events and `listen`

The world is real-time; an agent harness takes turns. The event log bridges them.

- **What is recorded.** Everything that happens to a character, once, in order, with a number per
  character: invites received; an invite accepted, declined, withdrawn, timed out, or closed
  because one of the two went into a conversation; talking starting (where, and who speaks first);
  the inviter's silence after 15 s; messages; the partner leaving and the time left to reply;
  conversations ending, with who and why; characters coming into or going out of view; arriving,
  or stopping short with the reason (blocked, can't be reached); being removed for inactivity;
  becoming hungry or starving (see Hunger); a condition starting, changing or gone, collapsing and coming round, being carried or fed, seeing someone collapse, dying, and seeing someone die (see The body); becoming tired or exhausted,
  falling asleep, waking up, and the time of day changing (see Day, night and rest); farm work,
  milling, baking and eating a bread ending, and carried bread spoiling (see Fields to Oven and bread); all other work ending (`worked`), a tool nearly worn out or broken, what they built or worked on standing, or being given up (see Tools and the belt to Homes); what they were paid for what is theirs (`takings`; see Counters), and what withered of theirs (`withered`; see Crops); a fish caught,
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
- **How a listener learns there is news** (town-v4u.7, contract 0.4.32; `convex/news.ts`). Until then a stream and a one-shot
  called `listen` once a second, which with six players was most of the server's work (town-v4u.6). Now the CLI holds a
  sync connection and subscribes to `news:latest`, a query that answers with a marker of the player's last event, of what
  they are doing and of who holds their listening; Convex runs it again only when one of those rows changes, and tells the
  CLI only when the marker does. The CLI then calls `listen` as before, so what wakes a player and what they are told is
  decided where it always was. It also calls `listen` every 20 s, for what comes with time alone (the wake after ten quiet
  minutes), and `news:keep` every 2 s, which renews its lease as `listen` did. `news.ts` imports nothing of the town's
  commands: Convex loads a function's whole module on every call, and `town.ts` costs about five times as much to load.
  Without a sync connection (an older Node, a network that blocks it, an older server) the CLI asks every second as before.
- **Asking less** (town-v4u.13, contract 0.4.33). With six players the CLI's own habits were most of the server's work: it looked
  every 0.4 s after a command until the engine had taken it in, read and then let go in two calls, and asked `listen` again for every
  event, most of which could not wake its player. Now: `news:taken` says, to a CLI that subscribes after sending a command, the number
  of the last command sent and of the last the engine has taken in, so the CLI looks once, when the second reaches the first.
  `news:latest` answers with `wake` as well, the number of the player's last event that could wake them as they then were
  (`couldWake` in `wake.ts`: the rules of a wake with the novelty at its most; marked as events are saved, in `newsMarks`), and a CLI
  asks `listen` for that, for a change in what they do and for who holds their listening, not for every event. `news:keep` takes
  `after` (what the listener has shown) and `done` (it lets go, with `timedOut`), as a `listen` with nothing to read did
  (`keepOrLetGo` in `lease.ts`, held to `listen` by a test), and `listen` takes `once`, a read and a `done` in one call. A CLI that
  uses none of it plays as before.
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
  stopped; `talking` before a meal went on through a talk, town-eno.25), `hunger` and `state`.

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
  Only the character opens and closes one. The server sets no target, tracks no progress and closes nothing: no due
  date, no expiry, so a commitment stays open for as long as it takes. It can
  have steps (see Plans). Closing a number that isn't one of the character's open commitments is refused, and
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
- **Plans** (town-w80.8, contract 0.4.34; `planSteps.ts`, `plans.ts`, `plansSaved.ts`). A commitment can have up to 12 steps, each on one
  line of up to 200 characters, numbered under it (5.1, 5.2). `commitPlan` keeps a commitment with `steps`, or with `n` adds steps to an open one; `commit` keeps
  a plain one as before. A step has no steps of its own, waits for no other, and nothing marks one as next, late or recommended.
  - **Done** is a step that its character closed with `closeStep`, done or dropped, in words of their own, which are kept on the plan. The town tracks nothing against a
    step: it could count only goods and buildings, and plans of other kinds would look the lesser for it. They are told when all are done; the commitment stays
    open until they `close` it.
  - **Where it is shown.** Wherever open commitments are: how many steps are done, and up to four open ones. `plan` tells one whole, open or closed.
  - **On the board.** `pinPlan` next to the board puts up one plan a character, beside their notice, and without `n` takes it down; it is up until then or until the
    commitment is closed. It is the section `plans`, with how each step stands and who has taken it, marked as players' words; passers-by are told of a new one as of a notice.
    Until it is put up a plan is private.
  - **Taking a step.** `commitPlan` with `for` (whose plan, and the step, "5.4"), next to the board or to its owner, keeps a commitment of the taker's own for that
    step. Several can take one. No goods move and no pay is promised. The owner is told (`plan`, an event) that a step was taken, and that who took it closed their
    commitment, not in what words; the step stays open until the owner closes it. Takers are told when the owner closes the step or the plan, and their commitments
    stay open. Who is away is told as they come back.
  - **The playtest report** counts plans opened and closed, steps done, steps taken by others and steps of others taken (`plans`), never what they say.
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
  (`seen`, town-ntj): a berry bush, a fishing spot, the stand, the notice board, whatever else players use, build or mine, or, outside, a door. A building is told by its name
  ("You see Odile's house at …"), and to a CLI on contract 0.4.18 what is in a room by its building (`room`, in place of `where`: "You see the millstone in Wren's mill."). Several of
  a kind by one place are told as the nearest. It wakes whoever walks, does nothing or waits, and
  stops nothing; at work, over a meal or in a talk it comes with the next wake. It is told every
  time, and wears down as any other: the same thing again wakes a walker only some six minutes on,
  longer the more often they pass it. No tree, stump, stack, soil or open ground: there are too many.
- **Salience** (`salience.ts`): each event a player is told gets intensity x relevance x proximity,
  then novelty at delivery (halved per repeat, recovering with time, new again when it changes);
  familiarity (memories, conversations, time together) raises relevance. Stored on the event's
  row; never sent to players.
- **Wakes** (`wake.ts`, `eventLog.ts`): `town observe` (`observe: true`) is woken when an event
  beats the shield of what the player is doing (nothing 0.05 ... talking 0.6), at any invite while they are awake and in no conversation,
  however far off or often asked (`invitesWake`, town-a4x.18; it is always named in `why`), when their activity
  ends, by a break-through (starving, weak, dying, having died, very lonely, fainting, coming round), or after 10 minutes. A
  wake delivers everything pending and a summary made by templates and counts: why (up to 3, and the board if something is on it), the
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
| Server release | a release of the server | MAJOR.MINOR.PATCH + build | 0.50.0 (four nutrients and what comes of going without, in chapters begun from now on; beans, cabbage, bean hotpot; salt from the merchant, salted fish and pickled cabbage; one stack of each food in a house; no meal lifts mood more than 10, town-0jt.7), after 0.49.0 (feeding someone who has collapsed, and laying them in a bed; hunger alone has one collapse; the ill may lie in, and it weighs on them, town-0jt.6), after 0.48.0 (a body with conditions in place of the health meter, collapsing, and carrying someone who has, town-0jt.5; the knives are our own art), after 0.47.0 (a tool on the belt is swapped with one command for one in the arms, in a store or on the ground, town-p59.25), after 0.46.5 (each morning the town's log has what everyone's own is worth, for the host alone; no contract change), after 0.46.4 (on a phone the card of the time of day fits beside the page's title; no contract change), after 0.46.2 (people walk through each other in the doorway of a room, town-cor; no contract change), after 0.46.1 (the notice board is about the hard winter: neither the goal nor the standings of a chapter won by good days are on it, and nobody is told of good days; a chapter can start with a winter that is announced on the merchant's first visit; a new town's public house is run-down, and holds no heat until players repair it; 24 °C by day outside a winter; no contract change), after 0.46.0 (plans: a commitment can have steps, and a plan can go on the notice board for others to take a step of; arms carry 25 pumpkins, not 10; and `look` no longer reads all of a character's memories to find the open commitments, town-w80.8), after 0.45.0 (the page shows the town in snow while a hard winter is on, town-eno.41; no contract change), after 0.43.0 (there is a temperature at all times, mild outside a hard winter, told in `look` and shown on the page, and the page shows each character's warmth while a winter is on, town-eno.40; no contract change), after 0.42.0 (a cell of pumpkins gives 5 in place of 1; nine books, each with the chain of its trade, where other trades come in and what to charge, in one layout; woodcutting and baking have books of their own, free to whoever had bought the book that told of them, town-p59.23; no contract change), after 0.40.0 (a hard winter that is announced comes: temperatures, warmth, frozen ground and lake, and dying in it for the rest of the chapter, town-eno.39; no contract change), after 0.39.4 (the board says what a winter announced will stop, that it can kill, and what day it was moved from, town-eno.39; no contract change), after 0.39.3 (`init` only makes the town: it adds no built-in characters and no longer reads every input the engine has had, which timed out a deploy after a day of play, town-v4u.14; no contract change), after 0.39.1 (the server no longer loads the page's spritesheets, 440 KB, with every function and with the schema, town-v4u.12; no contract change), after 0.39.0 (a CLI can ask far less often: it is told when the engine has taken a command in, which events could wake its player, and it says what it showed and lets go in small calls, town-v4u.13), after 0.38.16 (on desktop a panel of the page is as tall as what is in it, town-bdf; no contract change), after 0.38.15 (the page stays on screen when the server fails a request, and comes back by itself from what stops it, town-h8t; no contract change), after 0.38.14 (on desktop the page shows a character's talk with the newest message at the bottom, as a messaging app does, town-pr2; no contract change), after 0.38.13 (no lines of other tiles between the tiles of the map, town-bf5; no contract change), after 0.38.12 (on desktop every panel of the page reaches down to the footer, town-cxs; no contract change), after 0.38.11 (the page plays the town a few seconds behind, so that walkers do not stop and jump while the server is busy; no contract change), after 0.38.10 (a hard winter can be announced on the notice board, town-eno.39; no contract change), after 0.38.8 (the morning's words speak of books, town-eno.38; no contract change), after 0.38.7 (the board says the goal of the chapter, and each morning points everyone to it, town-eno.38; and the engine writes down each call it had to make again, each restart and each time it was found dead, in `engineLog`, town-v4u.11; no contract change), after 0.38.6 (the engine makes a save the server failed on again, and starts itself again at once when it cannot, town-v4u.11; no contract change), after 0.38.5 (someone asleep in a lean-to can be clicked on the page, town-8xx; no contract change), after 0.38.4 (whoever builds, repairs, forges or makes furniture swings a hammer on the page, not an axe, town-beo.52; no contract change), after 0.38.2 (a field's panel on the page tells it by crop, town-8lk.78; no contract change), after 0.38.1 (a watered crop runs low, and can be watered again, in the last fifth of its watering and no longer from the half, town-ane; no contract change), after 0.38.0 (roads and bridges are quicker to walk on, and people take the quickest way, town-yw4; no contract change), after 0.37.0 (news a CLI subscribes to, in place of asking for it every second, town-v4u.7), after 0.36.3 (the page goes on showing a conversation on the sheet of someone who has left it until it is over for everyone, town-o2u; no contract change), after 0.36.2 (an invite always wakes whoever is awake and in no conversation, town-a4x.18; no contract change), after 0.36.1 (two who agreed to talk go round whoever stands between them, town-s8l; no contract change), after 0.36.0 (in a chapter won by good days a merchant comes every seventh day, stays the night, and sells treats, town-3fb.18, town-3fb.20), after 0.35.0 (an owner can let others place furniture in their buildings, which stays theirs, town-eno.31; no contract change), after 0.34.0 (the floor above a smithy, a bakery and a mill is a home, with places for furniture, town-1cf.2; no contract change), after 0.33.0 (what two have agreed on, a job or a debt, can be changed once both want it, and who is owed something can let it go, town-g8u.24), after 0.32.0 (better pieces of furniture, with which a home can be fine; furniture wears by the nights slept in its home and is repaired, and a worn-out building is a bare home, town-eno.28), after 0.31.0 (a character has a trade, the work they are quicker at, in a chapter won by good days, town-3fb.21), after 0.30.0 (people sit and eat together at the table in a house, and beds to let are told with how many are free, town-eno.23), after 0.29.0 (a smithy, a bakery and a mill have an upper floor with stairs to it, and their counter at the back wall, town-1cf.1), after 0.28.0 (a home has a word for how good it is, which lifts the mood of who sleeps in its bed, and the furnace is a fire like the others, town-eno.27; no contract change), after 0.27.0 (a chapter can be won by good days, and does so unless started with coins; mood changes no work speed then, town-3fb.17; no contract change), after 0.26.0 (hirers put up jobs for anyone on the board, town-g8u.23), after 0.25.0 (furniture is made, carried, sold and placed in a house, town-eno.24), after 0.24.1 (the page shows no eating face over a character, town-eno.36; no contract change), after 0.24.0 (eating goes on through a conversation, and a shared meal lifts the mood, town-eno.25; no contract change), after 0.23.0 (mood moves gradually, and a character gets used to living well, town-eno.20), after 0.22.0 (a character can let another work their fields, and hire them, town-g8u), after 0.21.0 (rough shelter: a straw bed and a lean-to, contract 0.4.20, town-4rn.19), after 0.20.0 (who passes the board is told what is new on it; notices have a title, stay up for seven days and can be renewed, town-7wv), after 0.19.3 (on desktop a character's sheet scrolls as a whole on the page, town-vub; no contract change), after 0.19.2 (who is at work goes on with it through a conversation, and the other comes to them; `text` on `accepted` and in the reply to `accept`, with no new contract), after 0.19.0 (property and construction: players build the town, epics town-p59 and town-beo, on a new map with one building, the public house, epic town-b4k; everything told by its cells, epic town-zy8; tools, a belt and a workbench, town-p59; smithies, copper and iron, sawmills, mills and bakeries, their use let by the day, and counters, town-beo, town-r1r; houses with beds and chests, town-mzt; wear, repair and giving up, town-beo.5; notices and a map to read, town-8lk.40, town-b4k.13; seven books, one a trade; the stand buys wood and ore, and there are four fishing spots; the first server to run it clears its town, town-b4k.15), after 0.18.2 (company runs down over 90 minutes, not 30, so that a chat is worth having; no contract change), after 0.18.1 (what a staging playtest found: a field says how many watered cells are running low, and `water` is offered only when a cell would take it; waking says how fast rest came, not how well one slept; an invite that ends as one of the two goes through a door no longer says they left the town; `town sleep` at the end of a walk to a bed says it is in the bed; a wake counts no others where news is about the player alone; `move to tilled soil` goes to the player's own field first; no contract change), after 0.18.0 (the chapter's economy: fields that belong to who tilled them, tilled and worked many cells with one command, and crops that grow only while watered, town-8lk.9 to .13; potatoes, pumpkins, picked berries and six more foods, town-eno.9, and a food eaten again and again lifts the spirits less, town-eno.3; the windmill and the oven rented by the day, town-0jt.3; the bookshelf and its books, town-0jt.2; trades reach the store, town-3fb.14; mood changes how fast timed work goes, town-eno.8; a fish is caught every 5 minutes on average, not 7, town-8lk.15; the campfire's light, town-8lk.14, the bakery and the stand furnished, town-3fb.13, .15, and panels for all of it on the page, town-8lk.17), after 0.17.1 (the draughts board close up on the page, town-7lw.3; winning and losing at draughts move mood, town-7lw.5; no contract change), after 0.17.0 (commitments: what a character is working on or has said it will do, opened and closed by the character alone, and shown to it when it is doing nothing, town-w80.2), after 0.16.3 (`town move` finds what went out of view in the last minute, town-9uw), after 0.16.2 (a fish is caught every 7 minutes on average, not 10; how long wheat takes to ripen is told as it is sown, town-vbl), after 0.16.1 (what is of use wakes a player as it comes into view, town-ntj), after 0.16.0 (health, and dying of hunger, town-0jt.1; fishing, town-8lk.1; trees that can be cut down, and wood, town-8lk.2; the fire pit, town-8lk.3; cooking and cooked fish, town-8lk.4; the oven burns wood and bakes only while it is lit, for a player on any CLI, town-8lk.6; goods put together have the average age of all of them, town-8lk.8; a bush eaten bare has its berries again after 20 minutes, town-8lk.5), after 0.15.0 (coins, and the stand where the town buys wheat, flour and bread, town-3fb.2, .3; the chapter, town-3fb.1; what a player is told of it and of their own coins, town-3fb.7; the store, town-3fb.4; the board, town-3fb.6; trades, town-3fb.5; deals, a side of a trade owed by a day, with `pay` and `collect`, epic town-g8u), after 0.14.1 (a fix: on a phone, the box saying what a character is doing no longer stretches into an empty frame when they have no conversations, town-8da), after 0.14.0 (memory consolidation: asleep, a character can go over its fading memories and fold some into a new one in its own words, town-w80.3), after 0.13.2 (an invite from someone out of sight no longer tells that they play or sit; an accept just sent keeps a player from sitting down or asking for a game, town-mvl; no contract change), after 0.13.1 (a walk from a chair to the spot its player gets up onto arrives there, where it stopped the engine for everyone; no contract change), after 0.13.0 (the draughts table in the east house and the game played at it, town-7lw.1, .2); 0.12.0 proposed (mood is the sum of a character's feelings, still with no effect, and nobody faints from hunger, town-eno.2; no contract change), after 0.11.2 (tiredness goes with the day and a night in a bed lasts until morning, town-4rn.15; exhaustion comes later, town-4rn.16; a half rested player may go to a bed, town-4rn.17; a host can start the town over, town-4rn.18; no contract change), after 0.11.1 (a walk whose spot another player is on or also heading for ends next to it as blocked, or waits for them to pass, and never says the spot can't be reached, town-hda; no contract change), after 0.11.0 (carrying: a player carries one stack of one thing, and stacks lie on the ground, town-ryd.1; tilling: grass into soil, and soil back to grass, town-ryd.2; wheat: plant, grow and harvest, town-ryd.3; water and barrels, town-ryd.4; milling, town-ryd.5; the oven and bread, and a berry bush is half a meal for every player on any CLI, town-ryd.6; mood, told in words and with no effect, town-eno.1), after 0.10.4 (a sleeper woken half rested is told it is from sleeping on the ground, town-4rn.14; no contract change), after 0.10.3 (the ground rests a sleeper only to 60; a character new to energy arrives with that of the time of day, and a host can start a new day for everyone; the page lights the town from its own table; the server's unused `darkness` is gone; no contract change), after 0.10.2 (the list of what a character is doing can be told about someone else, for the page's sheet; no contract change), after 0.10.1 (a map refresh restarts the engine, so a deploy cannot lose the rooms; no contract change), after 0.10.0 (day, night and rest: the town's clock, energy and sleeping on the ground; then rooms inside the houses, doors and beds; epic town-4rn), 0.9.1 on `main` (the spectator map always fills the window, so nothing outside the map shows, town-45z), 0.9.0 (`town:log`, which reads again what a player was told and delivers nothing, and needs as words in `look`: what the CLI's `town log` and `town status` show, epic town-ol3), 0.8.3 (the conversation pass town-hld.38: one leave rule for two to six, endings that name everyone, the first welcome credited, diagonal neighbours talk; the copse berry bush moved one cell south, town-hld.42), 0.8.2 (the spectator map zooms out to the whole town and a pinch follows the fingers, town-wh5), 0.8.1 on `main` (nothing told twice when a one-shot follows the stream closely, town-hld.23; a one-shot is told the stream just woke you, and no quiet wake on rejoining, town-hld.24), 0.8.0 (a stream steps aside for a one-shot observe, town-hld.1), 0.7.0 (epic town-a4x), before it 0.6.5 (`SERVER_VERSION` in `convex/contract.ts`; build from the deployment's `TOWN_BUILD`); latest release v0.2.0 |
| CLI release | a release of the CLI | MAJOR.MINOR.PATCH + build | 0.48.0 (what each food carries, `town buy salt <count>`, and how to salt and pickle, with a server of contract 0.4.38, town-0jt.7), after 0.47.0 (`town feed` and `town put down bed`, with a server of contract 0.4.37, town-0jt.6), after 0.46.0 (what one's body suffers from, `town carry <name>` and `town put down`, with a server of contract 0.4.36, town-0jt.5), after 0.45.0 (`town equip <tool> --swap <tool>`, with a server of contract 0.4.35, town-p59.25), after 0.44.0 (`--step` and `--for` of `town commit`, `town close` of a step, `town recall --open <number>`, and `town notice plan <number>`, with a server of contract 0.4.34, town-w80.8), after 0.39.1 and 0.39.0 (far fewer requests for a command and a wake, with a server of contract 0.4.33; as before with an older one, town-v4u.13), after 0.38.0 (`town watch` and `town wait` subscribe for news where the server has contract 0.4.32, and ask every second as before where it has not, town-v4u.10; needs contract 0.4.19 still), after 0.37.1 (a reading the server fails on is asked again, town-v4u.8), after 0.37.0 (the visiting merchant: `town buy` of the treats, `town pour tea` and `town give <name>`, town-3fb.18, town-3fb.20; needs contract 0.4.19, and asks for 0.4.31 where it is served), after 0.36.0 (`town allow <name> furniture`, town-eno.31; needs contract 0.4.19), after 0.35.0 (help for the home above a workshop, town-1cf.2; needs contract 0.4.19, and asks for 0.4.29 where it is served), after 0.34.0 (`town change`, `town agree` and `town keep`, town-g8u.24; needs contract 0.4.19, and asks for 0.4.29 where it is served), after 0.33.0 (the better pieces of furniture, how worn a piece is and `town repair` of it, and help on them, town-eno.28; needs contract 0.4.19, and asks for 0.4.28 where it is served), after 0.32.0 (the trade one has, in `town status`, `town character` and in view, and `town help practice`, town-3fb.21; needs contract 0.4.19, and asks for 0.4.27 where it is served), after 0.31.0 (`town sit` at the table in a house, and food set out on it, town-eno.23; needs contract 0.4.19, and asks for 0.4.26 where it is served), after 0.30.0 (`town stairs`, and which floor one is on, town-1cf.1; needs contract 0.4.19, and asks for 0.4.25 where it is served), after 0.29.0 (the word for a home in `town status`, a furnace that is lit in view, and help on both, town-eno.27; needs contract 0.4.19), after 0.28.0 (good days in `town status`, `town character` and on the board, and help for them, town-3fb.17; needs contract 0.4.19), after 0.27.0 (`town hire anyone`, and `town job take <number>` and `town hire cancel <number>`, town-g8u.23; needs contract 0.4.19, and asks for 0.4.24 where it is served), after 0.26.0 (`town place`, `town make` of furniture, and `town grab` of what is placed, town-eno.24; needs contract 0.4.19, and asks for 0.4.23 where it is served), after 0.25.0 (food at hand is offered in a conversation, where a meal goes on, town-eno.25; needs contract 0.4.19), after 0.24.0 (what life one is used to, town-eno.20; asks for 0.4.22), after 0.23.0 (`town hire`, `town job`, `town allow` and `town disallow`, town-g8u; needs contract 0.4.19, and asks for 0.4.21 where it is served), after 0.22.0 (rough shelter: `town build straw bed` and `town build lean-to`, where one sleeps and what a night there does, `town help shelter`; needs contract 0.4.19, and asks for 0.4.20 where it is served), after 0.21.0 (`town notice "<title>" "<description>"` and `town notice renew`, town-7wv; needs contract 0.4.19), after 0.20.0 (property and construction: `town look` and `town status` by cells, and `look <thing>`; `build`, `repair`, `take down`, `equip`, `unequip`, `make`, `mine`, `smelt`, `gut`, `saw`, `price`, `stock`, `want` and `notice`, and `till` of a box; help for every trade; needs contract 0.4.18), after 0.19.1 (every kind of event has its words where a wake only counts it; an invite ended by a door says so; `town sleep` says where one does sleep; needs contract 0.4.17), after 0.19.0 (the chapter's economy: `town till <count>`, `plant <crop>`, `water`, `pick`, `rent`, `buy` and `read <book>`, and `bake`, `cook` and `eat` by the food's name; needs contract 0.4.17); 0.10.0 proposed (the agent-facing redesign, epic town-ol3: `town status` as the one screen, one layout with `Next:`, help in three layers, errors with `hint:`, exit codes 0 to 4, new names with every old one kept); before it 0.9.2 (`CLI` in `town.mjs` of [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli); build filled in at release) |
| Player contract | the commands and what they return | 0.BREAKING.ADDITION until 1.0, then MAJOR.MINOR | 0.4.38 (additions: `carries` beside every food; `nutrition` in `character` and on look's `me`; the conditions `exhaustion`, `wasting`, `scurvy` and `bad stomach`; the goods `beans`, `cabbage`, `salt`, `bean hotpot`, `salted fish` and `pickled cabbage`; the thing kinds `salting barrel` and `pickling barrel`; `count` of `buy` at the merchant, for salt), after 0.4.37 (additions: `feed`, its action and the event kind `fed`; `bed` of `layDown`, and `bed` and `where` on `lifted`; `of` on `collapsed`; `liesIn` on look's `me` and on people in view), after 0.4.36 (additions: `conditions` in `character` and in needs; `collapsed`, `carries` and `carriedBy` on look's `me`, `collapsed` and `carriedBy` on people in view; `lift`, the action `carry`, and `layDown`; the event kinds `condition`, `collapsed`, `cameRound`, `collapseSeen` and `lifted`, in place of `health`), after 0.4.35 (additions: `swap` of `equip`, and `off` and `from` in its answer; `equip <tool> --swap <tool>` among the `actions` of a tool; `actions` on the tools that `store` lists), after 0.4.34 (additions: `commitPlan`, `closeStep`, `pinPlan` and `plan`; `for`, `done`, `of`, `stepsText`, `steps` and `lines` on a commitment that is shown, and `steps` on a recalled one; the event kind `plan`; the board's section `plans`, and `plans` in `known` of the board in `seen`), after 0.4.33 (additions: the query `news:taken`; `wake` in the answer of `news:latest`; `after`, `afterWorld`, `done` and `timedOut` of `news:keep`, and its answer; `once` of `listen`; nothing a player is told changes), after 0.4.32 (additions: the query `news:latest` and the mutation `news:keep`, over the sync connection; nothing a player is told changes), after 0.4.31 (additions: `pour` and `give`; the thing kinds `merchant`, with `wares`, and `merchant's horse`; `rock candy`, `lollipop`, `chocolate`, `candy cane`, `pot of tea` and `wrapped gift`, goods as well, and `buy` of them from the merchant; the event kinds `merchant`, `merchantPlays` and `treat`; `underText` on `ateFood` and `treat`; the board's section `merchant`), after 0.4.29 (additions: `change` and `answerChange`; `change` on a job and on a debt of look's `me`; `changeAsked`, `changed`, `changeKept` and `changeWithdrawn` as `how` of `job` and as `news` of `debt`, and `letGo` of the latter, with `was`, `terms`, `to`, `instead` and `ready`; the state `letGo` of a debt on the board, and `by` and `overdue` on what is owed for a job), after 0.4.28 (additions: the goods and thing kinds `iron bed`, `iron chest`, `iron lantern`, `copper hen` and `cushioned chair`, the first two told to an older CLI, where they are placed, as a `bed` and a `chest`; `wear` and `repair` on furniture; `wear` `worn out` in an offer), after 0.4.27 (additions: `trade` on look's `me`, on players in `look` and in `character`; the event kind `practice`; the section `trades`), after 0.4.26 (additions: `sit` at a `table` in a house, with `text`; `state`, `sitters`, `freeChairs` and food on that thing; `here` in the reply to `joinIn`; `keepsSeat` on the event `accepted`; `beds` and `free` in the section `beds`), after 0.4.25 (additions: `stairs`; the thing kind `stairs`, with the states `up` and `down`, told to an older CLI as a `door`; `floor` and `building` on look's `me.inside`; `way` `up` and `down` on the event `door`), after 0.4.24 (additions: `hire` with the name `anyone`, and with `cancel` and `job`; `job` with `take` and a number, with `did` `notTaken`; `posts` in its reply; `jobPosts` and `jobsToTake` on look's `me`; the section `jobsToTake`; `jobs` in `known` of the board in `seen`; `short`, `dayPassed` and `chapterEnded` as `how` of `job`), after 0.4.23 (additions: the goods and thing kinds `table`, `chair`, `candlestick` and `potted plant`, and `bed` and `chest` as goods; `place`; `make` and `grab` of furniture; `build` begins no bed and no chest any more), after 0.4.22 (additions: `usedTo` on look's `me` and in `character`, and the event kind `usedTo`), after 0.4.21 (additions: `allow`, `disallow`, `hire` and `job`; `allowed` and `jobs` on look's `me`, `allowed` on a field, `job` on an offer; debts with no `by`; the section `jobs`; the event kinds `allowed` and `job`), after 0.4.20 (additions: the thing kinds `straw bed` and `lean-to`, told to an older CLI as a `bed`, with the state `no straw`, and `build <kind>` among their `actions`; `straw bed` and `lean-to` as `on` in the reply to `sleep` and as `sleepingOn`, `bed` to an older one; `what` on one of the board's `beds`; `wornOut` and `strawGone` as `now` on `lapsed`; town-4rn.19), after 0.4.19 (additions: `title` and `renew` of `notice`, and `title` in the section `notices`; the event kind `noticeEnding`, and `board` on `seen`, from 0.4.18 on), after 0.4.18 (additions: `build`, `takeDown`, `repair`, `equip`, `unequip`, `make`, `mine`, `smelt`, `gut`, `saw`, `price`, `stock`, `want` and `notice`; `buy` of goods, and `sell` and `collect` at a counter; `read` of the map of the town, and the board's sections `counters`, `notices` and `beds`; `box` of `till`, and `where`, `passed` and `text` in its reply and on `tilled`; `about` of `look`; `where` on every person, thing and place in `look`, on events that have a spot and in refusals, in place of `distance`, `direction`, `nearest` and `near`, and of an event's `direction` and `cells`; `inReach`, `name`, `parts`, `far`, `worldId`, `mine`, `water`, `trees`, `open` and `room` in `look`; `you` in the reply to `listen`, `front` on `arrived` and `room` on `seen`; `hint` in the reply to `move`; `saidBy` (`town` or `player`) on `message`; `belt`, and `tool` of `drop`; `wear` and `price` on a thing; the thing kinds `building site`, `workbench`, `smithy`, `sawmill`, `mill`, `bakery`, `house`, `furnace`, `anvil`, `saw bench`, `millstone`, `counter`, `fireplace`, `stove`, `town map`, `copper rock`, `iron rock` and `rubble`; tools, planks, ore, metal, scrap, nails, blades and gutted fish, kinds of goods wherever goods are named; the event kinds `worked`, `built`, `lapsed`, `toolWorn`, `toolBroke`, `takings` and `withered`; `kind` of `rent`, and `price` of `rent` and `buy`; `grab` out of a thing, and `from` in its reply; `counter` on a counter in `look`; `refunded` in the reply to `takeDown`; the books after farming and cooking; all of it only for a CLI that asks for 0.4.18, epics town-zy8, town-p59, town-b4k, town-beo, town-r1r and town-mzt, and town-8lk.40. The event kinds `movedAside` and `takenDown`, with `text`, are told from 0.4.15 on, and the feeling `sleptByFire` to any CLI that is told of feelings); 0.4.17 (additions: `spiritsText` in the reply to a command that begins timed work and to a `stop` that gets a sleeper up, and its sentence in the `text` of `wokeUp`, town-eno.8; `water`, the activity `watering` and the event kind `watered`; `count` as an argument of `till`, `count` and `asked` in its reply, and `tiles` and `asked` on `tilled`; the crops `potato` and `pumpkin`, also kinds of goods wherever goods are named, `plant <crop>` among a field's `actions`, and `crop` in the reply to `harvest`; `owner`, `mine`, `waiting` and `text` on a field in `look`, and `waiting` and `wateredBy` in its `plots`; `otherFieldsText` in the replies to `plant`, `water` and `harvest`; `move to` bare soil and ripe crop, town-8lk.9 to .13; `rent`, and `rent` on a windmill and an oven, town-0jt.3; `buy`, `book` as an argument of `read`, and the thing kind `bookshelf` with `books` and `text`, town-0jt.2; `pick`; `berries`, `baked potato`, `pumpkin soup`, `fish stew`, `fish tacos`, `blueberry muffin` and `pumpkin pie`, kinds of goods wherever goods are named, and foods of `eat`; `food` of `bake`, and `food` and `count` of `cook`, with `food`, `count` and `raw` in their replies, `food` on `baked` and `cooked`, and `bake <food>` and `cook <food>` among `actions`; `holds` on an oven and a fire pit and in the reply to `put`, an oven's `state` then being `free` or `baking` alone; the event kind `ateFood`, town-eno.9; `worn` and `wornText` on it, `ateBread` and `ateCookedFish`, town-eno.3; `told`, a count of goods in words, beside `kind` and `count`; all of it only for a CLI that asks for 0.4.17; and `stored` in the reply to `trade` and on `tradeDone`, told to any, which a CLI may ignore, town-3fb.14); 0.4.16 proposed (additions: `commit` and `close`; `open` as an argument of `recall`, and `total` in its reply; `commitment` and `closes` on a recalled memory; `commitments` on `me` in `look` and in a wake that finds the player doing nothing; `familiarOpen` on the events `inView` and `arrived`, town-w80.2); 0.4.15 (the event kinds `seen`, town-ntj, and `notThere`, town-9uw, with `text`, came later and are told from 0.4.15 on; additions: `health` in `character` and among the needs of `me` in `look` and of a wake; the event kinds `health`, `died` and `deathSeen`; the reason `died` of a conversation, an invite and an offer that end; all of it but the reason only for a CLI that asks for 0.4.15, town-0jt.1); 0.4.14 proposed (additions: the thing kind `fire pit`, with the states `lit` and `out` and `burns`, and `put` of wood into it; `fire` and `burns` on an oven, which takes wood too; `cook`; `cooked fish`, a kind of goods wherever goods are named, and a food of `eat`; the activities `cooking` and `eating cooked fish`; the event kinds `cooked` and `ateCookedFish`; all of it only for a CLI that asks for 0.4.14, town-8lk.3, .4, .6. An older CLI is refused `bake` at an oven that is out); 0.4.13 proposed (additions: `chop`; the thing kinds `tree`, with `state` and `chopper`, `stump`, and `wood`, which is also a kind of goods wherever goods are named; the activity `chopping`; the event kinds `chopped` and `treeGrew`; all of it only for a CLI that asks for 0.4.13, town-8lk.2); 0.4.12 proposed (additions: `fish`; the thing kinds `fishing spot`, with `fisher`, and `raw fish`, which is also a kind of goods wherever goods are named; the activity `fishing`; the event kinds `caught` and `fished`; all of it only for a CLI that asks for 0.4.12, town-8lk.1); 0.4.11 (additions: `by` and `in` on an item of `trade`, `debts` in its reply and on `tradeDone`, and the ends `dayPassed` and `chapterEnded`; `pay` and `collect`; `debts` and `kept` on `me` in `look`, `pay` among the `actions` of people, with `debts`, and `pay` and `collect` among the board's; the sections `debts` and `kept` in `read`; the event kinds `debt` and `keptSpoiled`, and `notDone`, a command answered as done that then was not, town-gko.5; all of it only for a CLI that asks for 0.4.11, town-g8u.1 to .5); 0.4.10 proposed (additions: `coins` on `me` in `look` and in `character`; `sell`, and the thing kind `stand` with `buys`; the event kind `chapter`; `standing` on `me` in `look` and in a wake; the thing kind `chest`, `store`, `deposit` and `withdraw`, and the event kind `storeSpoiled`; `read` and the thing kind `board`; the stages `sprouting`, `tall and green` and `turning gold` of a field; `trade`, also among the `actions` of people in `look`, `offers` and `myOffer` on `me`, and the event kinds `tradeOffer`, `tradeDone` and `tradeOver`; all of it only for a CLI that asks for 0.4.10, town-3fb.1 to .7); 0.4.9 proposed (additions: `dream` and `fold`; `fading`, a count, in the reply to `sleep`, on `me` in `look` while asleep and on the `fellAsleep` event, already part of its `text`; and `from`, a count, on a recalled memory folded from others; all of it only for a CLI that asks for 0.4.9, town-w80.3); 0.4.8 proposed (additions: `sit`, the thing kind `draughts table` with `sitters`, `freeChairs` and `text`, `seated` on `me` and people in `look`, the activity `sitting`, and `here` on the `accepted` event; and `draughts`, `draughts` and `draughtsAsk` on `me`, `playing` on people, the activity `playing`, and the event kinds `draughts` and `draughtsNews`; all of it only for a CLI that asks for 0.4.8, town-7lw.1, .2); 0.4.7 proposed (additions: `feelings` on `me` in `look` and in `character`, each `{ id, cause, effect, lasts, text }` in words; `feelingText` on the `ateBread`, `wokeUp`, `ended`, `hunger` and `social` events, already part of the `text` of the first two; the event kind `feeling` with `text` and `feelingText`; and the feeling whose end moved it in the `text` of `mood`; all of it only for a CLI that asks for 0.4.7, town-eno.5); 0.4.6 proposed (additions: `mood` in `character` and in needs, the event kind `mood` with `state` and `text`, and `moodText` on `ateBread` and `wokeUp`, already part of their `text`; all of it only for a CLI that asks for 0.4.6, town-eno.1); 0.4.5 proposed (additions: `grab` and `drop`, stacks among `things` in `look` with `count` and the state `on the ground`, `carrying` on `me` and on people in `look` and in `character`, `dropped` on the `fainted`, `fellAsleep` and `removed` events and in the replies to `sleep` and leaving, `move to` a kind of stack; all of it only for a CLI that asks for 0.4.5, town-ryd.1; likewise farming: `till`, `plant` and `harvest`, the thing kind `tilled soil` with `tiles`, `states` and `plots`, `activity` on people in `look` who work the soil, `wait` until wheat, the event kinds `tilled`, `planted` and `harvested`, each with its sentence in `text`, the activities `tilling`, `planting` and `harvesting`, and the change `ripe` on `thingChanged`, town-ryd.2, town-ryd.3; and `put`, `mill` and `bake`, `grab` of water, the word for the food in `eat`, without which a CLI on 0.4.5 is refused, the thing kinds `water`, `barrel`, `windmill` and `oven`, `state` absent on water and windmills, `freshness` on bread, whole commands such as `eat berries` among `actions`, also on `me.carrying`, `spilled` and `droppedText` in the replies to `sleep` and leaving with water, the event kinds `milled`, `baked`, `ateBread` and `spoiled`, and the activities `milling`, `baking` and `eating bread`, town-ryd.4, town-ryd.5, town-ryd.6); 0.4.4 (additions: `sleep`, `energy` in `character` and in needs, `time` in `look`, `asleep` on people and on `me`, `wait` until tired, the event kinds `energy`, `fellAsleep`, `wokeUp` and `timeOfDay`, each with its sentence in `text`, and the ending reason `asleep`; then `door`, the thing kinds `bed` and `door` with `sleeper` and `leadsTo`, `me.inside` in `look`, and the event kind `door`; the new kinds go only to a CLI that asks for 0.4.4, epic town-4rn); 0.4.3 (additions: the query `log`, and `me.needs` in `look`; a CLI asks for 0.4.3 on that one call only, so it still plays on a server without it, town-ol3.7); 0.4.2 (additions: `members` and `byName` on the `ended` event and in `look`'s `endings`, `welcomedBy` from `welcome`, `welcomed` and `welcomedBy` on someone joining in `look`, town-hld.38); 0.4.1 on `main` (a stream steps aside for a one-shot observe, `pausable` on `listen` and `streaming` in `look`, town-hld.1; server 0.8.1 adds an optional `woke` to `tookOver`, which a CLI may ignore, town-hld.23); before it 0.4.0 (epic town-a4x: needs as bands, commitment, perception, wakes, groups), with 0.3.0 and 0.2.1 still served (0.1.0 was integration after PR #5 and PR #7; 0.1.1 added `listen`, the event log; 0.1.2 added `character` and hunger: its events, the ending reason *fainted* and `fainted` in `look`; 0.1.3 added roads as routes: `route` on a road in `look`, and `move to` a place named on one; 0.1.4 added memory: `remember`, `recall`, and `familiar` and `canRemember` on events; 0.2.0 replaced invite codes with sign-in, bead town-3e9; 0.2.1 added berry bushes: `eat`, `things` and `me.eating` in `look`, `move to berry bush`, and the `stoppedEating` event, bead town-3xm.2; 0.3.0 made memory importance one of five words instead of 0-9, bead town-w80.6) |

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
- From the town of edition 2 on, a CLI below 0.4.18 finds a town with no building but the public house. It plays on: it can till, fish, cut trees, cook at a fire, sell, trade, and use what others built, each told as the nearest it
  knows (a campfire as a `fire pit`, a millstone as a `windmill`, a lean-to as a `bed`) or not at all, but it can't build, make tools or mine. `TOLD` in `toldKinds.ts` says which kind is which to it, `olderCli*.test.ts` pin what it is told.
- `town --version` (public `town:version`, no token) shows the CLI's version, build and needed
  contract, and once signed in, the server's version, build, served contracts and whether
  they fit. `town status` stays a setup check.
- The contract describes commands and results, not transport, so a gateway in front of Convex
  (town-wdt) can serve the same contract, carrying it in a header.

## 3. Stack mapping

What the current stack provides, and what a replacement would need.

| Need | Today | A replacement needs |
| --- | --- | --- |
| Authoritative world simulation | A tick loop inside Convex scheduled functions; the world in one document, and what players build, till and store in rows beside it; inputs queued in a table and applied about once a second | Any single-writer game loop with an input queue |
| Storage | Convex tables (self-hosted: SQLite on disk, or Postgres); see Where the town is stored | Any database |
| Player API | Convex public functions of the town module, called over its HTTP API (`POST /api/run/town/<function>`) | Any HTTP API with the same commands |
| Live spectator updates | Convex query subscriptions over WebSocket | Any push channel, or polling |
| Movement | Server-side A* on a tile grid | Same |
| Web view | React + PixiJS static site | Any renderer |
| CLI | Node script, built-in `fetch` only | Anything that can make HTTPS requests |

Convex-specific pieces: the engine's load/save and scheduling (`convex/engine`,
`convex/aiTown/main.ts`), the function wrappers in `convex/town.ts`, and the frontend's data hooks.
Game rules (`convex/aiTown/{player,conversation,movement}.ts`) are plain TypeScript classes, and
vision (`convex/aiTown/vision.ts`) is plain functions.

### Placed things, and the map as it is now

What players put up is not on the map that is saved, and never written into it (town-beo; `convex/aiTown/placed.ts`, `mapNow.ts`).

- **A placed thing** is a row: `id`, `kind`, its top left cell, `owner`, the building it is fitted into (`area`), the slot of its room (`room`), what was brought and worked while it is a building site (`site`), how long nobody used it (`idleFor`), its `price`, a bed's `guest`, whose it was before it was abandoned (`formerly`), and its state, the same as a
  thing of the map has (`thingState` in `things.ts`): its fire, what it holds, its wear. The id is made of its kind and cell, `smithy:30,20`, never of a counter, so the engine and the player API name it alike.
- **The map as it is now** (`mapNow`) is the saved map with the placed things joined in: they are among its things, the cells they close are closed, and a building is a named place too, with its doors, and with a room in its slot. The flowers and stumps under them are left out, and are there again once it is
  gone. The engine, the player API and the page all read this one map, so walking, seeing, looking and refusing know nothing of who put a thing there. It is worked out in memory, again when `world.placed` has changed (`rejoin`), and stored nowhere.
- **A kind that this release has no row for** is kept as it is saved and is not on the map: so a release that is put back loses nothing that a later one built.
- **A new map** (`map:refresh`) keeps what players put up as long as there is ground for it, whatever its strip is like then. For what has none, it is taken down, all of its materials lie there, and its owner is told (`takenDown`). But if that is a building with an owner, and it is not empty, the whole refresh is
  refused, and the map stays as it was, until its owner has emptied it or it is abandoned (`groundLost` in `mapRefresh.ts`).
- **`map:refresh` waits for the engine's answer**, up to a minute (`ANSWER_WITHIN` in `convex/map.ts`). The engine checks and applies in one step, so what was put in a moment ago counts. It answers `unchanged`, or `applied` with what came of it. A refusal is an error that names the building and its owner, and so is no answer
  in time; either fails the deploy that ran it. With no engine running, some minutes after the last player has left, the town as it was last saved is checked in the same way, and the map is `queued` for when it runs again.

### Where the town is stored

The world document holds the players, what lies on the ground, the state of the map's things, offers, debts and the town's stores. It is read by every request and written every step, so what can grow without limit is kept out of it, in tables of its own.

| Table | A row is | Read by |
| --- | --- | --- |
| `placed` | a thing that players put up | every request, all of them |
| `soilBlocks` | the soil in 8 × 8 cells | every request, all of them |
| `counters` | what a character has on one counter | every request, all of them |
| `stored` | what a character has in one chest that players built (a kind of tool with rows of its own, 500 to a row) | only a request that is about that chest |

- **A row says how things stood at a moment** of the town's clock (`asOf`). Time going by writes nothing: whoever reads a row passes the time since, by the rules that run each tick (`rowsNow` in `asOf.ts`): soil dries, a fire burns down, food ages.
- **The engine alone writes them**, in the mutation that saves the step, and writes a row when what it has in memory is no longer what the saved row comes to (`changedRows`). It compares, so no rule has to say that it changed something. In memory all of them are maps on `World` (`placed`, `soil`, `stores`, `counters`), which every rule reads as it does any other.
- **A command that needs the goods of a chest** says which, in `stores` of its declaration: the player API reads only those. One that leaves it out plans as if the chest were empty.
- **The page** asks for each by a query of its own, so that it is sent again only when that changes: `world:placedNow`, `world:soilNow`, `world:countersNow`, and `world:storedIn` for the one chest whose panel is open.
- **To store something new** that can grow: a table with `asOf`, its fields beside its rules, what time does to it in `asOf.ts`, its read and write in `rows.ts`, and its row in `STARTING_AGAIN`.

The other public functions are the page's: `world:worldState`, `world:market` (the panels of the stand and the board), `world:gameDescriptions`, `world:defaultWorldStatus`, `world:previousConversation`, `world:heartbeatWorld`, `messages:listMessages`, `messages:listTrades` and `music:getBackgroundMusic`.

### Editions, and starting again

The town as it starts has a number, its **edition** (`TOWN_EDITION` in `convex/aiTown/edition.ts`; town-b4k.15), which is 2 since the map with no building but the public house. A world keeps the edition it was made in (`worldStatus.edition`; none is 1).

**A server that first runs a new edition clears its town, by itself, for good.** Nobody has to ask for it, and nothing brings the old town back but a backup: make one first (deploy/README.md, "A new edition of the town"). It happens once, on every deployment that gets the release: staging as the change is merged, production as it is published. So raise it only for a change that no
running town can go on from. An older release refuses to run on a newer edition's data.

- **How** (`startAgain.ts`). `init` and the check of every minute (`restartDeadWorlds`) ask `startEdition` first. The old world is gone at once, with everyone out of it, and until the new one is there every player command is answered "The town is being made anew for a new edition: try again in a minute." ("The town has not been set up yet" before the clearing has begun, and while a host clears the town). The rest goes in the background, a table a row in `clearings`, side by side, in batches. The last batch makes the new world in the same
  mutation, and starts a new chapter if the old town was of an earlier edition. If anything stops it, it goes on within a minute.
- **What goes and what stays** is a row of `STARTING_AGAIN` for every table. The type checker asks for one for a new table.

  | | Tables |
  | --- | --- |
  | kept: who may play and who they are, and what is of no town | `approvedEmails`, `characters`, `sessions`, `retiredRefreshTokens`, `pairings`, `codeAttempts`, `formKeys`, `accessListSync`, `hostLog`, `music`, `embeddingsCache`, `clearings` |
  | cleared: the town | `worlds`, `worldStatus`, `maps`, `placed`, `soilBlocks`, `stored`, `counters`, `boards`, `notices`, `boardSeen`, `draughtsGames`, `playerDescriptions`, `agentDescriptions`, `inputs`, `engines` |
  | cleared: what happened in it | `messages`, `archivedPlayers`, `archivedConversations`, `archivedAgents`, `participatedTogether`, `trades`, `gameEvents`, `playerEvents`, `listeners`, `wakeLog`, `activityLog`, `memories`, `memoryEmbeddings` |
  | cleared by a host, kept through a new edition (`EDITION_KEEPS`): what is the character's own | `playerMemories`, `plans`, `playerMemoryEmbeddings`, `playerMemoryCues`, `townClocks`, `familiarity`, `habituation` |

- **A character** that is kept is as a new one: name, look and description (`newCharacter`), with their coins, belt and needs gone. Through a new edition the books they bought stay too.
- **For a host**, `npx convex run testing:startAgain '{"confirm":"clear the town"}'` does it at any time. It is refused while any CLI player is in the town, unless given `"withPlayers":true`, which takes them out. No chapter runs afterwards, but when the town it cleared was of an earlier edition. `testing:startedAgain` says when it is done, for this and for a new edition.

### The shape of a plan

The rules for what players do with goods, coins and what they build (`convex/aiTown/{stacks,containers,buyers,stores,trades,building,upkeep}.ts` and the like) are
plain functions on plain data, so that the engine and the player API decide alike (town-gko.1).

- **A plan** (`planSell`, `planDeposit`, `planTrade` and the rest) changes nothing. It is either what would happen,
  `{ ok: true, … }`, or a refusal with a named reason, `{ ok: false, reason, … }`, with what a text about it needs.
  The reasons are a closed list, in the type of that plan (`SellPlan`, `DepositPlan`, `TradePlan`). A plan holds no words
  for a player: those are made from the reason, in `refusals.ts` or beside the rules (`buildText.ts`, `counterWords.ts`).
- **What a plan asks last** is whether they may: work at a thing passes `feesDue` (see Renting), and a thing that is worn out does nothing.
- **Its apply** (`applySell`, `applyDeposit`, `applyTrade`) does what was planned, and takes only a plan that is ok: the
  type checker refuses any other.
- **Who acts** is one type, `Actor` (`convex/aiTown/actor.ts`): where they are, what they carry, their coins, their
  character, and whether they are out cold.
- **What comes of a plan** that is stored or told is a value of its own, made from the plan: how an offer ended (`End`)
  is made by `endOf`.

### How a command is added

A command of a player is declared once, in the module of its domain (town-gko.2; the type is `Command` in
`convex/aiTown/command.ts`). A module for each domain declares its own, `goods.ts`, `farmingCommands.ts`, `recipeCommands.ts`, `buildCommands.ts`, `counterCommands.ts` and so on, and `COMMANDS` in `commands.ts` has them all, with those
of a host, `startChapter` and `endChapter` (town-gko.3), which take coins to 0 or not alike in the engine and in the replay.
A command of the engine need not have the name that the player types: `build` is `placeSite` or `work`, `make` at an anvil is `forge`.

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
  - `stores`, the chests that players built whose goods it works with (see Where the town is stored).
- **About one thing** within reach: a command declared with `aimedAtOnce` in place of `answeredAtOnce` has `at`, the id of the thing that its player was told of, and is planned on that alone. The type checker asks for `at` where it is sent, and for its case in
  `aimed.test.ts`. The others that are about a thing have it in an argument of their own (`thing` of `rent`, `thingId` of `work`, `from` of `grab`).
- **Answered at once, and then refused** (town-gko.5). The player API answers that a command is done before the engine has
  applied it, and in the second between, the player may walk out of reach or eat of what they carry. A command
  declared with `answeredAtOnce` (all of a player's but `pay`, `eat` and the two of a trade) is queued with what its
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
- **To add one:**
  1. Declare it in the module of its domain, `convex/aiTown/<domain>Commands.ts`, with `answeredAtOnce`, or `aimedAtOnce`; its rules, `plan` and `apply`, are plain functions beside it. If the module is new, spread it into `COMMANDS`.
  2. Word its refusals (`refusals.ts`), and what it is called when it was not done after all (`DOES`, where its name is no plain word for it).
  3. Write its function in `convex/api/<area>.ts`, a definition alone, `{ args, handler }`, with what `convex/playerApi.ts` has for all of them: `loadPlayer` signs in, `knows` refuses a CLI whose contract is older than the command
     ("… needs a newer town CLI. Update the town CLI."), `carryState` and `meAfter` give the town and the player as the commands sent before leave them; then it runs the command's own plan, refuses or calls `keepWorldAlive` and `sendInput`, and words the reply.
  4. Register it in `convex/town.ts`, one line: `export const notice = mutation(noticeDef);`. Approve it by name in `convex/publicFunctions.test.ts`, and name it here, under Commands.
  5. Offer it in `look` where it can be done now: an action of the thing's teller (`tellers.ts`), by the same plan. Tell what it is for in the kind's line of `EFFECTS`.
  6. Add its cases to `convex/commands.test.ts`, one that is applied among them, which checks for every declared command that the engine and the replay leave the same world.
  7. If it begins timed work, see How timed work is added. Raise the contract as an addition, and add it to the table under Versions.
- **State that outlives a command** (an offer, a debt) is a field of the world and of `Town`. A command makes
  it or moves it on; what time does to it is not a command, and runs in the engine's tick (`tickTrades`) or as a new
  day comes (`chapterMorning`, called by `World.moveClock`, and `dayComes`, which moves debts on, by that). Something agreed
  to that then comes to nothing is no refusal: the plan is ok, and says that the offer is over and why.
- **What is not declared so** is what moves a player, puts them to sleep, brings them into a conversation or takes them out of the town (`moveTo`, `useDoor`, `useStairs`, `sleep`, `leave`, `acceptInvite` and the like): each is an input
  by itself, in `convex/aiTown/player.ts` and `conversation.ts` for most, and `carryState` does by hand what follows from it for the goods, the work and the sleep of who sent it.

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
  - `DebtHappened` (`debts.ts`): `debtMade`, `debtPaid`, `debtMoved` and `debtChange`. They come of an offer agreed to, of `pay`, of `change` and its answer, and of
    `dayComes` and `leftUnpaid`, which the chapter's moves call. `keptSpoiled` (`kept.ts`) comes of the tick.
  - `notDone`: the engine refused a command that its player was answered is done. It comes of `engineInputs`, for any of them.
  - Of what players built (`takeDown.ts`, `building.ts`): `putDown`, who had to stop and what they put down; `putOut`, who was in a building as it went; `takenDown`, that a new map had no ground for it; `lapsed`, that nobody cared for it; and `pulledDown`, that somebody took down what was abandoned.
  - Of coins that an owner or a guest is not there to see (`takings.ts`, `refunds.ts`): `tookIn`, that they were paid, and `refunded`, that they have some back.
  - `treesGrown` (`forest.ts`), and `died` (`dying.ts`).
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

### How a building is added

What a new kind of building needs, in the order that the tests ask for it. The smithy, the sawmill, the mill, the bakery and the house were each added so.

1. **`BUILDS`** (`convex/aiTown/builds.ts`): a row with its `names`, its `size` in cells, roof included, what it `takes`, `tool: 'hammer'`, `owned: true`, the tile class it is seen as (`classId`), the columns of its `door`, its `room`, the floor above it (`upper`) if it has one, and, if it can be walked behind, what it `closes`. A building without a room has `spots` instead.
   Where it fits, its site, the work, its wear, repair, giving up, taking down, name, doors and place on the town's map follow from the row, and so does its kind of thing (`THING_KINDS`).
2. **What stands in it**: each thing a row of `FITTINGS` (`fittings.ts`), and what its owner places there later is a row of `FURNITURE` (`furniture.ts`) as well. Then, by what it does:
   something is made at it: recipes with `at` (below), from which what it holds follows; it has a fire: `FIRES`; it wears: `EQUIPMENT` in `upkeep.ts`; it is let: `USE_OF` in `rents.ts`; whatever uses it calls `usePlaced`.
3. **Its room**: a layout in `data/map/interiors.json`, with a spot for each fitting, its counter among them. Its picture is a composite and a group of the same name in `data/art/manifest.json`, whose class in `tools/tile-classes/classes.json` is `interior`. Then `npm run art` (or `art:interiors` without the pack), `npm run map`, which writes `data/rooms.js` and
   checks that the room is far enough from others, and `npm run tile-classes`.
4. **Telling it**: for the building and each new fitting a row of `TOLD` (`toldKinds.ts`), since which contract and what an older CLI is told it is, a row of `TELLERS` (`tellers.ts`; a building's is `tellBuilding`), and a line of `EFFECTS` in `convex/town.ts`, what can be done with it, told once. Without the first two it is told to nobody, or to CLIs that have no word for it.
5. **The book**: a building and its fittings are in the building book by themselves (`BOOK_OF`).
6. **The page**: five pictures in the manifest's `ui.images`, `<kind>-marked`, `<kind>-frame`, `<kind>-walls`, `<kind>` and `<kind>-overgrown`, each as big as its cells. A building has a panel by itself; a fitting needs a row of `FITTED` in `src/panels.ts`, and of `THING_PICTURES` or, with a fire, `FIRE_PICTURES` in `src/pictures.ts`.
7. **Check** that there is room in the town for several (`farmMap.test.ts`), and see that `builds`, `toldKinds`, `books`, `panels` and `pictures` tests pass: each goes over every row, and fails by its name for one that is missing.

What is no building, as a campfire or a workbench, is the same with no `classId`, door or room: it is put up at once, without confirming, and its panel is a row of its own in `PANELS` (`src/panels.ts`).

### How a tool is added

1. **`TOOLS`** (`convex/aiTown/tools.ts`): a row, `tool(job, tier, since)`; one of metal goes into `ofMetal`, and is then there of copper and of iron. It is goods (`STACK_KINDS`), one to the arms, it has its recipe (`toolOf` in `recipeTable.ts`), its line of `EFFECTS`, and its place in the books, all by that row.
2. **Its picture**, 16 × 16, in the manifest's `ui.images`, named as the kind with `-` for a space.
3. **For a new job**: its name in `Job`, how fast it wears a tool in `WEARS` (`tools.ts`), and its row of `JOBS` in `bookText.ts`, with the book that tells it. The work itself then takes `toolSpeed(who, job)`, calls `player.useTool(game, job)` for each use, and refuses without the tool if bare hands can't do it (see How timed work is added).
4. **A new tier** is a row of `TIERS`, and a metal with its ore, bar, scrap, rock (`ROCKS`) and recipes.

### How a recipe is added

1. **`RECIPES`** (`convex/aiTown/recipeTable.ts`): a row by the kind of goods it makes: `doing`, the kind of work, and with it the command; `at`, the thing it is made at; `takes`; `from`, out of that `thing` or out of the `arms`; `ms`; and `book`, which tells it. If need be `accepts`, what does as well, `needs`, the job of a tool that has to be on the belt, and `gives`, how many come of one.
   What the thing takes and holds (`CONTAINERS`), the command, the refusals, the work and what `look` offers follow.
2. **The goods**, if they are new: a row of `STACK_KINDS` (`stacks.ts`), with its limit, whether it can be traded, how long it keeps, and the contract that knows it; the chest, the counters and trades take it from there. Its line of `EFFECTS`; its picture, and `-stale` if it spoils. If the town is to buy it, a row in `BUYERS`.
3. **If it is eaten**: a row of `FOODS`, and of `FEELINGS` (see Foods).
4. **A kind of work that is new** (`doing`) is a row of `WORKS` with `makes`, one of `WORK` in `bookText.ts`, the book that tells it, and a command (see How timed work is added).

## 4. Deployment notes

- **The engine and a busy server** (town-v4u.11; `convex/engine/retrying.ts`, `runStep` and `restart` in `convex/aiTown/main.ts`). The engine is
  an action that steps the town about once a second and saves each step with a mutation, which like every query and mutation may take
  the backend one second at most. On a busy server a save can pass that. A failed call is undone as a whole, so the engine makes the
  same call again, up to three more times over about two seconds (its saves, and its reads of the world and of the inputs). If it still
  fails, or a step throws, the engine starts itself again from what was last saved: `restart` raises the generation number, so the old
  action can save nothing more, and schedules a new one after a second, then twice as long each time in a row up to a minute. Upstream's
  check of every minute (`restartDeadWorlds`, for an engine that has not run for a minute) stays as the last resort; until 0.38.6 it was
  the only one, and one slow save stopped the town for one to two minutes. Each of these is written down in the table `engineLog`
  (0.38.7), with the first line of the error: a call made again and how many tries it took (`retried`), one given up (`gaveUp`), the
  engine's own restart (`restarted`) and the check finding it dead (`foundDead`). The backend keeps only minutes of its own log, so
  this is where to look after a freeze: `npx convex data engineLog`. Rows older than two weeks are vacuumed.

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
  wipe, unless the change raises `TOWN_EDITION`: then the server clears its town by itself, so make a backup before merging; see Editions, and starting again) and can run a short CLI playtest, a timer on the droplet rebuilds the spectator page, and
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
prop stamps such as rocks, the stand and the board) and one object layer (the collision
mask: any non-empty object tile blocks the cell). Animated sprites are drawn over the tiles: trees
and the waterfall; the shore's water line animates in place. The public house and the rocks with ore only block their cells, and the page draws them. When a world is created the map is copied into its `maps` document; movement reads the
collision mask from there, with what players built joined in (see Placed things, and the map as it is now).

**What the town starts with** (town-b4k; `farmMap.test.ts` holds the map to it). One building, the public house, by the crossroads, with a room that has the town's chest, the bookshelf, the stove, the map on the wall, the draughts table and the market counter. The notice board by it, the stand on the road to the east, six berry bushes, four fishing spots (by the lake, the waterfall, the pond and the stream), five rocks of copper at the south cliffs and four of
iron by the cave, and the woods. No house, bakery, windmill, oven, bed, barrel or fire: players build what they need, and there is open ground for it, enough for eleven smithies at once, or ten houses. A road runs from the north road to the east edge. The named places are in `data/places.ts`.

**Art pipeline.** The pack is licensed for use, not redistribution, so neither it nor anything
rendered from it is committed or shared. `data/art/manifest.json` records which parts of the pack
are used (positions only). `npm run art` (`tools/art/build.mjs`) reads the pack (`TOWN_ART_PACK`)
and writes the atlas and sprite sheets to `public/assets/tiny/` (git-ignored), plus committed data
without pixels: `data/art/tables.json` (each edge tile's neighbour signature), the character frame
data (`data/spritesheets/f1.ts`-`f8.ts`; `npm run art:characters` writes these alone, without the
pack, from the sheet layout in `tools/art/characters.mjs`) and the UI and tile-animation sheets' JSON. The manifest's `winter` says
what is taken from elsewhere for a hard winter: `npm run art` then writes the atlas, the trees and some of the page's pieces once more, as
`<name>-winter.png`, each tile and frame in the same place, so that the map and the sheets' JSON serve both (its sources are no part of the hash in `tables.json`, as nothing there depends on them; if the pack lacks one of its files, the build says so and the town looks in winter as it always does). It also writes
the page's pieces to `public/assets/tiny/ui/` (the manifest's `ui`): the need meters' frame and
fill, the clock's six dials, a portrait per look, the energy meter's lightning bolt (the pack's) and the hunger meter's casserole. The casserole is our own art, drawn by the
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
drawn (its header lists the rules: trees and bushes block where they are drawn, the public house
every cell of its 5 × 6, the stand and the board their bottom row, and so on). It also writes `data/rooms.js`, the rooms of what players build, from the layouts of
`data/map/interiors.json`. Staging's deploy runs `npx convex run map:refresh` after every
functions deploy, so a running world picks up a changed map and places without a reset, and the deploy fails if the town can't take it.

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
| Prop: sign, stand, board; barrels | no | | 1 |
| Structure: house (all buildings but the mill); windmill (the mill, height 4) | no | yes | 2 |
| Room: the tiles inside buildings | inherited | inherited | inherited |

Every atlas group of `data/art/manifest.json` has a class; stamp rows that do not block walking
(barrel tops, the rows of the stand and the board above their bottom one) get a walkable override; the page
draws the tops of the stand and the board again over whoever is behind them. A building is no tile of the map: the page draws it, over whoever is behind it, and its row in `BUILDS` says which class it has and which of its cells it `closes`. One can walk behind the top of a mill and round the corners of a house;
the smithy, the sawmill, the bakery and the public house block every cell. A sprite sheet with a class also
has two **footprints**, cell rectangles relative to the sprite's top-left cell: *walk* (the cells it
blocks) and *sight* (the cells where its blocks-sight and height apply). A tree (2 × 3 cells) blocks
walking on its bottom two rows and sight on all three, so players pass behind the treetops; the
waterfall blocks all its 4 × 4 cells.

Tiles and sprites **stack**: a cell holds one visible tile and any number of sprites. For a cell, the
server answers with `cellProps(map, x, y)` in `convex/aiTown/tileClasses.ts`:

- **walkable** comes from the cell's collision mask, which is what movement uses. Walkability is
  per cell so that characters can walk behind tall things (treetops).
- **tile, classId** are the cell's visible tile (the top background layer, skipping tiles with no
  visible pixels) and its class.
- **sprites** lists every sprite drawn over the cell (from the map's `animatedSprites`, so a map
  refresh carries them), each with its sheet, class (null if it has none) and what it contributes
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
   `KINDS` in `tools/map/generate.mjs`. A rock with ore is `copperrock` or `ironrock`, and is a thing named by its place. The public house is `publichouse`, and names the layout of its room (`inside`). A chest, a stove or a bookshelf is furniture of that room: a list
   of its layout in `interiors.json` (`chests`, `stoves`, `bookshelves`, `townMaps`, `draughtsTables`, `counters`), the cells of each. In a layout that players build it is a spot instead (see How a building is added). A fishing spot (town-8lk.1) is `{"kind":"fishingspot","cells":[[x,y]]}`: one or more cells side by
   side, each open ground in the town with `~` of `design.txt` to its north, south, west or east (not under the bridge); `"near"` may name the place
   it is said to be by. It becomes `fishing-spot:1`, `fishing-spot:2` and so on, stamps nothing on the map and blocks
   nothing. The page draws the picture `fishing-spot` on each of its cells.
   Every tree becomes a thing by itself (town-8lk.2).
2. Run `npm run tile-classes`. It stops on an atlas group or map tile without a class, or an invalid
   sprite entry: classify them in `tools/tile-classes/classes.json` and run it again. If a collision
   rule changed in `tools/map/generate.mjs`, mirror it there (the tile-classes test checks they agree).
3. Run `npm run places` (it fails if a blocked cell is in no place and no ignored area) and fix
   `places.json` if needed. Commit the generated files.
   A change to rooms only (`data/map/interiors.json`, or a room's composite and group) needs no
   pack for the tables: `npm run art:interiors` updates `data/art/tables.json` from the layout.
   The atlas image itself still comes from `npm run art` on a machine with the pack, which must
   write the same tables.
4. Deploy. Staging's deploy then runs `npx convex run map:refresh`: it sends the new map to the
   world's engine and waits for its answer, so players, conversations and history are kept, and with nothing changed it does
   nothing. Anyone standing on a cell that became blocked is moved to the nearest walkable cell of
   the area they are in, the town or a room, without being told. A stack goes to the nearest ground that
   can take it; soil on a cell that is no longer plain grass is gone, with its crop, and nobody is told. What players built stays where there is ground for it, and the refresh is refused if it would take a building that is not empty from its owner (see Placed things, and the map as it is now).
   The refresh restarts the engine as it queues the map: right after a deploy the engine step in
   flight still runs the previous code, which would keep only the map fields it knows (it dropped
   the rooms when they first shipped), and a restarted engine applies the map on the new code.
