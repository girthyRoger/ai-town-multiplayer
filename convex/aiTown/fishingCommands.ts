// The command that begins to fish, declared as command.ts says (town-8lk.1). The rules are in fishing.ts. The player
// API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { isCold } from './cold';
import { answeredAtOnce, handsOf } from './command';
import { workerAt } from './crafting';
import { FishPlan, planFish, waitForFish } from './fishing';
import { fishRefusal } from './refusals';
import { waterInReach } from './water';
import { beginWork } from './work';
import { inSpirits } from './workSpeed';

type FishRefused = FishPlan | { ok: false; reason: 'already' | 'talking' | 'frozen' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

export const fishingCommands = {
  fish: answeredAtOnce({
    // `seed`: drawn by the player API, for when each fish is caught.
    args: { playerId: v.string(), seed: v.number(), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }): FishRefused => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (isCold(town.world.winter)) return { ok: false, reason: 'frozen' };
      if (hands.who.crafting?.doing === 'fishing') return { ok: false, reason: 'already' };
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      return planFish(town.things, hands.who, (id) => workerAt(town.players(), 'fishing', id)?.id);
    },
    apply: (town, { playerId, seed, because, spirits }, { thing }) =>
      beginWork(
        town,
        playerId,
        { doing: 'fishing', thingId: thing.id, done: 0, ...waitForFish(seed, { spirits }) },
        { because, towards: town.map && waterInReach(town.map, town.playerOf(playerId)!) },
      ),
    error: (_, { reason }) => (reason === 'asleep' || reason === 'fainted' ? `Can't fish while ${reason}` : undefined),
    refusal: (_, plan, town) => fishRefusal(plan, town.nameOf),
  }),
};
