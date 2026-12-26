// The commands that begin to make something by a recipe, declared as command.ts says. The rules are in recipes.ts. The
// player API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { Town, answeredAtOnce, handsOf } from './command';
import { Making, workerAt } from './crafting';
import { MakePlan, RECIPES, making, planMake } from './recipes';
import { bakeRefusal, cookRefusal } from './refusals';
import { nearestCell } from './vision';
import { feesDue } from './rents';
import { beginWork } from './work';
import { InSpirits, inSpirits } from './workSpeed';

type MakeRefused = MakePlan | { ok: false; reason: 'already' | 'talking' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

function plan(town: Town, playerId: string, doing: Making['doing']): MakeRefused {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
  // Already at it, the arms hold what comes of it, so that is asked first where the goods come out of them.
  const already = hands.who.crafting?.doing === doing;
  if (already && RECIPES[doing].from === 'arms') return { ok: false, reason: 'already' };
  const make = planMake(doing, town.things, town.world.things, hands.who, (id) => workerAt(town.players(), doing, id)?.id, feesDue(town.world, hands.who.human));
  return make.ok && already ? { ok: false, reason: 'already' } : make;
}

function begin(town: Town, playerId: string, doing: Making['doing'], made: MakePlan & { ok: true }, { because, ...how }: { count?: number; because?: string } & InSpirits) {
  const who = town.playerOf(playerId)!;
  // Out of the arms, onto the fire.
  if (made.raw) delete who.carrying;
  return beginWork(town, playerId, making(doing, made, how), { because, towards: nearestCell(made.thing, who.position).cell });
}

// As the engine has always said it, of all work.
const error = (doing: Making['doing'], reason: string) =>
  reason === 'asleep' || reason === 'fainted' ? `Can't work while ${reason}` : reason === 'talking' ? `Can't work while in a conversation` : reason === 'already' ? `Already ${doing}` : undefined;

export const recipeCommands = {
  // Bread, at a lit oven (town-ryd.6, town-8lk.6): `count` of them, or as many as can be.
  bake: answeredAtOnce({
    args: { playerId: v.string(), count: v.optional(v.number()), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }) => plan(town, playerId, 'baking'),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'baking', made, { count, because, spirits }),
    error: (_, { reason }) => error('baking', reason),
    refusal: (_, refused, town) => bakeRefusal(refused, town.nameOf),
  }),
  // Fish, at a lit fire pit (town-8lk.4): all the raw fish they carry.
  cook: answeredAtOnce({
    args: { playerId: v.string(), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }) => plan(town, playerId, 'cooking'),
    apply: (town, { playerId, because, spirits }, made) => begin(town, playerId, 'cooking', made, { because, spirits }),
    error: (_, { reason }) => error('cooking', reason),
    refusal: (_, refused) => cookRefusal(refused),
  }),
};
