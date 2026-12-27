// Who has a bed for the night (town-mzt.3): whoever paid what its owner asks. It is theirs, and nobody else's, not its owner's
// either, until they have slept in it, or the next day's morning is over: so a night that is paid for at dusk is a whole one.
// That goes with the bed, and there is one guest to a bed. What is paid, and to whom, is in rents.ts.
import { Clock, DAY_MS, PHASES, timeOfDay } from './clock';
import type { Placed } from './placed';

/** Game time by the town's clock at which a night that is paid for now is over. */
export const nightEnds = (clock: Clock | undefined) => timeOfDay(clock).day * DAY_MS + PHASES[0].ms;

/** The character who has it for this night. */
export const guestOf = ({ guest }: Pick<Placed, 'guest'>, clock: Clock | undefined): string | undefined => (guest && guest.until > (clock?.time ?? 0) ? guest.character : undefined);

/** `coins`: what they paid, which they may have back (refunds.ts). */
export function noteGuest(placed: Map<string, Placed>, id: string, character: string, clock: Clock | undefined, coins: number) {
  placed.set(id, { ...placed.get(id)!, guest: { character, until: nightEnds(clock), ...(coins ? { coins } : {}) } });
}

/** They have slept in it as long as one can: the night they paid for is over. */
export function guestHasSlept(placed: Map<string, Placed>, id: string | undefined, character: string | undefined) {
  const bed = id === undefined ? undefined : placed.get(id);
  if (!bed?.guest || bed.guest.character !== character) return;
  const { guest: _, ...rest } = bed;
  placed.set(bed.id, rest);
}
