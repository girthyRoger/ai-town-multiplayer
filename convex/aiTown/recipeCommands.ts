// The commands that begin to make something by a recipe, declared as command.ts says. The rules are in recipes.ts. The
// player API refuses first, with the reason; the engine's refusal covers what changed in between.
import { v } from 'convex/values';
import { Town, aimedAtOnce, answeredAtOnce, handsOf } from './command';
import type { Making } from './crafting';
import { FIRST_MADE, MakePlan, RECIPES, madeBy, makerAt, making, paceOf, planMake } from './recipes';
import { bakeRefusal, cookRefusal, gutRefusal, sawRefusal, smithyRefusal, toolmakingRefusal, woodworkRefusal } from './refusals';
import { stoke } from './fires';
import { nearestCell } from './vision';
import { feesDue } from './rents';
import { GUTTED_FISH } from './stacks';
import { beginWork } from './work';
import { InSpirits, inSpirits } from './workSpeed';

type MakeRefused = MakePlan | { ok: false; reason: 'already' | 'talking' | 'noRecipe' } | Extract<ReturnType<typeof handsOf>, { ok: false }>;

function plan(town: Town, playerId: string, doing: Making['doing'], food: string, count?: number): MakeRefused {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
  if (RECIPES[food]?.doing !== doing) return { ok: false, reason: 'noRecipe' };
  // Already at it, the arms hold what comes of it, so that is asked first where the goods come out of them.
  const { crafting } = hands.who;
  const already = crafting?.doing === doing && madeBy(crafting) === food;
  if (already && RECIPES[food].from === 'arms') return { ok: false, reason: 'already' };
  // One who makes something else there makes this in its place; one who makes this has the place taken already.
  const makers = [...town.players()].filter((p) => already || p.id !== playerId);
  const make = planMake(food, town.things, town.world.things, hands.who, (id) => makerAt(makers, id)?.id, feesDue(town.world, hands.who.human), count);
  return make.ok && already ? { ok: false, reason: 'already' } : make;
}

function begin(town: Town, playerId: string, doing: Making['doing'], made: MakePlan & { ok: true }, { because, ...how }: { count?: number; because?: string } & InSpirits) {
  const who = town.playerOf(playerId)!;
  // Out of the arms, onto the fire or the workbench: all of it, but for what more tools could be made of.
  if (made.raw) {
    const { carrying } = who;
    delete who.carrying;
    if (carrying!.count > made.raw.count) who.carrying = { ...carrying!, count: carrying!.count - made.raw.count };
  }
  const { thing } = made;
  if (thing) stoke(town.world.things, thing);
  return beginWork(town, playerId, making(doing, made, { count: how.count, ...paceOf(made.makes, who, how) }), { because, ...(thing ? { towards: nearestCell(thing, who.position).cell } : {}) });
}

// As the engine has always said it, of all work.
const error = (doing: Making['doing'], reason: string) =>
  reason === 'asleep' || reason === 'fainted' ? `Can't work while ${reason}` : reason === 'talking' ? `Can't work while in a conversation` : reason === 'already' ? `Already ${doing}` : undefined;

// `food`: what is made; absent, as in one queued by the release before, the first of its kind. `count`: how many, or as many as can be.
const args = { playerId: v.string(), food: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()), ...inSpirits };

