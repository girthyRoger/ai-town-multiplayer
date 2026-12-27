// What was paid today for the use of something is given back as it is taken down (town-r1r.4), by whoever let it: out of their
// own coins, and no more than they have, so that two who agree on it make no coins. A night in a bed is not among it: as long
// as a guest has one, the house stays (`insideOf`, takeDown.ts). What was let and is abandoned can be used as before, for nothing.
import type { Town } from './command';
import { payTo, playerFor } from './debts';
import { chapterId } from './chapter';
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
  const all = new Set([id, ...fittingsOf(placed, id).map((p) => p.id)]);
  const waiting = kept.get(owner)?.coins;
  const purse = playerFor(town, owner);
  let left = purse ? purse.coins ?? 0 : waiting?.chapter === chapterId(chapterNow) ? waiting.count : 0;
  return paidToday(rents, clock).flatMap(({ character, thing, coins: paid = 0 }) => {
    const coins = all.has(thing) ? Math.min(paid, left) : 0;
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
