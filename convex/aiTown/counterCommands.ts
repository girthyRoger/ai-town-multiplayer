// The commands at a counter (town-beo.21), declared as command.ts says; none takes any time. The rules are in counters.ts. Each
// names what it is about as its player was told of it: at a price that is no longer asked, nothing is sold.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, aimedAtOnce, doer, handsOf } from './command';
import {
  BuyPlan, FillPlan, Market, abandonShelf, applyBuy, applyFetch, applyFill, applyStock, applyUnstock, applyUnwant, applyWant, planBuy, planFetch, planFill, planStock,
  planUnstock, planUnwant, planWant,
} from './counters';
import { buyRefusal, fetchRefusal, fillRefusal, stockRefusal, wantRefusal } from './counterWords';
import { payOwner, payTo } from './debts';
import type { Game } from './game';
import { Shelf, setAside, shelvesOf } from './shelves';
import { COINS, Side } from './trades';
import type { TookIn } from './takings';
import { usePlaced } from './upkeep';

export const marketOf = ({ things, world: { placed, counters } }: Pick<Town, 'things' | 'world'>): Market => ({ things, placed, counters });

type Dealing = Pick<Town, 'things' | 'world' | 'players'>;
/** Whoever deals at a counter uses the building that it is of, so that it is not left (town-beo.5). */
const dealt = (town: Dealing, { shelf }: { shelf: Shelf }) => usePlaced(town.world, shelf.counter);
/** What buying at a counter would do; `told`: the price that they know of, which is the most that they pay for one. */
export function planBuyWare(town: Pick<Town, 'things' | 'world'>, who: Actor, kind: string, count: number, told = Infinity) {
  const plan = planBuy(marketOf(town), who, kind, count);
  return plan.ok && plan.price > told ? { ok: false as const, reason: 'dearer' as const, kind, price: plan.price } : plan;
}
/** Someone buys: the coins are the seller's, in the town or away. */
export function buyAt(town: Dealing, who: Actor, plan: BuyPlan & { ok: true }) {
  applyBuy(marketOf(town), who, plan);
  dealt(town, plan);
  return payOwner(town, plan.shelf.who.character, { for: 'sale', coins: plan.cost, goods: [{ kind: plan.kind, count: plan.count }] });
}
/** Someone brings what another ordered, and is paid. */
export function fillAt(town: Dealing, who: Actor, plan: FillPlan & { ok: true }): TookIn[] {
  applyFill(marketOf(town), who, plan);
  dealt(town, plan);
  return [{ what: 'tookIn', character: plan.shelf.who.character, takings: { for: 'order', coins: plan.paid, goods: [{ kind: plan.kind, count: plan.count }] } }];
}

const now = (what: string, count: number): Side => [{ what, count, when: 'now' }];
/** A deal at a counter, for the town's own log: whose shelf it is may be away. */
function logDeal(game: Game, playerId: string, { counter, who }: Shelf, gave: Side, got: Side) {
  game.log({ kind: 'dealt', playerId, characters: [doer(game, playerId).character, who.character], counter, gave, got });
}


/** The building of a counter is nobody's any more: the coins set aside for orders are theirs again who asked, and the goods stay there for anyone. Answers with how many coins `character` has back. */
export function abandonCounter(town: Dealing, counter: string, character: string): number {
  const { counters } = town.world;
  return shelvesOf(counters, counter).reduce((back, shelf) => {
    const coins = setAside(shelf);
    if (coins) payTo(town, shelf.who.character, coins);
    abandonShelf(counters, shelf);
    return back + (shelf.who.character === character ? coins : 0);
  }, 0);
}
const of = { playerId: v.string() };
const some = { ...of, kind: v.string(), count: v.number(), price: v.number() };

export const counterCommands = {
  // Puts what is carried up for sale.
  stock: aimedAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const plan = planStock(marketOf(town), hands.who, count, price);
      return plan.ok && plan.kind !== kind ? { ok: false as const, reason: 'tooMany' as const, holding: hands.who.carrying! } : plan;
    },
    apply: (town, { playerId }, plan) => {
      applyStock(marketOf(town), town.playerOf(playerId)!, town.nameOf(playerId), plan);
      dealt(town, plan);
    },
    refusal: (_, plan) => stockRefusal(plan),
  }),
  // Takes all of theirs off sale, to be fetched there.
  unstock: aimedAtOnce({
    args: of,
    plan: (town, { playerId }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planUnstock(marketOf(town), hands.who) : hands;
    },
    apply: (town, _, plan) => {
      applyUnstock(marketOf(town), plan);
      dealt(town, plan);
    },
    refusal: (_, plan) => stockRefusal(plan),
  }),
  // Orders goods, and sets the coins for them aside.
  want: aimedAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planWant(marketOf(town), hands.who, kind, count, price) : hands;
    },
    apply: (town, { playerId }, plan) => {
      applyWant(marketOf(town), town.playerOf(playerId)!, town.nameOf(playerId), plan);
      dealt(town, plan);
    },
    refusal: (_, plan) => wantRefusal(plan),
  }),
  // Calls their orders off.
  unwant: aimedAtOnce({
    args: of,
    plan: (town, { playerId }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planUnwant(marketOf(town), hands.who) : hands;
    },
    apply: (town, { playerId }, plan) => {
      applyUnwant(marketOf(town), town.playerOf(playerId)!, plan);
      dealt(town, plan);
    },
    refusal: (_, plan) => wantRefusal(plan),
  }),
  // Buys from another; `price`: what they were told that one costs. `buy` is of a book.
  buyWare: aimedAtOnce({
    args: some,
    plan: (town, { playerId, kind, count, price }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planBuyWare(town, hands.who, kind, count, price) : hands;
    },
    apply: (town, { playerId }, plan) => buyAt(town, town.playerOf(playerId)!, plan),
    applied: (game, { playerId }, { shelf, kind, count, cost }) => logDeal(game, playerId, shelf, now(COINS, cost), now(kind, count)),
    refusal: (_, plan) => buyRefusal(plan),
  }),
  // Brings another what they ordered; `price`: what they were told is paid for one. `sell` is to what the town buys with.
  fill: aimedAtOnce({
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
  fetch: aimedAtOnce({
    args: { ...of, kind: v.optional(v.string()), count: v.optional(v.number()) },
    plan: (town, { playerId, kind, count }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planFetch(marketOf(town), hands.who, kind, count) : hands;
    },
    apply: (town, { playerId }, plan) => {
      applyFetch(marketOf(town), town.playerOf(playerId)!, plan);
      dealt(town, plan);
    },
    refusal: ({ kind }, plan) => fetchRefusal(plan, kind),
  }),
};
