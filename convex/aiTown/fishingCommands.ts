// The command that begins to fish, declared as command.ts says (town-8lk.1). The rules are in fishing.ts. The player
// API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, answeredAtOnce, handsOf } from './command';
import { FishPlan, fisherAt, nextCatch, planFish } from './fishing';
import { fishRefusal } from './refusals';
import { waterInReach } from './water';
import { PutDown, putDownFood, putDownWork, standStill } from './work';

/** What someone was at when they began to fish is over, and they are told so (happenings.ts). */
export type FishingHappened = { what: 'putDown'; playerId: string; was: PutDown };

type FishRefused = FishPlan | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;
/** The way the water is from where someone stands. */
function facingWater(map: Town['map'], who: Actor) {
  const water = map && waterInReach(map, who);
  if (!water) return undefined;
  const [dx, dy] = [water.x - Math.round(who.position.x), water.y - Math.round(who.position.y)];
  return { dx: Math.sign(dx), dy: dx ? 0 : Math.sign(dy) };
}

export const fishingCommands = {
  fish: answeredAtOnce({
    // `seed`: drawn by the player API, for when each fish is caught.
    args: { playerId: v.string(), seed: v.number(), because: v.optional(v.string()) },
    plan: (town, { playerId }): FishRefused => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (hands.who.crafting?.doing === 'fishing') return { ok: false, reason: 'already' };
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      return planFish(town.things, hands.who, (id) => fisherAt(town.players(), id)?.id);
    },
    apply: (town, { playerId, seed, because }, { thing }) => {
      const who = town.playerOf(playerId)!;
      standStill(who);
      const eating = putDownFood(who);
      const was: PutDown = { ...(eating ? { eating } : {}), ...putDownWork(who) };
      who.crafting = { doing: 'fishing', thingId: thing.id, done: 0, ...nextCatch(seed) };
      who.commitment = { kind: 'fish', since: town.now, ...(because ? { because } : {}) };
      const facing = facingWater(town.map, who);
      if (facing) who.facing = facing;
      return Object.keys(was).length ? [{ what: 'putDown', playerId, was }] : [];
    },
    error: (_, { reason }) => (reason === 'asleep' || reason === 'fainted' ? `Can't fish while ${reason}` : undefined),
    refusal: (_, plan, town) => fishRefusal(plan, town.nameOf),
  }),
};
