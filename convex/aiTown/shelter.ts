// Rough shelter (town-4rn.19): a straw bed on open ground, and a lean-to over one, the rungs below a house's bed. Both are built
// as a workbench is (builds.ts), and slept in as a bed is (rest.ts).
//
// Straw that a lean-to stands over is fitted into it: a row of its own, whose `area` is the lean-to (placed.ts). It has no place on
// the map by itself any more (mapNow.ts): the lean-to is what is seen, slept in and let, so that all of that outlives the straw.
// Straw wears by the town day on which someone sleeps on it, and is gone once it is worn out; the lean-to never wears.
//
// The rules here work on plain data, as in building.ts, so the engine and the player API decide in the same way.
import { LEAN_TO, STRAW_BED } from './builds';
import { Clock, timeOfDay } from './clock';
import { isBed } from './furniture';
import type { Placed } from './placed';
import type { ThingDef, ThingState } from './things';
import { WORN_OUT } from './wear';

type AllPlaced = ReadonlyMap<string, Placed>;
type Thing = Pick<ThingDef, 'id' | 'kind'>;

/** What one town day on which someone sleeps on it uses up of a straw bed, in percent: five nights. A trial number (town-4rn.20). */
export const STRAW_WEARS = 20;

export const isShelter = (kind: string) => kind === STRAW_BED || kind === LEAN_TO;

/** What lies in a lean-to: its straw, or the place where some is being laid. */
const layerIn = (placed: AllPlaced, leanTo: string) => [...placed.values()].find((p) => p.area === leanTo && p.kind === STRAW_BED);
/** The straw that someone at a straw bed or a lean-to would lie on; undefined: there is none. */
export function strawOf(placed: AllPlaced, id: string): Placed | undefined {
  const put = placed.get(id);
  const straw = put?.kind === LEAN_TO ? layerIn(placed, id) : put;
  return straw?.kind === STRAW_BED && !straw.site ? straw : undefined;
}
/** Whether a thing can be slept in at all, whoever may: a bed, a straw bed, and a lean-to with straw in it. */
export const canBeSleptIn = (placed: AllPlaced, { id, kind }: Thing) => isBed(kind) || (isShelter(kind) && !!strawOf(placed, id));
/** Whether it is part of what stands over it, and nothing by itself. */
export const isUnderRoof = ({ kind, area, site }: Pick<Placed, 'kind' | 'area' | 'site'>) => kind === STRAW_BED && area !== undefined && !site;

/** The lean-to that has its top left cell there, and no straw nor any being laid. */
export const bareLeanToAt = (placed: AllPlaced, x: number, y: number) =>
  [...placed.values()].find((p) => p.kind === LEAN_TO && p.x === x && p.y === y && !p.site && !layerIn(placed, p.id));
/** The straw bed that has its top left cell there, and no lean-to over it. */
export const openStrawAt = (placed: AllPlaced, x: number, y: number) =>
  [...placed.values()].find((p) => p.kind === STRAW_BED && p.x === x && p.y === y && !p.site && p.area === undefined);
/** Whether a lean-to could be begun over the straw bed there: none is, yet. */
export const canBeRoofed = (placed: AllPlaced, x: number, y: number) =>
  !!openStrawAt(placed, x, y) && ![...placed.values()].some((p) => p.kind === LEAN_TO && p.x === x && p.y === y);

/** A lean-to stands: the straw under it is its own from now on, and so its owner's. Its id, if there is any. */
export function roofOver(placed: Map<string, Placed>, leanTo: Placed): string | undefined {
  const straw = openStrawAt(placed, leanTo.x, leanTo.y);
  if (!straw) return undefined;
  const { owner: _, formerly: __, ...rest } = straw;
  placed.set(straw.id, { ...rest, area: leanTo.id });
  return straw.id;
}

/** Someone lies down there: the straw wears by it, once a town day. */
export function wearStraw({ placed, things, clock }: { placed: Map<string, Placed>; things: Map<string, ThingState>; clock?: Clock }, id: string) {
  const straw = strawOf(placed, id);
  const { day } = timeOfDay(clock);
  if (!straw || straw.usedDay === day) return;
  const state = things.get(straw.id) ?? { id: straw.id };
  things.set(straw.id, { ...state, wear: Math.min(WORN_OUT, (state.wear ?? 0) + STRAW_WEARS) });
  placed.set(straw.id, { ...straw, usedDay: day });
}

/** Whether straw is worn out and its last day is over: until then it can be slept on again, so that a night that was cut short is not lost. */
export const isSpent = ({ things, clock }: { things: ReadonlyMap<string, ThingState>; clock?: Clock }, { id, kind, site, usedDay }: Placed) =>
  kind === STRAW_BED && !site && (things.get(id)?.wear ?? 0) >= WORN_OUT && usedDay !== timeOfDay(clock).day;
/** What someone asleep on it is asleep in: the lean-to over it, or the straw bed itself. */
export const bedOfStraw = ({ id, area }: Pick<Placed, 'id' | 'area'>) => area ?? id;
