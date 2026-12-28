// What is noted of who has paid for the use of something, a day of it (rents.ts) or a night in a bed (guests.ts), once nothing is to
// be given back for it (refunds.ts). Apart from these, as a chapter that begins needs it, and they need the chapter's rules to load.
import type { Town } from './command';

/** A chapter begins, and coins of before it count for nothing: whoever has paid may still use it, and has nothing back of it. */
export function noRefunds(world: Town['world']) {
  const { rents, placed } = world;
  if (rents) world.rents = { ...rents, paid: rents.paid.map(({ coins: _, ...paid }) => paid) };
  for (const { guest, ...thing } of [...placed.values()]) {
    if (!guest?.coins) continue;
    const { coins: _, ...stays } = guest;
    placed.set(thing.id, { ...thing, guest: stays });
  }
}

/** A character is no more: nothing is given back to them, and a bed that they had for the night is free. */
export function payerGone(world: Town['world'], character: string) {
  const { rents, placed } = world;
  if (rents) world.rents = { ...rents, paid: rents.paid.filter((paid) => paid.character !== character) };
  for (const { guest, ...thing } of [...placed.values()]) if (guest?.character === character) placed.set(thing.id, thing);
}
