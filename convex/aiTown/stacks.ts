// Carrying (town-ryd.1): a player carries one stack of one kind of thing in their arms, seen by
// others; there is no unseen inventory. A stack is a number of one kind, and it is either in one
// player's arms (`player.carrying`) or on one tile (`world.stacks`). A tile holds one stack. A
// stack on a tile blocks nobody, belongs to nobody, and is a smart object like a berry bush
// (town-a4x.3): known by its kind, showing how many there are, offering `grab`. Unlike a bush it
// is made and unmade while the town runs.
//
// `grab` takes from the stack within reach into the arms; `drop` puts what is carried on the tile
// the player stands on. Both take no time. A player who faints, falls asleep, dies or leaves the town
// drops their stack where they are (`settle`).
//
// Water is carried in buckets, one in each hand, and is the one kind that cannot lie on the ground
// (town-ryd.4): dropped, it is tipped out and gone. Where it comes from and goes is containers.ts.
//
// Food keeps for a time and then spoils (town-ryd.6), and so does raw fish (town-8lk.1). How long is in its row, in a
// room and out in the town. A stack has one age, which runs faster out in the town; put together,
// stacks have the average of their ages, by how many are in each (town-8lk.8).
//
// The rules here work on plain data, so the engine (the inputs `grab` and `drop`) and the player
// API (which answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import { FIELDS_CONTRACT, FIRE_CONTRACT, FISHING_CONTRACT, FOODS_CONTRACT, FURNITURE_CONTRACT, MERCHANT_CONTRACT, NUTRITION_CONTRACT, SAWMILL_CONTRACT, SMITHY_CONTRACT, TOOLS_CONTRACT, WOOD_CONTRACT, knows, BETTER_FURNITURE_CONTRACT } from '../contract';
import { DAY_MS } from './clock';
import { NoRoom, Taking, offBelt, roomFor, setBelt, take, taking } from './belt';
import { FURNITURE, isBetter, isFurniture } from './furniture';
import { aThing } from './names';
import { carriesTo } from './nutrients';
import { TOOLS, isTool } from './tools';
import { CANDY_CANE, CHOCOLATE, LOLLIPOP, POT_OF_TEA, ROCK_CANDY, WRAPPED_GIFT } from './treats';
import { WearWord, wearWord } from './wear';

