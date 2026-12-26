// The command that pays for a thing's use for the day, declared as command.ts says (town-0jt.3). The rules are in rents.ts.
import { v } from 'convex/values';
import { answeredAtOnce, doer, handsOf } from './command';
import { applyRent, feesDue, planRent, rentRefusal } from './rents';

export const rentCommands = {
  // For the nearest thing within reach whose fee they owe; `thing`: its kind, as they were told.
  rent: answeredAtOnce({
    args: { playerId: v.string(), thing: v.string() },
    plan: (town, { playerId, thing }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planRent(town.things.filter((t) => t.kind === thing), feesDue(town.world, hands.who.human), hands.who) : hands;
    },
    apply: ({ world, playerOf }, { playerId }, plan) => applyRent(world, playerOf(playerId)!, plan),
    applied: (game, { playerId }, { kind, price }) => game.log({ kind: 'rented', ...doer(game, playerId), thing: kind, coins: price }),
    refusal: (_, plan) => rentRefusal(plan),
  }),
};
