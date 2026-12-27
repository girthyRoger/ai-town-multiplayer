// Whose equipment is (town-8lk.32): anyone may walk into a building that a player owns, and only its owner uses what is fitted
// into it. What stands in a building of nobody's, or out in the town, is for anyone. Who else its owner lets use it is said
// here too, for all who ask (town-r1r.4).
import type { Placed } from './placed';
import type { Owner } from './soil';
import type { ThingDef } from './things';

/** What work at a thing is refused with that is another's to use. */
export type NotYours = { ok: false; reason: 'notYours'; owner: Owner };
/** Why someone can't use a thing; undefined: they can. */
export type ClosedTo = (thing: Pick<ThingDef, 'id'>) => NotYours | undefined;

export const closedTo =
  (placed: ReadonlyMap<string, Placed>, character: string | undefined): ClosedTo =>
  ({ id }) => {
    const { area } = placed.get(id) ?? {};
    const owner = area === undefined ? undefined : placed.get(area)?.owner;
    return owner && owner.character !== character ? { ok: false, reason: 'notYours', owner } : undefined;
  };
