// What a player makes of goods at a thing that is ready for it, one after another, into their arms: bread at a lit
// oven (town-ryd.6, town-8lk.6), cooked fish at a lit fire pit (town-8lk.4), soup at a lit stove (town-b4k.10), and the other foods (town-eno.9). Each
// is a row of `RECIPES` (recipeTable.ts); the rest is the same for all. It is an activity as tilling is (crafting.ts): one at a
// time, ended by walking, stopping, fainting or sleep, and its end is told.
//
// Goods come out of the thing itself, as flour and water out of an oven, and are used when an item is done, so one cut
// short leaves its goods where they are; one player at a time does it there. Or they come out of the arms, as raw fish
// does. The arms hold one kind of thing and what is made goes into them, so those goods are on the fire from the
// start (`raw`, in the work itself), each player's own, and several make it there at once; what is not done when
// the work ends is theirs again (`offTheFire`). Either way what is made is kept, and nothing is lost.
//
// Some of it can't be done without a tool on the belt (`needs`): forging, and gutting a fish, which is done wherever one
// stands (town-beo.7, town-beo.8). The tool sets the pace too. And something else may do as well as what a recipe takes
// (`accepts`): scrap for ore, a gutted fish for a raw one. That is used first.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The
// commands are in recipeCommands.ts.

import type { Actor } from './actor';
import { takeTool, toolFor } from './belt';
import { heldIn, setHeld, thingsInReach, usable } from './containers';
import type { CraftEndReason, Crafting, Making, Raw } from './crafting';
import { burnsLogs, isLit, stoke, worksAs } from './fires';
import { lying } from './putBy';
import { FIRST_MADE, RECIPES, Recipe, outOfArms } from './recipeTable';
import { armsHold } from './body';
import { Carrying, Stack, WATER, settle, stackKindOf, together } from './stacks';
import { handSpeed } from './practice';
import type { FeeDue, NotLet, Unpaid } from './rents';
import type { ThingDef, ThingState } from './things';
import { isTool } from './tools';
import { wearByMaking, wornOutAt } from './upkeep';
import { Pace, timed, workTime } from './workSpeed';
import { Make, WORKS } from './works';

export { FIRST_MADE, RECIPES };
export type { Recipe };

type States = Map<string, ThingState>;

/** What is being made. Work saved, or begun, without it is the first of its kind. */
export const madeBy = (work: Pick<Making, 'doing' | 'makes'>): string => work.makes ?? firstMade(work.doing) ?? '';
const firstMade = (doing: Make): string | undefined => (FIRST_MADE as Partial<Record<Make, string>>)[doing];
export const isMaking = (work: Crafting | undefined): work is Making => !!work && 'makes' in WORKS[work.doing];
/** Who makes something out of what is in a thing, if anyone: one at a time does. */
export const makerAt = <P extends { crafting?: Crafting }>(players: Iterable<P>, thingId: string): P | undefined =>
  [...players].find(({ crafting }) => isMaking(crafting) && crafting.thingId === thingId && RECIPES[madeBy(crafting)]?.from === 'thing');

/** The kinds of goods that do for one that a recipe takes, in the order they are used. */
export const doFor = ({ accepts = {} }: Recipe, kind: string) => [...(accepts[kind] ?? []), kind];
/** What is missing in a thing for one more. */
const missing = (recipe: Recipe, states: States, id: string) =>
  recipe.from === 'arms' ? [] : Object.keys(recipe.takes).filter((kind) => doFor(recipe, kind).reduce((sum, k) => sum + heldIn(states, id, k), 0) < recipe.takes[kind]);
/** One more is made: what goes into it is out of the thing. */
function useUp(recipe: Recipe, states: States, id: string) {
  for (const [kind, each] of Object.entries(recipe.takes)) {
    let left = each;
    for (const k of doFor(recipe, kind)) {
      const used = Math.min(left, heldIn(states, id, k));
      if (used) setHeld(states, id, k, heldIn(states, id, k) - used);
      left -= used;
    }
  }
}
/** Whether they lack the tool that it can't be done without. */
const lacksTool = ({ needs }: Recipe, who: Actor) => !!needs && !toolFor(who, needs);
/** How fast they do it: by the tool for it, and their trade. */
const speedAt = ({ doing, needs }: Recipe, who: Actor) => handSpeed(who, doing, needs);
const isOut = (states: States, thing: Pick<ThingDef, 'id' | 'kind'>) => burnsLogs(thing.kind) && !isLit(states, thing);

