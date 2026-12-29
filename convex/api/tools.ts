// The player API's commands for tools (epic town-p59): `equip`, `unequip` and `make`. They are registered in convex/town.ts.
// The rules are in aiTown/belt.ts and aiTown/recipes.ts, and what the engine is sent in toolCommands.ts and
// recipeCommands.ts there.
import { ConvexError, v } from 'convex/values';
import { MutationCtx } from '../_generated/server';
import { TOOLS_CONTRACT, knows } from '../contract';
import { applyEquip, applyUnequip, beltTold, planEquip, planUnequip } from '../aiTown/belt';
import { WORKBENCH } from '../aiTown/builds';
import { aThing } from '../aiTown/names';
import { foodsMade, madeBy, planMake } from '../aiTown/recipes';
import { RECIPES, outOfArms } from '../aiTown/recipeTable';
import { equipRefusal, toolmakingRefusal, unequipRefusal } from '../aiTown/refusals';
import { feesDue } from '../aiTown/rents';
import { knowsStack, shown, stackKindOf, told } from '../aiTown/stacks';
import { toolGot } from '../aiTown/toolWords';
import { isTool } from '../aiTown/tools';
import { spiritsOf } from '../aiTown/workSpeed';
import { keepWorldAlive } from '../world';
import { answered, carryState, countOf, loadPlayer, mapAfter, meAfter, reasonOf, refuseIfCantFarm, refuseIfFainted, refuseWork, sendInput, speedTold } from '../playerApi';

const signedIn = { token: v.string(), contract: v.optional(v.string()) };

/** The tool a player names, of those their CLI knows. */
function toolNamed(name: string, contract: string | undefined): string {
  const kind = stackKindOf(name);
  if (!kind || !isTool(kind) || !knowsStack(contract, kind)) throw new ConvexError(`"${name.trim()}" is no tool.`);
  return kind;
}

/** Someone about to change what is on their belt, as the commands they sent before this one leave them. */
async function atTheBelt(ctx: MutationCtx, { token, contract, tool: name }: { token: string; contract?: string; tool: string }, what: 'equip' | 'unequip') {
  const { worldStatus, world, me } = await loadPlayer(ctx, token, contract);
  if (!knows(contract, TOOLS_CONTRACT)) throw new ConvexError('A tool belt needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, `${what} anything`, contract);
  const tool = toolNamed(name, contract);
  const mine = meAfter(await carryState(ctx.db, worldStatus.engineId, world), me, `${what} anything`, contract);
  const send = async () => {
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, what, { playerId: me.id, tool, answered: answered(mine, tool, 1) });
  };
  return { mine, tool, send };
}

// Hang the tool in my arms on my belt (town-p59.6), where it does its job. Like grab, it takes no time. Refused, with the
// reason: it is not in my arms, or two tools hang there already.
export const equip = {
  args: { ...signedIn, tool: v.string() },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; tool: string }) => {
    const { mine, tool, send } = await atTheBelt(ctx, args, 'equip');
    const plan = planEquip(mine, tool);
    if (!plan.ok) throw new ConvexError(equipRefusal(plan, tool));
    await send();
    applyEquip(mine, plan);
    return { did: 'equipped' as const, tool, belt: beltTold(mine), holding: null, text: `The ${tool} is on your belt. ${toolGot(tool, 'belt')}` };
  },
};

// Take a tool off my belt into my empty arms (town-p59.6): to put it into a store, say. Of two of a kind, the more worn.
export const unequip = {
  args: { ...signedIn, tool: v.string() },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; tool: string }) => {
    const { mine, tool, send } = await atTheBelt(ctx, args, 'unequip');
    const plan = planUnequip(mine, tool);
    if (!plan.ok) throw new ConvexError(unequipRefusal(plan, tool));
    await send();
    applyUnequip(mine, plan);
    return { did: 'unequipped' as const, tool, belt: beltTold(mine), holding: shown(plan.tool, args.contract), text: `The ${tool} is off your belt, and in your arms. It does nothing there.` };
  },
};

// Make a tool at a workbench within reach (town-p59.8), anybody's, out of what I carry: `count` of them one after another, or
// one. Each goes on my belt, or with no place there into my arms, or on the ground beside me. Its end is told (`worked`), with
// how many, where they are, and why. `count` in the reply is how many it is, and `asked` how many I asked for if that is more.
export const make = {
  args: { ...signedIn, what: v.string(), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; what: string; count?: number; because?: string }) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, TOOLS_CONTRACT)) throw new ConvexError('Making tools needs a newer town CLI. Update the town CLI.');
    refuseIfCantFarm(world, me, 'make anything', args.contract);
    const asked = countOf(args.count) ?? 1;
    const tools = foodsMade('toolmaking', (kind) => knowsStack(args.contract, kind));
    const tool = stackKindOf(args.what);
    if (!tool || !tools.includes(tool)) throw new ConvexError(`You can't make "${args.what.trim()}". What can be made at a workbench: ${tools.join(', ')}.`);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'make anything', args.contract);
    const [, each] = outOfArms(RECIPES[tool]);
    const begun = (wood: number | undefined) => {
      const count = Math.floor((wood ?? 0) / each);
      return { tool, count, told: told({ kind: tool, count }) };
    };
    const now = mine.crafting;
    if (now?.doing === 'toolmaking' && madeBy(now) === tool) return { ...begun(now.raw?.count), already: true, text: `You are making ${aThing(tool)} already.` };
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planMake(tool, map?.things ?? [], carry.states, mine, () => undefined, feesDue(carry.town.world, mine.human), asked);
    if (!plan.ok) return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal: (refused) => toolmakingRefusal(refused, tool, mine), at: WORKBENCH });
    const how = spiritsOf(mine, carry.town.world.chapterNow);
    const doing = begun(plan.raw!.count);
    const { count } = doing;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'make', { playerId: me.id, at: plan.thing!.id, food: tool, count, ...because, ...how, answered: answered(mine, tool, count) });
    const fewer = count < asked;
    const text = `You begin to make ${count === 1 ? aThing(tool) : doing.told}${fewer ? `: what you carry is enough for ${count}` : ''}.`;
    return { ...doing, already: false, ...(fewer ? { asked } : {}), text, ...speedTold(how, args.contract) };
  },
};
