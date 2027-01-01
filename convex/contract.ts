// Versions of the town server and of the player contract it serves (docs/DESIGN.md §2, Versions).
//
// The player contract is what CLIs rely on: the commands and what they return. Until 1.0 its
// versions are 0.BREAKING.ADDITION (0.1.0, then 0.1.1 for an addition, 0.2.0 for a breaking
// change); from 1.0 they are MAJOR.MINOR. A CLI sends the contract it needs with every call, and
// the server serves it when it serves that contract's line (same 0.BREAKING, or same MAJOR) at
// the same or a later addition. Internal server changes leave the contract alone.

import { ConvexError } from 'convex/values';

// This server's version, MAJOR.MINOR.PATCH: the version main is at, set by the pull request
// that changes it (agreed on each pull request); a release later tags a commit at this version
// once it has run well on staging. The build (commit or build number) comes from the
// deployment's TOWN_BUILD environment variable.
export const SERVER_VERSION = '0.50.0';
export const serverBuild = () => process.env.TOWN_BUILD || 'dev';

// The contracts this server serves, one per line, newest first, each at its latest addition.
// After a breaking change, keep the previous line here only while the server still answers it in
// the old way.
// 0.4.0 tells needs as bands and adds commitment, perception and server-decided wakes (epic
// town-a4x); 0.3.0 gives memory importance as five words (town-w80.6); 0.2.1 is still answered
// with 0-9. Older lines keep today's events and fields.
// 0.4.1 adds a stream that steps aside for a one-shot observe, and look's `streaming` (town-hld.1).
// 0.4.2 names everyone in an ending (`members`, `byName` on the `ended` event and in look's
// `endings`) and who welcomed a joiner first (`welcomedBy` from `welcome`, and `welcomed` and
// `welcomedBy` on someone joining, in look) (town-hld.38).
// 0.4.3 adds `log`, a read-only list of the events a player has been told, and `needs` on
// look's `me`, told by the rule a wake uses (town-ol3.7).
// 0.4.4 adds day, night and rest (epic town-4rn): `sleep`, energy in `character` and in needs, the
// time of day in `look`, `asleep` on people, `wait` until tired, the event kinds `energy`,
// `fellAsleep`, `wokeUp` and `timeOfDay`, and the ending reason `asleep`.
// 0.4.5 adds carrying (town-ryd.1): `grab` and `drop`, stacks among look's `things`, `carrying` on
// me and people in `look` and in `character`, and `dropped` where a player drops what they carry.
// With it, farming (town-ryd.2, town-ryd.3): `till`, `plant` and `harvest`, the thing kind
// `tilled soil` with `tiles`, `states` and `plots`, `activity` on people in `look` who work the soil,
// `wait` until wheat, the event kinds `tilled`, `planted` and `harvested`, and the change `ripe`.
// And water, milling and bread (town-ryd.4, town-ryd.5, town-ryd.6): `put`, `mill` and `bake`, `grab`
// of water, `eat` naming its food, the thing kinds `water`, `barrel`, `windmill` and `oven`,
// `freshness` on bread, the event kinds `milled`, `baked`, `ateBread` and `spoiled`, and the
// activities `milling`, `baking` and `eating bread`.
// 0.4.6 adds mood (town-eno.1): `mood` in `character` and in needs, the event kind `mood`, and
// `moodText` on `ateBread` and `wokeUp`, already part of their `text`.
// 0.4.7 adds what a player is told of their feelings (town-eno.5): `feelings` in `character` and on
// look's `me`, each in words, `feelingText` on the event that started one (`ateBread`, `wokeUp`,
// `ended`, `hunger`, `social`), the event kind `feeling` for one that no other event tells of, and
// in the `text` of `mood` the feeling whose end moved it.
// 0.4.8 adds the draughts table (town-7lw.1): `sit`, the thing kind `draughts table` with `sitters`,
// `freeChairs` and `text`, `seated` on me and people in `look`, the activity
// `sitting`, and `here` on the `accepted` event when nobody has to walk. And the game (town-7lw.2):
// `draughts` (ask, move, draw, pause, resign), `draughts` and `draughtsAsk` on look's `me`, `playing`
// on people, the activity `playing`, and the event kinds `draughts` (to the two playing) and
// `draughtsNews` (to who sees the table), both with `text`.
// 0.4.9 adds consolidation in the sleep cycle (town-w80.3): `dream` (the fading memories, numbered)
// and `fold` (some of them into one new memory), `fading` (a count) from `sleep`, on look's `me`
// while asleep and on the `fellAsleep` event, and `from` on a recalled memory that was folded from
// older ones.
// 0.4.10 adds coins (town-3fb.2): `coins` on look's `me` and in `character`. And the stand, where the
// town buys (town-3fb.3): `sell`, and the thing kind `stand` with `buys`. And the chapter (town-3fb.1):
// the event kind `chapter` (began, running, lastDay, ended), with `text`; and `standing` (town-3fb.7), a
// player's own coins and the chapter's day, on look's `me` and in a wake. The store (town-3fb.4): the thing kind
// `chest`; `store`, `deposit` and `withdraw`; the event kind `storeSpoiled`. The board
// (town-3fb.6): `read`, and the thing kind `board`. Trades (town-3fb.5): `trade`, `offers` and `myOffer` on `me`,
// and the event kinds `tradeOffer`, `tradeDone` and `tradeOver`. And the stages of wheat (town-3fb.12): `sprouting`,
// `tall and green` and `turning gold` among a field's `states` and in its `plots`; an older CLI is sent `sown`
// and `growing` for them.
// 0.4.11 adds deals (epic town-g8u): in `trade`, an item owed by a day (`by`, or `in` a number of days) and
// `debts` in its reply and on the event `tradeDone`; `debts` on look's `me`. `pay`, `pay` among a person's
// `actions` and `debts` beside them, and the event kind `debt`, with `text`. `collect`, `kept` on
// look's `me`, `pay` and `collect` among the board's `actions`, the sections `debts` and `kept` of what `read` tells, and the event
// kind `keptSpoiled`. And the event kind `notDone` (town-gko.5), with `text`: a command that its player was answered is
// done was refused after all.
// 0.4.12 adds fishing (town-8lk.1): `fish`, the thing kind `fishing spot` with `state` (`free`, `in use`) and
// `fisher`, the activity `fishing`, the event kinds `caught` and `fished`, both with `text`, and raw fish: the
// kind `raw fish` wherever a kind of goods is told.
// 0.4.13 adds wood (town-8lk.2): `chop`, the thing kinds `tree`, with `state` (`standing`, `being cut down`) and
// `chopper`, and `stump`, the activity `chopping`, the event kinds `chopped` and `treeGrew`, both with `text`, and wood: the
// kind `wood` wherever a kind of goods is told.
// 0.4.14 adds the fire pit (town-8lk.3): the thing kind `fire pit` with `state` (`lit`, `out`) and `burns` (how long the
// wood in it lasts, in words), and `put` of wood into it, answered with the same two. And cooking (town-8lk.4): `cook`, the
// activities `cooking` and `eating cooked fish`, the event kinds `cooked` (with `held` and `lies`, of the raw fish not
// cooked) and `ateCookedFish`, both with `text`, and cooked fish: the kind `cooked fish` wherever a kind of goods is
// told, and as the food of `eat`. And the oven's fire (town-8lk.6): `fire` and, lit, `burns` on an oven in `look` and in the
// reply to `put`, which takes wood there too. An older CLI's `bake` at an oven that is out is refused, telling it to update.
// 0.4.15 adds health (town-0jt.1): `health` with `state` (`healthy`, `weak`, `dying`) among look's `needs`, in `character` and
// in a wake; the event kinds `health`, `died` and `deathSeen`, all with `text`; and the reason `died` that a conversation, a way into
// one, work, a meal, an offer or a game of draughts is over for. A character on an older CLI has no health, and can't die.
// The event kind `seen` (town-ntj: `thingId`, `thing`, `direction`, `cells` and `text`) is told to a CLI from 0.4.15 on, with no
// addition of its own: a CLI prints the `text` of a kind it does not know.
// Nor has the event kind `notThere` (town-9uw: `with` and `text`), nor what `moveTo` answers for something seen a moment ago:
// its `name` says so ("the bed you saw 20 seconds ago"), and a CLI prints that.
// 0.4.16 adds commitments (town-w80.2): `commit` and `close`; `open` as an argument of `recall`, with `total` in its
// reply; on a recalled memory `commitment` (`n`, `open` and, closed, `closedWith`) and `closes`; `commitments` (`open`,
// a count, and `shown`, up to three with `n` and `text`) on look's `me` and in a wake that finds the player doing
// nothing; and `familiarOpen` beside `familiar` on the events `inView` and `arrived`.
// 0.4.17 tells how mood changes the speed of work (town-eno.8): `spiritsText` in the reply to a command that begins timed work,
// and to a `stop` that gets a sleeper up, and its sentence in the `text` of `wokeUp`.
// And the chapter's economy. Fields (town-8lk.9 to .13): `water`, and the activity `watering`; `count` as an argument of
// `till`, answered with how many cells it will be (and `asked`, if that is fewer), and `tiles` and `asked` on `tilled`; the
// crops `potato` and `pumpkin`, goods as well, with `plant <crop>` among a field's `actions` and `crop` in the reply to
// `harvest`; on a field `owner`, `mine`, `waiting` and `text`, and in its `plots` `waiting` and `wateredBy`; `otherFieldsText`
// in the replies to `plant`, `water` and `harvest`; `move` to `bare soil` and `ripe crop`; and the event kind `watered`.
// Coins (town-0jt.2, town-0jt.3): `rent`, with `rent` (`price`, `paid` and `text`) on a windmill and an oven; `buy`, `book` as an
// argument of `read`, and the thing kind `bookshelf` with `books` and `text`; what the books sell is left out of other texts.
// Foods (town-eno.3, town-eno.9): `pick`, and picked berries and six foods, goods as well, which `eat` takes by name;
// `food` of `bake`, `food` and `count` of `cook`, both answered with `food`, `count` (as asked for) and, of raw fish, `raw`; each
// food by name among the `actions` of an oven and a fire pit, and `food` on `baked` and `cooked`; `holds` on both and in the
// reply to `put`, an oven's `state` being then `free` or `baking` alone; the event kind `ateFood`; and `worn` and `wornText` on
// it, `ateBread` and `ateCookedFish`. And `told`, a count of goods in words, beside `kind` and `count` wherever a reply or
// `look` gives the two. A trade reaches the store (town-3fb.14): `stored` in the reply to `trade` and on `tradeDone`, which a CLI may ignore.
// 0.4.18 adds property and construction. The ground by its cells (epic town-zy8): `where` on every person, thing and place in
// `look`, on the stops of a road and on events that have a spot, in place of `distance`, `direction`, `nearest` and `near`, and of an
// event's `direction` and `cells`; and the same in refusals; `inReach`, and `name` on a thing, `parts` on a field of one's own, and `far` on a place; `worldId`,
// `mine`, `water`, `trees`, `open` and `room` in `look`; `about` as its argument and in its reply; `you` in the reply to `listen`; `front`
// on `arrived`, and `room` on `seen`; `box` of `till`, with `where`, `passed` and `text` in its reply and the first two on `tilled`; and
// `hint` in the reply to `move`.
// Tools (epic town-p59): `equip`, `unequip` and `make`; tools, goods as well, with `wear`; `belt` on me and people in `look`, in `character`, on `died`
// and in the replies that change it; `tool` of `drop`; the thing kind `workbench`; and the event kinds `toolWorn` and `toolBroke`.
// Building (epics town-beo, town-b4k): `build`, `takeDown` (with `refunded` in its reply) and `repair`; the thing kinds `building site`, `smithy`,
// `sawmill`, `mill`, `bakery` and `house`, and `wear` on what stands; the event kinds `built`, `lapsed` and `worked`, which ends all work
// that came with 0.4.18; and the books `tools`, `fishing`, `building`, `mining` and `smithing`.
// The new town (epic town-b4k): the thing kinds `stove`, told to an older CLI as a `fire pit`, and `town map`, which `read` reads; `saidBy` on
// `message`. Notices (town-8lk.40): `notice`, among the board's `actions` too, and the section `notices` of what `read` tells.
// Metal (epics town-beo, town-r1r): `mine`, `smelt` and `gut`, and `make` at an anvil; the thing kinds `copper rock`, `iron rock`, `rubble`, `furnace` and
// `anvil`; and ore, bars, scrap, `copper blade`, `nails` and `gutted fish`, goods as well.
// What is let and sold (epic town-r1r, town-beo.21): `saw`, `price`, `stock` and `want`; `plank`, goods as well; the thing kinds `saw bench`, `counter` and
// `millstone`, told to an older CLI as a `windmill`; `price` on a thing, and `counter` on a counter; `kind` and `price` of `rent`; `what`,
// `count` and `price` of `buy`; `sell` and `collect` at a counter; `grab` out of a thing, with `from` in its reply; the section `counters`; and the event
// kinds `takings` and, of crops of one's own, `withered`, both with `text`.
// Homes (epic town-mzt): the thing kind `fireplace`, told to an older CLI as a `fire pit`; no `holds` in the reply to `store` where a chest has no
// limit; and the section `beds`.
// The event kinds `movedAside` and `takenDown`, both with `text`, are told to a CLI from 0.4.15 on, as `seen` is, and the feeling
// `sleptByFire` to any that is told of feelings, with no addition of their own. So is `text` in the reply to `accept` and to an `invite` that
// is a yes to theirs, and on the event `accepted` (who walks over, and who goes on with what), to any that knows the work: a CLI may ignore it.
// Likewise a meal that goes on through a talk (town-eno.25), and the feeling `sharedMeal`, with `with`, the names.
// Likewise how good a home is (town-eno.27): the feelings `plainHome`, `comfortableHome` and `fineHome`, and `home` on `inside` of look's `me` and
// on a bed of the section `beds`, whose `lines` say it, as the `text` of a house in view does; `upstairs` on such a bed, above the workshop that `what` names (town-1cf.2); and `state` and `burns` on a furnace that is lit.
// 0.4.19 adds titles to notices (town-7wv): `title` and `renew` of `notice`, `title` in its reply and in the section `notices`, and `did` `renewed`.
// The event kind `noticeEnding`, with `text`, and what `seen` says of the board (`board`, `trust`, and in its `text`) are told to a CLI from 0.4.18 on.
// 0.4.20 adds rough shelter (town-4rn.19): the thing kinds `straw bed`, with the states `free` and `taken`, and `lean-to`, with `no straw` too, both told
// to an older CLI as a `bed`; `build <kind>` among their `actions`; the same two in `on` of the reply to `sleep` and in `sleepingOn`, which are
// `bed` to an older one; `what` on a bed of the board's section `beds`; and `wornOut` and `strawGone` in `now` of `lapsed`, whose `text` says it to any.
// 0.4.21 adds letting others work one's fields (town-g8u.20): `allow` and `disallow`, `allowed` on look's `me` and on a field of another's; and
// `field`, whose it is in words, in the replies to `plant` and `harvest` on another's; `owner` in what `planted` and `harvested` say in their `text`. And jobs (town-g8u.22): `hire` and `job`; `job` on an offer and in what is told of one;
// `jobs` on look's `me`; debts with no `by`, for a job; and the section `jobs`. The event kinds `allowed` and `job`, with `text`, are told to a CLI from 0.4.18 on.
// 0.4.22 adds what a character is used to (town-eno.20): `usedTo`, with `state` (`little`, `simple`, `good`, `fine`) and `text`, on look's `me` and
// in `character`, neither during a conversation; the event kind `usedTo`, with `state` and `text`; and a last sentence in the `text` of `died`.
// 0.4.23 adds furniture (town-eno.24): `bed`, `chest`, `table`, `chair`, `potted plant` and `candlestick`, goods as well; the last four are thing
// kinds too; `make` of them; `place`, also among the `actions` of what I carry; and `grab` of a placed one, among its `actions`, with `from` in its reply.
// `build` begins no bed and no chest any more, for any CLI.
// 0.4.24 adds jobs on the board (town-g8u.23): `hire` with the name `anyone`, and `job` with its `cancel`; `job` with `take`; `jobPosts`, those of one's own, and
// `jobsToTake`, how many there are, next to the board, on look's `me`; `posts` in the reply to `job`; the section `jobsToTake`; and `jobs` in what is `known` of the board.
// 0.4.25 adds the upstairs of a smithy, a bakery and a mill (town-1cf.1): `stairs`; the thing kind `stairs`, with the states `up` and `down`, told to an
// older CLI as a `door`, which its `door` goes through; `floor` and `building` on `inside` of look's `me`; and `way` `up` and `down` on the event `door`.
// 0.4.26 adds the table in a house (town-eno.23): `sit` there, also among its `actions`, with `text`, where one sits and with whom, in its reply; on the
// thing `table`, `state`, `sitters` and `freeChairs`, and `put`, `eat` and `grab` of food; `here` in the reply to `joinIn`; `keepsSeat` on the event
// `accepted`; and `beds`, how many, and `free` in the board's section `beds`. A CLI from 0.4.23 on, which is told of tables, sets out food and eats it there, but is not seated.
// A chapter that is won by good days (town-3fb.17) is told to any CLI that is told of chapters, with no addition of its own, and with nothing of good days.
// The thing kind `public house` and the board's section `publicHouse`, told from 0.4.18 on, have none either: both have a `text`, which a CLI prints of a kind it does not know.
// The board has `day` in place of `goal` and `standings` then. Mood changes nothing in the speed of work then, so no `spiritsText` is told.
// 0.4.28 adds better furniture, and its wear (town-eno.28): `iron bed`, `iron chest`, `iron lantern`, `copper hen` and `cushioned chair`, goods and thing kinds;
// a placed iron bed is told to an older CLI as a `bed`, and an iron chest as a `chest`. `wear` on furniture, carried, placed, stored and offered, where it can be
// `worn out` too, and `repair` among the `actions` of what is placed, are told to any CLI that is told of the wear of tools and of what stands.
// Letting others place furniture in one's buildings (town-eno.31) has no addition of its own: `allow` and `disallow` take `furniture`, which any CLI may ask
// for; `keptFor`, a name, on a piece that is taken out for whose it is and in the reply to `grab`; and the event kind `putAway`, with `text`, is told from 0.4.18 on.
// 0.4.31 adds the visiting merchant (town-3fb.18, town-3fb.20): the thing kinds `merchant`, with `wares`, and `merchant's horse`; `rock candy`, `lollipop`,
// `chocolate`, `candy cane`, `pot of tea` and `wrapped gift`, goods as well; `buy` of them from the merchant; `pour` and `give`; the event kinds
// `merchant`, `merchantPlays` and `treat`, all with `text`; `underText` on `ateFood` and `treat`; and the board's section `merchant`.
// 0.4.32 adds news to subscribe to (town-v4u.7): the query `news:latest` and the mutation `news:keep`, in a module of their own, reached over the sync
// connection. They change nothing a player is told: `listen` answers as before, and a CLI that never calls them plays as before.
// 0.4.33 lets a CLI ask far less often (town-v4u.13): the query `news:taken`, whether the engine has taken in every command sent; `wake` in the answer of
// `news:latest`, the last event that could wake the player; `after`, `afterWorld`, `done` and `timedOut` of `news:keep`, which answers whether the hold was the
// listener's; and `once` of `listen`, which reads and lets go in one call. Nothing a player is told changes.
// 0.4.34 adds plans (town-w80.8): `commitPlan` (a commitment with steps, or for a step of another's plan; or more steps for one), `closeStep`, `pinPlan` and
// `plan`; on each of `commitments` that are shown, `for`, `done`, `of`, `stepsText`, `steps` and `lines`; `steps` on a recalled commitment; the event kind
// `plan`, with `text`; the board's section `plans`; and `plans` in what is `known` of the board.
// 0.4.35 adds swapping a tool on the belt (town-p59.25): `swap` of `equip`, the tool that comes off, and `off` and `from` in its answer; `equip <tool> --swap <tool>`
// among the `actions` of a tool in the arms or on the ground, and `actions` on the tools that `store` lists. `equip` takes the tool out of a store or off the ground in
// reach too, and takes one for the same job off a full belt, for every CLI that has tools.
// 0.4.36 adds the body: `conditions`, each with `name`, `stage`, `from` and `text`, in `character` and in needs; `collapsed`, `carries` and `carriedBy`
// on look's `me`, and `collapsed` and `carriedBy` on people in view; `lift` (a collapsed person, `carry` among their `actions`) and `layDown`; and the event kinds
// `condition`, `collapsed`, `cameRound`, `collapseSeen` and `lifted`, all with `text`, told from 0.4.15 on. `health` stays as it was, in the same three words;
// the event kind `health` is for a CLI older than this, as `condition` says it. No energy left means collapsing, for a character that has a body.
// 0.4.37 adds looking after who has collapsed: `feed` (a collapsed person, `feed` among their `actions`), `bed` of `layDown`, and `bed` in its answer; `liesIn` on look's `me`; `bed`
// and `where` on the event `lifted`, `of` on `collapsed`, and the event kind `fed`, with `text`, told from 0.4.15 on. `sleep` in a bed is for the ill too, tired or not.
// 0.4.38 adds nutrition: `carries` beside every food, and what food is made of, that is told of; `nutrition` on look's `me` and in `character`, in a chapter that has it;
// the conditions exhaustion, wasting, scurvy and bad stomach among `conditions`; the crops and goods beans and cabbage, the goods salt, bean hotpot, salted fish and
// pickled cabbage; the thing kinds `salting barrel` and `pickling barrel`, with `text` that says what is in them; and salt among the merchant's `wares`, of which
// `buy` takes a `count`.
export const SERVED_CONTRACTS = ['0.4.38', '0.3.0', '0.2.1'];

