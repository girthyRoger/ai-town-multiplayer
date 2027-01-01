// Why a command is refused, in the words its player is told: by the player API at once (convex/town.ts, which
// adds what is nearest in view, and a command that helps), and by the event `notDone` when the engine refuses
// what they were answered is done (town-gko.5). One sentence for each reason a plan names.

import type { TooWeak } from './body';
import type { SellPlan } from './buyers';
import { ECONOMY_CONTRACT, FIRE_CONTRACT, FOODS_CONTRACT, NEW_TOWN_CONTRACT, SAWMILL_CONTRACT, knows } from '../contract';
import { CONTAINERS, FillPlan, HOLDS_IN_ALL, OVEN, PutPlan, TakeBackPlan } from './containers';
import { CollectPlan, itemsText } from './kept';
import { aThing, capital, listNames } from './names';
import { isTool } from './tools';
import { Carrying, DropPlan, GUTTED_FISH, GrabPlan, WATER, WOOD, areSeveral, isOneThing, pileTold, some, told } from './stacks';
import type { UnequipPlan } from './belt';
import type { EquipPlan } from './equip';
import type { ChopPlan } from './chopping';
import type { ReapPlan, SowPlan, WaterPlan } from './fieldWork';
import { fieldName } from './fields';
import type { TillPlan } from './farmingCommands';
import { Ground, Passed, ThingAt, TillProblem, notTilledText, thingsByCell, tillProblem } from './farming';
import { Cells, boxText, cellText, whereText } from './cells';
import type { Actor } from './actor';
import { TABLE } from './furniture';
import { Owner, plotId } from './soil';
import type { FishPlan } from './fishing';
import { kindName, whatIsAt } from './telling';
import { FIRE_PIT } from './fires';
import { ANVIL, FURNACE } from './fittings';
import { KEPT_FOR } from './merchantPlace';
import type { MinePlan } from './mining';
import type { PickPlan } from './picking';
import { MakePlan, askedAs } from './recipes';
import { FIRST_MADE, RECIPES } from './recipeTable';
import { className } from './vision';
import { RENTS, unpaidText } from './rents';
import { MillPlan, WINDMILL } from './crafting';
import { BUILDING_SITE, WORKBENCH } from './builds';
import { SAW_BENCH } from './fittings';
import { noUseText } from './sites';
import { BOOK_OF, Reader, bookTells, isSentToBooks, recipeTold, withoutBooks } from './bookOf';
import { DepositPlan, WithdrawPlan, holdsOf, storeHolds, storeKind } from './stores';
import { TOLD } from './toldKinds';
import { wornOutText } from './wear';

type No<Plan> = Plan & { ok: false };

/** A sentence written for no one CLI, as a book is and what the engine saves, with each kind of thing by the name that this one is told. */
export const inWordsOf = (contract: string | undefined, text: string) =>
  Object.keys(TOLD).reduce((said, kind) => said.replaceAll(kind, kindName(contract, kind)), text);

export const NOTHING = "You're not carrying anything.";
export const only = (holding: Carrying) => `You're carrying only ${told(holding)}.`;
export const oneKind = (holding: Carrying) => `You're carrying ${told(holding)}, and you can carry only one kind of thing at a time.`;
export const full = (holding: Carrying, what = 'arms') => `Your ${what} are full: ${told(holding)} is as much as you can carry.`;
const takesOnly = (kind: string, takes: string, holding: Carrying) => {
  const thing = aThing(kind);
  return `${thing.charAt(0).toUpperCase()}${thing.slice(1)} takes only ${takes}, and you're carrying ${told(holding)}.`;
};
/** There is a place for a tool neither on the belt nor in the arms. */
export const beltFull = (holding: Carrying) => `Your belt is full, and you're carrying ${told(holding)}.`;
export const carryingNo = (kind: string) => `You're not carrying any ${some(kind)}.`;

export function sellRefusal(plan: No<SellPlan>): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing that buys within reach.";
    case 'empty':
      return NOTHING;
    case 'notBought':
      return `The town does not buy ${some(plan.holding.kind)}.`;
    case 'stale':
      return `The town does not buy stale ${some(plan.holding.kind)}.`;
    case 'tooMany':
      return only(plan.holding);
    case 'enough':
      return `The town has bought all the ${some(plan.holding.kind)} it wants today.`;
    case 'which':
      // Not reached while the stand is the only buyer; the next one brings a way to name it.
      return `More than one thing within reach buys ${some(plan.holding.kind)}: ${listNames(plan.kinds.map(aThing))}.`;
  }
}

