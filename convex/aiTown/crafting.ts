// Making one thing from another at a thing in the world: milling wheat into flour at a windmill
// (town-ryd.5), and baking bread from flour and water at an oven (town-ryd.6). And fishing, which makes
// raw fish of nothing but time (town-8lk.1; its rules are in fishing.ts), and cutting a tree down for its wood
// (town-8lk.2; chopping.ts). Each is an activity as tilling is (farming.ts): one at a time, ended by walking,
// stopping, talking, fainting or sleep, and its end is told.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { FARMING_CONTRACT, FISHING_CONTRACT, WOOD_CONTRACT } from '../contract';
import type { Actor } from './actor';
import { OVEN, heldIn, setHeld, thingsInReach } from './containers';
import { CUT_SHORT, CutShort, FARM_WORK, FarmWork, Farming, farmWorkOf } from './farming';
import { BREAD, Carrying, RAW_FISH, WATER, WOOD, stackLimit, together, told } from './stacks';
import type { StopEatingReason, ThingDef, ThingState } from './things';

export const WINDMILL = 'windmill';
const WHEAT = 'wheat';
const FLOUR = 'flour';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to mill one wheat. */
export const MILL_MS = 1_000;
/** Game time to bake one bread. */
export const LOAF_MS = 20_000;

// What a player is making. Milling: the game time put in so far; it is done when that is enough for
// all they carry. Baking: at which oven, the game time left on this bread, how many are done, and
// how many were asked for (absent: as many as they can). Fishing: at which spot, the game time left to the
// next fish, how many are caught, and what the time after it is worked out from. Chopping: which tree, the game
// time left until it is down, how much wood it left (0 until then), and what that is worked out from.
const seeded = { thingId: v.string(), left: v.number(), done: v.number(), seed: v.number() };
export const craftingValidator = v.union(
  v.object({ doing: v.literal('milling'), worked: v.number() }),
  v.object({
    doing: v.literal('baking'),
    thingId: v.string(),
    left: v.number(),
    done: v.number(),
    count: v.optional(v.number()),
  }),
  v.object({ doing: v.literal('fishing'), ...seeded }),
  v.object({ doing: v.literal('chopping'), ...seeded }),
);
export type Crafting = Infer<typeof craftingValidator>;
export type Craft = Crafting['doing'];
/** The event that tells the end of each. */
export const CRAFTED = { milling: 'milled', baking: 'baked', fishing: 'fished', chopping: 'chopped' } as const satisfies Record<Craft, string>;
type Baking = Crafting & { doing: 'baking' };
/** Work that chance has a part in, begun by a command with a seed (chance.ts). */
export type Seeded = Extract<Crafting, { seed: number }>;

/** Who of these is at some work at a thing, if anyone: one at a time bakes at an oven, fishes at a spot, or cuts a tree. */
export const workerAt = <P extends { crafting?: Crafting }>(players: Iterable<P>, doing: Exclude<Craft, 'milling'>, thingId: string): P | undefined =>
  [...players].find(({ crafting }) => crafting?.doing === doing && crafting.thingId === thingId);

/** Any work a player does with their hands, on the soil or at a thing. */
export type Work = FarmWork | Craft;
/** The work a player is at, if any: how it is told, and what others see. */
export const workOf = (p: { tilling?: unknown; farming?: { doing: Farming['doing'] }; crafting?: { doing: Craft } }): Work | undefined =>
  farmWorkOf(p) ?? p.crafting?.doing;

/** What others see someone at who eats a bread (town-ryd.6), which is at no bush. */
export const EATING_BREAD = 'eating bread';
/** What others are told a player is at, besides eating at a bush: work, or eating a bread. */
export const seenAt = (p: Parameters<typeof workOf>[0] & { eating?: { breadLeft?: number } }) =>
  p.eating?.breadLeft !== undefined ? EATING_BREAD : workOf(p);
// All of it came with farming: a CLI from before it has no word for any.
const FARMING_DOINGS: ReadonlySet<string> = new Set([...FARM_WORK, 'milling', 'baking', EATING_BREAD]);
export const cameWithFarming = (activity: string) => FARMING_DOINGS.has(activity);
/** The first contract with a word for what someone is at; undefined: it needs none. */
export const doingSince = (activity: string) =>
  activity === 'chopping' ? WOOD_CONTRACT : activity === 'fishing' ? FISHING_CONTRACT : cameWithFarming(activity) ? FARMING_CONTRACT : undefined;

type States = Map<string, ThingState>;

export type MillPlan =
  | { ok: true; count: number }
  // Why not: no windmill in reach; no wheat in the arms.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'noWheat'; holding?: Carrying };

export function planMill(things: ThingDef[], who: Actor): MillPlan {
  if (!thingsInReach(things, who, (kind) => kind === WINDMILL).length) return { ok: false, reason: 'none' };
  if (who.carrying?.kind !== WHEAT) return { ok: false, reason: 'noWheat', ...(who.carrying ? { holding: who.carrying } : {}) };
  return { ok: true, count: who.carrying.count };
}

type Lacks = 'flour' | 'water' | 'both';
const lacks = (states: States, id: string): Lacks | undefined => {
  const flour = heldIn(states, id, FLOUR) > 0;
  const water = heldIn(states, id, WATER) > 0;
  return flour ? (water ? undefined : 'water') : water ? 'flour' : 'both';
};
// Why the arms can't take another bread.
const noRoom = (carrying: Carrying | undefined) =>
  !carrying ? undefined : carrying.kind !== BREAD ? ('otherKind' as const) : carrying.count >= stackLimit(BREAD) ? ('full' as const) : undefined;