/** The first contract of epic town-a4x (bands, commitment, perception, wakes). */
export const EPIC_CONTRACT = '0.4.0';
/** The contract that adds day, night and rest (epic town-4rn). */
export const REST_CONTRACT = '0.4.4';
/** The contract that adds carrying and farming: all of epic town-ryd. */
export const FARMING_CONTRACT = '0.4.5';
/** The contract that adds mood (town-eno.1). */
export const MOOD_CONTRACT = '0.4.6';
/** The contract that tells a player their feelings (town-eno.5). */
export const FEELINGS_CONTRACT = '0.4.7';
/** The contract that adds the draughts table (town-7lw.1). */
export const DRAUGHTS_CONTRACT = '0.4.8';
/** The contract that adds consolidation in the sleep cycle (town-w80.3). */
export const DREAM_CONTRACT = '0.4.9';
/** The contract that adds coins and the stand (town-3fb.2, town-3fb.3), and the rest of epic town-3fb. */
export const COINS_CONTRACT = '0.4.10';
/** The contract that adds deals: what is owed by a day (epic town-g8u). */
export const DEALS_CONTRACT = '0.4.11';
/** The contract that adds fishing, and raw fish (town-8lk.1). */
export const FISHING_CONTRACT = '0.4.12';
/** The contract that adds cutting trees, and wood (town-8lk.2). */
export const WOOD_CONTRACT = '0.4.13';
/** The contract that adds the fire pit, cooking and cooked fish, and the oven's fire (town-8lk.3, town-8lk.4, town-8lk.6). */
export const FIRE_CONTRACT = '0.4.14';
/** The contract that adds health, and dying (town-0jt.1). */
export const HEALTH_CONTRACT = '0.4.15';
/** The contract that adds commitments (town-w80.2). */
export const COMMITMENTS_CONTRACT = '0.4.16';
/** The contract that tells a player how their mood changes the speed of their work (town-eno.8): `spiritsText` in the reply that begins it, and to `stop`, and its sentence in the `text` of `wokeUp`. */
export const WORK_SPEED_CONTRACT = '0.4.17';
/** The contract that adds renting the windmill and the oven, and the bookshelf (town-0jt.3, town-0jt.2): `rent` and
 * `buy`, `book` of `read`; in `look`, `rent` on a windmill and an oven, and the kind `bookshelf` with `books`. */
