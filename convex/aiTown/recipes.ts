// What a player makes of goods at a thing that is ready for it, one after another, into their arms: bread at an oven
// (town-ryd.6). Each is a row of `RECIPES`; the rest is the same for all. It is an activity as tilling is
// (crafting.ts): one at a time, ended by walking, stopping, talking, fainting or sleep, and its end is told.
//
// Goods are used when an item is done, so one cut short leaves its goods where they are, and what is made is kept.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The
// commands are in recipeCommands.ts.

import type { Actor } from './actor';
import { OVEN, heldIn, setHeld, thingsInReach } from './containers';
import { CraftEndReason, LOAF_MS, Making } from './crafting';
import { BREAD, Carrying, WATER, stackLimit, together } from './stacks';
import type { ThingDef, ThingState } from './things';

type States = Map<string, ThingState>;

export type Recipe = {
  /** The kind of thing it is made at. One player at a time does. */
  at: string;
  /** What one takes: one of each, out of that thing. */
  takes: string[];
  makes: string;
  /** Game time for one. */
  ms: number;
};
export const RECIPES: Record<Making['doing'], Recipe> = {
  baking: { at: OVEN, takes: ['flour', WATER], makes: BREAD, ms: LOAF_MS },
};

/** What is missing in a thing for one more. */
const missing = ({ takes }: Recipe, states: States, id: string) => takes.filter((kind) => heldIn(states, id, kind) <= 0);

/** Why the arms can't take another. */
const noRoom = ({ makes }: Recipe, carrying: Carrying | undefined) =>
  !carrying ? undefined : carrying.kind !== makes ? ('otherKind' as const) : carrying.count >= stackLimit(makes) ? ('full' as const) : undefined;

export type MakePlan =
  | { ok: true; thing: ThingDef }
  // Why not: no such thing in reach; someone else is at it; it lacks some of the goods; the arms hold something else, or as
  // many as they can.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'taken'; by: string }
  | { ok: false; reason: 'lacks'; what: string[] }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** Where a player would make it: at the nearest thing in reach that is ready. `makerAt`: who else is at one. */
export function planMake(doing: Making['doing'], things: ThingDef[], states: States, who: Actor, makerAt: (thingId: string) => string | undefined): MakePlan {
  const recipe = RECIPES[doing];
  const reach = thingsInReach(things, who, (kind) => kind === recipe.at);
  if (!reach.length) return { ok: false, reason: 'none' };
  const thing = reach.find((t) => !makerAt(t.id) && !missing(recipe, states, t.id).length);
  if (!thing) {
    const by = makerAt(reach[0].id);
    return by ? { ok: false, reason: 'taken', by } : { ok: false, reason: 'lacks', what: missing(recipe, states, reach[0].id) };
  }
  const problem = noRoom(recipe, who.carrying);
  return problem ? { ok: false, reason: problem, holding: who.carrying! } : { ok: true, thing };
}

/** The work as it begins. `count`: how many to make; absent: as many as can be. */
export const making = (doing: Making['doing'], thing: ThingDef, count?: number): Making => ({
  doing,
  thingId: thing.id,
  left: RECIPES[doing].ms,
  done: 0,
  ...(count === undefined ? {} : { count }),
});

// What ran out, as the event says it.
const RAN_OUT: Record<string, CraftEndReason> = { flour: 'noFlour', [WATER]: 'noWater' };

/** Works on for `dt` of game time. Returns why it is over, or undefined while it goes on. */
export function workMake(things: ThingDef[], states: States, who: Actor, work: Making, dt: number): CraftEndReason | undefined {
  const recipe = RECIPES[work.doing];
  if (!thingsInReach(things, who, (kind) => kind === recipe.at).some((t) => t.id === work.thingId)) return 'gone';
  for (let time = dt; ; ) {
    if (work.count !== undefined && work.done >= work.count) return 'done';
    const problem = noRoom(recipe, who.carrying);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    const lacks = missing(recipe, states, work.thingId);
    if (lacks.length) return lacks.length > 1 ? 'neither' : RAN_OUT[lacks[0]];
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    for (const kind of recipe.takes) setHeld(states, work.thingId, kind, heldIn(states, work.thingId, kind) - 1);
    who.carrying = together(recipe.makes, who.carrying, { count: 1 });
    work.done += 1;
    work.left = recipe.ms;
  }
}