/** `known`: whether their CLI knows of a kind of goods. */
export function depositRefusal(plan: No<DepositPlan>, known: (kind: string) => boolean = () => true): string {
  switch (plan.reason) {
    case 'noStore':
      return NO_STORE;
    case 'empty':
      return NOTHING;
    case 'wrongKind':
      return takesOnly(storeKind(plan.store), listNames(Object.keys(holdsOf(plan.store)).filter(known)), plan.holding);
    case 'tooMany':
      return only(plan.holding);
    case 'full': {
      const { kind } = plan.holding;
      return plan.house ? `Your house is full of ${some(kind)}: it keeps ${plan.holds} at most, in all its chests.` : `Your store is full of ${some(kind)}: ${plan.holds} is as much as it holds.`;
    }
  }
}
export const NO_STORE = "There's no store within reach.";

/** `called`: what the store is to them (`storeCalled`, homes.ts), if not theirs. */
export function withdrawRefusal(plan: No<WithdrawPlan>, kind: string, called = 'your store'): string {
  switch (plan.reason) {
    case 'noStore':
      return NO_STORE;
    case 'none':
      return `There's no ${kind} in ${called}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
    case 'tooMany':
      return `${capital(called)} has only ${told({ kind, count: plan.there })}.`;
  }
}

export function collectRefusal(plan: No<CollectPlan>, kind?: string): string {
  switch (plan.reason) {
    case 'noBoard':
      return "There's no board within reach.";
    case 'nothing':
      return 'Nothing is kept for you.';
    case 'none':
      return `No ${kind} is kept for you.`;
    case 'which':
      return `More than one kind of thing is kept for you: ${itemsText(plan.items)}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
    case 'tooMany':
      return `Only ${told(plan.there)} ${areSeveral(plan.there.kind, plan.there.count) ? 'are' : 'is'} kept for you.`;
  }
}

export function grabRefusal(plan: No<GrabPlan>, kind?: string): string {
  switch (plan.reason) {
    case 'none':
      return `There's no ${kind ?? 'stack'} within reach.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
    case 'tooMany':
      return `This stack has only ${told({ kind: plan.kind, count: plan.there })}.`;
  }
}

/** Of what they put into a thing (containers.ts); `called`: what their CLI calls it. */
export function takeBackRefusal(plan: No<TakeBackPlan>, called: (kind: string) => string = (kind) => kind): string {
  switch (plan.reason) {
    case 'none':
      return `There's no ${plan.kind} within reach.`;
    case 'notYours':
      return `The ${plan.kind} in this ${called(plan.into)} is not yours to take: you put none in.`;
    case 'fewer':
      if (plan.all) return `There ${areSeveral(plan.kind, plan.left) ? 'are' : 'is'} only ${told({ kind: plan.kind, count: plan.left })} ${plan.into === TABLE ? 'on' : 'in'} this ${called(plan.into)}.`;
      return `Only ${told({ kind: plan.kind, count: plan.left })} in this ${called(plan.into)} ${areSeveral(plan.kind, plan.left) ? 'are' : 'is'} yours.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
  }
}

/** Of berries off a bush (town-eno.9). */
export function pickRefusal(plan: No<PickPlan>, nameOf: (playerId: string) => string): string {
  switch (plan.reason) {
    case 'none':
      return "There's no berry bush within reach.";
    case 'bare':
      return 'This berry bush is bare.';
    case 'tooFew':
      return 'This berry bush has too few berries left to pick.';
    case 'taken':
      return `${named(nameOf(plan.by))} is eating at this bush.`;
    case 'tooMany':
      return `This berry bush has only ${told(plan.there)}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
  }
}

/** Of filling the buckets. */
export function fillRefusal(plan: No<FillPlan>): string {
  switch (plan.reason) {
    case 'none':
      return `There's no ${WATER} within reach.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding, 'hands');
  }
}

/** Where it is told what a furnace or an anvil takes. */
export const goesIn = (at: string, reader?: Reader) => bookTells(BOOK_OF.containers(at)!, `what goes into ${aThing(at)}`, reader);

/** `knows`: whether they are told of a kind of goods at all; `called`: what a kind of thing is called to them. */
export function putRefusal(plan: No<PutPlan>, into?: string, knows: (kind: string) => boolean = () => true, called: (kind: string) => string = (kind) => kind, reader?: Reader): string {
  switch (plan.reason) {
    case 'empty':
      return NOTHING;
    case 'tooMany':
      return only(plan.holding);
    case 'none':
      return `There's ${into ? `no ${called(into)}` : `nothing that takes ${some(plan.holding.kind)}`} within reach.`;
    case 'wrongKind':
      if (plan.into === BUILDING_SITE) return noUseText(plan.holding.kind, plan.built!, reader);
      // What goes in there is part of what its book tells (town-8lk.44).
      if (plan.into === FURNACE || plan.into === ANVIL || plan.into === WORKBENCH) return `${capital(some(plan.holding.kind))} can't be put into ${aThing(plan.into)}. ${goesIn(plan.into, reader)}`;
      if (plan.into === TABLE) return `Only food is set out on a table, and you're carrying ${told(plan.holding)}.`;
      return takesOnly(called(plan.into), listNames(Object.keys(CONTAINERS[plan.into]).filter(knows)), plan.holding);
    case 'full':
      if (plan.into === TABLE) return `There is no more room on the table: ${HOLDS_IN_ALL[TABLE]} pieces of food are as much as it holds.`;
      return `${into ? `No ${called(into)}` : 'Nothing'} within reach has room for more ${some(plan.holding.kind)}.`;
    case 'which':
      return `More than one thing within reach takes ${some(plan.holding.kind)}.`;
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan);
  }
}

