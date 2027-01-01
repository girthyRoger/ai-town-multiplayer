import { bedOf } from './rest';
import { ObjectType, v } from 'convex/values';
import { Conversation, serializedConversation } from './conversation';
import { Player, serializedPlayer } from './player';
import { Agent, serializedAgent } from './agent';
import { GameId, parseGameId, playerId } from './ids';
import { parseMap } from '../util/object';
import { sortConversations } from './conversationState';
import { ThingState, thingState } from './things';
import { Stack, stackValidator, tickStacks } from './stacks';
import { Rows, rowsNow } from './asOf';
import { Soil, tickSoil } from './fields';
import type { WitheredHappened } from './withered';
import { Placed, pack, tickPlaced } from './placed';
import { isLapsed } from './building';
import { bedOfStraw, isSpent } from './shelter';
import { givenUp } from './upkeep';
import { noteVisits } from './visits';
import { blocksOf } from './soilBlocks';
import { storedRows } from './stored';
import { Shelves, counterRows, tickShelves } from './shelves';
import { DraughtsTable, draughtsTableValidator } from './draughts';
import { Bought, boughtValidator } from './buyers';
import { Rents, rentsValidator } from './rents';
import { Offer, offerValidator } from './trades';
import { Merchant, merchantValidator } from './merchant';
import { Debt, debtValidator } from './debt';
import { Overdue, overdueNow } from './debts';
import { Job, JobPost, jobPostValidator, jobValidator } from './job';
import { KeptFor, KeptHappened, keptValidator, loadKept, tickKept } from './kept';
import { Permission, permissionValidator } from './permissions';
import { Stores, loadStores, storeValidator, tickStores } from './stores';
import type { ForestHappened, Happened, PlacedHappened } from './happenings';
import { Chapter, StoredChapter, chapterMorning, chapterValidator, dayOf, loadChapter, storedChapter } from './chapter';
import { PutBy, loadPutBy, putByValidator } from './putBy';
import { tickFires } from './fires';
import { tickRocks } from './mining';
import { tickTrees } from './trees';
import { heldIn, tickHeld } from './containers';
import { EVERY_DAYS } from './merchant';
import { Winter, dayOfWinter, stillToCome, winterValidator } from './winter';
import { Clock, PhaseId, advance, clockValidator, newClock, soilTime, timeOfDay } from './clock';
import { isCold } from './cold';

export const historicalLocations = v.array(
  v.object({
    playerId,
    location: v.bytes(),
  }),
);

// The world document. What players can put down or till without limit is not in it but in tables of its own (asOf.ts):
// this is written anew every second, and no document can be larger than 1 MiB.
export const serializedWorld = {
  nextId: v.number(),
  conversations: v.array(v.object(serializedConversation)),
  players: v.array(v.object(serializedPlayer)),
  agents: v.array(v.object(serializedAgent)),
  historicalLocations: v.optional(historicalLocations),
  // State of things that are not as the map starts them: a bush with berries eaten (town-3xm.2),
  // a barrel or an oven with something in it (town-ryd.4, town-ryd.6), a felled tree (town-8lk.2).
  things: v.optional(v.array(thingState)),
  // The stacks lying on the ground (town-ryd.1).
  stacks: v.optional(v.array(stackValidator)),
  // The games at the draughts tables (town-7lw.2).
  draughts: v.optional(v.array(draughtsTableValidator)),
  // What the town has bought on the last day it bought anything (town-3fb.3).
  bought: v.optional(boughtValidator),
  // Who has paid to use what on the last day anyone did (town-0jt.3).
  rents: v.optional(rentsValidator),
  // What each CLI character has in the town's own stores (town-3fb.4), in the town or not. What is in those that players put
  // up is in a table (stored.ts).
  stores: v.optional(v.array(storeValidator)),
  // Who put down the stacks, and who filled the ovens (town-3fb.10), for the town's own log only.
  putBy: v.optional(v.array(putByValidator)),
  // Offers to trade waiting for an answer (town-3fb.5), at most one from each player.
  offers: v.optional(v.array(offerValidator)),
  // The debts of the chapter running, or of the last one (town-g8u.1), in the order they were made.
  debts: v.optional(v.array(debtValidator)),
  // The jobs of the chapter running, or of the last one (town-g8u.22), in the order they were taken.
  jobs: v.optional(v.array(jobValidator)),
  // Those put up on the board for anyone to take (town-g8u.23), taken since or not.
  posts: v.optional(v.array(jobPostValidator)),
  // What characters let others do with what is theirs (town-g8u.20).
  allowed: v.optional(v.array(permissionValidator)),
  // What the town keeps for characters: goods, and for those away coins and news (town-g8u.3).
  kept: v.optional(v.array(keptValidator)),
  // The chapter running, or the last one (town-3fb.1); absent: none has been started.
  chapter: v.optional(chapterValidator),
  // The visiting merchant (town-3fb.18), and what is kept for the next visit.
  merchant: v.optional(merchantValidator),
  // The hard winter that a host has announced for the chapter running (winter.ts); absent: none.
  winter: v.optional(winterValidator),
  // The day of one that nobody is told of yet: it is announced on the merchant's first visit (`moveClock`).
  winterSet: v.optional(v.number()),
  // The town's clock (town-4rn.1); a world from before it starts at the first morning.
  clock: v.optional(clockValidator),
};
export type SerializedWorld = ObjectType<typeof serializedWorld>;

