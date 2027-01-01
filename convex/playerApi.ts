// What the commands of the player API share (convex/town.ts and convex/api/): who is asking, what they are about to be once
// the commands they have queued are done (`carryState`), what is in reach, and why a command is refused. It registers no
// function, and imports nothing of the commands themselves.
import { ConvexError } from 'convex/values';
import { DatabaseReader, MutationCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { areaName } from './aiTown/areas';
import { isOldEdition } from './aiTown/edition';
import { engineInsertInput } from './engine/abstractGame';
import { InputArgs, InputNames } from './aiTown/inputs';
import { findTarget, visiblePlayerIds } from './aiTown/vision';
import { groundOf } from './aiTown/mapRefresh';
import { isFurniture } from './aiTown/furniture';
import { Carrying, Stack, checkCount, dropAll, knowsStack, spills } from './aiTown/stacks';
import { isTooFar } from './aiTown/lame';
import { positionAt } from './aiTown/movement';
import { goesOnWith, workOf, workerAt } from './aiTown/crafting';
import { closeEnough } from './aiTown/conversation';
import { deriveConversationState } from './aiTown/conversationState';
import { joinsFromHere } from './aiTown/group';
import { withRubble } from './aiTown/mining';
import { makerAt } from './aiTown/recipes';
import { lettingTo } from './aiTown/rents';
import { mapNow } from './aiTown/mapNow';
import { standsAt, thingsWalking } from './aiTown/merchant';
import { loadMap, loadMaps, statesIn } from './aiTown/loadMap';
import type { SerializedWorldMap } from './aiTown/worldMap';
import { waterInReach, waterInView } from './aiTown/water';
import { Soil } from './aiTown/fields';
import { rowsNow } from './aiTown/asOf';
import { loadRows, loadStored } from './aiTown/rows';
import { playerName, SOMEONE } from './aiTown/names';
import {
  bedFor,
  ThingInView,
  ThingState,
  describeThing,
  isFarmThing,
  isThingKind,
  thingsInView,
} from './aiTown/things';
import { isFainted, secondsUntilAwake } from './aiTown/hunger';
import { Bought, boughtToday } from './aiTown/buyers';
import { isAtWrongSide, withinReach } from './aiTown/reach';
import { sittersAt } from './aiTown/seating';
import { playingText } from './aiTown/draughts';
import { COLLAPSED_TEXT, LAME_TEXT, TooWeak, isTooWeak } from './aiTown/body';
import { HANDS, bedOf, canGetUp, helpless, isHands, maySleep, outCold, spotIn } from './aiTown/rest';
import { Stores, isStore, loadStores } from './aiTown/stores';
import { Offer } from './aiTown/trades';
import { Town, replay } from './aiTown/command';
import { Aimed, COMMANDS, isCommand } from './aiTown/commands';
import { putDownWork } from './aiTown/work';
import { InSpirits, spiritsOf, spiritsText } from './aiTown/workSpeed';
import { WORKS } from './aiTown/works';
import { worksAs } from './aiTown/fires';
import { mayUse, notTheirsText } from './aiTown/homes';
import { kindFor } from './aiTown/toldKinds';
import { NO_STORE } from './aiTown/refusals';
import { loadKept } from './aiTown/kept';
import { mayWork } from './aiTown/permissions';
import { loadPutBy } from './aiTown/putBy';
import { Chapter, chapterId, loadChapter } from './aiTown/chapter';
import { isCold } from './aiTown/cold';
import { goneText } from './aiTown/winter';
import { Remembered } from './aiTown/lately';
import { Commitment, WaitCondition, checkBecause } from './aiTown/commitment';
import {
  COINS_CONTRACT,
  WORK_SPEED_CONTRACT,
  FARMING_CONTRACT,
  EPIC_CONTRACT,
  assertContract,
  knows,
  speaksAtLeast,
} from './contract';
import { MAX_MESSAGE_LENGTH, MAX_TOKEN_LENGTH, hashToken } from './util/playerToken';

export type WorldDoc = Doc<'worlds'>;

export type WorldPlayer = WorldDoc['players'][number];

/** A refusal for want of something within reach, with the nearest there is in view. */
export const pointing = (contract: string | undefined, why: string, next: ThingInView | undefined | null, none = ', and none in view.') =>
  next ? `${why} Nearest: ${describeThing(next, contract)}.` : `${why.slice(0, -1)}${none}`;

/** What a player is answered is done, sent with the command, so that they are told if it then is not (`notDone`, town-gko.5). */
export const answered = (me: WorldPlayer, what: string, count: number, into?: string) => ({ character: me.human!, what, count, ...(into ? { into } : {}) });

export function refuseIfNoStore(contract: string | undefined) {
  if (!knows(contract, COINS_CONTRACT)) {
    throw new ConvexError('The store needs a newer town CLI. Update the town CLI.');
  }
}

/** What is in view is in the area that they are in. */
const whereIn = (t: Pick<ThingInView, 'id' | 'kind'>, { inside }: Pick<WorldPlayer, 'inside'>) => ({ id: t.id, kind: t.kind, area: inside });

// No store of theirs within reach: whose the one there is, or else pointing to the nearest in view.
export function refuseNoStoreInReach(contract: string | undefined, world: WorldDoc, me: WorldPlayer, map: SerializedWorldMap | null, carry: CarryState): never {
  const { placed } = carry.town.world;
  const stores = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry).filter((t) => isStore(t.kind) && t.count === undefined) : [];
  const next = stores.find((t) => mayUse(placed, whereIn(t, me), me));
  const [nearest] = stores;
  if (nearest && !mayUse(placed, whereIn(nearest, me), me) && withinReach(me.position, nearest)) throw new ConvexError(notTheirsText(placed, whereIn(nearest, me)));
  throw new ConvexError(pointing(contract, NO_STORE, next));
}

