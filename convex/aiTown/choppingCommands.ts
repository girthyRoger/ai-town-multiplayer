// The command that begins to cut a tree down, declared as command.ts says (town-8lk.2). The rules are in chopping.ts.
// The player API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { TooWeak, tooWeakFor } from './body';
import { handSpeed } from './practice';
import { CHOP_MS, ChopPlan, planChop } from './chopping';
import { answeredAtOnce, handsOf, isDown } from './command';
import { workerAt } from './crafting';
import { chopRefusal } from './refusals';
import { nearestCell } from './vision';
import { beginWork } from './work';
import { inSpirits, timed } from './workSpeed';

type ChopRefused = ChopPlan | TooWeak | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

export const choppingCommands = {
  chop: answeredAtOnce({
    // `seed`: drawn by the player API, for how much wood the tree leaves.
    args: { playerId: v.string(), seed: v.number(), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }): ChopRefused => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (hands.who.crafting?.doing === 'chopping') return { ok: false, reason: 'already' };
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      const weak = tooWeakFor(hands.who);
      if (weak) return weak;
      return planChop(town.things, town.world.things, hands.who, (id) => workerAt(town.players(), 'chopping', id)?.id);
    },
    apply: (town, { playerId, seed, because, spirits }, { thing }) =>
      beginWork(
        town,
        playerId,
        { doing: 'chopping', thingId: thing.id, done: 0, seed, ...timed(CHOP_MS, { spirits, speed: handSpeed(town.playerOf(playerId)!, 'chopping', 'felling') }) },
        { because, towards: nearestCell(thing, town.playerOf(playerId)!.position).cell },
      ),
    error: (_, { reason }) => (isDown(reason) ? `Can't chop while ${reason}` : undefined),
    refusal: (_, plan, town) => chopRefusal(plan, town.nameOf),
  }),
};
