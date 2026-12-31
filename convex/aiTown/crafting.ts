// Making one thing from another at a thing in the world: milling wheat into flour at a millstone or a windmill
// (town-ryd.5, town-r1r.3), and baking bread from flour and water at an oven (town-ryd.6; its rules are in recipes.ts). And
// fishing, which makes raw fish of nothing but time (town-8lk.1; fishing.ts), and cutting a tree down for its wood
// (town-8lk.2; chopping.ts). And cooking fish at a fire pit (town-8lk.4; recipes.ts too). Each is an activity as tilling is (farming.ts): one at a time, ended by walking,
// stopping, fainting or sleep, and its end is told; a talk does not end it (works.ts).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { FARMING_CONTRACT } from '../contract';
import type { Actor } from './actor';
import { thingsInReach, usable } from './containers';
import { COOK_MS, LOAF_MS } from './recipeTable';
import { CUT_SHORT, CutShort, FarmWork, Farming, farmWorkOf } from './farming';
import { EatingFood, FOODS, WHOLE_MEAL, eatingFood, foodSeen } from './foods';
import { BERRIES, BREAD, Carrying, RAW_FISH, STACK_KINDS, WOOD, areSeveral, told, wordFor } from './stacks';
import { IN_YOUR_HOME } from './builds';
import { aThing, capital, listNames } from './names';
import { MILLSTONE } from './fittings';
import { toolGot, toolIs } from './toolWords';
import { handSpeed } from './practice';
import type { FeeDue, NotLet, Unpaid } from './rents';
import type { StopEatingReason, ThingDef, ThingState } from './things';
import { wearByMaking, wornOutAt } from './upkeep';
import { InSpirits, inSpirits, workTime } from './workSpeed';
import { Make, WORKS, eachWork, goesOnTalking, isWork } from './works';

export const WINDMILL = 'windmill';
/** Where wheat is ground: what stands in a mill of a character's own (town-r1r.3), and a windmill, on a map that has one. */
export const MILLS = [MILLSTONE, WINDMILL];
const isMill = (kind: string) => MILLS.includes(kind);
const WHEAT = 'wheat';
const FLOUR = 'flour';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to mill one wheat. */
export const MILL_MS = 1_000;
export { COOK_MS, LOAF_MS };

