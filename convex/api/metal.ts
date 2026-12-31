// The player API's commands for ore, metal and the knife (epics town-beo, town-r1r): `mine`, `smelt`, `make` at an anvil, and
// `gut`. Definitions alone: town.ts registers them. The rules are in aiTown/mining.ts and aiTown/recipes.ts, and what the
// engine is sent in miningCommands.ts and recipeCommands.ts there.
import { ConvexError, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { workerAt } from '../aiTown/crafting';
import { WORKBENCH } from '../aiTown/builds';
import { ANVIL } from '../aiTown/fittings';
import { isFurniture } from '../aiTown/furniture';
import type { Aimed } from '../aiTown/commands';
import type { InputArgs } from '../aiTown/inputs';
import { tooWeakFor } from '../aiTown/body';
import { planMine } from '../aiTown/mining';
import { ROCKS } from '../aiTown/rocks';
import { SOMEONE, aThing } from '../aiTown/names';
import { MakePlan, foodsMade, madeBy, makerAt, planMake, whatToMake } from '../aiTown/recipes';
import { RECIPES } from '../aiTown/recipeTable';
import { gutRefusal, mineRefusal, nothingToSmelt, smithyRefusal, woodworkRefusal } from '../aiTown/refusals';
import { feesDue } from '../aiTown/rents';
import { GUTTED_FISH, RAW_FISH, knowsStack, stackKindOf, told } from '../aiTown/stacks';
import { spiritsOf } from '../aiTown/workSpeed';
import { SMITHY_CONTRACT, knows } from '../contract';
import { answered, asTold, carryState, countOf, loadPlayer, mapAfter, meAfter, pointing, reasonOf, refuseIfCantFarm, refuseWork, sendInput, speedTold, thingsFrom } from '../playerApi';
import { keepWorldAlive } from '../world';
import { make as makeAtBench } from './tools';

const signedIn = { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) };
type SignedIn = { token: string; contract?: string; because?: string };

/** Who sets out to work, and the town as the commands they sent before this one leave it. `tooOld`: what an older CLI is told; `what`: as in "You can't mine while …". */
async function atWork(ctx: MutationCtx, args: SignedIn, what: string, tooOld: string) {
  const because = reasonOf(args.because);
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, SMITHY_CONTRACT)) throw new ConvexError(`${tooOld} needs a newer town CLI. Update the town CLI.`);
  refuseIfCantFarm(world, me, what, args.contract);
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, what, args.contract);
  const map = await mapAfter(ctx.db, world, carry);
  const things = map?.things ?? [];
  const how = spiritsOf(mine, carry.town.world.chapterNow);
  return {
    world, me, mine, carry, map, things,
    now: mine.crafting,
    others: [...carry.town.players()].filter((p) => p.id !== me.id),
    /** Sends the command; what is said of their mood is for the answer. */
    begin: async <Name extends 'mine' | 'smelt' | 'forge' | 'woodwork' | 'gut'>(name: Name, own: Name extends Aimed ? { at: string; food?: string; count?: number } : { count?: number }, about?: { what: string; count: number }) => {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, name, { playerId: me.id, ...own, ...because, ...how, answered: about ? answered(mine, about.what, about.count) : { character: mine.human! } } as unknown as Parameters<typeof sendInput<Name>>[3]);
      return speedTold(how, args.contract);
    },
  };
}
type AtWork = Awaited<ReturnType<typeof atWork>>;

// Mine the rock next to me that has ore in it, with the pickaxe on my belt (town-beo.6): one, or `count` of those in reach, one
// after another. The ore lies at my feet, for anyone. Its end is told (`worked`). Refused, with the reason, as chop is.
export const mine = {
  args: { ...signedIn, count: v.optional(v.number()) },
  handler: async (ctx: MutationCtx, args: SignedIn & { count?: number }) => {
    const { world, me, mine: who, carry, map, things, now, others, begin } = await atWork(ctx, args, 'mine', 'Mining');
    const asked = countOf(args.count) ?? 1;
    const answer = (rock: string, count: number) => ({ rock, count });
    if (now?.doing === 'mining') {
      const rock = things.find((t) => t.id === now.thingId)?.kind ?? 'rock';
      return { ...answer(rock, now.count - now.done), already: true, text: 'You are mining already.' };
    }
    const weak = tooWeakFor(who);
    if (weak) throw new ConvexError(weak.why);
    const plan = planMine(things, carry.states, who, (id) => workerAt(others, 'mining', id)?.id, asked);
    if (!plan.ok) {
      // Rocks are of more than one kind: the nearest with ore in it, whichever it is.
      if (plan.reason === 'none') throw new ConvexError(pointing(args.contract, mineRefusal(plan, () => SOMEONE), map && asTold(args.contract, thingsFrom(world, me, map, () => SOMEONE, undefined, carry)).find((t) => t.kind in ROCKS)));
      return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal: mineRefusal });
    }
    const { kind } = plan.thing;
    const { count } = plan;
    const speed = await begin('mine', { count, at: plan.thing.id });
    const fewer = count < asked;
    const text = `You begin to mine ${count === 1 ? aThing(kind) : `${count} ${kind}s`}${fewer ? `: ${count === 1 ? 'it is the only one' : 'they are all'} within reach that you can mine now` : ''}.`;
    return { ...answer(kind, count), already: false, ...(fewer ? { asked } : {}), text, ...speed };
  },
};

