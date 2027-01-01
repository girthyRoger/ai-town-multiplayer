// Things (town-3xm, the things pattern): objects in the world that players act on, found by kind
// ("berry bush"), never by a name of their own. The map defines where they are (data/town-map.js
// `things`, from data/map/objects.json); their state (a bush's berries) lives in the world.
//
// Berry bushes (town-3xm.2): a full bush holds half a meal, enough to take a player from empty to half
// full (town-ryd.6: it was a whole one, which is a bread now).
// Next to a bush with berries, `eat` fills the meter over EAT_FILL_MS of game time, taking the berries
// it eats from the bush. Eating stops when the player is full, the bush is bare, they move, stop,
// start a conversation or leave. A bare bush regrows all its berries REGROW_MS after it went bare.
// One player eats at a bush at a time.

import { bedOf } from './rest';
import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import type { Actor } from './actor';
import { isUpstairs } from './areas';
import type { Town } from './command';
import type { Merchant, TreatOffer } from './merchant';
import { MERCHANT, MERCHANT_HORSE } from './merchantPlace';
import { aThing, capital } from './names';
import { carriesTo } from './nutrients';
import { RUN_DOWN_HOUSE } from './publicHouse';
import type { Place } from './worldMap';
import { COINS_CONTRACT, FIELDS_CONTRACT, FOODS_CONTRACT, FURNITURE_CONTRACT, HOMES_CONTRACT, NOTICES_CONTRACT, SAWMILL_CONTRACT, SWAP_CONTRACT, knows } from '../contract';
import { BERRIES, Carrying, Freshness, STACK_KINDS, Stack, WATER, freshness, isStackKind, knowsStack, pileTold, planGrab, stacksInReach, toldTo } from './stacks';
import { isFood } from './foods';
import { BARREL, BarrelWord, OVEN, OvenWord, barrelWord, ovenWord, planFill, goodsIn, knowsTaken, planPut, planTakeBack, waterSource } from './containers';
import type { PutBy } from './putBy';
import { FIREPLACE, FIRE_PIT, FireWord, fireShown } from './fires';
import { Bought, STAND, boughtToday, isBuyer, offers, planSell } from './buyers';
import type { Shelves } from './shelves';
import { BOARD, BOOKSHELF, isReadable } from './board';
import { BookView, bookActions, booksView, shelfText } from './books';
import { BUILDING_SITE, BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { mayTakeOutText, takesUp, whoseText } from './furnishing';
import { FURNITURE, TABLE, isBed, isFurniture } from './furniture';
import { foodText, tableFood } from './tableFood';
import { mayEmpty, mayUse, ownedText, ownerOf } from './homes';
import { LEAN_TO, STRAW_BED } from './builds';
import { canBeSleptIn } from './shelter';
import type { Placed } from './placed';
import { FISHING_SPOT, STUMP, TREE, withinReach } from './reach';
import { tellUpkeep } from './buildTellers';
import { TELLERS } from './tellers';
import { toolDoes } from './toolWords';
import { BELT } from './belt';
import { waysToEquip } from './equip';
import { isTool } from './tools';
import { kindName, whereTold } from './telling';
import { classProps } from './tileClasses';
import { COPPER_ROCK, IRON_ROCK, RUBBLE, STOVE, TOLD, TOWN_MAP, kindFor } from './toldKinds';
import type { WearWord } from './wear';
import type { CounterView } from './counterWords';
import { planChop } from './chopping';
import { isFelled, isTree } from './trees';
import { planFish } from './fishing';
import { isStore, storeHolds } from './stores';
import { WINDMILL, Work, planMill } from './crafting';
import { planPick } from './picking';
import { askedAs, foodsMade, planMake } from './recipes';
import { LettingOf, RentView, dueOf, isByNight, lettingTo, lettingView, maySleepBy, maySleepIn, planPrice, planRent } from './rents';
import { type Farming, plantActions } from './farming';
import { planReap, planSow, planWater } from './fieldWork';
import type { Allowing, MayWork } from './permissions';
import { MAY_WORK, Soil, doneBy, fieldText, fieldsInView, isOwn } from './fields';
import { BEFORE_FIELDS, BEFORE_STAGES, CROPS, SoilWord, countWords, cropOf, inWordsBefore, isBare, soilWord, waits } from './soil';
import { DRAUGHTS_TABLE, SEATING_KINDS, chairAt, chairsAt, freeChairs, isSeating } from './seating';
import { compassDirection, Direction, nearestCell, sightRange } from './vision';
import { boxDistance } from '../util/geometry';

export const BERRY_BUSH = 'berry bush';
// A bed (town-4rn.3): next to a free one, `sleep` is in it, and rest comes twice as fast as on
// the ground (rest.ts). One sleeper to a bed. A door (town-4rn.4): next to one, `door` takes the
// player through it, into a building's room or back out to its doorstep.
export const BED = 'bed';
/** All that is slept in, the most restful first (rest.ts). */
export const BEDS = [...Object.keys(FURNITURE).filter(isBed), LEAN_TO, STRAW_BED];
export const DOOR = 'door';
// Between the two floors of a building (town-1cf.1): beside them, `stairs` takes the player up or down.
export const STAIRS = 'stairs';
// A field of tilled soil (town-ryd.2, farming.ts), made and unmade while the town runs, as stacks are.
export const SOIL = 'tilled soil';
// The things on the map that came with farming (epic town-ryd): barrels and ovens hold something
// (containers.ts), and wheat is milled at a windmill (crafting.ts). A CLI from before farming is
// told nothing of them.
const FARM_THINGS = [BARREL, OVEN, WINDMILL];
export const isFarmThing = (thing: { kind: string }) => FARM_THINGS.includes(thing.kind);
// Those of epic town-3fb and after, each told only to a CLI that knows it (`contract` in its own table, or in `TOLD`).
export const isCoinsThing = ({ kind }: { kind: string }) => isBuyer(kind) || isStore(kind) || isReadable(kind) || Object.hasOwn(TOLD, kind);

// The kinds a player is told of as they come into view (town-ntj): all that is of use, but for what there is too much of
// (trees, stumps) or that comes and goes (what lies on the ground, tilled soil). Of what came with building, all that is told of, but for furniture that does nothing yet.
const NOTABLE = [BERRY_BUSH, DOOR, BARREL, OVEN, WINDMILL, FISHING_SPOT, FIRE_PIT, STOVE, FIREPLACE];
export const isNotable = ({ kind }: { kind: string }) => NOTABLE.includes(kind) || isBed(kind) || isBuyer(kind) || isStore(kind) || isReadable(kind) || ((isSeating(kind) || Object.hasOwn(TELLERS, kind)) && !isFurniture(kind) && kind !== MERCHANT_HORSE);

// Every kind of thing: the names players may call it by, and how tall it counts as, for how far
// away it can be seen (vision.ts, sightRange). A new kind is a row here, or in BUILDS or FITTINGS if players build it; one
// in TOLD (toldKinds.ts); what is told of it, in TELLERS (tellers.ts); and its verb in the player API.
export const THING_KINDS: Record<string, { names: string[]; height: number }> = {
  [BERRY_BUSH]: { names: ['berry bush', 'berry bushes', 'bush', 'bushes', 'berries'], height: 1 },
  // Two sit at it (town-7lw.1, seating.ts).
  [DRAUGHTS_TABLE]: { names: ['draughts table', 'draughts', 'draughts board', 'table', 'games table', 'checkers', 'chair', 'chairs'], height: 1 },
  [DOOR]: { names: ['door', 'doors', 'doorway', 'way in', 'way out'], height: 1 },
  [STAIRS]: { names: [STAIRS, 'stair', 'staircase', 'steps'], height: 1 },
  [BARREL]: { names: ['barrel', 'barrels'], height: 1 },
  // Where the town buys (town-3fb.3, buyers.ts); as tall as a market stall with its awning.
  [STAND]: { names: ['stand', 'stands', 'market stand', 'stall'], height: 2 },
  // The town writes up here who has how many coins (town-3fb.6, board.ts); on posts, as tall as a person.
  [BOARD]: { names: ['board', 'boards', 'notice board', 'noticeboard'], height: 2 },
  // The town's books, for sale and to read (town-0jt.2, books.ts); as tall as a person.
  [BOOKSHELF]: { names: [BOOKSHELF, 'bookshelves', 'shelf', 'shelves', 'book shelf', 'books', 'bookcase'], height: 2 },
  // As tall as the building, which is seen from as far (its place, "the windmill").
  [WINDMILL]: { names: ['windmill', 'windmills'], height: 4 },
  // Ground at the water's edge (town-8lk.1, fishing.ts).
  [FISHING_SPOT]: { names: [FISHING_SPOT, 'fishing spots', 'spot', 'spots', 'fishing'], height: 1 },
  // What players build and fit (builds.ts, fittings.ts), a bed, an oven and a chest among it, which the map has too. A
  // building is a place as well, and is found by its name as one: "Bram's smithy".
  ...Object.fromEntries(Object.entries(BUILDS).map(([kind, { names, classId }]) => [kind, classId ? { names: [], height: classProps(classId).height } : { names, height: 1 }])),
  ...Object.fromEntries(Object.entries(FITTINGS).map(([kind, { names }]) => [kind, { names, height: 1 }])),
  // Found by its name as a place too, and seen from as far as any house.
  [RUN_DOWN_HOUSE]: { names: [], height: classProps('structure.house').height },
  [BUILDING_SITE]: { names: [BUILDING_SITE, 'building sites', 'site', 'sites'], height: 1 },
  // A pot over a fire (town-b4k.10); and the town on the wall, as tall as a person.
  [STOVE]: { names: [STOVE, 'stoves', 'cooking pot', 'pot'], height: 1 },
  [TOWN_MAP]: { names: [TOWN_MAP, 'town maps', 'map', 'maps'], height: 2 },
  // Ore in the rock, and what is left until it is back (town-beo.6).
  [COPPER_ROCK]: { names: [COPPER_ROCK, 'copper rocks'], height: 1 },
  [IRON_ROCK]: { names: [IRON_ROCK, 'iron rocks'], height: 1 },
  [RUBBLE]: { names: [RUBBLE], height: 1 },
  // One log fire on the ground (town-8lk.3, fires.ts); the page calls it the campfire.
  [FIRE_PIT]: { names: [FIRE_PIT, 'fire pits', 'firepit', 'pit', 'fire', 'campfire'], height: 1 },
  // As tall as the woods they stand in (tools/tile-classes); and one that is felled (town-8lk.2, trees.ts).
  [TREE]: { names: [TREE, 'trees'], height: 2 },
  [STUMP]: { names: [STUMP, 'stumps', 'tree stump'], height: 0 },
  // Stacks on the ground (town-ryd.1, stacks.ts), each by the kind of thing in it. They lie flat.
  // Among them open water (town-ryd.4, water.ts), which is no stack but is carried as one.
  // A bed is as tall there as where it stands: a fitting's row is its.
  ...Object.fromEntries(Object.entries(STACK_KINDS).filter(([kind]) => !isFurniture(kind)).map(([kind, { names }]) => [kind, { names, height: 0 }])),
  // The visiting merchant (merchant.ts), and the horse.
  [MERCHANT]: { names: [MERCHANT, 'gideon', 'visiting merchant', 'trader'], height: 2 },
  [MERCHANT_HORSE]: { names: [MERCHANT_HORSE, 'horse'], height: 2 },
  [SOIL]: { names: ['tilled soil', 'soil', 'field', 'fields'], height: 0 },
};
/** Whether there is such a kind; one a map has and the game does not is told of to nobody. */
export const isThingKind = (kind: string) => Object.hasOwn(THING_KINDS, kind);
// Berries in a full bush, in meter points: half a meal.
export const BUSH_MEAL = 50;
// Game time in which berries would fill the meter from 0 to 100.
export const EAT_FILL_MS = 20_000;
// Game time from a bush going bare to its berries being back.
export const REGROW_MS = 20 * 60_000;
const heightOf = (thing: { kind: string }) => THING_KINDS[thing.kind]?.height ?? 1;

// Where a thing is: from the map.
export const thingDef = v.object({
  id: v.string(),
  kind: v.string(),
  cells: v.array(v.array(v.number())),
  // The id of the place it is said to be by, set in the map when that is not simply the nearest
  // one (town-hld.42: the copse bush stands a cell nearer the pond).
  near: v.optional(v.string()),
  // The area it is in (areas.ts): a room's id. Absent: out in the town.
  area: v.optional(v.string()),
  // A door: the cell a player arrives on, and the area that cell is in when it is a room.
  to: v.optional(v.array(v.number())),
  leads: v.optional(v.string()),
  // A table in a room: the places for chairs at it, and which way who sits there faces; null: no chair stands there (seating.ts).
  seats: v.optional(v.array(v.union(v.null(), v.object({ x: v.number(), y: v.number(), dx: v.number(), dy: v.number() })))),
});
export type ThingDef = Infer<typeof thingDef>;

// A thing's state in the world. Only bushes that are not full, barrels and ovens that are not empty, fires
// that are lit, felled trees, mined rocks and what has worn have one.
export const thingState = v.object({
  id: v.string(),
  berries: v.optional(v.number()),
  // Game time left until a bare bush regrows.
  bareFor: v.optional(v.number()),
  // It is bare for as long as a hard winter is on (cold.ts).
  frozen: v.optional(v.literal(true)),
  // Units in a barrel or an oven (containers.ts).
  water: v.optional(v.number()),
  flour: v.optional(v.number()),
  // Goods of any other kind in an oven or a fire pit (town-eno.9); `age`: as on a stack (stacks.ts).
  holds: v.optional(v.array(v.object({ kind: v.string(), count: v.number(), age: v.optional(v.number()) }))),
  // What is in salt there (curing.ts), what went in first first.
  curing: v.optional(v.array(v.object({ makes: v.string(), count: v.number(), left: v.number() }))),
  // A fire (fires.ts): the game time for which all the wood in it lasts; absent: it is out.
  burnsFor: v.optional(v.number()),
  // Game time left until a felled tree is a tree again (trees.ts); absent: it stands.
  felledFor: v.optional(v.number()),
  // Game time left until a rock that was mined has ore again (town-beo.6); absent: it has.
  minedFor: v.optional(v.number()),
  // How much of it is used up, in percent (town-beo.5); absent: nothing.
  wear: v.optional(v.number()),
  // Of what takes goods of more than one kind: how worn it is in those of a kind that are less worn than `wear` says, as they
  // were repaired by themselves (upkeep.ts).
  mended: v.optional(v.array(v.object({ kind: v.string(), wear: v.number() }))),
});
export type ThingState = Infer<typeof thingState>;

// What a player is eating: at a bush, `thingId`; a bread, `breadLeft`, the game time left on it;
// another food (foods.ts), `food` too, its kind.
export const eatingValidator = v.object({ thingId: v.optional(v.string()), breadLeft: v.optional(v.number()), food: v.optional(v.string()) });
export type Eating = Infer<typeof eatingValidator>;

// `gone`: the food is no longer there.
export type StopEatingReason = 'full' | 'bare' | 'moved' | 'stopped' | 'talking' | 'gone' | 'collapsed' | 'died';

export function berriesOf(states: Map<string, ThingState>, id: string): number {
  // A bush saved when a full one held more (100, before town-ryd.6) is a full one.
  return Math.min(BUSH_MEAL, states.get(id)?.berries ?? BUSH_MEAL);
}

/** Sets the berries left on a bush: picked or eaten bare, it regrows after REGROW_MS; a full one has no state. */
export function setBerries(states: Map<string, ThingState>, id: string, left: number) {
  if (states.get(id)?.frozen) return;
  if (left <= 1e-6) states.set(id, { id, berries: 0, bareFor: REGROW_MS });
  else if (left < BUSH_MEAL) states.set(id, { id, berries: left });
}

/**
 * The thing of `kind` in the player's area that is within their reach, nearest first; `skip`
 * leaves some out (a bed someone is asleep in). Without a kind, of any of `things`.
 */
export function thingWithinReach(
  things: ThingDef[],
  kind: string | undefined,
  player: { position: Point; inside?: string },
  skip: (thing: ThingDef) => boolean = () => false,
): ThingDef | undefined {
  return things
    .filter((t) => (kind === undefined || t.kind === kind) && t.area === player.inside && withinReach(player.position, t) && !skip(t))
    .sort((a, b) => thingDistance(a, player.position).distance - thingDistance(b, player.position).distance || a.id.localeCompare(b.id))[0];
}

type Sleepers = Pick<Town, 'world' | 'players'> & { readonly things: ThingDef[] };
/**
 * The bed that someone lies down in: the nearest within their reach that is free and that they may sleep in now, of the kind that rests
 * them the most: a house's bed, a lean-to with straw in it, a straw bed. `at`: only that
 * one, by its id, which they were told of. With none, `why`: that one is not within reach, or is not free for them.
 */
export function bedFor({ things, world, players }: Sleepers, who: Actor & { id: string }, at?: string): { bed?: ThingDef; why?: 'none' | 'taken' } {
  const beds = at === undefined ? things : things.filter((t) => t.id === at);
  const sleptIn = new Set([...players()].flatMap((p) => (p.id !== who.id && bedOf(p)) || []));
  for (const kind of BEDS) {
    const bed = thingWithinReach(beds, kind, who, (t) => sleptIn.has(t.id) || !canBeSleptIn(world.placed, t) || !maySleepIn(world, t, who));
    if (bed) return { bed };
  }
  return { why: BEDS.some((kind) => thingWithinReach(beds, kind, who)) ? 'taken' : 'none' };
}

/** What the player can sit at within their reach, nearest first (seating.ts). */
export function seatingWithinReach(things: ThingDef[], player: { position: Point; inside?: string }): ThingDef | undefined {
  // From beside any of its chairs, too.
  const withChairs = things.filter((t) => isSeating(t.kind)).map((t) => ({ ...t, cells: [...t.cells, ...chairsAt(t).map(({ position: { x, y } }) => [x, y])] }));
  const near = thingWithinReach(withChairs.filter((t) => chairsAt(t).length), undefined, player);
  return near && things.find((t) => t.id === near.id);
}

function asPlace(thing: ThingDef): Place {
  return { id: thing.id, name: thing.kind, classId: '', description: '', height: heightOf(thing), blocksSight: false, cells: thing.cells };
}

export function thingRange(thing: ThingDef): number {
  return sightRange(heightOf(thing), thing.cells.length);
}

/** The thing's cell nearest `from`, and the distance to it. */
export function thingDistance(thing: ThingDef, from: Point) {
  return nearestCell(asPlace(thing), from);
}

/** The named place nearest the thing ("by the copse"); none for a thing indoors. */
export function placeBy(thing: Pick<ThingDef, 'cells' | 'near' | 'area'>, places: Place[]): { id: string; name: string } | null {
  if (thing.area) return null;
  const named = thing.near && places.find((p) => p.id === thing.near);
  if (named) return { id: named.id, name: named.name };
  let best: { place: Place; d: number } | null = null;
  for (const place of places) {
    for (const [x, y] of thing.cells) {
      if (best && boxDistance(place.cells, { x, y }) >= best.d) continue;
      const d = nearestCell(place, { x, y }).distance;
      if (!best || d < best.d) best = { place, d };
    }
  }
  return best && { id: best.place.id, name: best.place.name };
}

export type ThingInView = {
  id: string;
  kind: string;
  // A bush: whether it has berries. A bed: whether someone is asleep in it. A door: which way
  // it leads, and so do stairs. A stack: that it lies on the ground. A field: that it is tilled (`states` says more).
  // A barrel: how full it looks. An oven: whether someone bakes there. Open water, a windmill, a stand, a
  // chest and a board have none.
  // A draughts table: whether there is a chair to sit on. A fishing spot: whether someone is fishing there.
  // A tree: whether someone is cutting it down. A stump has none. A fire pit: whether it is lit. Of a kind in TELLERS,
  // what its teller says.
  state?: 'berries' | 'bare' | 'free' | 'taken' | 'in use' | 'one chair free' | 'in' | 'out' | 'up' | 'down' | 'on the ground' | 'tilled' | 'standing' | 'being cut down' | FireWord | BarrelWord | OvenWord | (string & Record<never, never>);
  // What its owner asks for the use of it, and how it has worn (tellers.ts).
  price?: number;
  wear?: WearWord;
  // A counter in reach: what is for sale, wanted and waiting there (counterWords.ts).
  counter?: CounterView;
  // What the merchant sells, to whoever is next to them.
  wares?: TreatOffer[];
  // What `look <thing>` alone says of it (about.ts); only when asked for (`closer`).
  detail?: string;
  // An oven: whether it is lit (contract 0.4.14); a fire pit says so by its `state`.
  fire?: FireWord;
  // A lit fire: how long the wood in it lasts, in words.
  burns?: string;
  // A stack: how many there are, and that in words (`toldTo`).
  count?: number;
  told?: string;
  // A stack of what spoils (town-ryd.6): how it looks.
  freshness?: Freshness;
  // A field (town-ryd.2): whose it is, by name (absent: nobody's), and whether that is the viewer (town-8lk.9); how many
  // cells it has, in view or not, how many are in each state, and each. Its `text` says it all.
  owner?: string;
  mine?: boolean;
  /** A field of another's that I may work as they do (permissions.ts). */
  allowed?: boolean;
  tiles?: number;
  states?: Partial<Record<SoilWord, number>>;
  // `waiting`: how many of them wait for water, and which; and who watered each last: "you" or their name (town-8lk.11).
  waiting?: number;
  plots?: Array<{ x: number; y: number; state: SoilWord; crop?: string; waiting?: boolean; wateredBy?: string }>;
  // What buys (town-3fb.3), told only within reach: the coins it pays for one of each kind, and how
  // many it will still buy today, also in words.
  buys?: Array<{ kind: string; price: number; wants: number; told?: string }>;
  // An oven or a fire pit: the kinds of goods in it, but for its wood (town-eno.9); a CLI that knows of the foods is told.
  holds?: string[];
  // What is used for a fee (town-0jt.3): the coins for a day, and whether they have paid for today.
  rent?: RentView;
  // The books on a bookshelf (town-0jt.2), and which they have bought.
  books?: BookView[];
  // Someone eating at it: "you", their name, or "someone" out of view.
  eatenBy?: string;
  // Someone asleep in it: "you" or their name.
  sleeper?: string;
  // Someone fishing there: "you", their name, or "someone" out of view.
  fisher?: string;
  // Someone cutting it down, as `fisher`.
  chopper?: string;
  // A draughts table: who sits at it, how many chairs are free, and that in words.
  sitters?: string[];
  freeChairs?: number;
  text?: string;
  // A door: the name of where it leads ("the west house", "the town").
  leadsTo?: string;
  distance: number;
  direction: Direction | null;
  nearest: Point;
  near: { id: string; name: string } | null;
  // What can be done there now, as the words after `town`: a verb, or a whole command where the
  // verb alone would be refused ("eat berries", "put oven").
  actions: string[];
  cells: number[][];
};

/**
 * The trees told of, however many there are (town-8lk.2): one that stands, which is the one `chop` would cut, or the
 * nearest; and the nearest that is felled, as a stump.
 */
function treesTold(things: ThingDef[], states: Map<string, ThingState>, viewer: Actor, chopperOf: (thingId: string) => string | undefined): ThingDef[] {
  const nearest = (felled: boolean) =>
    things
      .filter((t) => isTree(t) && t.area === viewer.inside && isFelled(states, t.id) === felled)
      .map((thing) => ({ thing, d: thingDistance(thing, viewer.position).distance }))
      .sort((a, b) => a.d - b.d || a.thing.id.localeCompare(b.thing.id))[0]?.thing;
  const plan = planChop(things, states, viewer, chopperOf);
  const [tree, stump] = [plan.ok ? plan.thing : nearest(false), nearest(true)];
  return [...(tree ? [tree] : []), ...(stump ? [{ ...stump, kind: STUMP }] : [])];
}

const NOTHING_PLACED: ReadonlyMap<string, Placed> = new Map();
const NO_SHELVES: Shelves = new Map();
/** The things `from` can see, nearest first; of the trees, two at most (`treesTold`). */
export function thingsInView(opts: {
  from: Point;
  meId?: string;
  things: ThingDef[];
  states: Map<string, ThingState>;
  places: Place[];
  eaterOf: (thingId: string) => string | undefined;
  nameOf: (playerId: string) => string;
  canSeePlayer: (playerId: string) => boolean;
  // The area the viewer is in (a room's id; absent: the town): only its things are seen.
  inside?: string;
  // Who is asleep in a bed, and the name of an area (for a door); absent: nobody, no name.
  sleeperOf?: (thingId: string) => string | undefined;
  // The game being played at a table, in words; and who sits there, by chair.
  playingAt?: (thingId: string) => string | undefined;
  sittersOf?: (thing: ThingDef) => Array<string | undefined>;
  areaName?: (areaId: string | undefined) => string | undefined;
  // Who put what is in things there (putBy.ts); absent: nobody is told that they can take theirs back.
  putBy?: PutBy;
  // The stacks on the ground (town-ryd.1), what the viewer carries, and whether they can use
  // their hands (not while out cold): which stacks they could grab from now.
  stacks?: Iterable<Stack>;
  carrying?: Carrying;
  // And the tools on their belt (belt.ts), for what a teller says can be done.
  belt?: Carrying[];
  // Whether to tell the `detail` of a thing too, for a closer look at one (about.ts).
  closer?: boolean;
  outCold?: boolean;
  // The viewer's character, whose soil is theirs (town-8lk.9).
  character?: string;
  // The tilled soil (town-ryd.2), and whether the viewer is in a conversation, when it can't be worked.
  soil?: Soil;
  /** Which soil I may work as its owner does; absent: my own. */
  mayWork?: MayWork;
  talking?: boolean;
  /** One of the two is walking over to a talk, when no meal can be begun (town-eno.25). */
  meeting?: boolean;
  // The work the viewer is at.
  doing?: Work;
  // The other players at work on it: two don't water one cell (town-8lk.11).
  farmers?: Iterable<{ farming?: Farming }>;
  // Open water (town-ryd.4, water.ts): its nearest edge in view, and the nearest within reach.
  water?: { inView?: Point; inReach?: Point };
  // Who is making something of what is in an oven or a fire pit (town-ryd.6, town-eno.9).
  makerOf?: (thingId: string) => string | undefined;
  // Who lets whom do what with what is theirs (permissions.ts); absent: no furniture is taken up.
  allowing?: Allowing;
  // Who is fishing at a spot (town-8lk.1).
  fisherOf?: (thingId: string) => string | undefined;
  // Who is cutting a tree down (town-8lk.2).
  chopperOf?: (thingId: string) => string | undefined;
  // What has been bought today (town-3fb.3); absent: nothing.
  bought?: Bought;
  // What characters have on counters (counters.ts); absent: nothing.
  counters?: Shelves;
  // A hard winter is on (cold.ts): nobody fishes, sows or waters.
  frozen?: boolean;
  // The visiting merchant (merchant.ts); absent: they are not there.
  merchant?: Merchant;
  // Whose what is let is, and what they pay to use it (rents.ts; absent: the town's, unpaid), and the coins they have for it.
  lettingOf?: LettingOf;
  coins?: number;
  // The books they have bought (books.ts).
  booksBought?: string[];
  // What players have put up (placed.ts); absent: nothing.
  placed?: ReadonlyMap<string, Placed>;
  // What they can do of their debts next to the board (epic town-g8u): pay, collect.
  debtActions?: string[];
  // The viewer's CLI names what is eaten (town-ryd.6), so the action on a bush is "eat berries".
  namesFood?: boolean;
  // The contract of the viewer's CLI, for what an older one has no word for (town-eno.9): picking berries, and the
  // foods made besides bread and cooked fish. Absent: it is told of none.
  contract?: string;
}): ThingInView[] {
  const out: ThingInView[] = [];
  const viewer = { position: opts.from, inside: opts.inside, carrying: opts.carrying, belt: opts.belt, ...(opts.character === undefined ? {} : { human: opts.character }) };
  const stacks = new Map([...(opts.stacks ?? [])].map((s) => [s.id, s]));
  const lying = [...stacks.values()].map((s): ThingDef => ({ id: s.id, kind: s.kind, cells: [[s.x, s.y]], area: s.area }));
  // Water's edge is told once, however long it is, and only where it is in view (water.ts).
  const edge = opts.water?.inView;
  const water: ThingDef[] = edge ? [{ id: `${WATER}:${edge.x},${edge.y}`, kind: WATER, cells: [[edge.x, edge.y]] }] : [];
  // Their hands, and whether they could start on something that takes time.
  const hands = !opts.outCold;
  const placed = opts.placed ?? NOTHING_PLACED;
  const free = hands && !opts.talking;
  const bought = opts.bought ?? boughtToday(undefined, undefined);
  const lettingOf = opts.lettingOf ?? lettingTo({}, undefined);
  const feeDue = dueOf(lettingOf);
  const knowsFoods = knows(opts.contract, FOODS_CONTRACT);
  const isTaken = (container: string, kind: string) => knowsTaken(opts.contract, container, kind);
  // A building site takes some of the same, so that what is put has to say into which: for a CLI that is told of sites.
  const put = planPut(opts.things, opts.states, viewer, undefined, undefined, isTaken, kindFor(opts.contract, BUILDING_SITE) ? opts.placed : undefined, feeDue);
  // What could be made there now: each by name, and for an older CLI the one food it knows, by the verb alone.
  const makeHere = (verb: 'bake' | 'cook', thing: ThingDef) => {
    const foods = foodsMade(verb === 'bake' ? 'baking' : 'cooking', (kind) => knowsStack(opts.contract, kind));
    const can = free ? foods.filter((makes) => planMake(makes, [thing], opts.states, viewer, (id) => opts.makerOf?.(id), feeDue).ok) : [];
    return knowsFoods ? can.map((makes) => `${verb} ${askedAs(makes, viewer.carrying?.kind)}`) : can.length ? [verb] : [];
  };
  // Berries picked already are what "eat berries" eats, so the bush is offered by its own name.
  const picked = knowsFoods && (opts.carrying?.kind === BERRIES || stacksInReach(stacks.values(), viewer).some((s) => s.kind === BERRIES));
  const goodsHere = (thing: ThingDef) => (knowsFoods ? { holds: goodsIn(opts.states, thing, opts.contract) } : {});
  const putHere = (thing: ThingDef) =>
    hands && planPut([thing], opts.states, viewer, undefined, undefined, isTaken, undefined, feeDue).ok ? [!put.ok && put.reason === 'which' ? `put ${kindName(opts.contract, thing.kind)}` : 'put'] : [];
  const chopperOf = opts.chopperOf ?? (() => undefined);
  // Of a table in a house or a chair at one: whether anyone sits there.
  const satOn = new Set(opts.things.filter((t) => t.kind === TABLE).flatMap((t) => (opts.sittersOf?.(t) ?? []).flatMap((id, chair) => { const at = id && chairAt(t, chair)?.position; return at ? [t.id, `${at.x},${at.y}`] : []; })));
  const isSatOn = ({ id, cells }: ThingDef) => satOn.has(id) || cells.some(([x, y]) => satOn.has(`${x},${y}`));
  for (const thing of [...opts.things.filter((t) => !isTree(t)), ...treesTold(opts.things, opts.states, viewer, chopperOf), ...lying, ...water]) {
    if (thing.area !== opts.inside) continue;
    const { cell, distance: d } = thingDistance(thing, opts.from);
    if (thing.kind !== WATER && !(d <= thingRange(thing))) continue;
    const told = (id: string) => (id === opts.meId ? 'you' : opts.canSeePlayer(id) ? opts.nameOf(id) : 'someone');
    const who = (id: string | undefined) => (id === undefined ? undefined : told(id));
    const tellingOf = (it: ThingDef) => ({ viewer: { ...viewer, coins: opts.coins }, states: opts.states, placed, lettingOf, sleeperOf: opts.sleeperOf, counters: opts.counters ?? NO_SHELVES, merchant: opts.merchant, contract: opts.contract, inReach: withinReach(opts.from, it), hands, free, feeDue, who: told });
    // How it has worn, and to repair it (town-beo.5, town-b4k.10): for a CLI that can, which is one that is told of the stove as such.
    // A better bed or chest is one like any other to an older CLI (toldKinds.ts).
    const asTold = (it: ThingDef): ThingDef => (isFurniture(it.kind) ? { ...it, kind: kindName(opts.contract, it.kind) } : it);
    const upkeepOf = (it: ThingDef): ReturnType<typeof tellUpkeep> => (kindFor(opts.contract, STOVE) === STOVE ? tellUpkeep(it, tellingOf(it)) : { actions: [] });
    let own: Pick<ThingInView, 'state' | 'fire' | 'burns' | 'holds' | 'count' | 'told' | 'freshness' | 'buys' | 'rent' | 'books' | 'eatenBy' | 'sleeper' | 'fisher' | 'chopper' | 'sitters' | 'freeChairs' | 'text' | 'leadsTo' | 'price' | 'wares' | 'wear' | 'counter' | 'detail' | 'actions'>;
    const stack = stacks.get(thing.id);
    if (stack) {
      const canGrab = hands && planGrab([stack], viewer, stack.kind).ok;
      // With a free place on the belt, `grab` hangs it there.
      const canSwap = hands && isTool(stack.kind) && (viewer.belt?.length ?? 0) >= BELT && knows(opts.contract, SWAP_CONTRACT);
      const canEat = hands && !opts.meeting && isFood(stack.kind) && withinReach(opts.from, thing);
      const looks = freshness(stack);
      own = {
        state: 'on the ground',
        count: stack.count,
        ...toldTo(opts.contract, stack),
        ...carriesTo(opts.contract, stack.kind),
        ...(looks ? { freshness: looks } : {}),
        ...(isTool(stack.kind) ? { text: toolDoes(stack.kind) } : {}),
        actions: [...(canGrab ? ['grab'] : []), ...(canSwap ? waysToEquip(viewer, stack.kind, { arms: false, near: [], stores: new Map(), stacks: [stack] }) : []), ...(canEat ? [`eat ${stack.kind}`] : [])],
      };
    } else if (thing.kind === WATER) {
      own = { actions: hands && opts.water?.inReach && planFill(opts.states, viewer, {}).ok ? ['grab'] : [] };
    } else if (thing.kind === BARREL) {
      const canFill = hands && planFill(opts.states, viewer, waterSource([thing], opts.states, viewer, undefined)).ok;
      own = { state: barrelWord(opts.states, thing.id), actions: [...(canFill ? ['grab'] : []), ...putHere(thing)] };
    } else if (thing.kind === OVEN) {
      const { actions, ...upkeep } = upkeepOf(thing);
      own = { state: ovenWord(opts.states, thing.id, !!opts.makerOf?.(thing.id), opts.contract), ...fireShown(opts.states, thing), ...goodsHere(thing), ...upkeep, actions: [...putHere(thing), ...makeHere('bake', thing), ...actions] };
    } else if (thing.kind === FIRE_PIT || thing.kind === STOVE || thing.kind === FIREPLACE) {
      const { fire, burns } = fireShown(opts.states, thing);
      const { actions, ...upkeep } = thing.kind === STOVE ? upkeepOf(thing) : { actions: [] };
      own = { state: fire, ...(burns ? { burns } : {}), ...goodsHere(thing), ...upkeep, actions: [...putHere(thing), ...makeHere('cook', thing), ...actions] };
    } else if (thing.kind === WINDMILL) {
      own = { actions: free && planMill([thing], viewer, feeDue, opts.states).ok ? ['mill'] : [] };
    } else if (thing.kind === FISHING_SPOT) {
      const fisher = opts.fisherOf?.(thing.id);
      own = {
        state: opts.frozen ? 'frozen' : fisher ? 'in use' : 'free',
        ...(opts.frozen ? { text: 'The lake is frozen until the hard winter is over.' } : {}),
        ...(fisher ? { fisher: who(fisher) } : {}),
        actions: free && !opts.frozen && planFish([thing], viewer, () => fisher).ok ? ['fish'] : [],
      };
    } else if (thing.kind === TREE) {
      const chopper = chopperOf(thing.id);
      own = {
        state: chopper ? 'being cut down' : 'standing',
        ...(chopper ? { chopper: who(chopper) } : {}),
        actions: free && !chopper && withinReach(opts.from, thing) ? ['chop'] : [],
      };
    } else if (thing.kind === STUMP) {
      own = { actions: [] };
    } else if (isBuyer(thing.kind)) {
      own = {
        ...(withinReach(opts.from, thing) ? { buys: offers(bought, thing.kind, (kind) => knowsStack(opts.contract, kind)).map((b) => ({ ...b, ...toldTo(opts.contract, { kind: b.kind, count: b.wants }), ...carriesTo(opts.contract, b.kind) })) } : {}),
        actions: hands && planSell([thing], bought, viewer).ok ? ['sell'] : [],
      };
    } else if (isStore(thing.kind)) {
      // Never what is in it, nor that it is full or empty: that is told by looking into it, next to it.
      const { carrying } = viewer;
      own = {
        ...ownedText(placed, asTold(thing), viewer, opts.contract),
        actions: hands && withinReach(opts.from, thing) && mayUse(placed, thing, viewer) ? ['store', ...(carrying && storeHolds(thing.kind, carrying.kind) ? ['deposit'] : []), 'withdraw'] : [],
      };
    } else if (thing.kind === BOOKSHELF) {
      const reader = { ...viewer, coins: opts.coins, books: opts.booksBought };
      const books = booksView(reader);
      own = { books, text: shelfText(books), actions: hands ? bookActions(thing, reader) : [] };
    } else if (isReadable(thing.kind)) {
      // What is on it is told by reading it, next to it.
      own = { actions: hands && withinReach(opts.from, thing) ? ['read', ...(thing.kind === BOARD && knows(opts.contract, NOTICES_CONTRACT) ? ['notice'] : []), ...(opts.debtActions ?? [])] : [] };
    } else if (isBed(thing.kind)) {
      const sleeper = opts.sleeperOf?.(thing.id);
      const letting = lettingOf(thing);
      // A CLI from before houses is not told whose it is: one that is no use to them, slept in or paid for, is taken to it.
      const shut = !knows(opts.contract, HOMES_CONTRACT) && !maySleepBy(letting) && (letting?.price === undefined || letting.taken);
      own = { state: sleeper || shut ? 'taken' : 'free', ...(sleeper ? { sleeper: who(sleeper) } : {}), ...(letting ? {} : ownedText(placed, asTold(thing), viewer, opts.contract)), actions: sleeper || !maySleepBy(letting) ? [] : ['sleep'] };
    } else if (isSeating(thing.kind)) {
      const row = SEATING_KINDS[thing.kind];
      const chairs = opts.sittersOf?.(thing) ?? row.chairs(thing).map(() => undefined);
      const seated = chairs.filter((id): id is string => id !== undefined);
      // "you" first.
      const sitters = seated.map((id) => who(id)!).sort((a, b) => Number(b === 'you') - Number(a === 'you'));
      const free = freeChairs(thing, chairs, opts.from).length;
      const isLaid = thing.kind === TABLE;
      const canSit = free > 0 && hands && !seated.includes(opts.meId ?? '') && (!isLaid || (knows(opts.contract, row.contract) && !!seatingWithinReach([thing], viewer)));
      own = {
        ...(free + seated.length ? { state: seated.length === 0 ? 'free' : free === 1 ? 'one chair free' : free ? `${free} chairs free` : 'taken' } : {}),
        ...(sitters.length ? { sitters } : {}),
        freeChairs: free,
        text: opts.playingAt?.(thing.id) ?? (isLaid ? `${whoseText(placed, thing, viewer).text ?? 'A table.'} ${capital(row.text(sitters, free))}. ${foodText(opts.states, thing)}` : row.text(sitters, free)),
        actions: [...(canSit ? ['sit'] : []), ...(isLaid ? [...putHere(thing), ...(hands && !opts.meeting && withinReach(opts.from, thing) ? tableFood(opts.states, thing).map(({ kind }) => `eat ${kind}`) : [])] : [])],
      };
    } else if (thing.kind === DOOR) {
      const leadsTo = opts.areaName?.(thing.leads);
      own = { state: thing.area ? 'out' : 'in', ...(leadsTo ? { leadsTo } : {}), actions: ['door'] };
    } else if (thing.kind === STAIRS) {
      // An older CLI is told that they are a door, into the other floor.
      const isDoor = kindFor(opts.contract, STAIRS) === DOOR;
      const leadsTo = opts.areaName?.(thing.leads);
      own = { state: isDoor ? 'in' : isUpstairs(thing.leads) ? 'up' : 'down', ...(leadsTo ? { leadsTo } : {}), actions: [isDoor ? 'door' : 'stairs'] };
    } else if (thing.kind === BERRY_BUSH) {
      const berries = berriesOf(opts.states, thing.id) > 0;
      const eater = opts.eaterOf(thing.id);
      const eatenBy = who(eater);
      own = {
        state: berries ? 'berries' : 'bare',
        ...(opts.states.get(thing.id)?.frozen ? { text: 'It has no berries until the hard winter is over.' } : {}),
        ...(eatenBy ? { eatenBy } : {}),
        actions: [
          ...(berries && (eater === undefined || eater === opts.meId) ? [opts.namesFood ? (picked ? 'eat berry bush' : 'eat berries') : 'eat'] : []),
          ...(knowsFoods && hands && planPick([thing], opts.states, viewer, () => (eater === opts.meId ? undefined : eater)).ok ? ['pick'] : []),
        ],
      };
    } else if (Object.hasOwn(TELLERS, thing.kind)) {
      const { detail, actions = [], ...looks } = TELLERS[thing.kind](thing, tellingOf(thing));
      own = { ...looks, ...(opts.closer && detail ? { detail } : {}), actions };
    } else {
      // A map can have a kind that this server does not know yet, or tells nothing of.
      continue;
    }
    // What they put in there themselves, which they can always take out again; and of a thing of theirs, all that is in it.
    const { putBy } = opts;
    if (putBy && hands && knows(opts.contract, SAWMILL_CONTRACT)) {
      const back = goodsIn(opts.states, thing, opts.contract).filter((kind) => planTakeBack([thing], opts.states, putBy, viewer, kind, undefined, (t) => mayEmpty(placed, t, viewer)).ok);
      own = { ...own, actions: [...own.actions, ...back.map((kind) => `grab ${kind}`)] };
    }
    // Furniture that has worn. The town's own never does.
    if (!stack && isFurniture(thing.kind) && placed.has(thing.id)) {
      const { actions, wear } = upkeepOf(thing);
      own = { ...own, ...(wear ? { wear } : {}), actions: [...own.actions, ...actions] };
    }
    // A chest and a table are taken up empty, and what is in it is not told here. What another brought is taken out as it is.
    const takes = opts.allowing && takesUp({ ...opts.allowing, placed }, thing, viewer);
    if (!stack && hands && knows(opts.contract, FURNITURE_CONTRACT) && knowsStack(opts.contract, thing.kind) && takes && (takes === 'board' || (!isStore(thing.kind) && !viewer.carrying)) && withinReach(opts.from, thing) && !opts.sleeperOf?.(thing.id) && !lettingOf(thing)?.taken && !isSatOn(thing) && !tableFood(opts.states, thing).length) {
      const keptFor = takes === 'board' ? ownerOf(placed, thing)!.name : undefined;
      own = { ...own, ...(keptFor === undefined ? {} : { keptFor, text: [own.text, mayTakeOutText(thing.kind, keptFor)].filter(Boolean).join(' ') }), actions: [...own.actions, `grab ${thing.kind}`] };
    }
    const letting = lettingOf(thing);
    if (letting) {
      // Whose it is, and what they ask, is told to a CLI that can ask it; what is to be paid, to any that can pay (town-r1r.4).
      const { rent, ...whose } = lettingView(asTold(thing).kind, letting);
      const asks = knows(opts.contract, SAWMILL_CONTRACT);
      const does = [...(hands && planRent([thing], lettingOf, { ...viewer, coins: opts.coins }, opts.sleeperOf).ok ? ['rent'] : []), ...(asks && hands && planPrice([thing], lettingOf, viewer).ok ? ['price'] : [])];
      own = { ...own, ...(rent ? { rent } : {}), ...(asks ? { ...whose, ...(whose.text ? { text: (isByNight(thing.kind) ? [whose.text, own.text] : [own.text, whose.text]).filter(Boolean).join(' ') } : {}) } : {}), actions: [...own.actions, ...does] };
    }
    out.push({
      id: thing.id,
      kind: thing.kind,
      ...own,
      distance: Math.round(d * 100) / 100,
      direction: compassDirection(opts.from, cell),
      nearest: cell,
      near: placeBy(thing, opts.places),
      cells: thing.cells,
    });
  }
  // Each field once, not cell by cell. An action is offered when the player could do it now, so not one they are at already.
  const soil: Soil = opts.soil ?? new Soil();
  const crops = Object.keys(CROPS).filter((crop) => knowsStack(opts.contract, crop));
  // Each crop by name, as `bake` names foods; for an older CLI, whose crop is wheat, the verb alone.
  const asCommands = (action: string) => (action === 'plant' && knows(opts.contract, FIELDS_CONTRACT) ? plantActions(crops) : [action]);
  const work = free && Object.entries({
    ...(opts.doing === 'planting' || opts.frozen ? {} : { plant: planSow(soil, viewer, opts.mayWork) }),
    ...(opts.doing === 'harvesting' ? {} : { harvest: planReap(soil, viewer, opts.mayWork) }),
    ...(opts.doing === 'watering' || opts.frozen ? {} : { water: planWater(soil, viewer, opts.farmers ?? []) }),
  });
  for (const field of fieldsInView(soil, viewer)) {
    const { id, owner, plots } = field;
    const waiting = plots.filter((p) => waits(p.cell)).length;
    const cells = plots.map((p) => [p.x, p.y]);
    const { cell, distance: d } = nearestCell({ cells }, opts.from);
    const words = plots.map((p) => soilWord(p.cell));
    const states = countWords(words);
    const mine = isOwn({ owner }, viewer);
    const allowed = !mine && !!opts.mayWork?.({ owner });
    out.push({
      id,
      kind: SOIL,
      state: 'tilled',
      ...(owner ? { owner: owner.name } : {}),
      mine,
      ...(allowed ? { allowed } : {}),
      tiles: plots.length,
      states,
      ...(waiting ? { waiting } : {}),
      text: `${fieldText(field, viewer)}${allowed ? MAY_WORK : ''}`,
      distance: Math.round(d * 100) / 100,
      direction: compassDirection(opts.from, cell),
      nearest: cell,
      near: placeBy({ cells }, opts.places),
      actions: work ? work.flatMap(([action, plan]) => (plan.ok && plan.field === field ? asCommands(action) : [])) : [],
      cells,
      plots: plots.map(({ x, y, cell }, i) => ({
        x,
        y,
        state: words[i],
        ...(!isBare(cell) ? { crop: cropOf(cell) } : {}),
        ...(waits(cell) ? { waiting: true } : {}),
        ...('by' in cell && cell.by ? { wateredBy: doneBy(cell.by, viewer) } : {}),
      })),
    });
  }
  out.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return out;
}

// What someone may look for in fields of their own, or that they may work, by the name that a refusal points to it with and `move` walks to it by:
// the states of a cell that is it, and how one is told.
const SOIL_SPOTS: Record<string, { one: string; states: SoilWord[] }> = {
  'bare soil': { one: 'bare soil', states: ['bare', 'growing over'] },
  'ripe crop': { one: 'a ripe crop', states: ['ripe'] },
};
/** The nearest cell of it to someone, among what they see; `cells`: all of it in that field; `one`: how it is told. */
export function nearestSpot(inView: ThingInView[], from: Point, spot: string) {
  const { one, states } = SOIL_SPOTS[spot];
  return inView
    .filter((t) => t.mine || t.allowed)
    .flatMap((t) => {
      const cells = (t.plots ?? []).filter((p) => states.includes(p.state)).map((p) => [p.x, p.y]);
      return cells.length ? [{ id: t.id, kind: spot, one, cells, near: t.near, ...nearestCell({ cells }, from) }] : [];
    })
    .sort((a, b) => a.distance - b.distance || a.cell.y - b.cell.y || a.cell.x - b.cell.x)[0];
}
/** Is `query` something looked for in the fields one may work ("bare soil", "a ripe crop")? Returns its name. */
export const spotOf = (query: string) => Object.keys(SOIL_SPOTS).find((spot) => spot === bareName(query));

/** A field as a CLI on `contract` knows it: from before soil belonged to anyone, or before each stage had its word. Any other thing as it is. */
export function fieldFor(t: ThingInView, contract: string | undefined): ThingInView {
  if (t.kind !== SOIL || knows(contract, FIELDS_CONTRACT)) return t;
  const { owner: _owner, mine: _mine, text: _text, waiting: _waiting, plots = [], actions, ...more } = t;
  const field = { ...more, actions: actions.filter((a) => a !== 'water'), plots: plots.map(({ x, y, state, crop }) => ({ x, y, state, ...(crop && knowsStack(contract, crop) ? { crop } : {}) })) };
  return inWordsBefore(field, knows(contract, COINS_CONTRACT) ? BEFORE_FIELDS : BEFORE_STAGES);
}

/** "the berry bush by the copse"; the windmill and a building are places of their own: "the windmill", "Odile's house" */
export const theThing = (t: Pick<ThingInView, 'kind' | 'near'> & { id?: string }, contract?: string) =>
  t.near && (t.kind === WINDMILL || t.near.id === t.id) ? t.near.name : `the ${kindName(contract, t.kind)}${t.near ? ` by ${t.near.name}` : ''}`;

/**
 * "a berry bush 4 cells north-west, by the copse"; "a stack of 12 wheat 3 cells north, by the mill";
 * "water 3 cells east, by the pond"; "the windmill 6 cells north". To a CLI that knows the ground: "a berry bush at (30, 16)".
 */
export function describeThing(t: ThingInView, contract: string | undefined): string {
  const itself = t.kind === WINDMILL && t.near;
  const what = itself ? theThing(t) : t.kind === WATER ? t.kind : isStackKind(t.kind) && !isFurniture(t.kind) ? pileTold({ kind: t.kind, count: t.count ?? 0 }) : aThing(kindName(contract, t.kind));
  return `${what} ${whereTold(contract, itself ? { ...t, near: null } : t)}`;
}

const bareName = (query: string) => query.trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/\s+/g, ' ');
/** Is `query` a kind of thing ("berry bush", "the berry bushes", "bed", "the door")? Returns the kind. */
export const kindOf = (query: string): string | null => kindsOf(query)[0] ?? null;
/** All that it may mean: the draughts table is called a table, as a piece of furniture is. */
export function kindsOf(query: string): string[] {
  const q = bareName(query);
  return Object.keys(THING_KINDS).filter((kind) => THING_KINDS[kind].names.includes(q));
}