// What a player is making. Milling: the game time put in so far; it is done when that is enough for
// all they carry. Baking and cooking: at which oven or fire pit, the game time left on this one, how many are done,
// how many were asked for (absent: as many as they can), what is made (absent: bread, or cooked fish; recipes.ts), and
// the raw fish still on the fire. Fishing: at which spot, the game time left to the
// next fish, how many are caught, what the time after it is worked out from, and how long this one takes at the usual speed (`wait`; absent in work saved by an older release). Chopping: which tree, the game
// time left until it is down, how much wood it left (0 until then), and what that is worked out from. Making tools at a
// workbench (town-p59.8): as cooking, with the wood for all of them on it from the start. Smelting and forging in a smithy, as
// baking; gutting fish, as cooking, but at no thing (town-beo.7, town-beo.8). Mining (town-beo.6): at which rock, the game time
// left on it, how many rocks are done, and how many they set out to mine. And of each,
// `spirits`: the mood it was begun in, which says how long it takes (workSpeed.ts).
// `kind`: what does as well as the goods of the recipe (its `accepts`); absent: those themselves.
const rawValidator = v.object({ kind: v.optional(v.string()), count: v.number(), age: v.optional(v.number()) });
export type Raw = Infer<typeof rawValidator>;
const made = { thingId: v.string(), left: v.number(), done: v.number(), count: v.optional(v.number()), makes: v.optional(v.string()), raw: v.optional(rawValidator), ...inSpirits };
// Where each tool made went.
const went = { went: v.optional(v.array(v.union(v.literal('belt'), v.literal('arms'), v.literal('ground')))) };
const seeded = { thingId: v.string(), left: v.number(), done: v.number(), seed: v.number(), ...inSpirits };
export const craftingValidator = v.union(
  v.object({ doing: v.literal('milling'), worked: v.number(), ...inSpirits }),
  v.object({ doing: v.literal('baking'), ...made }),
  v.object({ doing: v.literal('cooking'), ...made }),
  v.object({ doing: v.literal('toolmaking'), ...made, ...went }),
  v.object({ doing: v.literal('smelting'), ...made }),
  v.object({ doing: v.literal('forging'), ...made, ...went }),
  // Furniture at a workbench (town-eno.24): as forging, out of what is in it.
  v.object({ doing: v.literal('woodworking'), ...made }),
  v.object({ doing: v.literal('gutting'), ...made, thingId: v.optional(v.string()) }),
  v.object({ doing: v.literal('mining'), thingId: v.string(), left: v.number(), done: v.number(), count: v.number(), ...inSpirits }),
  // Logs into planks at a saw bench (town-r1r.2): as cooking, with all the logs on the bench from the start.
  v.object({ doing: v.literal('sawing'), ...made }),
  v.object({ doing: v.literal('fishing'), ...seeded, wait: v.optional(v.number()) }),
  v.object({ doing: v.literal('chopping'), ...seeded }),
  // At which site, what is being built there, the game time left on this piece, and how many they have worked in (building.ts).
  v.object({ doing: v.literal('building'), thingId: v.string(), what: v.string(), left: v.number(), done: v.number(), ...inSpirits }),
  // At which thing, its kind, and as building; `count`: how many pieces they were to work in (upkeep.ts).
  v.object({ doing: v.literal('repairing'), thingId: v.string(), what: v.string(), left: v.number(), done: v.number(), count: v.optional(v.number()), ...inSpirits }),
);
export type Crafting = Infer<typeof craftingValidator>;
export type Craft = Crafting['doing'];
/** The event that tells the end of each. */
export const CRAFTED: Pick<ReturnType<typeof eachWork<'ended'>>, Craft> = eachWork('ended');
/** Work by a recipe (recipes.ts): goods in, one item after another out. */
export type Making = Extract<Crafting, { doing: Make }>;
/** Work that chance has a part in, begun by a command with a seed (chance.ts). */
export type Seeded = Extract<Crafting, { seed: number }>;
export type Fishing = Extract<Crafting, { doing: 'fishing' }>;

/** Who of these is at some work at a thing, if anyone: one at a time fishes at a spot, cuts a tree, or mines a rock. */
export const workerAt = <P extends { crafting?: Crafting }>(players: Iterable<P>, doing: Seeded['doing'] | 'mining', thingId: string): P | undefined =>
  [...players].find(({ crafting }) => crafting?.doing === doing && crafting.thingId === thingId);

/** Any work a player can be at, on the soil or at a thing: of WORKS (works.ts), those that what is saved has a shape for. */
export type Work = FarmWork | Craft;
/** The work a player is at, if any: how it is told, and what others see. */
export const workOf = (p: { tilling?: unknown; farming?: { doing: Farming['doing'] }; crafting?: { doing: Craft } }): Work | undefined =>
  farmWorkOf(p) ?? p.crafting?.doing;
/** The work a player is at that a talk does not end, if any: they stay where they are for as long as they are at it. */
export const workThroughTalk = (p: Parameters<typeof workOf>[0]): Work | undefined => {
  const work = workOf(p);
  return work && goesOnTalking(work) ? work : undefined;
};

/** What someone eats, as others see it: a food of FOODS, or the berries of the bush they are at. */
export const eatingSeen = ({ eating }: { eating?: { thingId?: string; food?: string } }): EatingFood | undefined =>
  eating && eatingFood(eating.thingId === undefined ? eating.food : BERRIES);