/** How my mood changes the speed of the work I begin (town-eno.8, aiTown/workSpeed.ts), or changed that of the sleep I get up from, told in the reply to a CLI that knows of it; nothing in a neutral mood. */
export function speedTold(how: InSpirits | undefined, contract: string | undefined, of: 'work' | 'slept' = 'work'): { spiritsText?: string } {
  const text = how && knows(contract, WORK_SPEED_CONTRACT) ? spiritsText(how, of) : undefined;
  return text ? { spiritsText: text } : {};
}

/** A command's plan, their hands being free for it: `meAfter` has seen to that. */
export function withHands<Plan extends { ok: true } | { ok: false; reason: string }>(plan: Plan) {
  if (!plan.ok && isHands(plan.reason)) throw new ConvexError(HANDS[plan.reason]);
  // Nor can they be too weak for it.
  if (!plan.ok && plan.reason === 'tooWeak') throw new ConvexError((plan as unknown as TooWeak).why);
  return plan as Exclude<Plan, { ok: false; reason: keyof typeof HANDS | 'tooWeak' }>;
}

// Why work at a thing can't begin (aiTown/work.ts), in words: with nothing to work at in reach (`at`, a kind of
// thing), pointing to the nearest in view; with the arms holding something else, how to put it down.
export type WorkRefused = TooWeak | { ok: false; reason: 'none'; other?: object } | { ok: false; reason: 'lacks' | 'fireOut' | 'wornOut' | 'notCarried' | 'noWheat' | 'unpaid' | 'noTool' | 'notLet' | 'rubble' | 'noPickaxe' | 'tooSoft' } | { ok: false; reason: 'taken'; by: string } | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

export type AtWork<Refused> = {
  refusal: (plan: Refused, nameOf: (playerId: string) => string) => string;
  // Kinds of thing: any of these will do.
  at?: string | string[];
  // Said to someone beside a thing that is used from on it alone.
  besideIt?: string;
};

export async function refuseWork<Refused extends WorkRefused>(contract: string | undefined, db: DatabaseReader, world: WorldDoc, me: WorldPlayer, carry: CarryState, plan: Refused, { refusal, at, besideIt }: AtWork<Refused>): Promise<never> {
  const info = await loadPlayerInfo(db, world._id, plan.reason === 'taken' ? [plan.by] : []);
  const why = refusal(plan, (id) => playerName(info, id));
  if (plan.reason === 'otherKind') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
  if (plan.reason !== 'none') throw new ConvexError(why);
  const map = await mapAfter(db, world, carry);
  const inView = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
  const kinds = at === undefined ? [] : [at].flat();
  const next = inView.find((t) => kinds.includes(worksAs(t.kind)));
  const beside = besideIt && next && isAtWrongSide(me.position, next) ? ` ${besideIt}` : '';
  // That none is in view is not said to one beside another fire, nor to one whose older CLI calls something in view the same.
  const alike = asTold(contract, inView).some((t) => kinds.some((kind) => t.kind === kindFor(contract, kind)));
  throw new ConvexError(`${pointing(contract, why, next, alike || ('other' in plan && plan.other) ? '.' : undefined)}${beside}`);
}

