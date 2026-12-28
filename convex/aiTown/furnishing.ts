// Furnishing a building (town-eno.24): a piece of furniture that someone carries is placed in the next free place that the room
// has for one, and does what it does only there; and what is placed is taken up again into empty arms. Whose the building is
// places and takes up there; what stands in an abandoned one is anyone's to take, and nobody places anything in it.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The commands
// are in furnishingCommands.ts, and what the pieces are in furniture.ts.
import type { Actor } from './actor';
import { NoRoom, roomFor } from './belt';
import { buildingOf } from './areas';
import { BUILDS, IN_YOUR_HOME, floorsOf, homeSpotsOf } from './builds';
import type { Clock } from './clock';
import { goodsHeld, thingsInReach } from './containers';
import { FURNITURE, TABLE, isFurniture } from './furniture';
import { guestOf } from './guests';
import { ownerOf } from './homes';
import { aThing, capital, listNames } from './names';
import type { Placed } from './placed';
import { slotCorner } from './rooms';
import { Carrying, some, told } from './stacks';
import type { Stores } from './stores';
import type { ThingDef, ThingState } from './things';
import type { Point } from '../util/types';

type AllPlaced = ReadonlyMap<string, Placed>;
type Refused<Why> = { ok: false } & Why;

// ---------------------------------------------------------------------------
// Placing
// ---------------------------------------------------------------------------

export type NoPlace =
  // They are in no building that has places for furniture; they are under those it has; it is another's, or nobody's; all places for such a piece are taken.
  | { reason: 'notInHouse' }
  | { reason: 'homeAbove'; building: string }
  | { reason: 'notYours'; building: string; owner?: string }
  | { reason: 'noPlace'; building: string; piece: string; places: number };
/** The next free place for a piece on the floor someone is on, whose building has to be theirs. One where a site was begun is taken. */
export function freePlace(placed: AllPlaced, { inside, human }: Pick<Actor, 'inside' | 'human'>, piece: string): { ok: true; x: number; y: number; area: string } | Refused<NoPlace> {
  const house = placed.get(buildingOf(inside) ?? '');
  const floor = house && floorsOf(house).find(({ area }) => area === inside);
  if (!house || !floor || !homeSpotsOf(house.kind).length) return { ok: false, reason: 'notInHouse' };
  const [building] = BUILDS[house.kind].names;
  if (!human || house.owner?.character !== human) return { ok: false, reason: 'notYours', building, ...(house.owner ? { owner: house.owner.name } : {}) };
  const spots = floor.layout.spots.filter((s) => s.kind === FURNITURE[piece].goes);
  if (!spots.length) return { ok: false, reason: 'homeAbove', building };
  const corner = slotCorner(floor.slot);
  const taken = new Set([...placed.values()].filter((p) => p.area === house.id).map(({ x, y }) => `${x},${y}`));
  const free = spots.map(({ at: [x, y] }) => ({ x: corner.x + x, y: corner.y + y })).find(({ x, y }) => !taken.has(`${x},${y}`));
  return free ? { ok: true, ...free, area: house.id } : { ok: false, reason: 'noPlace', building, piece, places: spots.length };
}

/** `area`: the building it is fitted into, on whichever floor. */
export type PlacePlan = { ok: true; kind: string; x: number; y: number; area: string } | Refused<{ reason: 'empty' } | { reason: 'notFurniture'; holding: Carrying } | NoPlace>;
/** What placing the piece that someone carries would do. */
export function planPlace(placed: AllPlaced, who: Pick<Actor, 'inside' | 'human' | 'carrying'>): PlacePlan {
  const { carrying } = who;
  if (!carrying) return { ok: false, reason: 'empty' };
  if (!isFurniture(carrying.kind)) return { ok: false, reason: 'notFurniture', holding: carrying };
  const place = freePlace(placed, who, carrying.kind);
  return place.ok ? { ...place, kind: carrying.kind } : place;
}

// ---------------------------------------------------------------------------
// Taking up
// ---------------------------------------------------------------------------

/** Whether a piece that is placed is someone's to take up: their own, or what stands in an abandoned building. */
export const mayTakeUp = (placed: AllPlaced, { id, kind }: Pick<ThingDef, 'id' | 'kind'>, { human }: Pick<Actor, 'human'>) => {
  const put = placed.get(id);
  if (!put || put.site || !isFurniture(kind) || put.area === undefined) return false;
  const owner = ownerOf(placed, { id });
  return !owner || owner.character === human;
};

export type TakeUpPlan =
  | { ok: true; id: string; kind: string; area: string }
  | Refused<
      // None that was placed is in reach; it is another's; someone sleeps in it, or has paid for the night; someone sits there; there is something in or on it.
      | { reason: 'none'; kind: string }
      | { reason: 'notYours'; kind: string; owner: string }
      | { reason: 'sleptIn' | 'paidFor' | 'satAt'; kind: string }
      | { reason: 'notEmpty'; kind: string; what: string[] }
    >
  | NoRoom;
