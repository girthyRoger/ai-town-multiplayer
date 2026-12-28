// Who buys what players carry, for coins (town-3fb.2, town-3fb.3): now only the stand, where the town
// buys goods at fixed prices, only so many of each a town day. Coins are a number on
// the character (`coins` on the player), kept with them as their hunger is; nothing else gives or
// takes any.
//
// `sell` sells what a player carries to whatever buys within reach, and takes no time. What has been
// bought is counted for everyone together, by town day, so it starts afresh each morning by itself.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { COINS_CONTRACT } from '../contract';
import type { Actor } from './actor';
import { Clock, dayGone, timeOfDay } from './clock';
import { answeredAtOnce, doer, handsOf } from './command';
import { thingsInReach } from './containers';
import { carryingNo, sellRefusal } from './refusals';
import { Carrying, WOOD, freshness } from './stacks';
import { STAND } from './reach';
import type { ThingDef } from './things';

export { STAND };

export type Buyer = {
  /** What it buys: the coins for one, and how many a town day. */
  buys: Record<string, { price: number; limit: number }>;
  /** The first contract that is told of it. */
  contract: string;
};
// Every kind of thing that buys. Another is a row here, its name in THING_KINDS and its line in the
// player API's EFFECTS. The numbers are placeholders for the trials to set (town-3fb.10): of what can be made without a
// mill and an oven, which a new town does not have, it takes enough for five players to earn by (town-b4k.16).
export const BUYERS: Record<string, Buyer> = {
  [STAND]: {
    buys: {
      wheat: { price: 1, limit: 20 },
      flour: { price: 2, limit: 15 },
      bread: { price: 5, limit: 10 },
      potato: { price: 1, limit: 15 },
      pumpkin: { price: 3, limit: 5 },
      'cooked fish': { price: 2, limit: 10 },
      // A food always for more than what it is made of (town-eno.9).
      'baked potato': { price: 2, limit: 10 },
      'pumpkin soup': { price: 5, limit: 5 },
      'fish tacos': { price: 8, limit: 3 },
      'fish stew': { price: 9, limit: 5 },
      'blueberry muffin': { price: 9, limit: 3 },
      'pumpkin pie': { price: 12, limit: 3 },
      // What a woodcutter and a miner bring, so that they can earn their first book. At the least there is,
      // and as many a day as of the crops at that price. Planks it does not buy (the owner's decision, 27 Dec 2026).
      [WOOD]: { price: 1, limit: 20 },
      'copper ore': { price: 1, limit: 15 },
      'iron ore': { price: 1, limit: 15 },
    },
    contract: COINS_CONTRACT,
  },
};
export const isBuyer = (kind: string) => Object.hasOwn(BUYERS, kind);

// What each kind of buyer has bought on one town day (`day`, from 1); any other day counts as nothing.
const purchase = v.object({ buyer: v.string(), kind: v.string(), count: v.number() });
export const boughtValidator = v.object({ day: v.number(), purchases: v.array(purchase) });
export type Bought = Infer<typeof boughtValidator>;

/** A copy of what has been bought today, by the town's clock. */
export function boughtToday(bought: Bought | undefined, clock: Clock | undefined): Bought {
  const { day } = timeOfDay(clock);
  return { day, purchases: bought?.day === day ? bought.purchases.map((p) => ({ ...p })) : [] };
}

/** Sets how many of a kind have been bought today. */
export function setBought(today: Bought, buyer: string, kind: string, count: number) {
  const others = today.purchases.filter((p) => p.buyer !== buyer || p.kind !== kind);
  today.purchases = count > 0 ? [...others, { buyer, kind, count }] : others;
}
const boughtOf = (today: Bought, buyer: string, kind: string) =>
  today.purchases.find((p) => p.buyer === buyer && p.kind === kind)?.count ?? 0;

/** How many of a kind it will still buy today. */
export const wants = (today: Bought, buyer: string, kind: string) =>
  Math.max(0, (BUYERS[buyer]?.buys[kind]?.limit ?? 0) - boughtOf(today, buyer, kind));