/** Things as a CLI is told of them: each as the kind it knows it as, and none it knows of as nothing (toldKinds.ts). */
export const asTold = <T extends { kind: string }>(contract: string | undefined, things: T[]): T[] =>
  things.flatMap((t) => {
    const kind = kindFor(contract, t.kind);
    // A bed that lies on the ground is goods, which an older CLI is not told of, though it is of beds.
    if (isFurniture(t.kind) && (t as { count?: number }).count !== undefined && !knowsStack(contract, t.kind)) return [];
    return kind ? [{ ...t, kind }] : [];
  });

// Whether a CLI knows a kind of thing by its own name (toldKinds.ts); none knows one that there is not.
export const knowsThing = (contract: string | undefined, kind: string) => isThingKind(kind) && kindFor(contract, kind) === kind;

// A reason given with --because (town-a4x.4), checked; as input args.
export function reasonOf(because: string | undefined): { because?: string } {
  const r = checkBecause(because);
  if (r && typeof r === 'object') throw new ConvexError(r.problem);
  return r ? { because: r } : {};
}

// What I just set out to do, sent but not yet applied by the engine (it steps once a second): so
// "You are: ..." is right straight after a command. The last of my wait, walk, eat and work inputs.
export async function queuedCommitment(db: DatabaseReader, engineId: Id<'engines'>, me: WorldPlayer): Promise<Commitment | undefined> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  let queued: Commitment | undefined;
  for (const input of pending) {
    const a = input.args as { playerId?: string; condition?: WaitCondition; label?: string; because?: string; destination?: unknown };
    if (a.playerId !== me.id) continue;
    const because = a.because ? { because: a.because } : {};
    const since = input._creationTime;
    const work = Object.values(WORKS).find((w) => w.input === input.name);
    if (input.name === 'wait' && a.condition) queued = { kind: 'wait', since, condition: a.condition, ...because };
    else if (input.name === 'moveTo' && a.destination) queued = { kind: 'walk', since, ...(a.label ? { label: a.label } : {}), ...because };
    else if (input.name === 'eat') queued = { kind: 'eat', since, ...(a.label ? { label: a.label } : {}), ...because };
    else if (input.name === 'sleep') queued = { kind: 'sleep', since, ...because };
    else if (work) queued = { kind: work.commitment, since, ...because };
    else if (input.name === 'joinIn') queued = { kind: 'join', since, ...(a.label ? { label: a.label } : {}), ...because };
  }
  return queued;
}

// The stacks on the ground and what each player carries (town-ryd.1), as they will be once the
// engine has applied the grabs and drops sent but not yet applied, in the order it will. So a
// command is answered on what the ones before it leave, and two players at one stack can't both be
// told they took all of it (this read makes such mutations conflict, as in queuedEats). So too for
// who is working the soil (town-ryd.2): two players can't both be told they are tilling one tile.
// And for barrels and ovens (town-ryd.4, town-ryd.6): what is in each, and who is baking. And for what
// the town has bought today, coins, what is in stores, and offers to trade (epic town-3fb).
// Someone going to sleep or leaving drops what they carry, and does nothing after it (town-ryd.1).
export type CarryState = {
  stacks: Map<string, Stack>;
  soil: Soil;
  states: Map<string, ThingState>;
  // undefined: not in the town, or leaving it.
  carrierOf: (playerId: string) => WorldPlayer | undefined;
  // Who makes something of what is in an oven or a fire pit.
  makerOf: (thingId: string) => string | undefined;
  // Who is fishing at a spot (town-8lk.1).
  fisherOf: (thingId: string) => string | undefined;
  // Who is cutting a tree down (town-8lk.2).
  chopperOf: (thingId: string) => string | undefined;
  // What has been bought today (town-3fb.3).
  bought: Bought;
  // What characters have in their stores (town-3fb.4); told by `store`, `deposit` and `withdraw` only.
  stores: Stores;
  // Offers to trade waiting for an answer (town-3fb.5).
  offers: Offer[];
  // The chapter, as the host's commands leave it (town-gko.3). Its day is told by the saved world's: the clock is not replayed.
  chapterNow: Chapter;
  // All that commands are planned on, what characters owe each other among it (town-g8u.1). `things`, `map` and
  // `nameOf` are filled in only if a command was queued, or they were asked for (`atThings`): `mapAfter` is there always.
  town: Town;
  // Has what is in these stores with the rest (`town.world.stores`): what is in one that a player put up is read only when it is asked for.
  readStores: (stores: string[]) => Promise<void>;
};

