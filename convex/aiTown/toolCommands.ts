// The commands for the belt (town-p59.6), declared as command.ts says: hanging a tool on it, and taking one off it. The rules
// are in belt.ts. They take no time, and end nothing the player is doing. A tool made, picked up or traded goes on the belt by
// itself while there is a place, so these are for changing what hangs there.
import { v } from 'convex/values';
import { applyEquip, applyUnequip, planEquip, planUnequip } from './belt';
import { answeredAtOnce, handsOf } from './command';
import { equipRefusal, unequipRefusal } from './refusals';

const args = { playerId: v.string(), tool: v.string() };

export const toolCommands = {
  // Out of the arms, onto the belt.
  equip: answeredAtOnce({
    args,
    plan: (town, { playerId, tool }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planEquip(hands.who, tool) : hands;
    },
    apply: ({ playerOf }, { playerId }, plan) => applyEquip(playerOf(playerId)!, plan),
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
