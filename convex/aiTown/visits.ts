// Who is in what stands, so that it is not given up as unused (town-beo.5): its owner, whoever has furniture of their own there by the owner's leave, or whoever has paid for the use of something
// in it, by being in its room, or on the floor above it, or, of what has none, a sawmill's shed or a workbench, at it. To be there is no work done there, so a
// building does not wear by it (upkeep.ts). The rule here works on plain data.
import type { Actor } from './actor';
import { buildingOf } from './areas';
import { BUILDS, footprint } from './builds';
import { Clock, DAY_MS } from './clock';
import { Allowing, isBroughtByLeave } from './permissions';
import { Placed, fittingsOf } from './placed';
import { withinReach } from './reach';
import { Rents, lettingTo } from './rents';
import { careFor, unusedOf } from './upkeep';

/** Game time unused below which a visit is not noted: else the row of whatever someone is in would be written at every step. */
export const NOTED_FROM = DAY_MS / 24;

type AllPlaced = Map<string, Placed>;
const isIn = ({ inside, position }: Actor, thing: Placed) =>
  BUILDS[thing.kind].room ? buildingOf(inside) === thing.id : inside === undefined && withinReach(position, { kind: thing.kind, cells: footprint(thing).map((cell) => [...cell]) });
/** Whether it is theirs, or something in it is, for as long as they have paid for it. */
const hasRight = (world: Allowing & { placed: AllPlaced; rents?: Rents; clock: Clock }, { human }: Actor, thing: Placed) =>
  human !== undefined &&
  (thing.owner!.character === human ||
    [thing, ...fittingsOf(world.placed, thing.id)].some((part) => {
      // A bed of their own there, say.
      if (part.owner?.character === human && isBroughtByLeave(world, part)) return true;
      const letting = lettingTo(world, human)(part);
      return !!letting && !letting.mine && !!letting.paid;
    }));

/** Of what is somebody's, and has stood unused for a while, nobody has left that which someone with a right to it is in. */
export function noteVisits(world: Allowing & { placed: AllPlaced; players: ReadonlyMap<string, Actor>; rents?: Rents; clock: Clock }) {
  for (const thing of world.placed.values()) {
    if (thing.site || !thing.owner || thing.idleFor < NOTED_FROM || !unusedOf(thing.kind)) continue;
    for (const who of world.players.values()) if (isIn(who, thing) && hasRight(world, who, thing)) careFor(world.placed, thing.id);
  }
}