// The inputs that end work and eating a bread, as the engine applies them.
const ENDS_WORK = new Set<string>(['moveTo', 'wait', 'sleep', 'useDoor', 'useStairs', 'startConversation', 'acceptInvite', 'joinIn']);
/** Of those, whether one is for a talk that their work (works.ts, `walks`) or their meal goes on through: they stay where they are for it. */
function talksAtWork(world: WorldDoc, who: WorldPlayer, name: string, conversationId: string | undefined): boolean {
  if (name === 'startConversation' || name === 'acceptInvite') return !!goesOnWith(who);
  const members = name === 'joinIn' && world.conversations.find((c) => c.id === conversationId)?.participants.map((m) => m.playerId);
  return !!members && joinsFromHere(who, world.players.filter((p) => members.includes(p.id)));
}

export async function carryState(db: DatabaseReader, engineId: Id<'engines'>, world: WorldDoc, atThings = false): Promise<CarryState> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  const stacks = new Map((world.stacks ?? []).map((s) => [s.id, s]));
  // What is saved beside the world document comes to what the engine has, by the clock that was saved with it.
  const { soil, placed, ...inPlaced } = rowsNow(await loadRows(db, world), world.clock);
  const states = new Map([...(world.things ?? []), ...inPlaced.states].map((t) => [t.id, t]));
  // Where barrels, ovens, windmills, stands, water and open ground are, when a command needs it: one sent, or the
  // one asked for (`atThings`); and where the board is, which gives out what is kept (town-g8u.3) and has jobs for anyone (town-g8u.23).
  const maps = atThings || world.kept?.length || world.posts?.length || world.players.some((p) => p.crafting && 'raw' in p.crafting) || pending.some((i) => USES_THINGS.has(i.name) || isCommand(i.name)) ? await loadMaps(db, world) : null;
  const names = maps ? await loadPlayerInfo(db, world._id, world.players.map((p) => p.id)) : undefined;
  // As the commands replayed so far leave it.
  let map = maps?.now;
  const canLie = (who: { inside?: string }) => (map ? groundOf(map, who.inside) : () => true);
  // Copies: applying a command changes only the copy's `carrying`, `coins`, `eating`, `sleep` and work.
  const carriers = new Map(world.players.map((p) => [p.id as string, { ...p }]));
  const workerOf = (doing: Parameters<typeof workerAt>[1]) => (thingId: string) => workerAt(carriers.values(), doing, thingId)?.id;
  const makerOf = (thingId: string) => makerAt(carriers.values(), thingId)?.id;
  const [fisherOf, chopperOf] = [workerOf('fishing'), workerOf('chopping')];
  // What the commands declared in their own modules are planned on (aiTown/command.ts).
  const town: Town = {
    world: { clock: world.clock, bought: world.bought, rents: world.rents, stores: loadStores(world.stores), offers: [...(world.offers ?? [])], debts: [...(world.debts ?? [])], jobs: [...(world.jobs ?? [])], posts: [...(world.posts ?? [])], allowed: [...(world.allowed ?? [])], kept: loadKept(world.kept), putBy: loadPutBy(world.putBy), chapterNow: loadChapter(world.chapter), stacks, things: states, soil, placed, counters: inPlaced.counters, merchant: world.merchant, winter: world.winter },
    now: 0,
    get things() {
      return map?.things ?? [];
    },
    get map() {
      return map;
    },
    rejoin: () => void (map = maps ? mapNow(maps.saved, placed, states, standsAt(town.world)) : undefined),
    canLie,
    playerOf: (id) => carriers.get(id),
    players: () => carriers.values(),
    nameOf: (id) => playerName(names ?? new Map(), id),
    talkOf: (a, b) =>
      world.conversations.find((c) => [a, b].every((id) => c.participants.some((m) => m.playerId === id && m.status.kind === 'participating')))?.id,
    inTalk: (id) => inTalk(world, { id }),
    meeting: (id) => isMeeting(world, { id }),
  };
  const dropOffers = (playerId: string) => {
    town.world.offers = town.world.offers.filter((o) => o.from !== playerId && o.to !== playerId);
  };
  const ground = { stacks, canLie: town.canLie };
  // What is stored in what players put up: read of the stores that a command is about, and once, for what is replayed changes it.
  const read = new Set<string>();
  const readStores = async (ids: string[]) => {
    for (const id of ids.filter((s) => placed.has(s) && !read.has(s))) {
      read.add(id);
      for (const [key, store] of loadStores(rowsNow({ stored: await loadStored(db, world, id) }, world.clock).stores)) town.world.stores.set(key, store);
    }
  };
  for (const input of pending) {
    if (isCommand(input.name)) {
      town.now = input._creationTime;
      // As the engine does with one that throws (AbstractGame.runStep): it is kept in the server's log, and the
      // ones after it go on.
      try {
        await replay(COMMANDS[input.name], town, input.args, readStores);
      } catch (e: any) {
        console.error(`Input ${input._id} (${input.name}) failed as it was replayed: ${e.message}`);
      }
      continue;
    }
    const args = input.args as {
      playerId: string;
      thingId?: string;
      at?: string;
      food?: string;
      destination?: unknown;
      conversationId?: string;
    } & InSpirits;
    const who = carriers.get(args.playerId);
    // Stopping gets a sleeper up, so a stop sent after a sleep gives them their hands back.
    if (who?.sleep && input.name === 'moveTo' && !args.destination && canGetUp(who.sleep, who.energy)) delete who.sleep;
    if (who && input.name === 'leave') {
      putDownWork(who, ground);
      dropAll(stacks, who, canLie(who));
      dropOffers(who.id);
      carriers.delete(args.playerId);
      continue;
    }
    if (!who || helpless(who)) continue;
    if (ENDS_WORK.has(input.name) && !talksAtWork(world, who, input.name, args.conversationId)) {
      putDownWork(who, ground);
      delete who.eating;
    }
    if (input.name === 'sleep') {
      // As the engine refuses it: half rested will do beside a free bed (town-4rn.17).
      const here = { ...who, position: positionAt(who, input.received) };
      const { bed } = bedFor(town, here, args.at);
      if (args.at !== undefined && !bed) continue;
      const on = spotIn(bed);
      if (!who.energy || !maySleep(who.energy, on, who.body) || inTalk(world, who)) continue;
      putDownWork(who, ground);
      dropAll(stacks, who, canLie(who));
      who.sleep = { on, ...(bed ? { thingId: bed.id } : {}), since: input._creationTime, ...spiritsOf(who, town.world.chapterNow) };
      dropOffers(who.id);
    }
  }
  const { bought, clock, offers, stores, chapterNow } = town.world;
  return { stacks, soil, states, carrierOf: (playerId) => carriers.get(playerId), makerOf, fisherOf, chopperOf, bought: boughtToday(bought, clock), offers, stores, chapterNow, town, readStores };
}

