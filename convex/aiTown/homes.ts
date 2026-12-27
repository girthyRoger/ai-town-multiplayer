// Whose what is built into a house is, and who may use it (epic town-mzt). A chest is its owner's alone, and so is a bed
// (town-8lk.33); anyone may walk in, and the fire is for all of them. What stands in a building is its building's owner's.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.
import { HOMES_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { capital } from './names';
import type { Placed } from './placed';
import type { ThingDef } from './things';

type AllPlaced = ReadonlyMap<string, Placed>;
type Thing = Pick<ThingDef, 'id' | 'area'>;
type Who = Pick<Actor, 'human'>;

/** Whose something that was put up is; undefined: nobody's, or it is of the map, for anyone. */
export function ownerOf(placed: AllPlaced, { id, area }: Thing): Placed['owner'] {
  return placed.get(id)?.owner ?? (placed.has(id) && area !== undefined ? placed.get(area)?.owner : undefined);
}

/** Whether someone may use a thing that is for its owner alone, a chest or a bed: what the map has is for anyone, what was put up for whose it is. */
export const mayUse = (placed: AllPlaced, thing: Thing, who: Who): boolean =>
  !placed.has(thing.id) || (who.human !== undefined && ownerOf(placed, thing)?.character === who.human);

/** What `look` says of a bed or a chest that was built in, to a CLI that knows of houses: whose it is. */
export function ownedText(placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>, who: Who, contract: string | undefined): { text?: string } {
  if (!placed.has(thing.id) || !knows(contract, HOMES_CONTRACT)) return {};
  const owner = ownerOf(placed, thing);
  if (mayUse(placed, thing, who)) return { text: `Your ${thing.kind}.` };
  return { text: owner ? `${capital(owner.name)}'s ${thing.kind}: only ${owner.name} uses it.` : `A ${thing.kind} that is nobody's now.` };
}

/** Why someone can't use what is not theirs. */
export const notTheirsText = (placed: AllPlaced, thing: Thing & Pick<ThingDef, 'kind'>) => {
  const owner = ownerOf(placed, thing);
  return owner ? `This ${thing.kind} is ${owner.name}'s, and only ${owner.name} uses it.` : `This ${thing.kind} is nobody's now, and nobody uses it.`;
};
