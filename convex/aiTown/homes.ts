// Whose what is built into a house is, and who may use it (epic town-mzt). A chest is its owner's alone, and so is a bed
// (town-8lk.33), but for the guest who has paid for a night in it (town-mzt.3, rents.ts); anyone may walk in, and the fire is for all of them. What stands in a building is its building's owner's.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.
import { HOMES_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { coinsText } from './chapter';
import { TABLE } from './furniture';
import { capital } from './names';
import type { Placed } from './placed';
import type { ThingDef, ThingState } from './things';
import { isBed } from './furniture';
import { HomeWord, homeText, homeWordOf } from './comfort';
import { BUILDS, LEAN_TO } from './builds';
import { slotCorner } from './rooms';
import { LettingOf, lettingTo, ownerOf as rowOwner } from './rents';
import { doorstep } from './building';
import type { BedToLet } from './board';
import type { Clock } from './clock';

type AllPlaced = ReadonlyMap<string, Placed>;
type Thing = Pick<ThingDef, 'id' | 'area'>;
type Kind = Pick<ThingDef, 'kind'>;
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

/** Whether all the goods in a thing that something is made in are theirs to take out: of what is fitted into a building, its owner's, or, once it is abandoned, anyone's. Of the town's own, and of a campfire, nobody's: there each takes what they put in. The food on a table is set out for everyone. */
export function mayEmpty(placed: AllPlaced, thing: Thing & Kind, who: Who): boolean {
  if (thing.kind === TABLE) return true;
  const [put, owner] = [placed.get(thing.id), ownerOf(placed, thing)];
  return owner ? owner.character === who.human : put?.area !== undefined;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** What `look` says of furniture in a building, to a CLI that knows of houses: whose it is. */
export function ownedText(placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>, who: Who, contract: string | undefined): { text?: string } {
  if (!placed.has(thing.id) || !knows(contract, HOMES_CONTRACT)) return {};
  const owner = ownerOf(placed, thing);
  if (!owner) return { text: `A ${thing.kind} that is nobody's now, and for anyone.` };
  return { text: owner.character === who.human ? `Your ${thing.kind}.` : `${capital(owner.name)}'s ${thing.kind}: only ${owner.name} uses it.` };
}

/** What a chest is to whoever may use it, where that is not "your store": one that has lost its owner with its house. */
export const storeCalled = (placed: AllPlaced, store: string) => {
  const put = placed.get(store);
  return put && !ownerOf(placed, { id: store }) ? `the chest of an abandoned ${BUILDS[placed.get(put.area ?? '')?.kind ?? '']?.names[0] ?? 'house'}` : undefined;
};

/** Why someone can't use what is not theirs. */
export const notTheirsText = (placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>) => {
  const { name } = ownerOf(placed, thing)!;
  return `This ${thing.kind} is ${name}'s, and only ${name} uses it.`;
};

// ---------------------------------------------------------------------------
// Beds to let
// ---------------------------------------------------------------------------

/** `house`: what it is in; a lean-to is let as the bed that it is. */
export type ToLet = { house: Placed; price: number; free: boolean };
/** Who is asleep in a bed, if anyone. */
export type SleeperIn = (bed: string) => unknown;
/** The beds that a night can be paid for, the cheapest first; `free`: now, as nobody has paid for this one or is asleep in it (`planRent`). `lettingOf`: how things stand to who asks. */
export const bedsToLet = (placed: AllPlaced, lettingOf: LettingOf, sleeperIn: SleeperIn = () => undefined): ToLet[] =>
  [...placed.values()]
    .flatMap((bed) => {
      const house = bed.site ? undefined : bed.kind === LEAN_TO ? bed : isBed(bed.kind) && bed.area !== undefined ? placed.get(bed.area) : undefined;
      const { price, taken, paid, noStraw } = { paid: undefined, ...(house && lettingOf(bed)) } as { price?: number; taken?: true; paid?: true; noStraw?: true };
      return house && price !== undefined && !noStraw ? [{ house, price, free: !taken && !paid && !sleeperIn(bed.id) }] : [];
    })
    .sort((a, b) => a.price - b.price);

/** Whether the home of a building is on the floor above its room (town-1cf.2). */
const isHomeAbove = ({ kind }: Placed) => !!BUILDS[kind].upper;
const byHouse = (beds: ToLet[]) => [...new Set(beds.map((b) => b.house))].map((house) => ({ house, beds: beds.filter((b) => b.house === house) }));
/** Those that the board tells of, to anyone: by the house that they are in. */
export function bedsOnBoard({ placed, states: all }: { placed: AllPlaced; states: ThingState[] }, clock: Clock | undefined, sleeperIn: SleeperIn): BedToLet[] {
  const states = new Map(all.map((s) => [s.id, s]));
  return byHouse(bedsToLet(placed, lettingTo({ placed, clock }, undefined), sleeperIn)).flatMap(({ house, beds }) => {
    const [isLeanTo, upstairs] = [house.kind === LEAN_TO, isHomeAbove(house)];
    const [[x, y]] = isLeanTo ? [[house.x, house.y]] : doorstep(house)?.door ?? [[]];
    const home = homeWordOf(placed, states, house.id);
    return house.owner && x !== undefined ? [{ owner: house.owner.name, price: cheapest(beds).price, beds: beds.length, free: beds.filter((b) => b.free).length, text: toLetText(beds, home), x, y, ...(isLeanTo ? { what: LEAN_TO } : upstairs ? { what: BUILDS[house.kind].names[0], upstairs } : {}), ...(home ? { home } : {}) }] : [];
  });
}

/** Of those that are free, or, with none free, of all of them. */
const cheapest = (beds: ToLet[]) => beds.find((b) => b.free) ?? beds[0];
/** "a bed to let in a plain home, free now, 5 coins a night"; "2 beds to let in a comfortable home, 1 free now, from 5 coins a night"; "a bed to let upstairs in a plain home, free now, 5 coins a night". Beds of one building; `home`: its word. */
export function toLetText(beds: ToLet[], home: HomeWord | undefined): string {
  const free = beds.filter((b) => b.free);
  const asked = free.length ? free : beds;
  const cost = `${asked[0].price < asked[asked.length - 1].price ? 'from ' : ''}${coinsText(asked[0].price)} a night`;
  const where = `${isHomeAbove(beds[0].house) ? ' upstairs' : ''}${home ? ` in ${homeText(home)}` : ''}`;
  if (beds.length === 1) return `a bed to let${where}, ${free.length ? 'free now' : 'not free now'}, ${cost}`;
  return `${beds.length} beds to let${where}, ${free.length === 0 ? 'none' : free.length === beds.length ? 'all' : free.length} free now, ${cost}`;
}