/** Why the arms can't take another. A tool that finds no place on the belt or in them goes on the ground (town-p59.8). */
const noRoom = (makes: string, { carrying, ...who }: Pick<Actor, 'carrying' | 'body'>) =>
  !carrying || isTool(makes) ? undefined : carrying.kind !== makes ? ('otherKind' as const) : carrying.count + (RECIPES[makes].gives ?? 1) > armsHold(who, makes) ? ('full' as const) : undefined;

/** What is in reach in its place: the kind of thing at which other foods are made, of the same work, and whether they hold what would be made of. */
type Other = { kind: string; holds: boolean };
/** Where some food is made by the same work, but not this one: a stove, for one who would roast a fish. */
function otherInReach({ doing, at, from, takes }: Recipe, things: ThingDef[], who: Actor): Other | undefined {
  const isMadeAt = (kind: string) => worksAs(kind) !== at && Object.values(RECIPES).some((r) => r.doing === doing && r.at === worksAs(kind));
  const [thing] = thingsInReach(things, who, isMadeAt);
  return thing && { kind: thing.kind, holds: from === 'arms' && !!who.carrying && who.carrying.kind in takes };
}

export type MakePlan =
  // `thing`: absent for what is made wherever one stands.
  | { ok: true; makes: string; thing?: ThingDef; raw?: Raw }
  // Why not: no such thing in reach; its fee is not paid for today, or its owner lets nobody in; the tool for it is not on the belt; someone else is at it;
  // its fire is out; it lacks some of the goods; the arms don't hold them; the arms hold something else, or as many as they can. `at`: the kind of thing in reach, where that is not the one the recipe names.
  | { ok: false; reason: 'none'; other?: Other }
  | { ok: false; reason: 'fireOut'; at?: string }
  | { ok: false; reason: 'noTool' }
  // It is worn out, or the building it is in (upkeep.ts).
  | { ok: false; reason: 'wornOut'; of: 'thing' | 'building' }
  | Unpaid
  | NotLet
  | { ok: false; reason: 'taken'; by: string; at?: string }
  | { ok: false; reason: 'lacks'; what: string[]; at?: string }
  | { ok: false; reason: 'notCarried'; what: string; holding?: Carrying; at?: string }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** Where a player would make it (`makes`, a row of RECIPES): at the nearest thing in reach that is ready. `makerIn`: who else makes something in one; `feeDue`: what they still have to pay to use one (rents.ts); `count`: how many tools: one, if it is not said, and no more than they carry the goods for. */
export function planMake(makes: string, things: ThingDef[], states: States, who: Actor, makerIn: (thingId: string) => string | undefined, feeDue: FeeDue, count = 1): MakePlan {
  const recipe = RECIPES[makes];
  const by = (t: ThingDef) => (recipe.from === 'thing' ? makerIn(t.id) : undefined);
  const all = recipe.at === undefined ? [] : thingsInReach(things, who, (kind) => worksAs(kind) === recipe.at);
  if (recipe.at !== undefined && !all.length) {
    const other = otherInReach(recipe, things, who);
    return { ok: false, reason: 'none', ...(other ? { other } : {}) };
  }
  const theirs = usable(all, feeDue);
  if (!theirs.ok) return theirs;
  const { reach } = theirs;
  if (lacksTool(recipe, who)) return { ok: false, reason: 'noTool' };
  const itsKind = (t: ThingDef | undefined) => (!t || t.kind === recipe.at ? {} : { at: t.kind });
  const thing = reach.find((t) => !by(t) && !wornOutAt(states, t) && !isOut(states, t) && !missing(recipe, states, t.id).length);
  if (reach.length && !thing) {
    const [nearest] = reach;
    const at = itsKind(nearest);
    const other = by(nearest);
    if (other) return { ok: false, reason: 'taken', by: other, ...at };
    const of = wornOutAt(states, nearest);
    if (of) return { ok: false, reason: 'wornOut', of };
    if (isOut(states, nearest)) return { ok: false, reason: 'fireOut', ...at };
    return { ok: false, reason: 'lacks', what: missing(recipe, states, nearest.id), ...at };
  }
  const { carrying } = who;
  if (recipe.from === 'arms') {
    const [what, each] = outOfArms(recipe);
    if (!carrying || !doFor(recipe, what).includes(carrying.kind) || carrying.count < each) return { ok: false, reason: 'notCarried', what, ...(carrying ? { holding: carrying } : {}), ...itsKind(thing) };
    const { kind, age } = carrying;
    const used = isTool(makes) ? each * Math.min(count, Math.floor(carrying.count / each)) : carrying.count;
    return { ok: true, makes, thing, raw: { ...(kind === what ? {} : { kind }), count: used, ...(age === undefined ? {} : { age }) } };
  }
  const problem = noRoom(makes, who);
  return problem ? { ok: false, reason: problem, holding: carrying! } : { ok: true, makes, thing };
}