// Every kind of stack: how many fit in the arms or on a tile, and the names players may call it
// by. `spills`: it can't lie on the ground. `keepsMs`: the game time it lasts in a room (and in a store), and
// `keepsOutdoorsMs` out in the town; absent, it never spoils.
// `tradeable`: players can trade it with each other (trades.ts); absent, they can't. `contract`: the first that
// is told of it; absent, it came with carrying itself. A new kind is a row here and its line in the player API's EFFECTS.
export const WATER = 'water';
export const BREAD = 'bread';
// Goods, not food (town-8lk.1): caught at a fishing spot (fishing.ts).
export const RAW_FISH = 'raw fish';
// Food (town-8lk.4): raw fish cooked at a fire pit (recipes.ts).
export const COOKED_FISH = 'cooked fish';
// Goods too (town-8lk.2): what a felled tree leaves (chopping.ts).
export const WOOD = 'wood';
// Picked off a bush (town-eno.9; bushes.ts). Eaten there, they are no goods.
export const BERRIES = 'berries';
// The foods made of more than one thing or of what is grown (town-eno.9; recipes.ts, foods.ts).
export const BAKED_POTATO = 'baked potato';
export const PUMPKIN_SOUP = 'pumpkin soup';
export const FISH_STEW = 'fish stew';
export const FISH_TACOS = 'fish tacos';
export const BLUEBERRY_MUFFIN = 'blueberry muffin';
export const PUMPKIN_PIE = 'pumpkin pie';
// Raw fish still, gutted with a knife (town-beo.8): it keeps three times as long.
export const GUTTED_FISH = 'gutted fish';
// What gets people through a winter (town-0jt.7): two crops more, salt, which the merchant brings (merchant.ts), what is made of them, and what salt keeps (curing.ts).
export const BEANS = 'beans';
export const CABBAGE = 'cabbage';
export const SALT = 'salt';
export const BEAN_HOTPOT = 'bean hotpot';
export const SALTED_FISH = 'salted fish';
export const PICKLED_CABBAGE = 'pickled cabbage';
type StackKind = {
  limit: number;
  names: string[];
  spills?: true;
  tradeable?: true;
  contract?: string;
} & ({ keepsMs: number; keepsOutdoorsMs: number } | { keepsMs?: undefined; keepsOutdoorsMs?: undefined });
/** How long it keeps, in town days: in a room, and out in the town. Nothing keeps under 2 there (town-eno.9). */
const keeps = (indoors: number, outdoors: number) => ({ keepsMs: indoors * DAY_MS, keepsOutdoorsMs: outdoors * DAY_MS });
export const STACK_KINDS: Record<string, StackKind> = {
  wheat: { limit: 25, names: ['wheat'], tradeable: true },
  flour: { limit: 25, names: ['flour'], tradeable: true },
  [BREAD]: { limit: 5, names: ['bread', 'loaf', 'loaves'], ...keeps(7, 2), tradeable: true },
  [RAW_FISH]: { limit: 5, names: [RAW_FISH, 'fish'], ...keeps(2, 2), tradeable: true, contract: FISHING_CONTRACT },
  [COOKED_FISH]: { limit: 5, names: [COOKED_FISH], ...keeps(4, 2), tradeable: true, contract: FIRE_CONTRACT },
  [WOOD]: { limit: 15, names: [WOOD, 'log', 'logs'], tradeable: true, contract: WOOD_CONTRACT },
  potato: { limit: 25, names: ['potato', 'potatoes'], tradeable: true, contract: FIELDS_CONTRACT },
  pumpkin: { limit: 25, names: ['pumpkin', 'pumpkins'], tradeable: true, contract: FIELDS_CONTRACT },
  [BERRIES]: { limit: 10, names: [BERRIES, 'berry'], ...keeps(3, 2), tradeable: true, contract: FOODS_CONTRACT },
  [BAKED_POTATO]: { limit: 5, names: [BAKED_POTATO, 'baked potatoes'], ...keeps(4, 2), tradeable: true, contract: FOODS_CONTRACT },
  [PUMPKIN_SOUP]: { limit: 5, names: [PUMPKIN_SOUP, 'pumpkin soups', 'soup'], ...keeps(3, 2), tradeable: true, contract: FOODS_CONTRACT },
  [FISH_STEW]: { limit: 5, names: [FISH_STEW, 'fish stews', 'stew'], ...keeps(5, 2), tradeable: true, contract: FOODS_CONTRACT },
  [FISH_TACOS]: { limit: 5, names: [FISH_TACOS, 'fish taco', 'tacos', 'taco'], ...keeps(3, 2), tradeable: true, contract: FOODS_CONTRACT },
  [BLUEBERRY_MUFFIN]: { limit: 5, names: [BLUEBERRY_MUFFIN, 'blueberry muffins', 'muffin', 'muffins'], ...keeps(7, 2), tradeable: true, contract: FOODS_CONTRACT },
  [PUMPKIN_PIE]: { limit: 5, names: [PUMPKIN_PIE, 'pumpkin pies', 'pie', 'pies'], ...keeps(10, 3), tradeable: true, contract: FOODS_CONTRACT },
  [GUTTED_FISH]: { limit: 5, names: [GUTTED_FISH], ...keeps(6, 6), tradeable: true, contract: SMITHY_CONTRACT },
  // Dried beans keep as grain does, and cabbage as what else grows.
  [BEANS]: { limit: 25, names: [BEANS, 'bean'], tradeable: true, contract: NUTRITION_CONTRACT },
  [CABBAGE]: { limit: 25, names: [CABBAGE, 'cabbages'], tradeable: true, contract: NUTRITION_CONTRACT },
  [SALT]: { limit: 25, names: [SALT], tradeable: true, contract: NUTRITION_CONTRACT },
  // It covers everything, so it has to be cooked again and again.
  [BEAN_HOTPOT]: { limit: 5, names: [BEAN_HOTPOT, 'bean hotpots', 'hotpot', 'hotpots'], ...keeps(3, 2), tradeable: true, contract: NUTRITION_CONTRACT },
  [SALTED_FISH]: { limit: 5, names: [SALTED_FISH], tradeable: true, contract: NUTRITION_CONTRACT },
  [PICKLED_CABBAGE]: { limit: 5, names: [PICKLED_CABBAGE, 'pickles', 'pickled cabbages'], tradeable: true, contract: NUTRITION_CONTRACT },
  // Out of the rocks, and what is made of it (epics town-beo and town-r1r). Scrap is what is left of a broken tool.
  'copper ore': { limit: 10, names: ['copper ore'], tradeable: true, contract: SMITHY_CONTRACT },
  copper: { limit: 10, names: ['copper', 'copper bar', 'copper bars'], tradeable: true, contract: SMITHY_CONTRACT },
  'copper scrap': { limit: 10, names: ['copper scrap'], tradeable: true, contract: SMITHY_CONTRACT },
  'copper blade': { limit: 1, names: ['copper blade', 'copper blades'], tradeable: true, contract: SMITHY_CONTRACT },
  nails: { limit: 50, names: ['nails', 'nail'], tradeable: true, contract: SMITHY_CONTRACT },
  plank: { limit: 15, names: ['plank', 'planks'], tradeable: true, contract: SAWMILL_CONTRACT },
  'iron ore': { limit: 10, names: ['iron ore'], tradeable: true, contract: SAWMILL_CONTRACT },
  iron: { limit: 10, names: ['iron', 'iron bar', 'iron bars'], tradeable: true, contract: SAWMILL_CONTRACT },
  'iron scrap': { limit: 10, names: ['iron scrap'], tradeable: true, contract: SAWMILL_CONTRACT },
  // A tool fills the arms, and a tile: no two of them are alike, for each has its own wear (tools.ts).
  ...Object.fromEntries(Object.entries(TOOLS).map(([kind, { since }]) => [kind, { limit: 1, names: [kind, `${kind}s`.replace(/fes$/, 'ves')], tradeable: true as const, contract: since }])),
  // So does a piece of furniture (furniture.ts).
  ...Object.fromEntries(Object.entries(FURNITURE).map(([kind, { names }]) => [kind, { limit: 1, names, tradeable: true as const, contract: isBetter(kind) ? BETTER_FURNITURE_CONTRACT : FURNITURE_CONTRACT }])),
  // What the visiting merchant brings (treats.ts), and nobody makes.
  [ROCK_CANDY]: { limit: 10, names: [ROCK_CANDY, 'rock candies'], tradeable: true, contract: MERCHANT_CONTRACT },
  [LOLLIPOP]: { limit: 10, names: [LOLLIPOP, 'lollipops', 'lolly', 'lollies'], tradeable: true, contract: MERCHANT_CONTRACT },
  [CHOCOLATE]: { limit: 10, names: [CHOCOLATE, 'chocolates'], tradeable: true, contract: MERCHANT_CONTRACT },
  [CANDY_CANE]: { limit: 10, names: [CANDY_CANE, 'candy canes'], tradeable: true, contract: MERCHANT_CONTRACT },
  [POT_OF_TEA]: { limit: 2, names: [POT_OF_TEA, 'pots of tea', 'tea', 'teapot'], tradeable: true, contract: MERCHANT_CONTRACT },
  [WRAPPED_GIFT]: { limit: 5, names: [WRAPPED_GIFT, 'wrapped gifts', 'gift', 'gifts', 'present'], tradeable: true, contract: MERCHANT_CONTRACT },
  // One unit is a bucket, one in each hand.
  [WATER]: { limit: 2, names: ['water'], spills: true },
};
/** It is stale from this share of the time it keeps. */
export const STALE_FROM = 0.75;
export const isStackKind = (kind: string) => Object.prototype.hasOwnProperty.call(STACK_KINDS, kind);
export const stackLimit = (kind: string) => STACK_KINDS[kind]?.limit ?? 0;
export const spills = (kind: string) => !!STACK_KINDS[kind]?.spills;
export const tradeable = (kind: string) => !!STACK_KINDS[kind]?.tradeable;
/** Whether a CLI is told of a kind of stack: any that came with carrying itself, and a later one if it knows it. */
export const knowsStack = (contract: string | undefined, kind: string) => {
  const since = STACK_KINDS[kind]?.contract;
  return !since || knows(contract, since);
};