/** The goods a buyer buys, of those that are `known`: an older CLI has no word for some. */
export const goodsBought = (buyer: string, known: (kind: string) => boolean = () => true) => Object.entries(BUYERS[buyer].buys).filter(([kind]) => known(kind));
/** What a buyer tells one within its reach (reach.ts). */
export const offers = (today: Bought, buyer: string, known?: (kind: string) => boolean) =>
  goodsBought(buyer, known).map(([kind, { price }]) => ({ kind, price, wants: wants(today, buyer, kind) }));

export type SellPlan =
  // `unsold`: how many of those offered it did not want.
  | { ok: true; buyer: string; kind: string; sold: number; paid: number; unsold: number; holding?: Carrying }
  // Why not: nothing in reach buys; nothing carried; more was asked for than is carried; nothing in
  // reach buys this; it is stale; as many as it wants today are bought; more than one kind of buyer
  // would take it.
  | { ok: false; reason: 'none' | 'empty' }
  | { ok: false; reason: 'tooMany' | 'notBought' | 'stale'; holding: Carrying }
  | { ok: false; reason: 'enough'; holding: Carrying; buyer: string }
  | { ok: false; reason: 'which'; holding: Carrying; kinds: string[] };

/** What a sale would do: all that is carried, or `count` of it, as far as it is wanted today. */
export function planSell(things: ThingDef[], today: Bought, who: Actor, count?: number): SellPlan {
  const reach = [...new Set(thingsInReach(things, who, isBuyer).map((t) => t.kind))];
  if (!reach.length) return { ok: false, reason: 'none' };
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  const { kind } = holding;
  const takes = reach.filter((b) => BUYERS[b].buys[kind]);
  if (!takes.length) return { ok: false, reason: 'notBought', holding };
  if (freshness(holding) === 'stale') return { ok: false, reason: 'stale', holding };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const open = takes.filter((b) => wants(today, b, kind) > 0);
  if (!open.length) return { ok: false, reason: 'enough', holding, buyer: takes[0] };
  if (open.length > 1) return { ok: false, reason: 'which', holding, kinds: open };
  const [buyer] = open;
  const offered = count ?? holding.count;
  const sold = Math.min(offered, wants(today, buyer, kind));
  const kept = holding.count - sold;
  return {
    ok: true,
    buyer,
    kind,
    sold,
    paid: sold * BUYERS[buyer].buys[kind].price,
    unsold: offered - sold,
    ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}),
  };
}

/** Does the sale: the buyer has bought more today, the arms hold less, and the coins are paid. */
export function applySell(today: Bought, who: Actor, plan: SellPlan & { ok: true }) {
  setBought(today, plan.buyer, plan.kind, boughtOf(today, plan.buyer, plan.kind) + plan.sold);
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
  who.coins = (who.coins ?? 0) + plan.paid;
}

// Sell what is carried to what buys within reach; it takes no time. `kind` and `count`: what the player was
// told is sold; `unsold`: how many more they offered. It goes into the history, told to nobody.
export const sellCommands = {
  sell: answeredAtOnce({
    args: { playerId: v.string(), kind: v.string(), count: v.number(), unsold: v.optional(v.number()) },
    plan: (town, { playerId, kind, count }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const { carrying } = hands.who;
      if (carrying && carrying.kind !== kind) return { ok: false as const, reason: 'otherKind' as const };
      return planSell(town.things, boughtToday(town.world.bought, town.world.clock), hands.who, count);
    },
    apply: ({ world, playerOf }, { playerId }, plan) => {
      const today = boughtToday(world.bought, world.clock);
      applySell(today, playerOf(playerId)!, plan);
      world.bought = today;
    },
    applied: (game, args, { buyer, kind, sold, paid, unsold: unwanted }) => {
      const unsold = unwanted + (args.unsold ?? 0);
      const left = wants(boughtToday(game.world.bought, game.world.clock), buyer, kind);
      game.log({ kind: 'sold', ...doer(game, args.playerId), buyer, what: kind, count: sold, coins: paid, gone: dayGone(game.world.clock), left, ...(unsold ? { unsold } : {}) });
    },
    refused: (game, { playerId, kind, count }, plan) => {
      // The last of it went to another after they were told it is sold.
      if (plan.reason === 'enough') game.log({ kind: 'saleRefused', ...doer(game, playerId), buyer: plan.buyer, what: kind, count, gone: dayGone(game.world.clock) });
    },
    refusal: ({ kind }, plan) => (plan.reason === 'otherKind' ? carryingNo(kind) : sellRefusal(plan)),
  }),
};