/** The food a player names to `bake` or `cook`: by its name, or by what it is made of in the arms ("cook raw fish"). */
export function foodNamed(doing: Make, name: string): string | undefined {
  const kind = stackKindOf(name);
  const isMeant = ([makes, r]: [string, Recipe]) => r.doing === doing && (makes === kind || (r.from === 'arms' && !!kind && doFor(r, outOfArms(r)[0]).includes(kind)));
  return Object.entries(RECIPES).find(isMeant)?.[0];
}
/** How a player is offered it: `bake bread`, `cook raw fish`; `holding`: what they carry, by which it is named if that does for it: `cook gutted fish`. */
export function askedAs(makes: string, holding?: string): string {
  const recipe = RECIPES[makes];
  if (recipe.from !== 'arms') return makes;
  const [what] = outOfArms(recipe);
  return holding && doFor(recipe, what).includes(holding) ? holding : what;
}

/** The foods there are recipes for, of those a CLI knows. */
export const foodsMade = (doing: Make, known: (kind: string) => boolean) => Object.keys(RECIPES).filter((makes) => RECIPES[makes].doing === doing && known(makes));

export type Choice =
  | { makes: string; plan: MakePlan }
  // More than one could be made now, and none was named.
  | { which: string[] };
/** What is made when a player names nothing: the one that could be now; with none, the one that comes nearest to it, to refuse. */
export function whatToMake(foods: string[], planOf: (makes: string) => MakePlan): Choice {
  const plans = foods.map((makes) => ({ makes, plan: planOf(makes) }));
  const can = plans.filter(({ plan }) => plan.ok);
  if (can.length > 1) return { which: can.map(({ makes }) => makes) };
  const inArms = plans.find(({ plan }) => !plan.ok && plan.reason === 'none' && plan.other?.holds);
  // Those made at what is in reach, if anything is.
  const here = plans.filter(({ plan }) => plan.ok || plan.reason !== 'none');
  const near = here.length ? here : plans;
  // What they hold and can't use here is what they mean; else one that wants nothing but free arms comes nearer than one that wants goods.
  return can[0] ?? inArms ?? near.find(({ plan }) => !plan.ok && plan.reason !== 'lacks' && plan.reason !== 'notCarried') ?? near.find(({ makes }) => Object.values<string>(FIRST_MADE).includes(makes)) ?? near[0];
}

/** The work as it begins. `count`: how many to make; absent: as many as can be. */
export const making = (doing: Making['doing'], { thing, raw, makes }: MakePlan & { ok: true }, { count, ...how }: { count?: number } & Pace): Making =>
  ({
    doing,
    ...(thing ? { thingId: thing.id } : {}),
    done: 0,
    ...timed(RECIPES[makes].ms, how),
    ...(makes === firstMade(doing) ? {} : { makes }),
    ...(raw ? { raw } : {}),
    ...(count === undefined ? {} : { count }),
  }) as Making;