// Of furniture that was repaired in part: as in the state of a thing (things.ts), which it is while it is placed.
const mendedValidator = v.optional(v.array(v.object({ kind: v.string(), wear: v.number() })));

// A stack on a tile. Its id is its tile's, since a tile holds one stack.
export const stackValidator = v.object({
  id: v.string(),
  kind: v.string(),
  count: v.number(),
  x: v.number(),
  y: v.number(),
  // The room it is in (an area's id); absent: out in the town.
  area: v.optional(v.string()),
  // Of a kind that spoils: its age, as game time in a room. Absent: just made.
  age: v.optional(v.number()),
  // Of a tool or a piece of furniture: how much of it is used up, in percent (wear.ts). Absent: it is new.
  wear: v.optional(v.number()),
  mended: mendedValidator,
});
export type Stack = Infer<typeof stackValidator>;

// What a player carries; `age`, `wear` and `mended` as on a stack.
export const carryingValidator = v.object({ kind: v.string(), count: v.number(), age: v.optional(v.number()), wear: v.optional(v.number()), mended: mendedValidator });
export type Carrying = Infer<typeof carryingValidator>;

export const stackId = (x: number, y: number) => `stack:${x},${y}`;

// Its row's names have the word for one of it and for several, where they differ from the kind: "potatoes", "berry".
const severalOf = (one: string) => [`${one}s`, one.replace(/^(\w+) of /, '$1s of '), `${one}es`, one.replace(/y$/, 'ies'), one.replace(/fe$/, 'ves')];
/** What `count` of a kind is called: "potato", "potatoes"; "bread" however many. */
export const wordFor = (kind: string, count: number): string => {
  const names = (STACK_KINDS[kind]?.names ?? []).filter((n) => n !== kind);
  return names.find((n) => (count === 1 ? severalOf(n).includes(kind) : severalOf(kind).includes(n))) ?? kind;
};
/** Goods of a kind, however many: "potatoes", "bread". */
export const some = (kind: string) => wordFor(kind, 0);
/** Whether so many are spoken of as several: "2 potatoes are", "2 bread is". */
export const areSeveral = (kind: string, count: number) => count !== 1 && wordFor(kind, 1) !== wordFor(kind, count);
/** "12 wheat", "1 potato", "18 potatoes"; with how they look: "18 stale potatoes". The one place where a count of goods is worded. */
export const told = ({ kind, count }: { kind: string; count: number }, looks?: string) => `${count} ${looks ? `${looks} ` : ''}${wordFor(kind, count)}`;
/** Whether each is one thing, with its own wear, and is told of so: a tool, a piece of furniture. */
export const isOneThing = (kind: string) => isTool(kind) || isFurniture(kind);
/** How goods are that are too worn for a trade or a debt. A tool breaks where furniture is worn out. */
export const tooWorn = (kind: string) => (isFurniture(kind) ? 'nearly worn out, or worn out' : 'nearly worn out');
/** What lies on a cell, as it is pointed to: "a stack of 3 bread"; of tools and furniture only one can, so "a wooden hoe". */
export const pileTold = (pile: { kind: string; count: number }) => (isOneThing(pile.kind) ? aThing(pile.kind) : `a stack of ${told(pile)}`);
/** A count of goods in words, beside its numbers in a reply or in `look`, for a CLI that prints it as it is: "18 potatoes". */
export const toldTo = (contract: string | undefined, goods: { kind: string; count: number }): { told?: string } => (knows(contract, FIELDS_CONTRACT) ? { told: told(goods) } : {});
/** "3 bread in your store has spoiled." */
export const spoiledIn = (where: string, kind: string, count: number) => `${told({ kind, count })} ${where} ${areSeveral(kind, count) ? 'have' : 'has'} spoiled.`;