/** A new town day: the day before it, and what it brought to the chapter. */
// `overdue`: the debts that were so as the day before ended.
export type NewDay = { ended: number; chapter: Happened[]; overdue?: Overdue };

export class World {
  nextId: number;
  conversations: Map<GameId<'conversations'>, Conversation>;
  players: Map<GameId<'players'>, Player>;
  agents: Map<GameId<'agents'>, Agent>;
  historicalLocations?: Map<GameId<'players'>, ArrayBuffer>;
  things: Map<string, ThingState>;
  stacks: Map<string, Stack>;
  /** The tilled soil and what grows in it, by tile (town-ryd.2, town-ryd.3); saved in blocks (soilBlocks.ts). */
  soil: Soil;
  /** What players put down (placed.ts), by its id. Its state is in `things`, and saved with its row; what is stored in it is in `stores` (stored.ts). */
  placed: Map<string, Placed>;
  /** What characters have on counters (counters.ts), in rows of its own too. */
  counters: Shelves;
  draughts: Map<string, DraughtsTable>;
  bought?: Bought;
  rents?: Rents;
  stores: Stores;
  putBy: PutBy;
  offers: Offer[];
  debts: Debt[];
  jobs: Job[];
  posts: JobPost[];
  allowed: Permission[];
  kept: KeptFor;
  chapterNow: Chapter;
  merchant?: Merchant;
  winter?: Winter;
  winterSet?: number;
  clock: Clock;

  /** `saved`: the rows beside the world document. */
  constructor(serialized: SerializedWorld, saved: Partial<Rows> = {}) {
    const { nextId, historicalLocations } = serialized;

    this.nextId = nextId;
    this.clock = serialized.clock ? { ...serialized.clock } : newClock();
    const { soil, placed, states, stores, counters } = rowsNow(saved, this.clock);
    this.soil = soil;
    this.placed = placed;
    this.counters = counters;
    this.conversations = parseMap(serialized.conversations, Conversation, (c) => c.id);
    this.players = parseMap(serialized.players, Player, (p) => p.id);
    this.agents = parseMap(serialized.agents, Agent, (a) => a.id);
    this.things = new Map([...(serialized.things ?? []), ...states].map((t) => [t.id, { ...t }]));
    this.stacks = new Map((serialized.stacks ?? []).map((s) => [s.id, { ...s }]));
    this.draughts = new Map((serialized.draughts ?? []).map((t) => [t.id, structuredClone(t)]));
    this.bought = serialized.bought && structuredClone(serialized.bought);
    this.rents = serialized.rents && structuredClone(serialized.rents);
    this.offers = structuredClone(serialized.offers ?? []);
    this.debts = structuredClone(serialized.debts ?? []);
    this.jobs = structuredClone(serialized.jobs ?? []);
    this.posts = structuredClone(serialized.posts ?? []);
    this.allowed = structuredClone(serialized.allowed ?? []);
    this.kept = loadKept(structuredClone(serialized.kept));
    this.stores = loadStores([...structuredClone(serialized.stores ?? []), ...stores.filter((s) => placed.has(s.store))]);
    this.putBy = loadPutBy(structuredClone(serialized.putBy));
    this.chapterNow = loadChapter(serialized.chapter);
    this.merchant = serialized.merchant && structuredClone(serialized.merchant);
    this.winter = serialized.winter && structuredClone(serialized.winter);
    this.winterSet = serialized.winterSet;

    if (historicalLocations) {
      this.historicalLocations = new Map();
      for (const { playerId, location } of historicalLocations) {
        this.historicalLocations.set(parseGameId('players', playerId), location);
      }
    }
  }

