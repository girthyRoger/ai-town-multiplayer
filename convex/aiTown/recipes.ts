// What a player makes of goods at a thing that is ready for it, one after another, into their arms: bread at a lit
// oven (town-ryd.6, town-8lk.6), and cooked fish at a lit fire pit (town-8lk.4). Each is a row of `RECIPES`; the rest is the same for
// all. It is an activity as tilling is (crafting.ts): one at a time, ended by walking, stopping, talking, fainting or
// sleep, and its end is told.
//
// Goods come out of the thing itself, as flour and water out of an oven, and are used when an item is done, so one cut
// short leaves its goods where they are; one player at a time does it there. Or they come out of the arms, as raw fish
// does. The arms hold one kind of thing and what is made goes into them, so those goods are on the fire from the
// start (`raw`, in the work itself), each player's own, and several make it there at once; what is not done when
// the work ends is theirs again (`offTheFire`). Either way what is made is kept, and nothing is lost.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The
// commands are in recipeCommands.ts.

import type { Actor } from './actor';
import { OVEN, heldIn, setHeld, thingsInReach } from './containers';
import { COOK_MS, CraftEndReason, LOAF_MS, Making, Raw } from './crafting';
import { FIRE_PIT, hasFire, isLit } from './fires';
import { lying } from './putBy';
import type { FeeDue, Unpaid } from './rents';
import { BREAD, COOKED_FISH, Carrying, RAW_FISH, Stack, WATER, settle, stackLimit, together } from './stacks';
import type { ThingDef, ThingState } from './things';
import { InSpirits, timed, workTime } from './workSpeed';

type States = Map<string, ThingState>;

export type Recipe = {
  /** The kind of thing it is made at. One with a fire (fires.ts) has to be lit. */
  at: string;
  /** What one takes, one of each: out of that thing, or one kind out of the arms. */
  takes: string[];
  from: 'thing' | 'arms';
  makes: string;
  /** Game time for one, in a neutral mood (workSpeed.ts). */
  ms: number;
};
export const RECIPES: Record<Making['doing'], Recipe> = {
  baking: { at: OVEN, takes: ['flour', WATER], from: 'thing', makes: BREAD, ms: LOAF_MS },
  cooking: { at: FIRE_PIT, takes: [RAW_FISH], from: 'arms', makes: COOKED_FISH, ms: COOK_MS },
};

/** What is missing in a thing for one more. */
const missing = ({ takes, from }: Recipe, states: States, id: string) => (from === 'arms' ? [] : takes.filter((kind) => heldIn(states, id, kind) <= 0));
const isOut = (states: States, thing: Pick<ThingDef, 'id' | 'kind'>) => hasFire(thing.kind) && !isLit(states, thing);

/** Why the arms can't take another. */
const noRoom = ({ makes }: Recipe, carrying: Carrying | undefined) =>
  !carrying ? undefined : carrying.kind !== makes ? ('otherKind' as const) : carrying.count >= stackLimit(makes) ? ('full' as const) : undefined;

export type MakePlan =
  | { ok: true; thing: ThingDef; raw?: Raw }
  // Why not: no such thing in reach; its fee is not paid for today; someone else is at it; its fire is out; it lacks some of the goods; the arms don't
  // hold them; the arms hold something else, or as many as they can.
  | { ok: false; reason: 'none' | 'fireOut' }
  | Unpaid
  | { ok: false; reason: 'taken'; by: string }
  | { ok: false; reason: 'lacks'; what: string[] }
  | { ok: false; reason: 'notCarried'; what: string; holding?: Carrying }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** Where a player would make it: at the nearest thing in reach that is ready. `makerAt`: who else is at one; `feeDue`: what they still have to pay to use one (rents.ts). */