/** "Your potatoes have spoiled." */
export const armsSpoiledText = (kind: string) => `Your ${some(kind)} ${areSeveral(kind, 0) ? 'have' : 'has'} spoiled.`;

/** How a player is told that they no longer hold it, without their choosing. */
export const droppedText = (c: Carrying) => `You ${spills(c.kind) ? 'spilled' : 'dropped'} ${told(c)}.`;

export type Freshness = 'fresh' | 'stale';
/** Whether something that spoils is still fresh; undefined for what never spoils. */
export function freshness({ kind, age = 0 }: { kind: string; age?: number }): Freshness | undefined {
  const { keepsMs } = STACK_KINDS[kind] ?? {};
  return keepsMs === undefined ? undefined : age >= STALE_FROM * keepsMs ? 'stale' : 'fresh';
}

/** Goods as a player is told them: never their age or their wear, only the word for it: whether they are fresh, and of a tool or furniture that it is nearly worn out, or worn out. */
export type Shown = { kind: string; count: number; told?: string; freshness?: Freshness; wear?: WearWord; /** What food carries (nutrients.ts). */ carries?: string };
export function shown(c: Carrying, contract?: string): Shown {
  const state = freshness(c);
  const wear = knows(contract, TOOLS_CONTRACT) ? wearWord(c.wear) : undefined;
  return { kind: c.kind, count: c.count, ...toldTo(contract, c), ...carriesTo(contract, c.kind), ...(state ? { freshness: state } : {}), ...(wear ? { wear } : {}) };
}

