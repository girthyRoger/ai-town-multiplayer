// The command that buys a book, declared as command.ts says (town-0jt.2). The rules are in books.ts. Reading one changes
// nothing, so it is no command of the engine's: the player API answers it.
import { v } from 'convex/values';
import { applyBuy, bookRefusal, planBuy } from './books';
import { answeredAtOnce, doer, handsOf } from './command';

export const bookCommands = {
  buy: answeredAtOnce({
    args: { playerId: v.string(), book: v.string() },
    plan: (town, { playerId, book }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planBuy(town.things, hands.who, book) : hands;
    },
    apply: ({ playerOf }, { playerId }, plan) => applyBuy(playerOf(playerId)!, plan),
    applied: (game, { playerId }, { book, price }) => game.log({ kind: 'bookBought', ...doer(game, playerId), book, coins: price }),
    refusal: (_, plan) => bookRefusal(plan),
  }),
};