/** `where`: the cell, as they are told of it. */
export function dropRefusal(plan: No<DropPlan>, { seat }: { seat?: unknown }): string {
  const where = seat ? 'beside your chair' : 'where you stand';
  switch (plan.reason) {
    case 'empty':
      return NOTHING;
    case 'noTool':
      return `There's no ${plan.tool} on your belt or in your arms.`;
    case 'otherKind':
      return `There's ${pileTold(plan.there)} ${where}, and a cell holds only one kind of thing.`;
    case 'tileFull':
      if (isOneThing(plan.there.kind)) return `There's ${pileTold(plan.there)} ${where} already, and a cell holds only one ${isTool(plan.there.kind) ? 'tool' : 'piece of furniture'}.`;
      return `The stack ${where} is full: ${told(plan.there)} is as much as a cell holds.`;
    case 'tooMany':
      return only(plan.holding);
  }
}

/** Of hanging a tool on the belt (town-p59.6). */
export function equipRefusal(plan: No<EquipPlan>, tool: string): string {
  switch (plan.reason) {
    case 'notHeld':
      return plan.holding ? `You're carrying ${told(plan.holding)}, not ${aThing(tool)}.` : `You're not carrying ${aThing(tool)}.`;
    case 'already':
      return `Your ${tool} is on your belt already.`;
    case 'beltFull':
      return `Your belt is full: ${listNames(plan.belt.map(({ kind }) => aThing(kind)))}.`;
    case 'notWorn':
      return `There's no ${plan.off} on your belt.`;
    case 'storeFull':
      return `There's no room in your store for another ${plan.off}, so it stays on your belt.`;
  }
}

/** Of taking one off it, into the arms. */
export function unequipRefusal(plan: No<UnequipPlan>, tool: string): string {
  switch (plan.reason) {
    case 'notWorn':
      return `There's no ${tool} on your belt.`;
    case 'armsFull':
      return `Your arms must be empty to take a tool off your belt, and you're carrying ${told(plan.holding)}.`;
  }
}

/** The right goods, and too few, are not told of as the wrong ones: by how many is for the book. */
const toolLack = ({ what, holding }: MakeRefusal & { reason: 'notCarried' }, tool: string) =>
  !holding ? `You're not carrying what ${aThing(tool)} is made of.` : `You're carrying ${told(holding)}, and that ${holding.kind === what ? 'is not enough for' : 'does not make'} ${aThing(tool)}.`;

/** Of making a tool at a workbench (town-p59.8). What it is made of is for the book to tell. */
export function toolmakingRefusal(plan: MakeRefusal, tool: string, reader?: Reader): string {
  switch (plan.reason) {
    case 'already':
      return `You are making ${aThing(tool)} already.`;
    case 'talking':
      return "You can't make anything while you're in a conversation.";
    case 'none':
      return "There's no workbench within reach.";
    case 'wornOut':
      return wornOutText(plan.of, WORKBENCH);
    case 'notCarried':
      return `${toolLack(plan, tool)} ${recipeTold(tool, reader)}`;
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan);
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, 'make');
    default:
      return `${capital(aThing(tool))} can't be made here.`;
  }
}

/** Of sawing at a saw bench (town-r1r.2). */
export function sawRefusal(plan: MakeRefusal, reader?: Reader): string {
  switch (plan.reason) {
    case 'already':
      return 'You are sawing already.';
    case 'wornOut':
      return wornOutText(plan.of, SAW_BENCH);
    case 'talking':
      return "You can't saw while you're in a conversation.";
    case 'none':
      return `There's no ${SAW_BENCH} within reach.`;
    case 'notCarried':
      return `${plan.holding ? `You're carrying ${told(plan.holding)}, and a ${SAW_BENCH} saws only logs.` : carryingNo(plan.what)} ${recipeTold('plank', reader)}`;
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan);
    default:
      return "That can't be sawn.";
  }
}

/** A name at the start of a sentence ("someone" out of view). */
const named = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