/**
 * One stack of a kind, put together from these parts (undefined: nothing): all of it, its age the average of
 * theirs, weighted by how many are in each (town-8lk.8). Every place that joins goods goes through here. A tool, or a piece of
 * furniture, is as worn as it was, and is joined with nothing (town-p59.6): that would be two that are not alike told as one, so it is an
 * error here, and what holds several has each by itself (tally.ts).
 */
export function together(kind: string, ...parts: Array<Omit<Carrying, 'kind'> | undefined>): Carrying {
  let [count, age] = [0, 0];
  const { wear, mended }: Partial<Carrying> = (isOneThing(kind) && parts.find((part) => part?.count)) || {};
  for (const part of parts) {
    if (!part?.count) continue;
    count += part.count;
    // Step by step from the age so far, so that what is of one age keeps it exactly.
    age += (((part.age ?? 0) - age) * part.count) / count;
  }
  if (isOneThing(kind) && count > 1) throw new Error(`What has its own wear can't be joined: ${count} ${kind}`);
  return { kind, count, ...(age > 0 ? { age } : {}), ...(wear ? { wear } : {}), ...(mended ? { mended } : {}) };
}

/** Something `dt` of game time older; undefined: it has spoiled. */
export function aged<T extends { kind: string; age?: number }>(item: T, dt: number, indoors: boolean): T | undefined {
  const { keepsMs, keepsOutdoorsMs } = STACK_KINDS[item.kind] ?? {};
  if (keepsMs === undefined || dt <= 0) return item;
  // The age is that of a room, so out in the town a time counts for as much of it as it is of the life there.
  const age = (item.age ?? 0) + (indoors ? dt : (dt * keepsMs) / keepsOutdoorsMs);
  return age < keepsMs ? { ...item, age } : undefined;
}

/** Game time passing for the stacks on the ground: what has spoiled is gone. */
export function tickStacks(stacks: Map<string, Stack>, dt: number) {
  for (const stack of stacks.values()) {
    const older = aged(stack, dt, !!stack.area);
    if (older) stacks.set(stack.id, older);
    else stacks.delete(stack.id);
  }
}