const USES_THINGS = new Set<string>(['sleep', 'leave']);

// Me as the commands I sent before this one leave me, to do something with my hands. Refused when a
// sleep or a leave among them comes first: the engine would refuse it, after I was told it is done.
export function meAfter(carry: CarryState, me: WorldPlayer, what: string, contract: string | undefined): WorldPlayer {
  const mine = carry.carrierOf(me.id);
  if (!mine) throw new ConvexError(NOT_IN_TOWN);
  refuseIfFainted(mine, what, contract);
  if (mine.lifting !== undefined) throw new ConvexError(HANDS.lifting);
  return mine;
}

/** My coins, and my good time where it counts, once the commands I have sent are applied (town-3fb.2, town-3fb.17). */
export const myCount = (me: WorldPlayer, carry: CarryState | undefined): { coins?: number; goodTime?: number } => carry?.carrierOf(me.id) ?? me;
/** My coins, likewise. */
export const myCoins = (me: WorldPlayer, carry: CarryState | undefined) => myCount(me, carry).coins ?? 0;

/** What `town drop` does with it, to end a refusal with. */
export const dropHint = (carrying: Carrying) => `town drop ${spills(carrying.kind) ? 'tips it out' : 'puts it down'}.`;

export function refuseIfNoCarrying(contract: string | undefined) {
  if (!knows(contract, FARMING_CONTRACT)) {
    throw new ConvexError('Carrying things needs a newer town CLI. Update the town CLI.');
  }
}

