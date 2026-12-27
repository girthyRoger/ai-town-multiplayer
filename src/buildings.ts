import { FASTENS, stageOf } from '../convex/aiTown/building';
import { BUILDS } from '../convex/aiTown/builds';
import { STOVE } from '../convex/aiTown/fires';
import type { Placed } from '../convex/aiTown/placed';
import type { ThingDef, ThingState } from '../convex/aiTown/things';
import type { BuildingStage } from './pictures';

// What the page shows of what players put up (epic town-beo): how far it is built, whose it is, and whether anyone looks after it.

/** Whose a thing is; what is fitted into a building is its owner's. Undefined: nobody's, or one of the map's own. */
export function ownerOf(placed: ReadonlyMap<string, Placed>, id: string) {
  const thing = placed.get(id);
  return thing?.area === undefined ? thing?.owner : placed.get(thing.area)?.owner;
}

/** Whether it is a building, or is to be one, and not a campfire or a workbench: those have a class of tile. */
export const isBuilding = (kind: string) => BUILDS[kind]?.classId !== undefined;

/** How a building is drawn: a site by the share of its work that is done, and one that stands and is nobody's as abandoned. */
export const buildingStage = (building: Pick<Placed, 'kind' | 'site' | 'owner'>): BuildingStage => (building.site || building.owner ? stageOf(building) : 'overgrown');

type Goods = Array<{ kind: string; count: number }>;
/**
 * What was brought to a site, in two: what still waits there, and what is built in. The row has all that was ever brought, what is
 * built in too, and only how many pieces that is; what fastens a building (its nails) is no piece, and waits until it stands.
 */
export function materialsOf({ brought, done }: NonNullable<Placed['site']>): { waiting: Goods; builtIn: Goods } {
  let left = done;
  const used = brought.map(({ kind, count }) => {
    const pieces = FASTENS.has(kind) ? 0 : Math.min(left, count);
    left -= pieces;
    return { kind, count: pieces };
  });
  const some = (goods: Goods) => goods.filter(({ count }) => count > 0);
  return { waiting: some(brought.map(({ kind, count }, i) => ({ kind, count: count - used[i].count }))), builtIn: some(used) };
}

/** The one building of the map's own (data/places.ts), which the page draws, as how it looks changes. */
export const PUBLIC_HOUSE = 'public-house';
// From how much wear on it is drawn run-down, in percent. It stands in for Upkeep's own number (town-b4k.10).
const RUN_DOWN = 50;
/** Whether the public building is run-down: by how worn its stove is, which is all there that wears. */
export const isRunDown = (states: ReadonlyMap<string, ThingState>, things: Array<Pick<ThingDef, 'id' | 'kind'>>) =>
  things.some(({ id, kind }) => kind === STOVE && (states.get(id)?.wear ?? 0) >= RUN_DOWN);
