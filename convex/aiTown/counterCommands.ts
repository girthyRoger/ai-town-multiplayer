// The commands at a counter (town-beo.21), declared as command.ts says; none takes any time. The rules are in counters.ts. Each
// names what it is about as its player was told of it: at a price that is no longer asked, nothing is sold.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, answeredAtOnce, doer, handsOf } from './command';
import {
  BuyPlan, FillPlan, Market, applyBuy, applyFetch, applyFill, applyStock, applyUnstock, applyUnwant, applyWant, planBuy, planFetch, planFill, planStock,
  planUnstock, planUnwant, planWant,
} from './counters';
import { buyRefusal, fetchRefusal, fillRefusal, stockRefusal, wantRefusal } from './counterWords';
import { payTo } from './debts';
import type { Game } from './game';
import { keepGoods } from './kept';
import { Shelf, goodsOn, setAside, shelvesOf } from './shelves';
import { payOwner, tookIn } from './takings';
import { COINS, Side } from './trades';

export const marketOf = ({ things, world: { placed, counters } }: Pick<Town, 'things' | 'world'>): Market => ({ things, placed, counters });

type Dealing = Pick<Town, 'things' | 'world' | 'players'>;
/** Someone buys: the coins are the seller's, in the town or away. */
export function buyAt(town: Dealing, who: Actor, plan: BuyPlan & { ok: true }) {
  applyBuy(marketOf(town), who, plan);
  return payOwner(town, plan.shelf.who.character, { for: 'sale', coins: plan.cost, goods: [{ kind: plan.kind, count: plan.count }] });
}
/** Someone brings what another ordered, and is paid. */
export function fillAt(town: Dealing, who: Actor, plan: FillPlan & { ok: true }) {
  applyFill(marketOf(town), who, plan);
  return tookIn(town, plan.shelf.who.character, { for: 'order', coins: plan.paid, goods: [{ kind: plan.kind, count: plan.count }] });
}

const now = (what: string, count: number): Side => [{ what, count, when: 'now' }];
/** A deal at a counter, for the town's own log: whose shelf it is may be away. */
function logDeal(game: Game, playerId: string, { counter, who }: Shelf, gave: Side, got: Side) {
  game.log({ kind: 'dealt', playerId, characters: [doer(game, playerId).character, who.character], counter, gave, got });
}

/** A counter is taken away, or its building is nobody's any more: what lay on it is kept for whose it was, and the coins set aside for orders are theirs again. Answers with whose goods are kept. */
export function clearCounter(town: Dealing, counter: string): string[] {
  const { counters, kept } = town.world;
  return shelvesOf(counters, counter).flatMap((shelf) => {
    const { character } = shelf.who;
    const [goods, coins] = [goodsOn(shelf), setAside(shelf)];
    for (const item of goods) keepGoods(kept, character, item);
    if (coins) payTo(town, character, coins);
    for (const [key, s] of counters) if (s === shelf) counters.delete(key);
    return goods.length ? [character] : [];
  });
}
const of = { playerId: v.string() };
const some = { ...of, kind: v.string(), count: v.number(), price: v.number() };

export const counterCommands = {
  // Puts what is carried up for sale.
  stock: answeredAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const plan = planStock(marketOf(town), hands.who, count, price);
      return plan.ok && plan.kind !== kind ? { ok: false as const, reason: 'tooMany' as const, holding: hands.who.carrying! } : plan;
    },
    apply: (town, { playerId }, plan) => applyStock(marketOf(town), town.playerOf(playerId)!, town.nameOf(playerId), plan),
    refusal: (_, plan) => stockRefusal(plan),
  }),
  // Takes all of theirs off sale, to be fetched there.
  unstock: answeredAtOnce({
    args: of,
    plan: (town, { playerId }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planUnstock(marketOf(town), hands.who) : hands;
    },
    apply: (town, _, plan) => applyUnstock(marketOf(town), plan),
    refusal: (_, plan) => stockRefusal(plan),
  }),
  // Orders goods, and sets the coins for them aside.
  want: answeredAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planWant(marketOf(town), hands.who, kind, count, price) : hands;
    },
    apply: (town, { playerId }, plan) => applyWant(marketOf(town), town.playerOf(playerId)!, town.nameOf(playerId), plan),
    refusal: (_, plan) => wantRefusal(plan),
  }),
  // Calls their orders off.
  unwant: answeredAtOnce({
    args: of,
    plan: (town, { playerId }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planUnwant(marketOf(town), hands.who) : hands;
    },
    apply: (town, { playerId }, plan) => applyUnwant(marketOf(town), town.playerOf(playerId)!, plan),
    refusal: (_, plan) => wantRefusal(plan),
  }),
  // Buys from another; `price`: what they were told that one costs. `buy` is of a book.
  buyWare: answeredAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const plan = planBuy(marketOf(town), hands.who, kind, count);
      return plan.ok && plan.price > price ? { ok: false as const, reason: 'dearer' as const, kind, price: plan.price } : plan;
    },
    apply: (town, { playerId }, plan) => buyAt(town, town.playerOf(playerId)!, plan),
    applied: (game, { playerId }, { shelf, kind, count, cost }) => logDeal(game, playerId, shelf, now(COINS, cost), now(kind, count)),
    refusal: (_, plan) => buyRefusal(plan),
  }),
  // Brings another what they ordered; `price`: what they were told is paid for one. `sell` is to what the town buys with.
  fill: answeredAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const plan = planFill(marketOf(town), hands.who, count);
      if (plan.ok && plan.kind !== kind) return { ok: false as const, reason: 'notWanted' as const, holding: hands.who.carrying! };
      if (plan.ok && plan.unsold) return { ok: false as const, reason: 'fewer' as const, kind, left: plan.count };
      return plan.ok && plan.price < price ? { ok: false as const, reason: 'cheaper' as const, kind, price: plan.price } : plan;
    },
    apply: (town, { playerId }, plan) => fillAt(town, town.playerOf(playerId)!, plan),
    applied: (game, { playerId }, { shelf, kind, count, paid }) => logDeal(game, playerId, shelf, now(kind, count), now(COINS, paid)),
    refusal: (_, plan) => fillRefusal(plan),
  }),
  // Takes what waits for them there. `collect` is of what the town keeps, at the board.
  fetch: answeredAtOnce({
    args: { ...of, kind: v.optional(v.string()), count: v.optional(v.number()) },
    plan: (town, { playerId, kind, count }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planFetch(marketOf(town), hands.who, kind, count) : hands;
    },
    apply: (town, { playerId }, plan) => applyFetch(marketOf(town), town.playerOf(playerId)!, plan),
    refusal: ({ kind }, plan) => fetchRefusal(plan, kind),
  }),
};