export const recipeCommands = {
  // At a lit oven (town-ryd.6, town-8lk.6, town-eno.9).
  bake: aimedAtOnce({
    args,
    plan: (town, { playerId, food = FIRST_MADE.baking }) => plan(town, playerId, 'baking', food),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'baking', made, { count, because, spirits }),
    error: (_, { reason }) => error('baking', reason),
    refusal: ({ playerId, food }, refused, town) => bakeRefusal(refused, town.nameOf, { food, reader: town.playerOf(playerId) }),
  }),
  // At a lit fire pit (town-8lk.4, town-eno.9): all the raw fish they carry, or what is in it.
  cook: aimedAtOnce({
    args,
    plan: (town, { playerId, food = FIRST_MADE.cooking }) => plan(town, playerId, 'cooking', food),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'cooking', made, { count, because, spirits }),
    error: (_, { reason }) => error('cooking', reason),
    refusal: ({ playerId, food }, refused, town) => cookRefusal(refused, town.nameOf, { food, reader: town.playerOf(playerId) }),
  }),
  // A tool at a workbench (town-p59.8), anybody's: `count` of them, or one.
  make: aimedAtOnce({
    args: { ...args, food: v.string() },
    plan: (town, { playerId, food, count }) => plan(town, playerId, 'toolmaking', food, count),
    apply: (town, { playerId, because, spirits }, made) => begin(town, playerId, 'toolmaking', made, { because, spirits }),
    error: (_, { reason }) => error('toolmaking', reason),
    refusal: ({ playerId, food }, refused, town) => toolmakingRefusal(refused, food, town.playerOf(playerId)),
  }),
  // A piece of furniture at a workbench, anybody's, of what is in it, with a hammer (town-eno.24): one, as it fills the arms.
  woodwork: aimedAtOnce({
    args: { ...args, food: v.string() },
    plan: (town, { playerId, food }) => plan(town, playerId, 'woodworking', food),
    apply: (town, { playerId, because, spirits }, made) => begin(town, playerId, 'woodworking', made, { count: 1, because, spirits }),
    error: (_, { reason }) => error('woodworking', reason),
    refusal: ({ playerId, food }, refused, town) => woodworkRefusal(refused, town.nameOf, food, town.playerOf(playerId)),
  }),
  // At a saw bench (town-r1r.2): all the logs they carry go on it, for `count` planks or as many as there are logs.
  saw: aimedAtOnce({
    args: { ...args, food: v.string() },
    plan: (town, { playerId, food }) => plan(town, playerId, 'sawing', food),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'sawing', made, { count, because, spirits }),
    error: (_, { reason }) => error('sawing', reason),
    refusal: ({ playerId }, refused, town) => sawRefusal(refused, town.playerOf(playerId)),
  }),
  // Ore, or scrap, into metal in a furnace of their own, with the wood that is in it (town-beo.7).
  smelt: aimedAtOnce({
    args: { ...args, food: v.string() },
    plan: (town, { playerId, food }) => plan(town, playerId, 'smelting', food),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'smelting', made, { count, because, spirits }),
    error: (_, { reason }) => error('smelting', reason),
    refusal: ({ playerId, food }, refused, town) => smithyRefusal(refused, town.nameOf, food, town.playerOf(playerId)),
  }),
  // A tool of metal, nails or a blade at an anvil of their own, of what is in it, with a hammer (town-beo.7): `count` of them, or one.
  forge: aimedAtOnce({
    args: { ...args, food: v.string() },
    plan: (town, { playerId, food }) => plan(town, playerId, 'forging', food),
    apply: (town, { playerId, count = 1, because, spirits }, made) => begin(town, playerId, 'forging', made, { count, because, spirits }),
    error: (_, { reason }) => error('forging', reason),
    refusal: ({ playerId, food }, refused, town) => smithyRefusal(refused, town.nameOf, food, town.playerOf(playerId)),
  }),
  // All the raw fish they carry, or `count`, with a knife, wherever they stand (town-beo.8).
  gut: answeredAtOnce({
    args: { playerId: v.string(), count: v.optional(v.number()), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }) => plan(town, playerId, 'gutting', GUTTED_FISH),
    apply: (town, { playerId, count, because, spirits }, made) => begin(town, playerId, 'gutting', made, { count, because, spirits }),
    error: (_, { reason }) => error('gutting', reason),
    refusal: ({ playerId }, refused, town) => gutRefusal(refused, town.playerOf(playerId)),
  }),
};