export const ECONOMY_CONTRACT = '0.4.17';
/** The contract that adds fields of one's own, the crops potato and pumpkin, and watering (town-8lk.9 to town-8lk.13). */
export const FIELDS_CONTRACT = '0.4.17';
/** The contract that adds picked berries, the six foods of town-eno.9 and how foods wear (town-eno.3). */
export const FOODS_CONTRACT = '0.4.17';
/** The contract that tells where things are by their cells, and what is in reach (epic town-zy8). */
export const GROUND_CONTRACT = '0.4.18';
/** The contract that adds tools, the belt, and what a player builds with their hands (epic town-p59). */
export const TOOLS_CONTRACT = '0.4.18';
/** The contract that adds the new town: its public building, the stove, the town map and repairs (epic town-b4k). */
export const NEW_TOWN_CONTRACT = '0.4.18';
/** The contract that adds buildings of a player's own, copper, and what is made of it (epic town-beo). */
export const SMITHY_CONTRACT = '0.4.18';
/** The contract that adds the sawmill, planks and iron, what is let to others, and counters (epic town-r1r, town-beo.21). */
export const SAWMILL_CONTRACT = '0.4.18';
/** The contract that adds houses, and what is fitted into them (epic town-mzt). */
export const HOMES_CONTRACT = '0.4.18';
/** The contract that adds notices on the board (town-8lk.40). */
export const NOTICES_CONTRACT = '0.4.18';
/** The contract that adds titles to notices, and renewing them (town-7wv). */
export const TITLES_CONTRACT = '0.4.19';
/** The contract that adds the straw bed and the lean-to (town-4rn.19). */
export const SHELTER_CONTRACT = '0.4.20';
/** Contract that added letting others work one's fields, and jobs (town-g8u.7). */
export const JOBS_CONTRACT = '0.4.21';
/** The contract that tells a player what life they are used to (town-eno.20). */
export const USED_TO_CONTRACT = '0.4.22';
/** The contract that adds furniture: made, carried and sold as goods, and placed in a building (town-eno.24). */
export const FURNITURE_CONTRACT = '0.4.23';
/** The contract that adds jobs on the board (town-g8u.23). */
export const POSTS_CONTRACT = '0.4.24';
/** The contract that adds the stairs to an upper floor (town-1cf.1). */
export const STAIRS_CONTRACT = '0.4.25';
/** The contract that adds sitting at the table in a house (town-eno.23). */
export const TABLE_CONTRACT = '0.4.26';
/** The contract that adds trades: the work a character is quicker at (town-3fb.21). */
export const PRACTICE_CONTRACT = '0.4.27';
/** The contract that adds the better pieces of furniture (town-eno.28). */
export const BETTER_FURNITURE_CONTRACT = '0.4.28';
/** The contract that adds changing the terms of a job or a debt (town-g8u.24). */
export const TERMS_CONTRACT = '0.4.29';
/** The contract that adds the visiting merchant, and treats (town-3fb.18, town-3fb.20). */
export const MERCHANT_CONTRACT = '0.4.31';
/** The contract that adds news a CLI subscribes to, in place of asking every second (town-v4u.7). */
export const NEWS_CONTRACT = '0.4.32';
/** The contract with which a CLI asks far less often (town-v4u.13). */
export const FEWER_REQUESTS_CONTRACT = '0.4.33';
/** The contract that adds plans: commitments with steps (town-w80.8). */
export const PLANS_CONTRACT = '0.4.34';
/** The contract that adds swapping a tool on the belt for another (town-p59.25). */
export const SWAP_CONTRACT = '0.4.35';
/** The contract that adds the body: conditions, collapsing, and carrying who has collapsed. */
export const BODY_CONTRACT = '0.4.36';
/** The contract that adds feeding who has collapsed, and laying them in a bed. */
export const CARE_CONTRACT = '0.4.37';
/** The contract that adds nutrients, beans, cabbage, and food that is kept in salt. */
export const NUTRITION_CONTRACT = '0.4.38';