const STRIP = "a strip of grass stays between one character's field and another's.";
type NotNow = { reason: 'already' | 'talking' | 'frozen' };
const frozenText = (work: string) => `The ground is frozen: nothing can be ${work} until the hard winter is over.`;
const handsFull = (holding: Carrying, what: string) => `You need your hands free to ${what}, and you're carrying ${told(holding)}.`;
const notYours = ({ name }: Owner, what: string) => `This is ${name}'s field. Only ${name} can ${what} here.`;

/** What a cell is that can't be tilled, said after "is" (town-zy8.4): "the east house", "beside Theo's field". */
function whatItIs(problem: TillProblem, [x, y]: Cells[number], { map, soil, thingAt }: Ground & { thingAt: ThingAt }, who: Pick<Actor, 'human'>, nameOf: (playerId: string) => string): string {
  switch (problem.reason) {
    case 'outside':
      return 'outside the town';
    case 'indoors':
      return 'indoors';
    case 'thing':
    case 'notGrass':
      return whatIsAt(map, x, y, thingAt.get(plotId(x, y))) ?? 'no plain grass';
    case 'blocked':
      return 'under something that stands there';
    case 'kept':
      return KEPT_FOR;
    case 'soil':
      return `${fieldName(soil.get(plotId(x, y))!, who)} already`;
    case 'stack':
      return `under ${pileTold(problem.stack)}`;
    case 'taken':
      return `what ${nameOf(problem.by)} is tilling`;
    case 'beside':
      return `beside ${problem.owner.name}'s field, where a strip of grass stays`;
    case 'besideWork':
      return `beside what ${nameOf(problem.by)} is tilling, where a strip of grass stays`;
  }
}
/** Of these cells, those that can be tilled now, and the rest by what they are. */
export function sortForTilling(on: Ground, who: Pick<Actor, 'human'>, nameOf: (playerId: string) => string, cells: Cells): { able: Cells; passed: Passed[] } {
  const ground = { ...on, thingAt: thingsByCell(on.map) };
  const able: Array<Cells[number]> = [];
  const not = new Map<string, Array<Cells[number]>>();
  for (const cell of cells) {
    const problem = tillProblem(ground, who, { x: cell[0], y: cell[1] });
    if (!problem) {
      able.push(cell);
      continue;
    }
    const what = whatItIs(problem, cell, ground, who, nameOf);
    not.set(what, not.get(what) ?? []);
    not.get(what)!.push(cell);
  }
  return { able, passed: [...not].map(([why, those]) => ({ where: whereText(those), why })) };
}
/** Of a box that was tilled as far as it could be: what is left of it, and why. */
export const passedAtLast = (ground: Ground, who: Pick<Actor, 'human'>, nameOf: (playerId: string) => string, { left, noWay }: { left: Cells; noWay: Cells }): Passed[] => [
  ...sortForTilling(ground, who, nameOf, left).passed,
  ...(noWay.length ? [{ where: whereText(noWay), why: 'cut off, with no way there' }] : []),
];

/** `where`: the cell, as they are told of it. */
export function tillRefusal(plan: No<TillPlan> | NotNow, nameOf: (playerId: string) => string, where = 'that cell'): string {
  const Where = named(where);
  const only = 'Only plain grass can be tilled.';
  switch (plan.reason) {
    case 'frozen':
      return frozenText('tilled');
    case 'already':
      return 'You are tilling already.';
    case 'talking':
      return "You can't till while you're in a conversation.";
    case 'armsFull':
      return handsFull(plan.holding, 'till');
    case 'nowhere':
      return "There's nothing to till here.";
    case 'reach':
      return `${Where} is out of reach.`;
    case 'outside':
      return `${Where} is outside the town.`;
    case 'indoors':
      return `You can't till indoors. ${only}`;
    case 'thing':
      return `${Where} is part of a ${plan.kind}. ${only}`;
    case 'notGrass':
      return `${Where} isn't plain grass${plan.classId ? ` (${className(plan.classId)})` : ''}. ${only}`;
    case 'blocked':
      return `Something stands on ${where}. ${only}`;
    case 'kept':
      return `${Where} is ${KEPT_FOR}.`;
    case 'soil':
      return `${Where} is tilled soil already.`;
    case 'stack':
      return `There's ${pileTold(plan.stack)} on ${where}: a cell holding ${isTool(plan.stack.kind) ? 'a tool' : isOneThing(plan.stack.kind) ? 'furniture' : 'a stack'} can't be tilled.`;
    case 'taken':
      return `${named(nameOf(plan.by))} is tilling ${where}.`;
    case 'beside':
      return `${Where} touches ${plan.owner.name}'s field, and ${STRIP}`;
    case 'besideWork':
      return `${Where} touches the one ${nameOf(plan.by)} is tilling, and ${STRIP}`;
    case 'noBox':
      return `"${plan.box}" is no box of cells. A box is x first, then y: town till 38-42 20-22; one cell is town till 38 20.`;
    case 'outsideTown':
      return `That box is outside the town, which is the box ${boxText({ x0: 0, y0: 0, x1: plan.last.x, y1: plan.last.y })}: x first, then y.`;
    case 'noneInBox':
      return `Nothing in the box ${plan.box} can be tilled. ${notTilledText(plan.passed)}`;
    case 'noGrass':
      return plan.owner ? `Nothing can be tilled here: ${plan.owner.name}'s field is too near, and ${STRIP}` : "There's no plain grass to till here. Tilling needs it where you stand, right beside you, or beside a field of yours within reach.";
  }
}