type Around = { things: ThingDef[]; placed: AllPlaced; states: Map<string, ThingState>; stores: Stores; clock?: Clock; sleeperIn: (bed: string) => unknown; sitters: Sitter[] };
export type Sitter = { position: Point; seat?: { thingId?: string } };
/** Whether someone sits on this chair, or at this table. */
export const isSatAt = (sitters: Sitter[], { id, cells }: Pick<ThingDef, 'id' | 'cells'>) => sitters.some(({ seat, position }) => seat && (seat.thingId === id || cells.some(([x, y]) => x === position.x && y === position.y)));
/** Why a piece can't be taken up as it is now; undefined: it can. */
function whyNot({ placed, states, stores, clock, sleeperIn, sitters }: Around, thing: ThingDef): (TakeUpPlan & { ok: false }) | undefined {
  const { id, kind } = thing;
  if (isSatAt(sitters, thing)) return { ok: false, reason: 'satAt', kind };
  if (sleeperIn(id)) return { ok: false, reason: 'sleptIn', kind };
  if (guestOf(placed.get(id)!, clock) !== undefined) return { ok: false, reason: 'paidFor', kind };
  const kept = [...stores.values()].filter((s) => s.store === id).flatMap((s) => s.items);
  const what = [...new Set([...kept, ...goodsHeld(states, thing)].map((i) => i.kind))];
  return what.length ? { ok: false, reason: 'notEmpty', kind, what } : undefined;
}
/** What taking up the nearest piece of a kind that is theirs to take would do. `stores`: what is in the chests in reach. */
export function planTakeUp(around: Around, who: Actor, kind: string): TakeUpPlan {
  const { things, placed } = around;
  const reach = isFurniture(kind) ? thingsInReach(things, who, (k) => k === kind).filter((t) => placed.has(t.id)) : [];
  if (!reach.length) return { ok: false, reason: 'none', kind };
  const theirs = reach.filter((t) => mayTakeUp(placed, t, who));
  if (!theirs.length) return { ok: false, reason: 'notYours', kind, owner: ownerOf(placed, reach[0])!.name };
  const room = roomFor(who, kind);
  if (!room.ok) return room;
  const thing = theirs.find((t) => !whyNot(around, t));
  return thing ? { ok: true, id: thing.id, kind, area: placed.get(thing.id)!.area! } : whyNot(around, theirs[0])!;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export function placeRefusal(plan: PlacePlan & { ok: false }): string {
  switch (plan.reason) {
    case 'empty':
      return "You're not carrying anything to place.";
    case 'notFurniture':
      return `You're carrying ${told(plan.holding)}, and only furniture is placed.`;
    case 'notInHouse':
      return `Furniture is placed ${IN_YOUR_HOME.slice(0, -1)}: go there first.`;
    case 'homeAbove':
      return `Furniture is not placed down here: the home of the ${plan.building} is upstairs. Go up the stairs with it first.`;
    case 'notYours':
      return plan.owner ? `This is ${plan.owner}'s ${plan.building}, and only ${plan.owner} places furniture in it.` : `This ${plan.building} is nobody's now, and nothing can be placed in it.`;
    case 'noPlace':
      return `There is no place left for ${aThing(plan.piece)} in here: the ${plan.building} has ${plan.places}.`;
  }
}

type NoRoomText = (plan: NoRoom) => string;
/** `noRoom`: what is said where their arms are not empty (refusals.ts). */
export function takeUpRefusal(plan: TakeUpPlan & { ok: false }, noRoom: NoRoomText): string {
  switch (plan.reason) {
    case 'none':
      return `There's no ${plan.kind} within reach.`;
    case 'notYours':
      return `This ${plan.kind} is ${plan.owner}'s, and only ${plan.owner} can take it up.`;
    case 'sleptIn':
      return `Someone is asleep in the ${plan.kind}: it can't be taken up now.`;
    case 'satAt':
      return `Someone sits ${plan.kind === TABLE ? 'at the table' : `on the ${plan.kind}`}: it can't be taken up now.`;
    case 'paidFor':
      return `Somebody has paid for this night in the ${plan.kind}: it can't be taken up until that is over.`;
    case 'notEmpty':
      return `The ${plan.kind} can't be taken up until it is empty. Still ${plan.kind === TABLE ? 'on' : 'in'} it: ${listNames(plan.what.map(some))}.`;
    default:
      return noRoom(plan);
  }
}

/** What `look` says of a piece that is there for its looks: whose it is. */
export function whoseText(placed: AllPlaced, thing: Pick<ThingDef, 'id' | 'kind'>, { human }: Pick<Actor, 'human'>): { text?: string } {
  if (!placed.has(thing.id)) return {};
  const owner = ownerOf(placed, thing);
  if (!owner) return { text: `A ${thing.kind} that is nobody's now, for anyone to take.` };
  return { text: owner.character === human ? `Your ${thing.kind}.` : `${capital(owner.name)}'s ${thing.kind}.` };
}
export const placedText = (kind: string, where: string) => `Your ${kind} stands in its place, at ${where}. Next to it, town grab ${kind} takes it up again.`;
/** `worn`: the word for it, once there is one. */
export const takenUpText = (kind: string, worn?: string) => `You took up the ${kind}. It is in your arms${worn ? `, and ${worn}` : ''}.`;
