import { stageOf } from '../convex/aiTown/building';
import { BUILDS } from '../convex/aiTown/builds';
import type { Placed } from '../convex/aiTown/placed';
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