export function plantRefusal(plan: No<SowPlan> | NotNow | { reason: 'noCrop' }, crop = 'that'): string {
  switch (plan.reason) {
    case 'frozen':
      return frozenText('planted');
    case 'already':
      return 'You are planting already.';
    case 'talking':
      return "You can't plant while you're in a conversation.";
    case 'noCrop':
      return `You can't plant ${crop}.`;
    case 'notYours':
      return notYours(plan.owner, 'plant');
    case 'armsFull':
      return handsFull(plan.holding, 'plant');
    case 'none':
      return "There's no bare soil within reach.";
  }
}

/** `who`: whom it is told to, to whom a field of theirs is "your field". */
export function waterRefusal(plan: No<WaterPlan> | NotNow, who?: { human?: string }): string {
  switch (plan.reason) {
    case 'frozen':
      return frozenText('watered');
    case 'already':
      return 'You are watering already.';
    case 'talking':
      return "You can't water a field while you're in a conversation.";
    case 'noField':
      return "There's no field within reach.";
    case 'noWater':
      return plan.holding ? `You're carrying ${told(plan.holding)}, and a field is watered with ${WATER}.` : carryingNo(WATER);
    case 'none':
    case 'taken': {
      const field = plan.field.owner ? fieldName(plan.field, who) : 'this field';
      return plan.reason === 'none' ? `Nothing in ${field} needs water now.` : `Every cell of ${field} that needs water is being watered already.`;
    }
  }
}

export function harvestRefusal(plan: No<ReapPlan> | NotNow): string {
  switch (plan.reason) {
    // Never so: what is ripe can be harvested all winter.
    case 'frozen':
      return frozenText('harvested');
    case 'already':
      return 'You are harvesting already.';
    case 'talking':
      return "You can't harvest while you're in a conversation.";
    case 'notYours':
      return notYours(plan.owner, 'harvest');
    case 'none':
      return "There's no ripe crop within reach.";
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'noRoom':
      return `You're carrying ${told(plan.holding)}, and your arms have no room for more.`;
  }
}

export function chopRefusal(plan: No<ChopPlan> | TooWeak | { reason: 'already' | 'talking' }, nameOf: (playerId: string) => string): string {
  switch (plan.reason) {
    case 'tooWeak':
      return plan.why;
    case 'already':
      return 'You are cutting a tree down already.';
    case 'talking':
      return "You can't chop while you're in a conversation.";
    case 'none':
      return "There's no tree within reach.";
    case 'taken':
      return `${named(nameOf(plan.by))} is cutting this tree down.`;
  }
}

/** Of mining a rock (town-beo.6). What it gives, and when it is back, is for the book. */
export function mineRefusal(plan: No<MinePlan> | TooWeak | { reason: 'already' | 'talking' }, nameOf: (playerId: string) => string): string {
  switch (plan.reason) {
    case 'tooWeak':
      return plan.why;
    case 'already':
      return 'You are mining already.';
    case 'talking':
      return "You can't mine while you're in a conversation.";
    case 'none':
      return "There's no rock to mine within reach.";
    case 'rubble':
      return 'There is only rubble within reach: its ore is mined out, and comes back in time.';
    case 'noPickaxe':
      return 'Rock is mined with a pickaxe, and there is none on your belt.';
    case 'tooSoft':
      return `Your pickaxe is too soft for ${aThing(plan.kind)}: it takes one of a harder make.`;
    case 'taken':
      return `${named(nameOf(plan.by))} is mining this rock.`;
  }
}

/**
 * Why an invite of `w` can't be accepted for now, work going on through a talk (conversation.ts, planMeeting; group.ts, joinsFromHere). `mine`:
 * what I am at; `theirs`: what they are at, if I see it. The invite stays open.
 */