/** What a player goes on with through a talk, if anything (town-b4k.41, town-eno.25): such work, or a meal. They stay where they are for it. */
export const goesOnWith = (p: Parameters<typeof workThroughTalk>[0] & Parameters<typeof eatingSeen>[0]): Work | EatingFood | undefined => workThroughTalk(p) ?? eatingSeen(p);

/** What others are told a player is at, besides eating at a bush: work, or eating what is carried (foods.ts). */
export const seenAt = (p: Parameters<typeof workOf>[0] & { eating?: { breadLeft?: number; food?: string } }) =>
  p.eating?.breadLeft !== undefined ? eatingFood(p.eating.food) : workOf(p);
/** The first contract with a word for what someone is at; undefined: it needs none. */
export const doingSince = (activity: string) =>
  STACK_KINDS[foodSeen(activity) ?? '']?.contract ?? (isWork(activity) ? WORKS[activity].since : activity === eatingFood(BREAD) ? FARMING_CONTRACT : undefined);

export type MillPlan =
  | { ok: true; count: number; thing: ThingDef }
  // Why not: no mill in reach; its fee is not paid for today, or its owner lets nobody in; it is worn out, or the building it is in (upkeep.ts); no wheat in the arms.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'wornOut'; kind: string; of: 'thing' | 'building' }
  | Unpaid
  | NotLet
  | { ok: false; reason: 'noWheat'; holding?: Carrying };

/** What beginning to mill would do. `feeDue`: what they still have to pay for it (rents.ts). */
export function planMill(things: ThingDef[], who: Actor, feeDue: FeeDue, states: ReadonlyMap<string, ThingState>): MillPlan {
  const reach = thingsInReach(things, who, isMill);
  if (!reach.length) return { ok: false, reason: 'none' };
  const mine = usable(reach, feeDue);
  if (!mine.ok) return mine;
  const thing = mine.reach.find((t) => !wornOutAt(states, t));
  if (!thing) return { ok: false, reason: 'wornOut', kind: mine.reach[0].kind, of: wornOutAt(states, mine.reach[0])! };
  if (who.carrying?.kind !== WHEAT) return { ok: false, reason: 'noWheat', ...(who.carrying ? { holding: who.carrying } : {}) };
  return { ok: true, count: who.carrying.count, thing };
}

// Why the work ended: done (all milled; as many baked as asked for), the oven ran out, its fire or
// the pit's went out, no more bread or fish fits in the arms, the arms hold something else now, the thing is no longer there, the tool
// that it can't be done without is no longer on the belt, or cut short.
export type CraftEndReason = 'done' | 'tooWeak' | 'noTool' | 'noFlour' | 'noWater' | 'neither' | 'ranOut' | 'fireOut' | 'wornOut' | 'armsFull' | 'otherKind' | 'gone' | CutShort;

/** Milling as it begins, in the engine and in the player API's replay. */
export const beginMilling = ({ spirits }: InSpirits): Crafting => ({ doing: 'milling', worked: 0, ...(spirits ? { spirits } : {}) });

/**
 * Mills on for `dt` of game time. Returns why it is over, or undefined while it goes on. All of it or none: the arms
 * hold one kind, so a stack can't be milled in part. The fee was asked for as it began (town-0jt.3). What it is
 * milled at wears by each load. `used`: they have used that.
 */
export function workMill(things: ThingDef[], states: Map<string, ThingState>, who: Actor, work: Crafting & { doing: 'milling' }, dt: number, used: (thing: ThingDef) => void = () => {}): CraftEndReason | undefined {
  const plan = planMill(things, who, () => undefined, states);
  if (!plan.ok) return plan.reason === 'none' ? 'gone' : plan.reason === 'wornOut' ? 'wornOut' : 'otherKind';
  work.worked += dt;
  if (work.worked < workTime(plan.count * MILL_MS, { ...work, speed: handSpeed(who, 'milling') })) return undefined;
  who.carrying = { kind: FLOUR, count: plan.count };
  wearByMaking(states, plan.thing);
  used(plan.thing);
  return 'done';
}