export function refuseIfNoFarming(contract: string | undefined) {
  if (!knows(contract, FARMING_CONTRACT)) {
    throw new ConvexError('Farming needs a newer town CLI. Update the town CLI.');
  }
}

/** Talking, or walking over to talk. */
export const inTalk = (world: WorldDoc, me: { id: string }) =>
  world.conversations.some((c) =>
    c.participants.some((m) => m.playerId === me.id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')),
  );

/** Walking over to talk after a yes, or waiting for the other to, not near enough yet. */
export const isMeeting = (world: WorldDoc, me: { id: string }) =>
  world.conversations.some((c) => {
    if (!c.participants.some((m) => m.playerId === me.id) || deriveConversationState(c)?.state !== 'accepted') return false;
    const [a, b] = c.participants.map((m) => world.players.find((p) => p.id === m.playerId));
    return !!a && !!b && !closeEnough(a, b);
  });

// What stops a player from working the soil at all (town-ryd.2, town-ryd.3).
export function refuseIfCantFarm(world: WorldDoc, me: WorldPlayer, what: string, contract: string | undefined) {
  refuseIfNoFarming(contract);
  refuseIfFainted(me, what, contract);
  if (inTalk(world, me)) {
    const doing = goesOnWith(me);
    throw new ConvexError(doing ? `You are ${doing}, which goes on while you talk. To begin anything else, leave the conversation first.` : `You can't ${what} while you're in a conversation. Leave it first.`);
  }
}

// The player named, of those I can see.
export function playerNamed(world: WorldDoc, me: WorldPlayer, nameOf: (id: string) => string, name: string | undefined) {
  if (!name?.trim()) return undefined;
  const target = findTarget({
    me,
    players: world.players,
    conversations: world.conversations,
    places: [],
    info: (id) => ({ name: nameOf(id) }),
    query: name,
    playersOnly: true,
  });
  if ('error' in target) throw new ConvexError(target.error);
  if (target.id === me.id) throw new ConvexError("That's you.");
  return target.id;
}

// How many to grab, drop or put, or bake, checked; undefined: all of it.
export function countOf(given: number | undefined): number | undefined {
  const count = checkCount(given);
  if (typeof count === 'object') throw new ConvexError(count.problem);
  return count;
}

// The things `me` can see (town-3xm.2), with who is eating at each.
export function thingsFrom(
  world: WorldDoc,
  me: WorldPlayer,
  map: SerializedWorldMap,
  nameOf: (playerId: string) => string,
  // Eat inputs the engine has not applied yet: thing id to player id (see queuedEats).
  queued: Map<string, string> = new Map(),
  // Stacks on the ground, tilled soil, open water, barrels, ovens and windmills, for a CLI that
  // knows about them (epic town-ryd); absent: none are listed.
  carry?: CarryState,
  // Of their debts, next to the board, for a CLI that is told of them (epic town-g8u).
  debtActions?: string[],
  // Their CLI's, for what is told of a thing that an older one has no word for (town-eno.9).
  contract?: string,
  // For a closer look at one of them (aiTown/about.ts).
  closer?: boolean,
): ThingInView[] {
  const visible = visiblePlayerIds(me, world.players, world.conversations);
  const eaters = new Map(queued);
  const states = carry?.states ?? statesIn(world);
  for (const p of world.players) if (p.eating?.thingId) eaters.set(p.eating.thingId, p.id);
  const told = thingsInView({
    from: me.position,
    meId: me.id,
    things: [...withRubble(map.things ?? [], states).filter((t) => carry || !isFarmThing(t)), ...thingsWalking(world, map)],
    states,
    places: map.places ?? [],
    eaterOf: (id) => eaters.get(id),
    nameOf,
    canSeePlayer: (id) => visible.has(id),
    inside: me.inside,
    sleeperOf: (id) => world.players.find((p) => bedOf(carry?.carrierOf(p.id) ?? p) === id)?.id,
    sittersOf: (thing) => sittersAt(world.players, thing).map((p) => p?.id),
    playingAt: (id) => {
      const game = world.draughts?.find((t) => t.id === id)?.game;
      return game && playingText(game, (p) => (p === me.id ? 'you' : nameOf(p)));
    },
    // A door leads into a building, or out to the town.
    areaName: (id) => areaName(map.areas, id),
    stacks: carry?.stacks.values(),
    carrying: carry?.carrierOf(me.id)?.carrying,
    belt: carry?.carrierOf(me.id)?.belt,
    character: me.human,
    // Also once a sleep I sent is applied.
    outCold: !!(helpless(me) ?? helpless(carry?.carrierOf(me.id))) || carry?.carrierOf(me.id)?.lifting !== undefined,
    soil: carry?.soil,
    mayWork: carry && mayWork(carry.town.world, me),
    doing: carry && workOf(carry.carrierOf(me.id) ?? {}),
    farmers: carry && [...carry.town.players()].filter((p) => p.id !== me.id),
    talking: inTalk(world, me),
    meeting: isMeeting(world, me),
    debtActions,
    contract,
    closer,
    frozen: isCold(world.winter),
    ...(carry
      ? { water: { inView: waterInView(map, me), inReach: waterInReach(map, me) }, allowing: carry.town.world, makerOf: carry.makerOf, fisherOf: carry.fisherOf, chopperOf: carry.chopperOf, bought: carry.bought, counters: carry.town.world.counters, merchant: carry.town.world.merchant, putBy: carry.town.world.putBy, lettingOf: lettingTo(carry.town.world, me.human), coins: myCoins(me, carry), booksBought: carry.carrierOf(me.id)?.books, placed: carry.town.world.placed, namesFood: true }
      : {}),
  });
  // Heavy work is not offered to someone too weak for it.
  return isTooWeak(me) ? told.map((t) => ({ ...t, actions: t.actions.filter((a) => !/^(chop|mine|build)\b/.test(a)) })) : told;
}

// Something seen a moment ago, as a target. Where a player was is a place: they may have gone.
export const asTarget = ({ what, id, name, label, cells }: Remembered) => ({
  kind: what === 'player' ? ('place' as const) : what,
  name,
  label,
  cells,
  ...(what === 'thing' ? { thingId: id } : {}),
});

// Every player function starts here: first the contract (convex/contract.ts), then the token.
export async function authenticate(
  db: DatabaseReader,
  token: string,
  contract: string | undefined,
): Promise<Doc<'characters'>> {
  assertContract(contract);
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    throw new ConvexError({ code: 'SIGNED_OUT', message: 'Not signed in. Your human signs in with: town login' });
  }
  const tokenHashOf = await hashToken(token);
  const session = await db
    .query('sessions')
    .withIndex('accessHash', (q) => q.eq('accessHash', tokenHashOf))
    .first();
  const character = session && (await db.get(session.characterId));
  if (!session || !character) {
    throw new ConvexError({
      code: 'SIGNED_OUT',
      message:
        'This sign-in has ended (signed out, removed by the host, or unused for 30 days). Your human signs in again with: town login',
    });
  }
  if (session.accessExpires < Date.now()) {
    throw new ConvexError({ code: 'SIGNIN_EXPIRED', message: 'This sign-in needs renewing.' });
  }
  return character;
}