export function meetingRefusal({ reason, mine, theirs }: { reason: 'bothStay' | 'noRoom' | 'outsideRing'; mine?: string; theirs?: string }, w: string): string {
  switch (reason) {
    case 'bothStay':
      return theirs
        ? `You can't accept ${w}'s invite: you are ${mine} and ${w} is ${theirs}, too far apart to talk. One of you has to stop and walk over: town stop, then town accept ${w}.`
        : `You can't accept ${w}'s invite: you are ${mine}, and ${w} can't come over now. To walk over yourself: town stop, then town accept ${w}.`;
    case 'noRoom':
      return `You can't accept ${w}'s invite yet: there is no free place beside ${mine ? 'you' : w} to talk from. The invite stays open: town accept ${w} once there is.`;
    case 'outsideRing':
      return `You can't join ${w}'s conversation: you are ${mine}, and would have to walk over. town stop, then town accept ${w}.`;
  }
}

export function fishRefusal(plan: No<FishPlan> | { reason: 'already' | 'talking' | 'frozen' }, nameOf: (playerId: string) => string): string {
  switch (plan.reason) {
    case 'frozen':
      return 'The lake is frozen: nobody can fish until the hard winter is over.';
    case 'already':
      return 'You are fishing already.';
    case 'talking':
      return "You can't fish while you're in a conversation.";
    case 'none':
      return "You're not at a fishing spot.";
    case 'taken':
      return `${named(nameOf(plan.by))} is fishing here.`;
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, 'catch');
  }
}

/** What the arms hold is in the way of what is made or caught. */
const armsInTheWay = (plan: { reason: 'otherKind' | 'full'; holding: Carrying }, what: string) =>
  plan.reason === 'full' ? full(plan.holding) : `You're carrying ${told(plan.holding)}, and what you ${what} goes into your arms, which hold only one kind of thing at a time.`;

const notLit = (kind: string) => `This ${kind} is not lit: there is no wood in it.`;

// What a CLI from before wood's fires is told of an oven that is out (town-8lk.6): it can't see or carry wood.
const NOT_LIT_BEFORE = 'This oven is not lit, and lighting it needs a newer town CLI. Update the town CLI.';

type MakeRefusal = No<MakePlan> | { reason: 'already' | 'talking' | 'noRecipe' };
/** What is in it is not what a food is made of. Which goods are lacking is said of bread alone: recipes are for the books to tell (town-0jt.2). */
const makesNo = (kind: string, food: string) => `What is in this ${kind} does not make ${food}.`;

/** That a furnace has no wood in it, as a fire that is out has none; `also`: what else is not as it should be. What it burns is no secret of the trade (the end-to-end run, F-2). */
const noFuel = (also = '') => `This ${FURNACE} has no ${WOOD} in it to burn${also}.`;
/** Of smelting with no metal named. `lacking`: of each metal, what is not in the furnace. */
export function nothingToSmelt(lacking: string[][], reader?: Reader): string {
  const isFuel = (kind: string) => kind === WOOD;
  const nothing = `There is nothing that can be smelted in this ${FURNACE} as it is.`;
  const why = lacking.some((what) => what.every(isFuel)) ? noFuel() : lacking.every((what) => what.some(isFuel)) ? `${nothing} It has no ${WOOD} in it to burn either.` : nothing;
  return `${why} ${goesIn(FURNACE, reader)}`;
}

/** Of smelting and forging in a smithy (town-beo.7). `makes`: what they would make. What it is made of is never said, only that what is there does not make it (town-8lk.44), and that a fire wants wood. */
export function smithyRefusal(plan: MakeRefusal, nameOf: (playerId: string) => string, makes: string, reader?: Reader): string {
  const [at, doing, verb] = RECIPES[makes]?.doing === 'smelting' ? [FURNACE, 'smelting', 'smelt'] : [ANVIL, 'forging', 'forge'];
  switch (plan.reason) {
    case 'already':
      return `You are ${doing} already.`;
    case 'talking':
      return `You can't ${verb} while you're in a conversation.`;
    case 'none':
      return `There's no ${at} within reach.`;
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan);
    case 'noTool':
      return 'This is forged with a hammer, and there is none on your belt. A mallet is one.';
    case 'taken':
      return `${named(nameOf(plan.by))} is ${doing} at this ${at}.`;
    case 'wornOut':
      return wornOutText(plan.of, at);
    case 'lacks': {
      const what = isOneThing(makes) ? aThing(makes) : makes;
      const lack = at !== FURNACE || !plan.what.includes(WOOD) ? makesNo(at, what) : noFuel(plan.what.length > 1 ? `, and what is in it does not make ${what}` : '');
      return `${lack} ${recipeTold(makes, reader)}`;
    }
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, verb);
    default:
      return `${capital(makes)} can't be made here.`;
  }
}