  // A player's live conversations sorted out: the one they are in (accepted or talking), their
  // own pending invite, and the invites waiting for their answer (town-vfd).
  playerConversations(playerId: GameId<'players'>) {
    return sortConversations(this.conversations.values(), playerId);
  }

  /** Who is asleep in a bed (town-4rn.4): one sleeper to a bed. */
  sleeperIn(thingId: string): Player | undefined {
    for (const p of this.players.values()) if (bedOf(p) === thingId) return p;
    return undefined;
  }

  activeConversation(playerId: GameId<'players'>): Conversation | undefined {
    return this.playerConversations(playerId).active;
  }

  // The one conversation to show for a player: the one they are in, else their own invite, else
  // the oldest invite to them.
  playerConversation(player: Player): Conversation | undefined {
    const { active, outgoing, incoming } = this.playerConversations(player.id);
    return active ?? outgoing ?? incoming[0];
  }

  // The conversation a player is being walked in: towards the player they invited, or (after
  // accepting) towards each other. At most one: a player has one invite of their own, and none
  // once in a conversation.
  walkingConversation(player: Player): Conversation | undefined {
    return [...this.conversations.values()].find(
      (c) => c.participants.get(player.id)?.status.kind === 'walkingOver',
    );
  }

  // Bare bushes count down to regrowing (game time); a regrown bush is full again, with no state.
  // Bare soil counts down to being grass again, and crops grow (soil.ts), but not while the ground is frozen (cold.ts). Fires burn down (fires.ts). Bread ages (stacks.ts), in stores and in what it is made in too,
  // and as the town keeps it. Felled trees grow back (trees.ts). What players put up and nobody cared for goes
  // (building.ts). `heldTrees`: those that do not grow back now, and `isIndoors`: which things are in a room (`WorldMap`). It answers what has spoiled of what is kept, which trees are trees again, what goes, and whose crops withered.
  tickThings(dt: number, heldTrees: ReadonlySet<string> = new Set(), isIndoors = (id: string) => this.placed.get(id)?.area !== undefined): Array<KeptHappened | ForestHappened | PlacedHappened | WitheredHappened> {
    const frozen = isCold(this.winter);
    for (const [id, state] of this.things) {
      // Bare all winter, and full again after it.
      if (state.frozen && !frozen) this.things.delete(id);
      if (state.bareFor === undefined || state.frozen) continue;
      state.bareFor -= dt;
      if (state.bareFor <= 0) this.things.delete(id);
    }
    tickPlaced(this.placed, dt, this.things);
    noteVisits(this);
    tickFires(this.things, dt);
    tickHeld(this.things, dt, isIndoors, this.putBy);
    const lapsed = [...this.placed.values()].filter((p) => isLapsed(p) || givenUp(p) || (isSpent(this, p) && !this.sleeperIn(bedOfStraw(p)))).map(({ id }) => ({ what: 'lapsed' as const, id }));
    const grown = tickTrees(this.things, dt, heldTrees);
    tickRocks(this.things, dt);
    if (frozen && dt) this.clock.still = (this.clock.still ?? 0) + dt;
    const withered = frozen ? [] : tickSoil(this.soil, dt);
    tickStacks(this.stacks, dt);
    tickStores(this.stores, dt);
    tickShelves(this.counters, dt);
    return [...(grown.length ? [{ what: 'treesGrown' as const, trees: grown }] : []), ...lapsed, ...withered, ...tickKept(this.kept, dt)];
  }

  /** The day of the chapter running. */
  private get today() {
    return this.chapterNow.state === 'running' ? dayOf(this.chapterNow, this.clock) : undefined;
  }
  /** The winter announced, while it is still to come. */
  get winterComing(): Winter | undefined {
    return stillToCome(this.winter, this.today);
  }
  /** Which day of the winter announced it is by the clock; undefined: none of it (yet). Whether it is on: `isCold`, cold.ts. */
  get winterDay(): number | undefined {
    return dayOfWinter(this.winter, this.today);
  }

