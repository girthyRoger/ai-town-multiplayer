// The commands for the belt (town-p59.6), declared as command.ts says: hanging a tool on it, and taking one off it. The rules
// are in equip.ts and belt.ts. They take no time, and end nothing the player is doing. A tool made, picked up or traded goes on the belt by
// itself while there is a place, so these are for changing what hangs there.
import { v } from 'convex/values';
import { applyUnequip, planUnequip } from './belt';
import { answeredAtOnce, doer, handsOf } from './command';
import { applyEquip, planEquip } from './equip';
import { parseGameId } from './ids';
import { notePut } from './putBy';
import { equipRefusal, unequipRefusal } from './refusals';
import { storesInReach } from './stores';
import { usePlaced } from './upkeep';

const args = { playerId: v.string(), tool: v.string() };

export const toolCommands = {
  // Onto the belt, out of the arms, or out of that `store` or off the ground at that `stack`, as its player was told; `swap`: the
  // tool that comes off for it (town-p59.25).
  equip: answeredAtOnce({
    args: { ...args, swap: v.optional(v.string()), store: v.optional(v.string()), stack: v.optional(v.string()) },
    stores: (_, { store }) => (store === undefined ? [] : [store]),
    plan: (town, { playerId, tool, swap, store, stack }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const near = store === undefined ? [] : storesInReach(town.things, town.world.placed, hands.who).filter((s) => s === store);
      const lying = stack === undefined ? undefined : town.world.stacks.get(stack);
      return planEquip(hands.who, tool, { arms: store === undefined && stack === undefined, near, stores: town.world.stores, stacks: lying ? [lying] : [] }, swap);
    },
    apply: ({ world, playerOf }, { playerId, tool }, plan) => {
      applyEquip(world.stores, world.stacks, playerOf(playerId)!, plan, tool);
      if (plan.source.from === 'store') usePlaced(world, plan.source.store);
    },
    // What goes into a store or onto the ground, and what comes out of there, is logged as by the commands for it.
    applied: (game, { playerId, tool }, { off, source }) => {
      const by = doer(game, playerId);
      if (source.from === 'store') {
        game.log({ kind: 'storeTaken', ...by, store: source.store, what: tool, count: 1 });
        if (off) game.log({ kind: 'storePut', ...by, store: source.store, what: off.kind, count: 1 });
      } else if (source.from === 'ground') {
        game.world.players.get(parseGameId('players', playerId))!.logPickedUp(game, source.stack, 1);
        if (!off) return;
        notePut(game.world.putBy, source.stack.id, off.kind, 0, [{ character: by.character, count: 1 }]);
        game.log({ kind: 'putDown', ...by, what: off.kind, count: 1 });
      }
    },
    refusal: ({ tool }, plan) => equipRefusal(plan, tool),
  }),
  // Off the belt, into the arms.
  unequip: answeredAtOnce({
    args,
    plan: (town, { playerId, tool }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planUnequip(hands.who, tool) : hands;
    },
    apply: ({ playerOf }, { playerId }, plan) => applyUnequip(playerOf(playerId)!, plan),
    refusal: ({ tool }, plan) => unequipRefusal(plan, tool),
  }),
};
