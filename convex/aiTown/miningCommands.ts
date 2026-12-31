// The command that begins to mine rocks, declared as command.ts says (town-beo.6). The rules are in mining.ts. The player API
// refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { TooWeak, tooWeakFor } from './body';
import { handSpeed } from './practice';
import { aimedAtOnce, handsOf } from './command';
import { workerAt } from './crafting';
import { MinePlan, planMine } from './mining';
import { ROCKS } from './rocks';
import { mineRefusal } from './refusals';
import { nearestCell } from './vision';
import { beginWork } from './work';
import { inSpirits, timed } from './workSpeed';

type MineRefused = MinePlan | TooWeak | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

export const miningCommands = {
  mine: aimedAtOnce({
    // `count`: how many of the rocks in reach, one after another; absent: one.
    args: { playerId: v.string(), at: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId, count, at }): MineRefused => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (hands.who.crafting?.doing === 'mining') return { ok: false, reason: 'already' };
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      const weak = tooWeakFor(hands.who);
      if (weak) return weak;
      const plan = planMine(town.things, town.world.things, hands.who, (id) => workerAt(town.players(), 'mining', id)?.id, count);
      // The first is the one they were told of; how many others are in reach was asked as they were.
      return plan.ok && at !== undefined ? { ...plan, count: count ?? 1 } : plan;
    },
    apply: (town, { playerId, because, spirits }, { thing, count }) => {
      const who = town.playerOf(playerId)!;
      const left = timed(ROCKS[thing.kind].ms, { spirits, speed: handSpeed(who, 'mining', 'mining') });
      return beginWork(town, playerId, { doing: 'mining', thingId: thing.id, done: 0, count, ...left }, { because, towards: nearestCell(thing, who.position).cell });
    },
    refusal: (_, plan, town) => mineRefusal(plan, town.nameOf),
  }),
};