// ---------------------------------------------------------------------------
// How the end of the work is told
// ---------------------------------------------------------------------------

/** That it is over for want of what is made of: the book that has the recipe tells of what. */
export const MATERIALS_GONE: ReadonlySet<CraftEndReason> = new Set(['noFlour', 'noWater', 'neither', 'ranOut']);
const WHY: Record<Exclude<CraftEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  noFlour: 'The flour ran out.',
  noWater: 'The water ran out.',
  neither: 'The flour and the water ran out.',
  // Of what is made of more than those (town-eno.9).
  ranOut: 'There is not enough left for another.',
  fireOut: 'The fire went out.',
  wornOut: 'What you worked at is worn out now, and wants repair.',
  armsFull: 'You carry as much bread as you can.',
  otherKind: 'What you carry has changed.',
  gone: 'What you worked at is gone.',
  noTool: 'The tool for it is no longer on your belt.',
  tooWeak: 'You are too weak for it now.',
};

/** How the end of eating one of FOODS is told. `state`: the word for their hunger now. */
export function ateText(reason: StopEatingReason, food: string, state: string): string {
  const { one, many, fills } = FOODS[food] ?? { one: food, fills: WHOLE_MEAL };
  if (reason === 'full') return `You ate ${one}${fills === 0 ? '' : fills >= WHOLE_MEAL ? ', and you are full' : state === 'fine' ? '' : `, and you are still ${state}`}.`;
  return reason === 'moved' || reason === 'stopped' || reason === 'talking' || reason === 'collapsed' || reason === 'died'
    ? `You didn't finish the ${food}, and ${many ? 'they are' : 'it is'} untouched. ${CUT_SHORT[reason]}`
    : `The ${food} you were eating ${many ? 'are' : 'is'} gone.`;
}

/** `count`: how much wheat was milled. */
export const milledText = (count: number, reason: CraftEndReason) =>
  reason === 'done' ? `You milled ${count} wheat into ${count} flour.` : `You didn't finish milling, and no flour was made. ${WHY[reason]}`;

/** The end of making some food out of what is in an oven or a fire pit. `did`: baked, or cooked. */
const madeText = (did: string, count: number, reason: CraftEndReason, food: string) =>
  `You ${did} ${count ? told({ kind: food, count }) : `no ${wordFor(food, 0)}`}${reason === 'done' ? ', as many as you set out to' : ''}.${reason === 'done' ? '' : ` ${reason === 'armsFull' ? `You carry as ${areSeveral(food, 0) ? 'many' : 'much'} ${wordFor(food, 0)} as you can.` : WHY[reason]}`}`;
export const bakedText = (count: number, reason: CraftEndReason, food: string = BREAD) => madeText('baked', count, reason, food);

const COOKING_OVER: Partial<Record<CraftEndReason, string>> = {
  armsFull: 'You carry as much cooked fish as you can.',
  gone: 'The fire pit is gone.',
};
/** The end of cooking another food than fish (town-eno.9). */
export const cookedFoodText = (count: number, reason: CraftEndReason, food: string) => madeText('cooked', count, reason, food);
/** The end of cooking fish. `count`: how many were cooked. `held`, `lies`: of the raw fish that was not, how much they carry again, and how much lies where they were; `raw`: what fish it is. */
export const cookedText = (count: number, reason: CraftEndReason, held = 0, lies = 0, raw: string = RAW_FISH) =>
  [
    `You cooked ${count || 'no'} fish${reason === 'done' ? ', all you had put on the fire' : ''}.`,
    ...(reason === 'done' ? [] : [COOKING_OVER[reason] ?? WHY[reason as keyof typeof WHY]]),
    ...notUsed(raw, 'cooked', { held, lies }),
  ].join(' ');
