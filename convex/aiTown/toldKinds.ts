// From which contract a kind of thing is told, for those that did not come with things themselves. What an older CLI has no
// word for it is told nothing of, or, where it knows something that does the same for it, that it is one of those. What
// is sat at, buys, stores or can be read has its contract in the table of its own, and goods in theirs (stacks.ts).
import { FIRE_CONTRACT, FISHING_CONTRACT, FURNITURE_CONTRACT, HOMES_CONTRACT, MERCHANT_CONTRACT, NUTRITION_CONTRACT, NEW_TOWN_CONTRACT, SAWMILL_CONTRACT, SMITHY_CONTRACT, SHELTER_CONTRACT, STAIRS_CONTRACT, TOOLS_CONTRACT, WOOD_CONTRACT, knows, BETTER_FURNITURE_CONTRACT } from '../contract';
import { READABLES, isReadable } from './board';
import { BUILDING_SITE, LEAN_TO, STRAW_BED, WORKBENCH } from './builds';
import { BUYERS, isBuyer } from './buyers';
import { WINDMILL } from './crafting';
import { PICKLING_BARREL, SALTING_BARREL } from './curing';
import { FIRE_PIT, STOVE } from './fires';
import { ANVIL, COUNTER, FIREPLACE, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import { isFurniture, newPieces, isBed, isBetter, isChest } from './furniture';
import { MERCHANT, MERCHANT_HORSE } from './merchantPlace';
import { RUN_DOWN_HOUSE } from './publicHouse';
import { FISHING_SPOT, STUMP, TREE } from './reach';
import { SEATING_KINDS, isSeating } from './seating';
import { knowsStack } from './stacks';
import { STORES } from './stores';

// What the map of the new town has that players do not build (epic town-b4k): the public building's stove (fires.ts), the
// map on its wall, and the rocks that ore is mined from, which are rubble until they are back (town-beo.6).
export { STOVE };
export const TOWN_MAP = 'town map';
export const COPPER_ROCK = 'copper rock';
export const IRON_ROCK = 'iron rock';
export const RUBBLE = 'rubble';

/** `since`: the first contract that is told of it. `before`: the kind that an older CLI is told it is; absent: it is told nothing. */
export const TOLD: Record<string, { since: string; before?: string }> = {
  [FISHING_SPOT]: { since: FISHING_CONTRACT },
  [TREE]: { since: WOOD_CONTRACT },
  [STUMP]: { since: WOOD_CONTRACT },
  [FIRE_PIT]: { since: FIRE_CONTRACT },
  [WORKBENCH]: { since: TOOLS_CONTRACT },
  [SALTING_BARREL]: { since: NUTRITION_CONTRACT },
  [PICKLING_BARREL]: { since: NUTRITION_CONTRACT },
  [BUILDING_SITE]: { since: TOOLS_CONTRACT },
  [STOVE]: { since: NEW_TOWN_CONTRACT, before: FIRE_PIT },
  [TOWN_MAP]: { since: NEW_TOWN_CONTRACT },
  [RUN_DOWN_HOUSE]: { since: HOMES_CONTRACT },
  smithy: { since: SMITHY_CONTRACT },
  [FURNACE]: { since: SMITHY_CONTRACT },
  [ANVIL]: { since: SMITHY_CONTRACT },
  [COPPER_ROCK]: { since: SMITHY_CONTRACT },
  [RUBBLE]: { since: SMITHY_CONTRACT },
  sawmill: { since: SAWMILL_CONTRACT },
  mill: { since: SAWMILL_CONTRACT },
  bakery: { since: SAWMILL_CONTRACT },
  [SAW_BENCH]: { since: SAWMILL_CONTRACT },
  [MILLSTONE]: { since: SAWMILL_CONTRACT, before: WINDMILL },
  [COUNTER]: { since: SAWMILL_CONTRACT },
  [IRON_ROCK]: { since: SAWMILL_CONTRACT },
  house: { since: HOMES_CONTRACT },
  [FIREPLACE]: { since: HOMES_CONTRACT, before: FIRE_PIT },
  // Beds and chests were there before they were goods too.
  ...Object.fromEntries(newPieces().map((kind) => [kind, { since: isBetter(kind) ? BETTER_FURNITURE_CONTRACT : FURNITURE_CONTRACT, ...(isBed(kind) ? { before: 'bed' } : isChest(kind) ? { before: 'chest' } : {}) }])),
  // Gone through with the command for a door.
  stairs: { since: STAIRS_CONTRACT, before: 'door' },
  [MERCHANT]: { since: MERCHANT_CONTRACT },
  [MERCHANT_HORSE]: { since: MERCHANT_CONTRACT },
  // Slept in with the same command, and rented so.
  [STRAW_BED]: { since: SHELTER_CONTRACT, before: 'bed' },
  [LEAN_TO]: { since: SHELTER_CONTRACT, before: 'bed' },
};

/** The first contract that is told of a kind of thing, but for goods; undefined: every CLI is. */
export const sinceThing = (kind: string): string | undefined =>
  isSeating(kind) && !isFurniture(kind) ? SEATING_KINDS[kind].contract : isBuyer(kind) ? BUYERS[kind].contract : Object.hasOwn(STORES, kind) ? STORES[kind].contract : isReadable(kind) ? READABLES[kind].contract : TOLD[kind]?.since;

/** As which kind a CLI is told of a thing, or goods, of a kind; undefined: it is told nothing of it. Of furniture, as it stands: what lies on the ground is goods (`knowsStack`). */
export function kindFor(contract: string | undefined, kind: string): string | undefined {
  const since = sinceThing(kind);
  if ((!since || knows(contract, since)) && (isFurniture(kind) || knowsStack(contract, kind))) return kind;
  const before = TOLD[kind]?.before;
  return before && kindFor(contract, before);
}
