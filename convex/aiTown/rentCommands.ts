// What is let by the day (town-0jt.3, town-r1r.4), declared as command.ts says: `rent` pays for a thing's use until morning, and
// `price` is what its owner asks others for it. The rules are in rents.ts.
import { bedOf } from './rest';
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, answeredAtOnce, doer, handsOf } from './command';
import { payOwner } from './debts';
import type { TookIn } from './takings';
import { careFor } from './upkeep';
import { noteGuest } from './guests';
import { RentPlan, applyPrice, feePaidFor, isByNight, lettingTo, notePaid, planPrice, planRent, priceRefusal, rentRefusal } from './rents';

/** Does it: the coins go to its owner, in the town or away, or, of what is the town's, to the town; and it is noted who has paid. */
export function applyRent(town: Pick<Town, 'world' | 'players'>, who: Actor, { kind, price, thing, owner }: RentPlan & { ok: true }): TookIn[] {
  who.coins = (who.coins ?? 0) - price;
  const byNight = isByNight(kind);
  if (byNight) noteGuest(town.world.placed, thing, who.human!, town.world.clock, price);
  else notePaid(town.world, who.human!, thing, owner && price);
  // It is a use of it, so that nobody pays for what is then abandoned.
  careFor(town.world.placed, thing);
  return owner ? payOwner(town, owner.character, { for: byNight ? 'night' : 'use', coins: price }) : [];
}

export const rentCommands = {
  // For the nearest thing within reach whose fee they owe; `thing`: what is paid for, as they were told (`feePaidFor`); `price`: what they were told it costs.
  rent: answeredAtOnce({
    args: { playerId: v.string(), thing: v.string(), price: v.optional(v.number()) },
    plan: (town, { playerId, thing, price }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planRent(town.things.filter((t) => feePaidFor(t, town.world.placed) === thing), lettingTo(town.world, hands.who.human), hands.who, (id) => [...town.players()].some((p) => bedOf(p) === id), price) : hands;
    },
    apply: (town, { playerId }, plan) => applyRent(town, town.playerOf(playerId)!, plan),
    applied: (game, { playerId }, { kind, price, owner }) => game.log({ kind: 'rented', ...doer(game, playerId), thing: kind, coins: price, ...(owner ? { to: owner.character } : {}) }),
    refusal: (_, plan) => rentRefusal(plan),
  }),
  // Of a thing of theirs, by its id, as they were told; `price`: absent, nobody else is let in.
  price: answeredAtOnce({
    args: { playerId: v.string(), thing: v.string(), price: v.optional(v.number()) },
    plan: (town, { playerId, thing, price }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planPrice(town.things.filter((t) => t.id === thing), lettingTo(town.world, hands.who.human), hands.who, price) : hands;
    },
    apply: ({ world }, _, plan) => applyPrice(world.placed, plan),
    refusal: (_, plan) => priceRefusal(plan),
  }),
};
