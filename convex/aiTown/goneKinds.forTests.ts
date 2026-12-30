// For tests only (not deployed, as its name has more than one dot): what the town no longer has (town-b4k.9), so that no text
// that players read sends them to it.
import { defaultWorldMap } from '../map';
import { BUILDING_SITE, isBuild } from './builds';
import { FITTINGS } from './fittings';
import { MERCHANT, MERCHANT_HORSE } from './merchantPlace';
import { oldTown } from './oldTown.forTests';
import { RUN_DOWN_HOUSE } from './publicHouse';
import { STUMP } from './reach';
import { STACK_KINDS } from './stacks';
import { SOIL, THING_KINDS } from './things';
import { RUBBLE } from './toldKinds';

const map = defaultWorldMap();
/** Whether the town has some of a kind of thing, or players can build one. */
export const isInTown = (kind: string) => isBuild(kind) || kind in FITTINGS || !!map.things?.some((t) => t.kind === kind);
/** The kinds of thing, and the buildings of the old town, that there are none of and that nobody can build. */
export function goneKinds(): string[] {
  // What the game itself makes of others, a felled tree, a mined rock, the public house while it is run-down; and who comes on some days.
  const made = [STUMP, RUBBLE, SOIL, BUILDING_SITE, MERCHANT, MERCHANT_HORSE, RUN_DOWN_HOUSE];
  const kinds = Object.keys(THING_KINDS).filter((kind) => !isInTown(kind) && !made.includes(kind) && !(kind in STACK_KINDS));
  const places = (oldTown().places ?? []).map((p) => p.name.replace(/^the /, '')).filter((name) => !map.places?.some((p) => p.name === `the ${name}`) && !isBuild(name));
  return [...kinds, ...places];
}
