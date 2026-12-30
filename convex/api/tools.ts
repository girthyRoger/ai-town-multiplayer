// The player API's commands for tools (epic town-p59): `equip`, `unequip` and `make`. They are registered in convex/town.ts.
// The rules are in aiTown/belt.ts and aiTown/recipes.ts, and what the engine is sent in toolCommands.ts and
// recipeCommands.ts there.
import { ConvexError, v } from 'convex/values';
import { MutationCtx, QueryCtx } from '../_generated/server';
import { SWAP_CONTRACT, TOOLS_CONTRACT, knows } from '../contract';
import { applyUnequip, beltTold, planUnequip } from '../aiTown/belt';
import { WORKBENCH } from '../aiTown/builds';
import { ToolSources, applyEquip, planEquip, waysToEquip } from '../aiTown/equip';
import { storeCalled } from '../aiTown/homes';
import { aThing } from '../aiTown/names';
import { foodsMade, madeBy, planMake } from '../aiTown/recipes';
import { RECIPES, outOfArms } from '../aiTown/recipeTable';
import { equipRefusal, toolmakingRefusal, unequipRefusal } from '../aiTown/refusals';
import { feesDue } from '../aiTown/rents';
import { knowsStack, shown, stackKindOf, told } from '../aiTown/stacks';
import { storesInReach } from '../aiTown/stores';
import { toolGot } from '../aiTown/toolWords';
import { isTool } from '../aiTown/tools';
import { spiritsOf } from '../aiTown/workSpeed';
import { keepWorldAlive } from '../world';
import { CarryState, WorldDoc, WorldPlayer, answered, carryState, countOf, loadPlayer, mapAfter, meAfter, reasonOf, refuseIfCantFarm, refuseIfFainted, refuseWork, sendInput, speedTold } from '../playerApi';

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
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, `${what} anything`, contract);
  const send = async (more: { swap?: string; store?: string; stack?: string } = {}) => {
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, what, { playerId: me.id, tool, ...more, answered: answered(mine, tool, 1) });
  };
  return { mine, tool, send, carry, world };
}

/** Where I could take a tool from now: my arms, my stores within reach, and the ground there, of what my CLI knows. */
export async function toolSources(ctx: QueryCtx, world: WorldDoc, carry: CarryState, mine: WorldPlayer, contract: string | undefined): Promise<ToolSources> {
  const map = await mapAfter(ctx.db, world, carry);
  const near = storesInReach(map?.things ?? [], carry.town.world.placed, mine);
  await carry.readStores(near);
  return { arms: true, near, stores: carry.stores, stacks: [...carry.stacks.values()].filter((s) => knowsStack(contract, s.kind)) };
}

/** The commands that hang a tool on my full belt, each with what comes off for it, to a CLI that has them; nothing where none would. */
export function swapHint(mine: WorldPlayer, tool: string, sources: ToolSources, contract: string | undefined): string {
  const ways = knows(contract, SWAP_CONTRACT) ? waysToEquip(mine, tool, sources).map((way) => `town ${way}`) : [];
  return ways.length ? ` To swap it for one on your belt: ${ways.join(', or ')}.` : '';
}

// Hang a tool on my belt (town-p59.6), where it does its job: out of my arms, or else out of my store or off the ground within
// reach. On a full belt it changes places with the one named by `swap`, or with one for the same job (town-p59.25). Like grab, it
// takes no time. `off`: what came off, which is now where the tool was (`from`). Refused, with the reason, and with the commands
// that would do it.
export const equip = {
  args: { ...signedIn, tool: v.string(), swap: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; tool: string; swap?: string }) => {
    const { mine, tool, send, carry, world } = await atTheBelt(ctx, args, 'equip');
    const swap = args.swap === undefined ? undefined : toolNamed(args.swap, args.contract);
    const sources = await toolSources(ctx, world, carry, mine, args.contract);
    const plan = planEquip(mine, tool, sources, swap);
    if (!plan.ok) {
      const hint = plan.reason === 'notHeld' ? ` There's none within reach either, in your store or on the ground.` : plan.reason === 'beltFull' || plan.reason === 'notWorn' ? swapHint(mine, tool, sources, args.contract) : '';
      throw new ConvexError(`${equipRefusal(plan, tool)}${hint}`);
    }
    const { source, off } = plan;
    // The one that comes off, and where the tool is, as they are told, so that the engine takes no other.
    await send({ ...(off ? { swap: off.kind } : {}), ...(source.from === 'store' ? { store: source.store } : source.from === 'ground' ? { stack: source.stack.id } : {}) });
    applyEquip(carry.stores, carry.stacks, mine, plan, tool);
    const place = { arms: () => 'in your arms', ground: () => 'on the ground', store: () => `in ${('store' in source && storeCalled(carry.town.world.placed, source.store)) || 'your store'}` }[source.from]();
    const cameOff = off ? ` The ${off.kind} is ${place} now.` : '';
    return {
      did: 'equipped' as const,
      tool,
      belt: beltTold(mine),
      holding: mine.carrying ? shown(mine.carrying, args.contract) : null,
      ...(off ? { off: shown(off, args.contract), from: source.from } : {}),
      text: `The ${tool} is on your belt. ${toolGot(tool, 'belt')}${cameOff}`,
    };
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