/** The end of gutting fish (town-beo.8), told as that of cooking them is. */
export const guttedText = (count: number, reason: CraftEndReason, { held = 0, lies = 0 }: { held?: number; lies?: number } = {}) =>
  [
    `You gutted ${count || 'no'} fish${reason !== 'done' ? '' : held || lies ? ', as many as you set out to' : ', all you had'}.`,
    ...(reason === 'done' ? [] : [reason === 'armsFull' ? 'You carry as much gutted fish as you can.' : WHY[reason]]),
    ...notUsed(RAW_FISH, 'gutted', { held, lies }),
  ].join(' ');
/** What they set out with and did not get to: how much they carry again, and how much lies where they were. */
const notUsed = (kind: string, did: string, { held = 0, lies = 0 }: { held?: number; lies?: number }) => {
  const those = (count: number) => `${told({ kind, count })} that ${count === 1 ? 'was' : 'were'} not ${did}`;
  return [...(held ? [`You carry the ${those(held)}.`] : []), ...(lies ? [`The ${those(lies)} ${lies === 1 ? 'lies' : 'lie'} on the ground where you were.`] : [])];
};
/** The end of smelting, and of forging what is no tool (town-beo.7). */
export const smeltedText = (count: number, reason: CraftEndReason, metal: string) => madeText('smelted', count, reason, metal);
export const forgedText = (count: number, reason: CraftEndReason, goods: string) => madeText('forged', count, reason, goods);
/** The end of making a piece of furniture (town-eno.24), at a workbench or an anvil: it is in their arms. */
export const furnitureMadeText = (count: number, reason: CraftEndReason, piece: string) =>
  count ? `You made ${aThing(piece)}. It is in your arms. ${capital(IN_YOUR_HOME)} town place puts it in its place.` : `You didn't finish making ${aThing(piece)}.${reason === 'done' ? '' : ` ${WHY[reason]}`}`;
/** The end of mining (town-beo.6). `count`: the ore that came of it, at their feet, out of so many `rocks` of a `kind`. */
export const minedText = (kind: string, rocks: number, ore: { kind: string; count: number }, reason: CraftEndReason) =>
  [
    rocks ? `You mined ${rocks === 1 ? aThing(kind) : `${rocks} ${kind}s`}. ${told(ore)} lies on the ground where you are.` : `You didn't finish mining the ${kind}, and it is as it was.`,
    ...(reason === 'done' ? [] : [reason === 'gone' ? 'There is no ore in it any more.' : reason === 'ranOut' ? 'There is no other within reach that you can mine now.' : WHY[reason]]),
  ].join(' ');

/** The end of sawing (town-r1r.2). `count`: the planks. */
export const sawnText = (count: number, reason: CraftEndReason, left: { held?: number; lies?: number }) =>
  [`You sawed ${count ? told({ kind: 'plank', count }) : 'no planks'}.`, ...(reason === 'done' ? [] : [reason === 'armsFull' ? 'You carry as many planks as you can.' : WHY[reason]]), ...notUsed(WOOD, 'used', left)].join(' ');

const WENT = { belt: 'on your belt', arms: 'in your arms', ground: 'on the ground beside you' };
/** The end of making tools (town-p59.8). `went`: where each of them went. `held`, `lies`: of the wood not used, how much they carry again, and how much lies where they were. */
export function toolmadeText(tool: string, count: number, reason: CraftEndReason, { went = [], ...left }: { went?: Array<keyof typeof WENT>; held?: number; lies?: number }): string {
  const last = went.at(-1);
  const where = !last ? [] : count === 1 ? [`It is ${WENT[last]}.`, toolGot(tool, last)] : [`Where they are: ${listNames((['belt', 'arms', 'ground'] as const).flatMap((w) => (went.includes(w) ? [`${went.filter((x) => x === w).length} ${WENT[w]}`] : [])))}.`, toolIs(tool)];
  return [
    count ? `You made ${told({ kind: tool, count })}.` : `You didn't finish making ${aThing(tool)}.`,
    ...where,
    ...(reason === 'done' ? [] : [WHY[reason]]),
    ...notUsed(WOOD, 'used', left),
  ].join(' ');
}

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