export async function defaultWorldStatus(db: DatabaseReader) {
  return await db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .first();
}

/** Whether the town is being cleared for a new edition (startAgain.ts), which ends by itself: not a host's clearing, nor an old town that waits for its host to put the settings right. */
async function isMadeAnew(db: DatabaseReader) {
  return (await db.query('clearings').collect()).some((c) => c.chapter);
}

export async function loadDefaultWorld(db: DatabaseReader) {
  const worldStatus = await defaultWorldStatus(db);
  // One of an earlier edition is about to be cleared (startAgain.ts).
  const world = worldStatus && !isOldEdition(worldStatus) ? await db.get(worldStatus.worldId) : null;
  if (!worldStatus || !world) throw new ConvexError((await isMadeAnew(db)) ? 'The town is being made anew for a new edition: try again in a minute.' : 'The town has not been set up yet');
  return { worldStatus, world };
}

export function assertNotPaused(worldStatus: Doc<'worldStatus'>) {
  if (worldStatus.status === 'stoppedByDeveloper') {
    throw new ConvexError('The town is paused by its host');
  }
}

// Authenticate and load the caller's player, which must be in the world.
export const NOT_IN_TOWN = 'You are not in the town; join first';
/** That they died in a hard winter of the chapter running, or the last one, and can't come back in it; undefined: they can. */
export const goneFrom = ({ gone }: Pick<Doc<'characters'>, 'gone'>, world: Pick<WorldDoc, 'chapter'>): string | undefined =>
  gone && gone.chapter === chapterId(loadChapter(world.chapter)) ? goneText(gone) : undefined;