// CLIs from before versions send no contract; they were built for 0.1.0.
export const UNVERSIONED_CLI_CONTRACT = '0.1.0';

type Parsed = { line: string; major: number; breaking: number; addition: number };

function parse(version: string): Parsed | null {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(version);
  if (!m) return null;
  const [major, second, third] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  // 0.x: the second number is the line, the third the addition. 1.0 and later: MAJOR.MINOR.
  return major === 0
    ? { line: `0.${second}`, major, breaking: second, addition: third }
    : { line: `${major}`, major, breaking: 0, addition: second };
}

/**
 * Whether a CLI that needs `needed` speaks `version`'s line or a newer one: e.g. whether it is
 * told needs as bands (EPIC_CONTRACT). Use this, not a comparison with one line.
 */
export function speaksAtLeast(needed: string | undefined, version: string): boolean {
  const want = parse(needed ?? UNVERSIONED_CLI_CONTRACT);
  const line = parse(version);
  return !!want && !!line && lineOrder(want, line) >= 0;
}

/**
 * Whether a CLI that needs `needed` knows what `version` added: a newer line, or the same line at
 * that addition or a later one. For what an older CLI on the same line would show badly (an event
 * kind it has no words for); fields it would simply ignore need no check.
 */
export function knows(needed: string | undefined, version: string): boolean {
  const want = parse(needed ?? UNVERSIONED_CLI_CONTRACT);
  const since = parse(version);
  if (!want || !since) return false;
  const order = lineOrder(want, since);
  return order > 0 || (order === 0 && want.addition >= since.addition);
}

