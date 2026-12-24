// The commands that begin to make something by a recipe, declared as command.ts says. The rules are in recipes.ts. The
// player API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { Town, command, handsOf } from './command';
import { Making, workerAt } from './crafting';
import { MakePlan, making, planMake } from './recipes';
import { bakeRefusal } from './refusals';
import { nearestCell } from './vision';
import { beginWork } from './work';

type MakeRefused = MakePlan | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

function plan(town: Town, playerId: string, doing: Making['doing']): MakeRefused {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
  const make = planMake(doing, town.things, town.world.things, hands.who, (id) => workerAt(town.players(), doing, id)?.id);
  return make.ok && hands.who.crafting?.doing === doing ? { ok: false, reason: 'already' } : make;
}

const begin = (town: Town, playerId: string, doing: Making['doing'], { thing }: { thing: Parameters<typeof making>[1] }, { count, because }: { count?: number; because?: string }) =>
  beginWork(town, playerId, making(doing, thing, count), { because, towards: nearestCell(thing, town.playerOf(playerId)!.position).cell });

// As the engine has always said it, of all work.
const error = (doing: Making['doing'], reason: string) =>
  reason === 'asleep' || reason === 'fainted' ? `Can't work while ${reason}` : reason === 'talking' ? `Can't work while in a conversation` : reason === 'already' ? `Already ${doing}` : undefined;

export const recipeCommands = {
  // Bread, at an oven (town-ryd.6): `count` of them, or as many as can be.
  bake: command({
    args: { playerId: v.string(), count: v.optional(v.number()), because: v.optional(v.string()) },
    plan: (town, { playerId }) => plan(town, playerId, 'baking'),
    apply: (town, { playerId, ...how }, made) => begin(town, playerId, 'baking', made, how),
    error: (_, { reason }) => error('baking', reason),
    refusal: (_, refused, town) => bakeRefusal(refused, town.nameOf),
  }),
};