/** What they would do at a furnace or an anvil. */
const planAt = ({ carry, mine: who, things, others }: AtWork, makes: string): MakePlan =>
  planMake(makes, things, carry.states, who, (id) => makerAt(others, id)?.id, feesDue(carry.town.world, who.human));

/** Refused in the words for what they would make. */
const refuse = (ctx: MutationCtx, contract: string | undefined, { world, me, mine: who, carry }: AtWork, plan: MakePlan & { ok: false }, makes: string) =>
  refuseWork(contract, ctx.db, world, me, carry, plan, { refusal: (refused, nameOf) => smithyRefusal(refused, nameOf, makes, who), at: RECIPES[makes].at });

// Smelt the ore, or the scrap, that is in a furnace of my own with the wood that is in it (town-beo.7), one bar after another
// into my arms: `count` of them, or until there is not enough left, or my arms are full. `metal`: which; not needed when only
// one could be. Its end is told (`worked`). Refused, with the reason, and never with what is lacking.
export const smelt = {
  args: { ...signedIn, metal: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx: MutationCtx, args: SignedIn & { metal?: string; count?: number }) => {
    const at = await atWork(ctx, args, 'smelt', 'Smelting');
    const metals = foodsMade('smelting', (kind) => knowsStack(args.contract, kind));
    const count = countOf(args.count);
    const named = args.metal === undefined ? undefined : metalNamed(args.metal, metals);
    const begun = (metal: string, asked: number | undefined) => ({ metal, count: asked ?? null });
    const { now } = at;
    if (now?.doing === 'smelting' && (!named || named === madeBy(now))) return { ...begun(madeBy(now), now.count), already: true, text: `You are smelting ${madeBy(now)} already.` };
    const choice = named ? { makes: named, plan: planAt(at, named) } : whatToMake(metals, (makes) => planAt(at, makes));
    if ('which' in choice) throw new ConvexError(`Say what to smelt. What can be smelted here now: ${choice.which.map((metal) => `town smelt ${metal}`).join(', ')}.`);
    const { makes: metal, plan } = choice;
    if (!plan.ok) {
      // With none named there is no one metal to speak of.
      if (!named && plan.reason === 'lacks') {
        const lacking = metals.map((makes) => planAt(at, makes)).flatMap((p) => (!p.ok && p.reason === 'lacks' ? [p.what] : []));
        throw new ConvexError(nothingToSmelt(lacking, at.mine));
      }
      return refuse(ctx, args.contract, at, plan, metal);
    }
    const speed = await at.begin('smelt', { food: metal, at: plan.thing!.id, ...(count === undefined ? {} : { count }) });
    return { ...begun(metal, count), already: false, text: `You begin to smelt ${count === undefined ? metal : told({ kind: metal, count })}.`, ...speed };
  },
};
/** Which metal is meant: by its name, or that of what it is smelted of. */
function metalNamed(name: string, metals: string[]): string {
  const kind = stackKindOf(name);
  const metal = metals.find((m) => kind && [m, `${m} ore`, `${m} scrap`].includes(kind));
  if (!metal) throw new ConvexError(`You can't smelt "${name.trim()}". What can be smelted: ${metals.join(', ')}.`);
  return metal;
}