/** Of making furniture at a workbench (town-eno.24). What it is made of is for the book, as in a smithy. */
export function woodworkRefusal(plan: MakeRefusal, nameOf: (playerId: string) => string, makes: string, reader?: Reader): string {
  switch (plan.reason) {
    case 'already':
      return `You are making ${aThing(makes)} already.`;
    case 'talking':
      return "You can't make anything while you're in a conversation.";
    case 'none':
      return `There's no ${WORKBENCH} within reach.`;
    case 'noTool':
      return 'Furniture is made with a hammer, and there is none on your belt. A mallet is one.';
    case 'taken':
      return `${named(nameOf(plan.by))} is woodworking at this ${WORKBENCH}.`;
    case 'wornOut':
      return wornOutText(plan.of, WORKBENCH);
    case 'lacks':
      return `${makesNo(WORKBENCH, aThing(makes))} ${recipeTold(makes, reader)}`;
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan);
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, 'make');
    default:
      return `${capital(aThing(makes))} can't be made here.`;
  }
}

/** Of gutting fish (town-beo.8). */
export function gutRefusal(plan: MakeRefusal, reader?: Reader): string {
  switch (plan.reason) {
    case 'already':
      return 'You are gutting fish already.';
    case 'talking':
      return "You can't gut fish while you're in a conversation.";
    case 'noTool':
      return 'A fish is gutted with a knife, and there is none on your belt.';
    case 'notCarried':
      return `${plan.holding ? `You're carrying ${told(plan.holding)}, not ${plan.what}.` : carryingNo(plan.what)} ${recipeTold(GUTTED_FISH, reader)}`;
    default:
      return "You can't gut fish now.";
  }
}

/** What is made of food, who is told, and by which CLI; `contract` absent: the newest. */
type FoodAsked = { food?: string; contract?: string; reader?: Reader };
/** That goods for a food are lacking, with the book that tells of them, for a CLI that is sent to it. */
const foodLack = (why: string, food: string, { contract, reader }: FoodAsked) => (isSentToBooks(contract) ? `${why} ${recipeTold(food, reader)}` : why);

/** `food`: what they would bake, if not bread. */
export function bakeRefusal(plan: MakeRefusal, nameOf: (playerId: string) => string, { food = FIRST_MADE.baking, contract, reader }: FoodAsked = {}): string {
  const knew = (since: string) => contract === undefined || knows(contract, since);
  switch (plan.reason) {
    case 'already':
      return 'You are baking already.';
    case 'talking':
      return "You can't bake while you're in a conversation.";
    case 'none':
      return "There's no oven within reach.";
    case 'taken':
      return `${named(nameOf(plan.by))} is baking at this oven.`;
    case 'noRecipe':
      return "That can't be baked.";
    case 'lacks':
      return foodLack(food !== FIRST_MADE.baking ? makesNo(OVEN, food) : `This oven has no ${plan.what.join(' and no ')} in it.`, food, { contract, reader });
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan, knew(ECONOMY_CONTRACT));
    case 'fireOut':
      return knew(FIRE_CONTRACT) ? notLit(OVEN) : NOT_LIT_BEFORE;
    case 'wornOut':
      return wornOutText(plan.of, OVEN);
    case 'notCarried':
      return foodLack(carryingNo(plan.what), food, { contract, reader });
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, 'bake');
    default:
      return "That can't be baked here.";
  }
}

/** How a CLI that is told of millstones is told that nothing else is milled, and one before it. */
const ONLY_WHEAT = 'only wheat can be ground';
const ONLY_WHEAT_BEFORE = `a ${WINDMILL} grinds only wheat`;
/** `contract`: of the CLI it is told to; absent: of the newest. One that is told of millstones is told of what grinds, which may be either; one before it, of the windmill. */
export function millRefusal(plan: No<MillPlan> | { reason: 'already' | 'talking' }, contract = SAWMILL_CONTRACT): string {
  switch (plan.reason) {
    case 'already':
      return 'You are milling already.';
    case 'talking':
      return "You can't mill while you're in a conversation.";
    case 'none':
      return knows(contract, SAWMILL_CONTRACT) ? "There's nothing that grinds wheat within reach." : `There's no ${WINDMILL} within reach.`;
    case 'unpaid':
    case 'notLet':
      return inWordsOf(contract, unpaidText(plan, knows(contract, ECONOMY_CONTRACT)));
    case 'wornOut':
      return wornOutText(plan.of, plan.kind);
    case 'noWheat':
      return plan.holding ? `You're carrying ${told(plan.holding)}, and ${knows(contract, SAWMILL_CONTRACT) ? ONLY_WHEAT : ONLY_WHEAT_BEFORE}.` : carryingNo('wheat');
  }
}

