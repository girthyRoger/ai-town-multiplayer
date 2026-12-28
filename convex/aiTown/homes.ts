// Whose what is built into a house is, and who may use it (epic town-mzt). A chest is its owner's alone, and so is a bed
// (town-8lk.33), but for the guest who has paid for a night in it (town-mzt.3, rents.ts); anyone may walk in, and the fire is for all of them. What stands in a building is its building's owner's.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.
import { HOMES_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { coinsText } from './chapter';
import { capital } from './names';
import type { Placed } from './placed';
import type { ThingDef } from './things';
import { LEAN_TO, spotsOf } from './builds';
import { slotCorner } from './rooms';
import { LettingOf, lettingTo, ownerOf as rowOwner } from './rents';
import { doorstep, isFitted } from './building';
import { FITTINGS } from './fittings';
import type { BedToLet } from './board';
import type { Clock } from './clock';

type AllPlaced = ReadonlyMap<string, Placed>;
type Thing = Pick<ThingDef, 'id' | 'area'>;
type Who = Pick<Actor, 'human'>;

/** Whose something that was put up is; undefined: nobody's, or it is of the map, for anyone. */
export function ownerOf(placed: AllPlaced, { id }: Thing): Placed['owner'] {
  const put = placed.get(id);
  return put && rowOwner(placed, put);
}

/** Whether someone may use a thing that is for its owner alone, a chest: what the map has, and what is nobody's now, is for anyone. Who sleeps in a bed is `maySleepIn` (rents.ts). */
export function mayUse(placed: AllPlaced, thing: Thing, who: Who): boolean {
  const owner = ownerOf(placed, thing);
  return !owner || owner.character === who.human;
}

/** Whether all the goods in a thing that something is made in are theirs to take out: of what is fitted into a building, its owner's, or, once it is abandoned, anyone's. Of the town's own, and of a campfire, nobody's: there each takes what they put in. */
export function mayEmpty(placed: AllPlaced, thing: Thing, who: Who): boolean {
  const [put, owner] = [placed.get(thing.id), ownerOf(placed, thing)];
  return owner ? owner.character === who.human : put?.area !== undefined;
}

// ---------------------------------------------------------------------------
// Building one in
// ---------------------------------------------------------------------------

export type NoPlace = { reason: 'notInHouse' } | { reason: 'notYourHouse'; owner?: string } | { reason: 'noPlace'; places: number };
/** Where a bed or a chest is built in: the next free place for one in the room its builder is in, which has to be theirs. */
export function freePlace(placed: AllPlaced, { inside, human }: Pick<Actor, 'inside' | 'human'>, kind: string): { ok: true; x: number; y: number } | ({ ok: false } & NoPlace) {
  const house = inside === undefined ? undefined : placed.get(inside);
  const spots = house?.room === undefined ? [] : spotsOf(house.kind).filter((s) => s.kind === kind);
  if (!house || !spots.length) return { ok: false, reason: 'notInHouse' };
  if (!human || house.owner?.character !== human) return { ok: false, reason: 'notYourHouse', ...(house.owner ? { owner: house.owner.name } : {}) };
  const corner = slotCorner(house.room!);
  const taken = [...placed.values()].filter((p) => p.area === inside);
  const free = spots.map(({ at: [x, y] }) => ({ x: corner.x + x, y: corner.y + y })).find(({ x, y }) => !taken.some((p) => p.x === x && p.y === y));
  return free ? { ok: true, ...free } : { ok: false, reason: 'noPlace', places: spots.length };
}

/** What someone could have built into the room they are in: `build` of each kind there is a place of theirs for. */
export const buildActions = (placed: AllPlaced, who: Pick<Actor, 'inside' | 'human'>): string[] =>
  Object.keys(FITTINGS).flatMap((kind) => (isFitted(kind) && freePlace(placed, who, kind).ok ? [`build ${kind}`] : []));

/** What `look` says of a bed or a chest that was built in, to a CLI that knows of houses: whose it is. */
export function ownedText(placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>, who: Who, contract: string | undefined): { text?: string } {
  if (!placed.has(thing.id) || !knows(contract, HOMES_CONTRACT)) return {};
  const owner = ownerOf(placed, thing);
  if (!owner) return { text: `A ${thing.kind} that is nobody's now, and for anyone.` };
  return { text: owner.character === who.human ? `Your ${thing.kind}.` : `${capital(owner.name)}'s ${thing.kind}: only ${owner.name} uses it.` };
}

/** What a chest is to whoever may use it, where that is not "your store": one that has lost its owner with its house. */
export const storeCalled = (placed: AllPlaced, store: string) => (placed.has(store) && !ownerOf(placed, { id: store }) ? 'the chest of an abandoned house' : undefined);

/** Why someone can't use what is not theirs. */
export const notTheirsText = (placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>) => {
  const { name } = ownerOf(placed, thing)!;
  return `This ${thing.kind} is ${name}'s, and only ${name} uses it.`;
};

// ---------------------------------------------------------------------------
// Beds to let
// ---------------------------------------------------------------------------

/** `house`: what it is in; a lean-to is let as the bed that it is. */
export type ToLet = { house: Placed; price: number };
/** Who is asleep in a bed, if anyone. */
export type SleeperIn = (bed: string) => unknown;
/** The beds that a night can be paid for now, the cheapest first: none that someone is asleep in (`planRent`); `lettingOf`: how things stand to who asks. */
export const bedsToLet = (placed: AllPlaced, lettingOf: LettingOf, sleeperIn: SleeperIn = () => undefined): ToLet[] =>
  [...placed.values()]
    .flatMap((bed) => {
      const house = bed.site ? undefined : bed.kind === LEAN_TO ? bed : bed.kind === 'bed' && bed.area !== undefined ? placed.get(bed.area) : undefined;
      const { price, taken, paid, noStraw } = { paid: undefined, ...(house && lettingOf(bed)) } as { price?: number; taken?: true; paid?: true; noStraw?: true };
      return house && price !== undefined && !taken && !paid && !noStraw && !sleeperIn(bed.id) ? [{ house, price }] : [];
    })
    .sort((a, b) => a.price - b.price);

/** Those that the board tells of, to anyone. */
export const bedsOnBoard = (placed: AllPlaced, clock: Clock | undefined, sleeperIn: SleeperIn): BedToLet[] =>
  bedsToLet(placed, lettingTo({ placed, clock }, undefined), sleeperIn).flatMap(({ house, price }) => {
    const isLeanTo = house.kind === LEAN_TO;
    const [[x, y]] = isLeanTo ? [[house.x, house.y]] : doorstep(house)?.door ?? [[]];
    return house.owner && x !== undefined ? [{ owner: house.owner.name, price, x, y, ...(isLeanTo ? { what: LEAN_TO } : {}) }] : [];
  });

/** "a bed to let, 5 coins a night"; "2 beds to let, from 5 coins a night" */
export const toLetText = (beds: ToLet[]) => (beds.length > 1 ? `${beds.length} beds to let, ${beds[0].price < beds[beds.length - 1].price ? 'from ' : ''}${coinsText(beds[0].price)} a night` : `a bed to let, ${coinsText(beds[0].price)} a night`);