type Carrier = { position: Point; inside?: string; carrying?: Carrying; belt?: Carrying[]; seat?: { beside: Point } };
const cellOf = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });

/** The stacks within a player's reach (their tile and the 8 around it, same area), nearest first, ties north first. */
export function stacksInReach(stacks: Iterable<Stack>, who: { position: Point; inside?: string }): Stack[] {
  const { x, y } = cellOf(who.position);
  const d = (s: Stack) => Math.hypot(s.x - who.position.x, s.y - who.position.y);
  return [...stacks]
    .filter((s) => s.area === who.inside && Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1)
    .sort((a, b) => d(a) - d(b) || a.y - b.y || a.x - b.x);
}

export type GrabPlan =
  | ({ ok: true; stack: Stack; taken: number; left: number } & Taking)
  // Why not: nothing (of that kind) in reach; the arms hold another kind; the arms are full, or of a tool the belt too; more
  // was asked for than is there.
  | { ok: false; reason: 'none'; kind?: string }
  | NoRoom
  | { ok: false; reason: 'tooMany'; there: number; kind: string };

/**
 * What a grab would do. With no kind named, a player who carries something takes more of that, or else a tool that there
 * is a place for on their belt; one with empty arms takes from the nearest stack.
 */
export function planGrab(stacks: Iterable<Stack>, who: Carrier, kind?: string, count?: number): GrabPlan {
  const reach = stacksInReach(stacks, who);
  const holding = who.carrying;
  const wanted = kind ?? holding?.kind;
  const toHang = () => (kind ? undefined : reach.find((s) => isTool(s.kind) && roomFor(who, s.kind).ok));
  const stack = wanted ? (reach.find((s) => s.kind === wanted) ?? toHang()) : reach[0];
  // That the arms hold something else is said first, whether or not what was named is there.
  const other = holding && (kind ?? (stack ? undefined : reach[0]?.kind));
  const inTheWay = other ? roomFor(who, other) : undefined;
  if (inTheWay && !inTheWay.ok && (inTheWay.reason === 'otherKind' || !kind)) return inTheWay;
  if (!stack) return { ok: false, reason: 'none', ...(kind ? { kind } : {}) };
  const room = roomFor(who, stack.kind);
  if (!room.ok) return room;
  if (count !== undefined && count > stack.count) return { ok: false, reason: 'tooMany', there: stack.count, kind: stack.kind };
  const taken = Math.min(count ?? stack.count, room.room);
  const { age, wear, mended } = stack;
  const gets = { kind: stack.kind, count: taken, ...(age === undefined ? {} : { age }), ...(wear === undefined ? {} : { wear }), ...(mended ? { mended } : {}) };
  return { ok: true, stack, taken, left: stack.count - taken, ...taking(who, gets, room.onto) };
}

export type DropPlan =
  // `holding`: what the arms hold then; `belt`: of a tool off the belt, what is left there.
  | { ok: true; id: string; x: number; y: number; put: number; onTile: Carrying; holding?: Carrying; belt?: Carrying[]; spilled?: true }
  // Why not: nothing carried, or not the tool that was named; the tile holds another kind; the tile's stack is full; more was
  // asked for than is carried.
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'noTool'; tool: string }
  | { ok: false; reason: 'otherKind'; there: Carrying }
  | { ok: false; reason: 'tileFull'; there: Carrying }
  | { ok: false; reason: 'tooMany'; holding: Carrying };