/** `food`: what they would cook, if not fish. `contract`: of the CLI it is told to; absent: it is saved, and has each fire by its kind, for `inWordsOf`. */
export function cookRefusal(plan: MakeRefusal, nameOf: (playerId: string) => string, { food = FIRST_MADE.cooking, contract, reader }: FoodAsked = {}): string {
  const called = (kind: string) => (contract === undefined ? kind : kindName(contract, kind));
  const knew = (since: string) => contract === undefined || knows(contract, since);
  const at = called(('at' in plan && plan.at) || RECIPES[food].at!);
  switch (plan.reason) {
    case 'already':
      return 'You are cooking already.';
    case 'talking':
      return "You can't cook while you're in a conversation.";
    case 'none':
      if (!plan.other) return `There's no ${at} within reach.`;
      // One from before there were two kinds of fire calls both by one name, and has no command to build the other.
      if (RECIPES[food].at === FIRE_PIT && !knew(NEW_TOWN_CONTRACT)) return `This ${called(plan.other.kind)} cooks no ${askedAs(food)}: a campfire does, and building one needs a newer town CLI. Update the town CLI.`;
      return `You can't cook ${askedAs(food)} at this ${called(plan.other.kind)}: it wants another fire.`;
    case 'fireOut':
      return notLit(at);
    case 'wornOut':
      return wornOutText(plan.of, at);
    case 'taken':
      return `${named(nameOf(plan.by))} is cooking at this ${at}.`;
    case 'noRecipe':
      return "That can't be cooked.";
    case 'lacks':
      return foodLack(makesNo(at, food), food, { contract, reader });
    case 'notCarried':
      return foodLack(!plan.holding ? carryingNo(plan.what) : `You're carrying ${told(plan.holding)}, ${knew(FOODS_CONTRACT) ? `not ${plan.what}` : `and only ${plan.what} is cooked here`}.`, food, { contract, reader });
    case 'unpaid':
    case 'notLet':
      return unpaidText(plan, knew(ECONOMY_CONTRACT));
    case 'otherKind':
    case 'full':
      return armsInTheWay(plan, 'cook');
    default:
      return "That can't be cooked here.";
  }
}

/** Of cooking with no food named, where there is nothing for any. `at`: what their CLI calls it. */
export function nothingToCook(at: string, { contract, reader }: Omit<FoodAsked, 'food'>): string {
  const why = `There's nothing to cook here now: not in this ${at}, and not in your arms.`;
  return isSentToBooks(contract) ? `${why} ${bookTells(BOOK_OF.works('cooking')!, 'what can be cooked, and of what', reader)}` : why;
}

/** Why someone does not lie down in the bed that they were told of (`bedFor`). */
export function bedRefusal({ reason }: { reason: 'none' | 'taken' }): string {
  switch (reason) {
    case 'none':
      return 'The bed is not within your reach.';
    case 'taken':
      return 'The bed is not free for you.';
  }
}

/** What someone was answered is done, and then was not. `what` and `count`: of the goods it was about, if any. */
export type NotDone = { command: string; what?: string; count?: number; into?: string; reason: string; why: string };
/** What an older CLI is told in place of the newest one's reason, where that names what it does not know. */
function whyBefore(command: string, reason: string, contract: string, saved: string): string | undefined {
  if (command === 'mill' && !knows(contract, SAWMILL_CONTRACT) && (reason === 'none' || reason === 'noWheat')) return reason === 'none' ? millRefusal({ ok: false, reason }, contract) : saved.replace(ONLY_WHEAT, ONLY_WHEAT_BEFORE);
  if (command === 'bake' && reason === 'fireOut' && !knows(contract, FIRE_CONTRACT)) return NOT_LIT_BEFORE;
  // Of those there were then, which had a price of the town's.
  const rented = reason === 'unpaid' && Object.entries(RENTS).find(([, { use }]) => use === command);
  return rented && !knows(contract, ECONOMY_CONTRACT) ? unpaidText({ reason, kind: rented[0], price: rented[1].price }, false) : undefined;
}
// What a command does, where its name is not the word for it.
const DOES: Record<string, string> = { price: 'set the price', stock: 'put up for sale', unstock: 'take your goods off sale', want: 'ask for', unwant: 'call off what you asked for', buyWare: 'buy', buyTreat: 'buy', pourTea: 'pour', giveGift: 'give', lift: 'pick anyone up', layDown: 'put anyone down', feed: 'feed anyone', fill: 'sell', fetch: 'collect', placeSite: 'mark the ground', work: 'build', takeDown: 'take it down', repair: 'repair it' };
/** As it is told to a CLI on `contract`; the sentence is saved as the newest reads it. */
export const notDoneText = ({ command, what, count, into, reason, why: saved }: NotDone, contract = ECONOMY_CONTRACT) => {
  const why = whyBefore(command, reason, contract, saved) ?? inWordsOf(contract, isSentToBooks(contract) ? saved : withoutBooks(saved));
  return `You did not ${DOES[command] ?? command}${what === undefined || count === undefined ? '' : ` ${told({ kind: what, count })}`}${into ? ` into the ${kindName(contract, into)}` : ''} after all. Why, at the time: ${why}`;
};