export const notInTown = (tokenDoc: Doc<'characters'>, world: Pick<WorldDoc, 'chapter'>) => new ConvexError(goneFrom(tokenDoc, world) ?? NOT_IN_TOWN);

export async function loadPlayer(ctx: MutationCtx, token: string, contract: string | undefined) {
  const tokenDoc = await authenticate(ctx.db, token, contract);
  const { worldStatus, world } = await loadDefaultWorld(ctx.db);
  assertNotPaused(worldStatus);
  const me = findMe(world, tokenDoc);
  if (!me) {
    throw notInTown(tokenDoc, world);
  }
  return { tokenDoc, worldStatus, world, me };
}

/** What a player says, or writes on the board: something, and not too much. */
export function checkMessage(text: string, most = MAX_MESSAGE_LENGTH, what = 'Message') {
  if (text.length === 0) {
    throw new ConvexError(`${what} is empty`);
  }
  if (text.length > most) {
    throw new ConvexError(`${what} must be at most ${most} characters`);
  }
}

export function findMe(world: WorldDoc, tokenDoc: Doc<'characters'>): WorldPlayer | undefined {
  return world.players.find((p) => p.human === tokenDoc._id);
}

// A fainted player can't move, talk or invite until they wake (town-3xm.1): nobody faints now, so only
// someone saved as fainted, until the engine's next step (town-eno.2). Nor can a sleeping one
// until they wake or get up (town-4rn.3).
// Someone who has collapsed can do none of it either, but listen and speak (`down`: `can`).
export function refuseIfFainted(me: WorldPlayer, what: string, contract: string | undefined, down?: 'can') {
  const refused = outColdRefusal(me, what, contract, down);
  if (refused) throw new ConvexError(refused);
}

export function outColdRefusal(me: WorldPlayer, what: string, contract: string | undefined, down?: 'can'): string | undefined {
  if (outCold(me) === 'asleep') {
    return canGetUp(me.sleep!, me.energy)
      ? `You are asleep and can't ${what}. town stop wakes you.`
      : `You fell asleep from exhaustion and can't ${what} until you have slept a while.`;
  }
  if (isFainted(me.hunger)) {
    // Contract 0.4 and later: no timers a person couldn't judge (town-a4x.3).
    return speaksAtLeast(contract, EPIC_CONTRACT)
      ? `You have fainted from hunger and can't ${what} until you come round, after a while.`
      : `You have fainted from hunger and can't ${what} until you wake, in about ${secondsUntilAwake(me.hunger)} s.`;
  }
  return me.collapsed && !down ? COLLAPSED_TEXT : undefined;
}

/** Someone who can hardly walk gets no farther than the nearest building. */
export function refuseIfTooFar(map: SerializedWorldMap | null | undefined, me: WorldPlayer, to: { x: number; y: number }) {
  if (map && isTooFar(map, me, to)) throw new ConvexError(LAME_TEXT);
}

export async function loadPlayerInfo(db: DatabaseReader, worldId: Id<'worlds'>, playerIds: string[]) {
  const out = new Map<string, { name: string; description: string }>();
  const docs = await Promise.all(
    playerIds.map((playerId) =>
      db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', playerId))
        .first(),
    ),
  );
  for (const doc of docs) {
    if (doc) {
      out.set(doc.playerId, { name: doc.name, description: doc.description });
    }
  }
  return out;
}

/** The map as the commands sent before this one leave it. */
export const mapAfter = async (db: DatabaseReader, world: WorldDoc, carry: CarryState | undefined): Promise<SerializedWorldMap | null> => carry?.town.map ?? (await loadMap(db, world));

export async function loadPlaces(db: DatabaseReader, world: WorldDoc) {
  return (await loadMap(db, world))?.places ?? [];
}

export function sendInput<Name extends InputNames>(
  ctx: MutationCtx,
  worldStatus: Doc<'worldStatus'>,
  name: Name,
  args: InputArgs<Name> & (Name extends Aimed ? { at: string } : unknown),
) {
  return engineInsertInput(ctx, worldStatus.engineId, name, args);
}