/** What a drop would do: onto the tile the player stands on, added to a stack of the same kind there. `tool`: that one, off the belt, or out of the arms with none of it there. */
export function planDrop(stacks: Map<string, Stack>, who: Carrier, count?: number, tool?: string): DropPlan {
  const off = tool === undefined ? undefined : offBelt(who, tool);
  const holding = off?.tool ?? who.carrying;
  if (tool !== undefined && holding?.kind !== tool) return { ok: false, reason: 'noTool', tool };
  if (!holding) return { ok: false, reason: 'empty' };
  // From a chair (town-7lw.1), onto the floor beside it.
  const { x, y } = cellOf(who.seat?.beside ?? who.position);
  const id = stackId(x, y);
  // Tipped out, all of it, whatever lies there.
  if (spills(holding.kind)) return { ok: true, id, x, y, put: holding.count, onTile: { kind: holding.kind, count: 0 }, spilled: true };
  const there = stacks.get(id);
  if (there && there.kind !== holding.kind) return { ok: false, reason: 'otherKind', there: { kind: there.kind, count: there.count } };
  const room = stackLimit(holding.kind) - (there?.count ?? 0);
  if (there && room <= 0) return { ok: false, reason: 'tileFull', there: { kind: there.kind, count: there.count } };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const put = Math.min(count ?? holding.count, room);
  const kept = holding.count - put;
  const onTile = together(holding.kind, there, { ...holding, count: put });
  if (off) return { ok: true, id, x, y, put, onTile, belt: off.belt, ...(who.carrying ? { holding: who.carrying } : {}) };
  return { ok: true, id, x, y, put, onTile, ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}) };
}

/** Does the grab: the stack shrinks or goes, the arms fill. */
export function applyGrab(stacks: Map<string, Stack>, who: Carrier, plan: GrabPlan & { ok: true }) {
  if (plan.left > 0) stacks.set(plan.stack.id, { ...plan.stack, count: plan.left });
  else stacks.delete(plan.stack.id);
  take(who, plan);
}

/** Does the drop: the tile's stack is made or grows (or the water is gone), the arms empty by as much. */
export function applyDrop(stacks: Map<string, Stack>, who: Carrier, plan: DropPlan & { ok: true }) {
  if (!plan.spilled) {
    stacks.set(plan.id, { id: plan.id, ...plan.onTile, x: plan.x, y: plan.y, ...(who.inside ? { area: who.inside } : {}) });
  }
  if (plan.belt) setBelt(who, plan.belt);
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

// How far `settle` looks for a tile, in tiles walked.
const SETTLE_REACH = 12;
const AROUND = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
type Cell = { x: number; y: number };
// Nearest to `from` first, ties north first.
const nearestFirst = (from: Cell) => (a: Cell, b: Cell) =>
  Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y) || a.y - b.y || a.x - b.x;

/** The ground nearest a cell that is not ground itself (a tile a new map has blocked). */
function groundNear(from: Cell, canLie: (x: number, y: number) => boolean): Cell | undefined {
  const cells: Cell[] = [];
  for (let dx = -SETTLE_REACH; dx <= SETTLE_REACH; dx++) {
    for (let dy = -SETTLE_REACH; dy <= SETTLE_REACH; dy++) {
      if (canLie(from.x + dx, from.y + dy)) cells.push({ x: from.x + dx, y: from.y + dy });
    }
  }
  return cells.sort(nearestFirst(from))[0];
}

/**
 * Lays `count` of `kind` on the ground at `from`: on that tile if it can take it, and whatever
 * does not fit on the nearest tiles that can, walking outward (so never through a wall or into
 * another room). `canLie` says whether a tile is ground something can lie on; when `from` is not,
 * the walk starts on the ground nearest it. Returns how many found a place: all of them, unless
 * the ground for `reach` tiles around is full.
 */
