// The command that begins to mill, declared as command.ts says (town-ryd.5, town-0jt.3). The rules are in crafting.ts, and
// of the fee in rents.ts. The player API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { answeredAtOnce, handsOf } from './command';
import { MillPlan, beginMilling, planMill } from './crafting';
import { millRefusal } from './refusals';
import { feesDue } from './rents';
import { beginWork } from './work';
import { inSpirits } from './workSpeed';

type MillRefused = MillPlan | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

export const millingCommands = {
  // All the wheat they carry, at a windmill within reach.
  mill: answeredAtOnce({
    args: { playerId: v.string(), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }): MillRefused => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      if (hands.who.crafting?.doing === 'milling') return { ok: false, reason: 'already' };
      return planMill(town.things, hands.who, feesDue(town.world, hands.who.human), town.world.things);
    },
    apply: (town, { playerId, because, spirits }) => beginWork(town, playerId, beginMilling({ spirits }), { because }),
    // As the engine has always said it, of all work.
    error: (_, { reason }) =>
      reason === 'asleep' || reason === 'fainted' ? `Can't work while ${reason}` : reason === 'talking' ? "Can't work while in a conversation" : reason === 'already' ? 'Already milling' : undefined,
    refusal: (_, plan) => millRefusal(plan),
  }),
};