  /** The chapter as it is stored. To ask what it is, `chapterNow`. */
  get chapter(): StoredChapter | undefined {
    return storedChapter(this.chapterNow);
  }

  /**
   * The clock moves on by game time: the only way it does, by the tick or a host. Returns the time of day it has
   * become, if it changed, and the new day, if one has come. What that day brings to the chapter is done first, so
   * that a chapter whose last day is over has ended by then (town-gko.4); what follows is in morning.ts.
   */
  moveClock(dt: number): { phase?: PhaseId; newDay?: NewDay } {
    const { day: ended } = timeOfDay(this.clock);
    const coming = { time: this.clock.time + Math.max(0, dt) };
    const overdue = overdueNow(this.debts);
    const newDay = timeOfDay(coming).day === ended ? undefined : { ended, ...(overdue.length ? { overdue } : {}), chapter: chapterMorning({ world: this, players: () => this.players.values() }, coming) };
    const phase = advance(this.clock, dt);
    if (newDay) this.announceWinterSet();
    return { phase, newDay };
  }

  /** On the morning of the merchant's first visit the town is told of the winter set for this chapter, for as many as are there then; with nobody there, on the next. It is on the board from then on. */
  private announceWinterSet() {
    const { winterSet: day, today } = this;
    if (day === undefined || !today || today.day < EVERY_DAYS) return;
    const people = [...this.players.values()].filter((p) => p.human).length;
    if (!people) return;
    delete this.winterSet;
    if (today.day < day) this.winter = { day, people };
  }

  // Who is eating at a thing, if anyone.
  eaterOf(thingId: string): Player | undefined {
    return [...this.players.values()].find((p) => p.eating?.thingId === thingId);
  }

  /** What is saved in tables of its own, as it is now. */
  rows(): Rows {
    const { time } = this.clock;
    const inPlaced = [...this.stores.values()].filter((s) => this.placed.has(s.store));
    return { placed: pack(this.placed, this.things, time), soil: blocksOf(this.soil.values(), soilTime(this.clock)), stored: storedRows(inPlaced, time), counters: counterRows(this.counters, time) };
  }

  /** The world document: all but `rows`. */
  serialize(): SerializedWorld {
    const { chapter } = this;
    const things = [...this.things.values()].filter((t) => !this.placed.has(t.id));
    const stores = [...this.stores.values()].filter((s) => !this.placed.has(s.store));
    // Only of what is still there.
    const putBy = [...this.putBy.values()].filter(({ id, what }) => this.stacks.get(id)?.kind === what || heldIn(this.things, id, what) > 0);
    return {
      nextId: this.nextId,
      conversations: [...this.conversations.values()].map((c) => c.serialize()),
      players: [...this.players.values()].map((p) => p.serialize()),
      agents: [...this.agents.values()].map((a) => a.serialize()),
      historicalLocations:
        this.historicalLocations &&
        [...this.historicalLocations.entries()].map(([playerId, location]) => ({
          playerId,
          location,
        })),
      ...(things.length ? { things } : {}),
      ...(this.stacks.size ? { stacks: [...this.stacks.values()] } : {}),
      ...(this.draughts.size ? { draughts: structuredClone([...this.draughts.values()]) } : {}),
      ...(this.bought ? { bought: structuredClone(this.bought) } : {}),
      ...(this.rents ? { rents: structuredClone(this.rents) } : {}),
      ...(this.offers.length ? { offers: structuredClone(this.offers) } : {}),
      ...(this.debts.length ? { debts: structuredClone(this.debts) } : {}),
      ...(this.jobs.length ? { jobs: structuredClone(this.jobs) } : {}),
      ...(this.posts.length ? { posts: structuredClone(this.posts) } : {}),
      ...(this.allowed.length ? { allowed: structuredClone(this.allowed) } : {}),
      ...(this.kept.size ? { kept: structuredClone([...this.kept.values()]) } : {}),
      ...(stores.length ? { stores: structuredClone(stores) } : {}),
      ...(putBy.length ? { putBy: structuredClone(putBy) } : {}),
      ...(chapter ? { chapter } : {}),
      ...(this.merchant ? { merchant: structuredClone(this.merchant) } : {}),
      ...(this.winter ? { winter: structuredClone(this.winter) } : {}),
      ...(this.winterSet === undefined ? {} : { winterSet: this.winterSet }),
      clock: this.clock,
    };
  }
}