/** Furniture is made at a workbench, of what is in it, with a hammer on my belt (town-eno.24): one piece, as it fills my arms. */
async function makeFurniture(ctx: MutationCtx, args: SignedIn, piece: string) {
  const at = await atWork(ctx, args, 'make anything', 'Making furniture');
  const begun = { tool: piece, count: 1, told: told({ kind: piece, count: 1 }) };
  if (at.now?.doing === 'woodworking' && madeBy(at.now) === piece) return { ...begun, already: true, text: `You are making ${aThing(piece)} already.` };
  const plan = planAt(at, piece);
  if (!plan.ok) return refuseWork(args.contract, ctx.db, at.world, at.me, at.carry, plan, { refusal: (refused, nameOf) => woodworkRefusal(refused, nameOf, piece, at.mine), at: WORKBENCH });
  const speed = await at.begin('woodwork', { food: piece, at: plan.thing!.id }, { what: piece, count: 1 });
  return { ...begun, already: false, text: `You begin to make ${aThing(piece)} at the ${WORKBENCH}.`, ...speed };
}

// Make something: of wood at a workbench, as before (api/tools.ts); and of metal, a tool, nails or a blade, at an anvil of my
// own, of what is in it, with a hammer on my belt (town-beo.7). `count`: how many, one if it is not said; what comes several at
// once, as nails do, comes to at least so many. A tool goes on my belt, or else as at a bench; other goods into my arms.
export const make = {
  args: makeAtBench.args,
  handler: async (ctx: MutationCtx, args: Parameters<typeof makeAtBench.handler>[1]) => {
    const what = stackKindOf(args.what);
    const forged = knows(args.contract, SMITHY_CONTRACT) ? foodsMade('forging', (kind) => knowsStack(args.contract, kind)) : [];
    const joined = foodsMade('woodworking', (kind) => knowsStack(args.contract, kind));
    if (what && joined.includes(what)) return makeFurniture(ctx, args, what);
    if (!what || !forged.includes(what)) {
      const atBench = foodsMade('toolmaking', (kind) => knowsStack(args.contract, kind));
      if (forged.length && !(what && atBench.includes(what))) throw new ConvexError(`You can't make "${args.what.trim()}". What can be made at a workbench: ${[...atBench, ...joined].join(', ')}; at an ${ANVIL}: ${forged.join(', ')}.`);
      return makeAtBench.handler(ctx, args);
    }
    const at = await atWork(ctx, args, 'make anything', 'Forging');
    const { gives = 1 } = RECIPES[what];
    const count = isFurniture(what) ? 1 : Math.ceil((countOf(args.count) ?? 1) / gives) * gives;
    const begun = (n: number) => ({ tool: what, count: n, told: told({ kind: what, count: n }) });
    const { now } = at;
    if (now?.doing === 'forging' && madeBy(now) === what) return { ...begun((now.count ?? now.done) - now.done), already: true, text: `You are making ${gives === 1 ? aThing(what) : what} already.` };
    const plan = planAt(at, what);
    if (!plan.ok) return refuse(ctx, args.contract, at, plan, what);
    const speed = await at.begin('forge', { food: what, count, at: plan.thing!.id }, { what, count });
    return { ...begun(count), already: false, text: `You begin to make ${count === 1 ? aThing(what) : told({ kind: what, count })} at the ${ANVIL}.`, ...speed };
  },
};

// Gut the raw fish I carry, all or `count`, with the knife on my belt (town-beo.8), wherever I stand, one after another into my arms, as
// cooking at a fire does. What I do not get to is raw fish still. Its end is told (`worked`).
export const gut = {
  args: { ...signedIn, count: v.optional(v.number()) },
  handler: async (ctx: MutationCtx, args: SignedIn & { count?: number }) => {
    const asked = countOf(args.count);
    const at = await atWork(ctx, args, 'gut fish', 'Gutting fish');
    const { now } = at;
    if (now?.doing === 'gutting') {
      const left = now.raw?.count ?? 0;
      return { count: now.count === undefined ? left : Math.min(now.count - now.done, left), already: true, text: 'You are gutting fish already.' };
    }
    const plan = planAt(at, GUTTED_FISH);
    if (!plan.ok) return refuseWork(args.contract, ctx.db, at.world, at.me, at.carry, plan, { refusal: (refused) => gutRefusal(refused, at.mine) });
    const all = plan.raw!.count;
    const count = Math.min(asked ?? all, all);
    const speed = await at.begin('gut', count < all ? { count } : {}, { what: RAW_FISH, count });
    const fewer = asked !== undefined && count < asked;
    return { count, already: false, ...(fewer ? { asked } : {}), text: `You begin to gut ${told({ kind: RAW_FISH, count })}${fewer ? ': you carry no more' : ''}.`, ...speed };
  },
};