export type BakePlan =
  | { ok: true; thing: ThingDef }
  // Why not: no oven in reach; someone else bakes there; it has no flour, or no water, or neither;
  // the arms hold something else, or as much bread as they can.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'taken'; by: string }
  | { ok: false; reason: 'lacks'; what: Lacks }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** Where a player would bake: the nearest oven in reach that is ready. `bakerOf`: anyone else baking at one. */
export function planBake(things: ThingDef[], states: States, who: Actor, bakerOf: (thingId: string) => string | undefined): BakePlan {
  const ovens = thingsInReach(things, who, (kind) => kind === OVEN);
  if (!ovens.length) return { ok: false, reason: 'none' };
  const thing = ovens.find((o) => !bakerOf(o.id) && !lacks(states, o.id));
  if (!thing) {
    const by = bakerOf(ovens[0].id);
    return by ? { ok: false, reason: 'taken', by } : { ok: false, reason: 'lacks', what: lacks(states, ovens[0].id)! };
  }
  const problem = noRoom(who.carrying);
  return problem ? { ok: false, reason: problem, holding: who.carrying! } : { ok: true, thing };
}

// Why the work ended: done (all milled; as many baked as asked for), the oven ran out, no more bread
// or raw fish fits in the arms, the arms hold something else now, the thing is no longer there, or cut short.
export type CraftEndReason = 'done' | 'noFlour' | 'noWater' | 'neither' | 'armsFull' | 'otherKind' | 'gone' | CutShort;
const RAN_OUT: Record<Lacks, CraftEndReason> = { flour: 'noFlour', water: 'noWater', both: 'neither' };

/** Milling and baking (fishing: fishing.ts; chopping: chopping.ts). Works on for `dt` of game time. Returns why it is over, or undefined while it goes on. */
export function workCraft(things: ThingDef[], states: States, who: Actor & { crafting: Exclude<Crafting, Seeded> }, dt: number): CraftEndReason | undefined {
  const work = who.crafting;
  return work.doing === 'milling' ? workMill(things, who, work, dt) : workBake(things, states, who, work, dt);
}

// All of it or none: the arms hold one kind, so a stack can't be milled in part.
function workMill(things: ThingDef[], who: Actor, work: Crafting & { doing: 'milling' }, dt: number): CraftEndReason | undefined {
  const plan = planMill(things, who);
  if (!plan.ok) return plan.reason === 'none' ? 'gone' : 'otherKind';
  work.worked += dt;
  if (work.worked < plan.count * MILL_MS) return undefined;
  who.carrying = { kind: FLOUR, count: plan.count };
  return 'done';
}

// A bread uses its flour and water when it is done, so one cut short leaves them in the oven.
function workBake(things: ThingDef[], states: States, who: Actor, work: Baking, dt: number): CraftEndReason | undefined {
  for (let time = dt; ; ) {
    if (!thingsInReach(things, who, (kind) => kind === OVEN).some((t) => t.id === work.thingId)) return 'gone';
    if (work.count !== undefined && work.done >= work.count) return 'done';
    const problem = noRoom(who.carrying);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    const missing = lacks(states, work.thingId);
    if (missing) return RAN_OUT[missing];
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    for (const kind of [FLOUR, WATER]) setHeld(states, work.thingId, kind, heldIn(states, work.thingId, kind) - 1);
    who.carrying = together(BREAD, who.carrying, { count: 1 });
    work.done += 1;
    work.left = LOAF_MS;
  }
}

// ---------------------------------------------------------------------------
// How the end of the work is told
// ---------------------------------------------------------------------------

const WHY: Record<Exclude<CraftEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  noFlour: 'The flour ran out.',
  noWater: 'The water ran out.',
  neither: 'The flour and the water ran out.',
  armsFull: 'You carry as much bread as you can.',
  otherKind: 'What you carry has changed.',
  gone: 'What you worked at is gone.',
};

/** How the end of eating a bread is told. */
export const ateText = (reason: StopEatingReason) =>
  reason === 'full'
    ? 'You ate a bread, and you are full.'
    : reason === 'moved' || reason === 'stopped' || reason === 'talking'
      ? `You didn't finish the bread, and it is untouched. ${CUT_SHORT[reason]}`
      : 'The bread you were eating is gone.';

/** `count`: how much wheat was milled. */
export const milledText = (count: number, reason: CraftEndReason) =>
  reason === 'done' ? `You milled ${count} wheat into ${count} flour.` : `You didn't finish milling, and no flour was made. ${WHY[reason]}`;

export const bakedText = (count: number, reason: CraftEndReason) =>
  `You baked ${count || 'no'} bread${reason === 'done' ? ', as many as you set out to' : ''}.${reason === 'done' ? '' : ` ${WHY[reason]}`}`;

/** Each fish as it is caught. `count`: how many they carry with it. */
export const caughtText = (count: number) => `You caught a raw fish. You carry ${told({ kind: RAW_FISH, count })}.`;

const FISHING_OVER: Partial<Record<CraftEndReason, string>> = {
  armsFull: 'You carry as much raw fish as you can.',
  gone: 'The fishing spot is gone.',
};
/** The end of fishing. `count`: how many were caught. */
export const fishedText = (count: number, reason: CraftEndReason) =>
  `You are no longer fishing. You caught ${count || 'no'} ${RAW_FISH}. ${FISHING_OVER[reason] ?? WHY[reason as keyof typeof WHY]}`;

/** The end of cutting a tree. `count`: the wood it left where it stood; 0: it still stands. */
export const choppedText = (count: number, reason: CraftEndReason) =>
  reason === 'done'
    ? `You cut the tree down. ${told({ kind: WOOD, count })} lies where it stood.`
    : reason === 'gone'
      ? 'You are no longer cutting: the tree is no longer standing.'
      : `You didn't finish cutting the tree down, and it still stands. ${WHY[reason as keyof typeof WHY]}`;