export function settle(
  stacks: Map<string, Stack>,
  item: Carrying,
  from: Point,
  area: string | undefined,
  canLie: (x: number, y: number) => boolean,
  reach = SETTLE_REACH,
): number {
  const limit = stackLimit(item.kind);
  let left = item.count;
  const at = cellOf(from);
  const start = canLie(at.x, at.y) ? at : groundNear(at, canLie);
  if (!start) return 0;
  const seen = new Set([stackId(start.x, start.y)]);
  let ring = [start];
  for (let steps = 0; left > 0 && ring.length > 0 && steps <= reach; steps++) {
    const next: Cell[] = [];
    for (const cell of ring) {
      const id = stackId(cell.x, cell.y);
      const there = stacks.get(id);
      const room = there ? (there.kind === item.kind ? limit - there.count : 0) : limit;
      if (left > 0 && room > 0) {
        const put = Math.min(left, room);
        const onTile = together(item.kind, there, { ...item, count: put });
        stacks.set(id, { id, ...onTile, x: cell.x, y: cell.y, ...(area ? { area } : {}) });
        left -= put;
      }
      for (const [dx, dy] of AROUND) {
        const n = { x: cell.x + dx, y: cell.y + dy };
        const nid = stackId(n.x, n.y);
        if (seen.has(nid) || !canLie(n.x, n.y)) continue;
        // Not diagonally between two walls.
        if (dx && dy && !canLie(n.x, cell.y) && !canLie(cell.x, n.y)) continue;
        seen.add(nid);
        next.push(n);
      }
    }
    ring = next.sort(nearestFirst(at));
  }
  return item.count - left;
}

/**
 * What a player carries goes on the ground where they are, without their choosing: they faint, fall
 * asleep or leave. Returns what was dropped. Nothing is destroyed: what no ground around can take
 * (every tile near is taken) stays in their arms. Only water is: it is spilled (town-ryd.4).
 */
export function dropAll(stacks: Map<string, Stack>, who: Carrier, canLie: (x: number, y: number) => boolean): Carrying | undefined {
  const carried = who.carrying;
  if (!carried) return undefined;
  if (spills(carried.kind)) {
    delete who.carrying;
    return carried;
  }
  const count = settle(stacks, carried, who.position, who.inside, canLie);
  if (count < carried.count) who.carrying = { ...carried, count: carried.count - count };
  else delete who.carrying;
  return count > 0 ? { ...carried, count } : undefined;
}

/**
 * What is on someone's belt goes on the ground too, as they die (town-p59.6). Returns what was dropped; what no ground around can
 * take stays on it.
 */
export function dropBelt(stacks: Map<string, Stack>, who: Carrier, canLie: (x: number, y: number) => boolean): Carrying[] {
  const { belt = [] } = who;
  const dropped = belt.filter((tool) => settle(stacks, tool, who.position, who.inside, canLie) > 0);
  setBelt(who, belt.filter((tool) => !dropped.includes(tool)));
  return dropped;
}

/** Where the bread, or another food, is that a player would eat: what they carry, else the nearest stack within reach. */
export function foodFor(stacks: Iterable<Stack>, who: Carrier, food: string = BREAD): 'arms' | Stack | undefined {
  if (who.carrying?.kind === food) return 'arms';
  return stacksInReach(stacks, who).find((s) => s.kind === food);
}

/** Takes the food a player has eaten, whole; false if there is none any more. */
export function eatFood(stacks: Map<string, Stack>, who: Carrier, food: string = BREAD): boolean {
  const from = foodFor(stacks.values(), who, food);
  if (!from) return false;
  if (from === 'arms') {
    const { count } = who.carrying!;
    if (count > 1) who.carrying = { ...who.carrying!, count: count - 1 };
    else delete who.carrying;
  } else if (from.count > 1) stacks.set(from.id, { ...from, count: from.count - 1 });
  else stacks.delete(from.id);
  return true;
}

/** A whole number of at least one, or undefined when none was given; anything else is a problem. */
export function checkCount(count: number | undefined): number | undefined | { problem: string } {
  if (count === undefined) return undefined;
  if (!Number.isInteger(count) || count < 1) return { problem: 'Give a whole number of at least 1, or none for all of it.' };
  return count;
}

/** Is `query` a kind of stack ("wheat", "the bread", "loaves")? Returns the kind. */
export function stackKindOf(query: string): string | null {
  const q = query.trim().toLowerCase().replace(/^(a|an|the|some)\s+/, '').replace(/\s+/g, ' ');
  for (const [kind, def] of Object.entries(STACK_KINDS)) if (def.names.includes(q)) return kind;
  return null;
}
