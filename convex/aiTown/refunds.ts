// What was paid for the use of something, for today or for a night that is not over, is given back as it is taken down, or as its
// owner is no more (town-r1r.4, town-gko.5), by whoever let it: out of their own coins, and no more than they have, so that two who
// agree on it make no coins. Its owner can't take down a house while a guest has a bed there (`insideOf`, takeDown.ts).
import type { Town } from './command';
import { payTo, playerFor } from './debts';
import { chapterId } from './chapter';
import { guestOf } from './guests';
import { ownerOf } from './homes';
import { fittingsOf } from './placed';
import { paidToday } from './rents';

/** Someone has coins back, in the town or away. */
export type Refunded = { what: 'refunded'; character: string; coins: number };
type Paying = Pick<Town, 'world' | 'players'>;

/** Who would have what back, were this taken down now: whoever paid first, first. */
export function refundsFor(town: Paying, id: string): Refunded[] {
  const { placed, rents, clock, kept, chapterNow } = town.world;
  const owner = ownerOf(placed, { id })?.character;
  if (owner === undefined) return [];
  // What another brought into it, they let.
  const all = [placed.get(id)!, ...fittingsOf(placed, id)].filter((p) => ownerOf(placed, p)?.character === owner);
  const waiting = kept.get(owner)?.coins;
  const purse = playerFor(town, owner);
  let left = purse ? purse.coins ?? 0 : waiting?.chapter === chapterId(chapterNow) ? waiting.count : 0;
  const days = paidToday(rents, clock).filter(({ thing }) => all.some((p) => p.id === thing));
  const nights = all.flatMap(({ guest }) => (guest && guestOf({ guest }, clock) ? [guest] : []));
  return [...days, ...nights].flatMap(({ character, coins: paid = 0 }) => {
    const coins = Math.min(paid, left);
    left -= coins;
    return coins ? [{ what: 'refunded' as const, character, coins }] : [];
  });
}

/** Does it. */
export function giveBack(town: Paying, id: string): Refunded[] {
  const owner = ownerOf(town.world.placed, { id })?.character;
  const refunds = refundsFor(town, id);
  for (const { character, coins } of refunds) {
    payTo(town, owner!, -coins);
    payTo(town, character, coins);
  }
  return refunds;
}