/** The line of a contract a CLI needs ("0.2" for 0.2.1), for answering an older line its own way. */
export function contractLine(needed: string | undefined): string | undefined {
  return parse(needed ?? UNVERSIONED_CLI_CONTRACT)?.line;
}

// Which line is newer: by major, then (in 0.x) by the breaking number.
const lineOrder = (a: Parsed, b: Parsed) => a.major - b.major || a.breaking - b.breaking;

export type Verdict = { compatible: true } | { compatible: false; update: 'cli' | 'server' };

// Can this server serve a CLI that needs `needed`?
export function verdictFor(
  needed: string | undefined,
  servedContracts: string[] = SERVED_CONTRACTS,
): Verdict {
  const want = parse(needed ?? UNVERSIONED_CLI_CONTRACT);
  // Not a version this server can read: only a newer CLI could send it.
  if (!want) return { compatible: false, update: 'server' };
  const served = servedContracts.map((s) => parse(s)!);
  const sameLine = served.find((s) => s.line === want.line);
  if (sameLine) {
    return sameLine.addition >= want.addition
      ? { compatible: true }
      : { compatible: false, update: 'server' };
  }
  // No served line matches: the CLI is either newer than everything served or older.
  const newest = served[0];
  return lineOrder(want, newest) > 0
    ? { compatible: false, update: 'server' }
    : { compatible: false, update: 'cli' };
}

// Refuse, before doing anything, a call from a CLI whose contract this server does not serve.
// The error is structured so a CLI can tell it from any other failure; `message` is for display.
export function assertContract(needed: string | undefined) {
  const verdict = verdictFor(needed);
  if (verdict.compatible) return;
  const contract = needed ?? UNVERSIONED_CLI_CONTRACT;
  throw new ConvexError({
    code: 'CONTRACT_UNSUPPORTED',
    update: verdict.update,
    needed: contract,
    served: SERVED_CONTRACTS,
    message:
      verdict.update === 'cli'
        ? `This town's server no longer serves player contract ${contract}. Update the town CLI.`
        : `This town's server does not serve player contract ${contract} yet. Ask the host to update the server.`,
  });
}