export function planMake(doing: Making['doing'], things: ThingDef[], states: States, who: Actor, makerAt: (thingId: string) => string | undefined, feeDue: FeeDue): MakePlan {
  const recipe = RECIPES[doing];
  const by = (t: ThingDef) => (recipe.from === 'thing' ? makerAt(t.id) : undefined);
  const reach = thingsInReach(things, who, (kind) => kind === recipe.at);
  if (!reach.length) return { ok: false, reason: 'none' };
  const unpaid = feeDue(recipe.at);
  if (unpaid) return unpaid;
  const thing = reach.find((t) => !by(t) && !isOut(states, t) && !missing(recipe, states, t.id).length);
  if (!thing) {
    const [nearest] = reach;
    const other = by(nearest);
    if (other) return { ok: false, reason: 'taken', by: other };
    if (isOut(states, nearest)) return { ok: false, reason: 'fireOut' };
    return { ok: false, reason: 'lacks', what: missing(recipe, states, nearest.id) };
  }
  const { carrying } = who;
  if (recipe.from === 'arms') {
    const [what] = recipe.takes;
    if (carrying?.kind !== what) return { ok: false, reason: 'notCarried', what, ...(carrying ? { holding: carrying } : {}) };
    const { count, age } = carrying;
    return { ok: true, thing, raw: { count, ...(age === undefined ? {} : { age }) } };
  }
  const problem = noRoom(recipe, carrying);
  return problem ? { ok: false, reason: problem, holding: carrying! } : { ok: true, thing };
}

/** The work as it begins. `count`: how many to make; absent: as many as can be. */
export const making = (doing: Making['doing'], { thing, raw }: MakePlan & { ok: true }, { count, ...how }: { count?: number } & InSpirits): Making => {
  const begun = { thingId: thing.id, done: 0, ...timed(RECIPES[doing].ms, how) };
  return doing === 'cooking' ? { doing, ...begun, raw } : { doing, ...begun, ...(count === undefined ? {} : { count }) };
};

// What ran out, as the event says it.
const RAN_OUT: Record<string, CraftEndReason> = { flour: 'noFlour', [WATER]: 'noWater' };

/** Works on for `dt` of game time. Returns why it is over, or undefined while it goes on. */
export function workMake(things: ThingDef[], states: States, who: Actor, work: Making, dt: number): CraftEndReason | undefined {
  const recipe = RECIPES[work.doing];
  const thing = thingsInReach(things, who, (kind) => kind === recipe.at).find((t) => t.id === work.thingId);
  if (!thing) return 'gone';
  for (let time = dt; ; ) {
    if (work.doing === 'cooking' ? !work.raw : work.count !== undefined && work.done >= work.count) return 'done';
    const problem = noRoom(recipe, who.carrying);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    if (isOut(states, thing)) return 'fireOut';
    const lacks = missing(recipe, states, work.thingId);
    if (lacks.length) return lacks.length > 1 ? 'neither' : RAN_OUT[lacks[0]];
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    if (work.doing === 'cooking') {
      const { count, ...raw } = work.raw!;
      if (count > 1) work.raw = { ...raw, count: count - 1 };
      else delete work.raw;
    } else for (const kind of recipe.takes) setHeld(states, work.thingId, kind, heldIn(states, work.thingId, kind) - 1);
    who.carrying = together(recipe.makes, who.carrying, { count: 1 });
    work.done += 1;
    work.left = workTime(recipe.ms, work);
  }
}

/** The ground on which what does not fit in the arms is laid: the stacks there, and whether something can lie on a tile. */
export type Ground = { stacks: Map<string, Stack>; canLie: (who: Actor) => (x: number, y: number) => boolean };
/** What came off the fire not done: how many are in the arms again, how many lie on the ground, and what lay there `before`. */
export type OffTheFire = { kind: string; held: number; lies: number; before: Map<string, number> };

/** The work is over: what is still on the fire goes back into their arms as far as they can hold it, and else on the ground where they are. */
export function offTheFire({ stacks, canLie }: Ground, who: Actor, work: Actor['crafting']): OffTheFire | undefined {
  if (work?.doing !== 'cooking' || !work.raw) return undefined;
  const { raw } = work;
  const [kind] = RECIPES.cooking.takes;
  const { carrying } = who;
  const free = carrying && carrying.kind !== kind ? 0 : stackLimit(kind) - (carrying?.count ?? 0);
  const held = Math.min(raw.count, free);
  if (held > 0) who.carrying = together(kind, carrying, { ...raw, count: held });
  const before = lying(stacks.values(), kind);
  const lies = held < raw.count ? settle(stacks, { kind, ...raw, count: raw.count - held }, who.position, who.inside, canLie(who)) : 0;
  return { kind, held, lies, before };
}