/** The pace that someone makes something at. */
export const paceOf = (makes: string, who: Actor, { spirits }: Pace): Pace => ({ spirits, speed: speedAt(RECIPES[makes], who) });

// What ran out, as the event says it, where nothing but these is used.
const RAN_OUT: Record<string, CraftEndReason> = { flour: 'noFlour', [WATER]: 'noWater' };
const ranOut = (lacks: string[]): CraftEndReason => (!lacks.every((kind) => RAN_OUT[kind]) ? 'ranOut' : lacks.length > 1 ? 'neither' : RAN_OUT[lacks[0]]);

/** Works on for `dt` of game time. Returns why it is over, or undefined while it goes on. `lay`: puts a tool on the ground beside them that they have no place for; `used`: one more is made, with the tool that it needs. */
export function workMake(things: ThingDef[], states: States, who: Actor, work: Making, dt: number, lay: (tool: Carrying) => void, used: () => void = () => {}): CraftEndReason | undefined {
  const makes = madeBy(work);
  const recipe = RECIPES[makes];
  // One whose recipe is no longer there is over, as one whose oven is gone.
  if (!recipe) return 'gone';
  const thing = thingsInReach(things, who, (kind) => worksAs(kind) === recipe.at).find((t) => t.id === work.thingId);
  if (!thing && recipe.at !== undefined) return 'gone';
  const fromArms = recipe.from === 'arms';
  const [, each] = outOfArms(recipe);
  const { gives = 1 } = recipe;
  for (let time = dt; ; ) {
    if ((fromArms && (work.raw?.count ?? 0) < each) || (work.count !== undefined && work.done >= work.count)) return 'done';
    const problem = noRoom(makes, who);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    if (thing && wornOutAt(states, thing)) return 'wornOut';
    if (thing && isOut(states, thing)) return 'fireOut';
    if (lacksTool(recipe, who)) return 'noTool';
    const lacks = thing ? missing(recipe, states, thing.id) : [];
    if (lacks.length) return ranOut(lacks);
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    if (fromArms) {
      const { count, ...raw } = work.raw!;
      if (count > each) work.raw = { ...raw, count: count - each };
      else delete work.raw;
    } else if (thing) useUp(recipe, states, thing.id);
    // Before a hammer that they made is on the belt too: it is not the one that they made it with.
    used();
    if (isTool(makes) && (work.doing === 'toolmaking' || work.doing === 'forging')) {
      const tool = { kind: makes, count: 1 };
      const to = takeTool(who, tool);
      if (!to) lay(tool);
      work.went = [...(work.went ?? []), to ?? 'ground'];
    } else who.carrying = together(makes, who.carrying, { count: gives });
    work.done += gives;
    if (thing) {
      wearByMaking(states, thing);
      stoke(states, thing);
    }
    work.left = workTime(recipe.ms, { ...work, speed: speedAt(recipe, who) });
  }
}

/** The ground on which what does not fit in the arms is laid: the stacks there, and whether something can lie on a tile. */
export type Ground = { stacks: Map<string, Stack>; canLie: (who: Actor) => (x: number, y: number) => boolean };
/** What came off the fire not done: how many are in the arms again, how many lie on the ground, and what lay there `before`. */
export type OffTheFire = { kind: string; held: number; lies: number; before: Map<string, number> };

/** The work is over: what is still on the fire goes back into their arms as far as they can hold it, and else on the ground where they are. */
export function offTheFire({ stacks, canLie }: Ground, who: Actor, work: Actor['crafting']): OffTheFire | undefined {
  if (!isMaking(work) || !work.raw) return undefined;
  const { kind = outOfArms(RECIPES[madeBy(work)])[0], ...raw } = work.raw;
  const { carrying } = who;
  const free = carrying && carrying.kind !== kind ? 0 : armsHold(who, kind) - (carrying?.count ?? 0);
  const held = Math.min(raw.count, free);
  if (held > 0) who.carrying = together(kind, carrying, { ...raw, count: held });
  const before = lying(stacks.values(), kind);
  const lies = held < raw.count ? settle(stacks, { kind, ...raw, count: raw.count - held }, who.position, who.inside, canLie(who)) : 0;
  return { kind, held, lies, before };
}
