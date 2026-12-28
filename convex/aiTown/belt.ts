// The belt (epic town-p59): where a character's tools are at hand. A tool there does its job faster, and wears with every
// use, until it breaks. One in the arms does nothing.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.
import { leastWorn } from './tally';
import { Carrying, stackLimit, told, together } from './stacks';
import { Job, TIERS, TOOLS, isTool } from './tools';
import { NEARLY_WORN_OUT, WORN_OUT, wearWord } from './wear';
import { aThing, capital } from './names';

/** How many tools hang on it. */
export const BELT = 2;

type Belted = { belt?: Carrying[] };
type Hands = Belted & { carrying?: Carrying };
/** Sets what is on it; with nothing there is none. */
export const setBelt = (who: Belted, belt: Carrying[]) => void (belt.length ? (who.belt = belt) : delete who.belt);

/** Where a tool goes that someone is given: a free place on the belt, else empty arms; undefined: there is no room for it. */
const placeFor = ({ belt = [], carrying }: Hands): 'belt' | 'arms' | undefined => (belt.length < BELT ? 'belt' : carrying ? undefined : 'arms');

/** How many tools they have a place for, on the belt and in their arms. */
export const placesFor = ({ belt = [], carrying }: Hands) => Math.max(0, BELT - belt.length) + (carrying ? 0 : 1);

/** Someone is given a tool: made, off the ground, out of a store or from another. One tool, which stays as worn as it is. */
export function takeTool(who: Hands, tool: Carrying): 'belt' | 'arms' | undefined {
  if (tool.count !== 1) throw new Error(`Tools are taken one at a time, not ${tool.count} ${tool.kind}`);
  const to = placeFor(who);
  if (to === 'belt') setBelt(who, [...(who.belt ?? []), tool]);
  if (to === 'arms') who.carrying = tool;
  return to;
}

/** What is in the way of someone taking goods: the arms hold another kind, or as many as they can; or, of a tool, the belt is full too. */
export type NoRoom = { ok: false; reason: 'otherKind' | 'full' | 'beltFull'; holding: Carrying };
/** How many of a kind someone can take at once, and where they go; or why none. Of tools one, wherever there is a place for it. */
export function roomFor(who: Hands, kind: string): { ok: true; room: number; onto: 'belt' | 'arms' } | NoRoom {
  const holding = who.carrying;
  if (isTool(kind)) {
    const onto = placeFor(who);
    return onto ? { ok: true, room: 1, onto } : { ok: false, reason: 'beltFull', holding: holding! };
  }
  if (holding && holding.kind !== kind) return { ok: false, reason: 'otherKind', holding };
  const room = stackLimit(kind) - (holding?.count ?? 0);
  return holding && room <= 0 ? { ok: false, reason: 'full', holding } : { ok: true, room, onto: 'arms' };
}

/** What someone takes, there being room for it, and what their arms then hold; `onto`: a tool that goes on the belt. */
export type Taking = { gets: Carrying; holding?: Carrying; onto?: 'belt' };
export function taking(who: Hands, gets: Carrying, onto: 'belt' | 'arms'): Taking {
  if (onto === 'belt') return { gets, onto, ...(who.carrying ? { holding: who.carrying } : {}) };
  return { gets, holding: together(gets.kind, who.carrying, gets) };
}
/** Does it. */
export function take(who: Hands, { gets, holding, onto }: Taking) {
  if (onto) takeTool(who, gets);
  else who.carrying = holding;
}

/** A tool of a kind off the belt: the most worn, so that whoever has two keeps the better at hand. `belt`: what is left there. */
export function offBelt({ belt = [] }: Belted, kind: string): { tool: Carrying; belt: Carrying[] } | undefined {
  const tool = leastWorn(belt.filter((t) => t.kind === kind)).at(-1);
  return tool && { tool, belt: belt.filter((t) => t !== tool) };
}

export type EquipPlan =
  | { ok: true; tool: Carrying }
  // Why not: no such tool in the arms; it is on the belt already; there is no free place on it.
  | { ok: false; reason: 'notHeld'; holding?: Carrying }
  | { ok: false; reason: 'already' }
  | { ok: false; reason: 'beltFull'; belt: Carrying[] };
/** What hanging a tool that they carry in their arms on their belt would do. */
export function planEquip({ carrying, belt = [] }: Hands, kind: string): EquipPlan {
  if (carrying?.kind !== kind) return belt.some((t) => t.kind === kind) ? { ok: false, reason: 'already' } : { ok: false, reason: 'notHeld', ...(carrying ? { holding: carrying } : {}) };
  return belt.length < BELT ? { ok: true, tool: carrying } : { ok: false, reason: 'beltFull', belt };
}
export function applyEquip(who: Hands, { tool }: EquipPlan & { ok: true }) {
  delete who.carrying;
  takeTool(who, tool);
}

export type UnequipPlan =
  | { ok: true; tool: Carrying; belt: Carrying[] }
  // Why not: no such tool on the belt; the arms hold something.
  | { ok: false; reason: 'notWorn' }
  | { ok: false; reason: 'armsFull'; holding: Carrying };
/** What taking a tool off the belt into the arms would do. */
export function planUnequip(who: Hands, kind: string): UnequipPlan {
  const off = offBelt(who, kind);
  if (!off) return { ok: false, reason: 'notWorn' };
  return who.carrying ? { ok: false, reason: 'armsFull', holding: who.carrying } : { ok: true, ...off };
}
export function applyUnequip(who: Hands, { tool, belt }: UnequipPlan & { ok: true }) {
  setBelt(who, belt);
  who.carrying = tool;
}

const speedOf = ({ kind }: Carrying) => TIERS[TOOLS[kind].tier].speed;

/** The tool that someone does a job with: the fastest for it on their belt; undefined: their bare hands. */
export const toolFor = ({ belt = [] }: Belted, job: Job): Carrying | undefined =>
  belt.filter(({ kind }) => isTool(kind) && TOOLS[kind].job === job).reduce<Carrying | undefined>((best, tool) => (best && speedOf(best) >= speedOf(tool) ? best : tool), undefined);

/** How many times as fast as bare hands they do it. */
export function toolSpeed(who: Belted, job: Job): number {
  const tool = toolFor(who, job);
  return tool ? speedOf(tool) : 1;
}

/** What came of using a tool: it is nearly worn out from now on, or it broke and is gone, and what is left of it, for whoever calls to lay down. */
export type ToolWorn = { what: 'worn' | 'broke'; tool: string; scrap?: { kind: string; count: number } };

/** They have used their tool for a job so many times. Undefined: there is nothing to tell, or they did it with bare hands. */
export function wearTool(who: Belted, job: Job, times = 1): ToolWorn | undefined {
  const tool = toolFor(who, job);
  if (!tool) return undefined;
  const { wears, scrap } = TOOLS[tool.kind];
  const before = tool.wear ?? 0;
  const wear = before + wears * times;
  const others = who.belt!.filter((t) => t !== tool);
  if (wear < WORN_OUT) {
    who.belt = who.belt!.map((t) => (t === tool ? { ...tool, wear } : t));
    return before < NEARLY_WORN_OUT && wear >= NEARLY_WORN_OUT ? { what: 'worn', tool: tool.kind } : undefined;
  }
  setBelt(who, others);
  return { what: 'broke', tool: tool.kind, ...(scrap ? { scrap } : {}) };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** What hangs on it, to its owner: each with the word for how it has worn. Others are told the kinds alone. */
export const beltTold = ({ belt = [] }: Belted) =>
  belt.map(({ kind, count, wear }) => {
    const word = wearWord(wear);
    return { kind, told: told({ kind, count }), ...(word ? { wear: word } : {}) };
  });

// What each makes faster, or is needed for.
const DOES: Record<Job, string> = { felling: 'cutting down a tree', tilling: 'tilling', fishing: 'fishing', watering: 'watering a field', mining: 'mining', hammering: 'building and forging', gutting: 'gutting fish' };
/** What a tool does, as it is told once it comes into view (EFFECTS in convex/town.ts). */
export const toolEffect = (kind: string) => `${capital(aThing(kind))} is a tool for ${DOES[TOOLS[kind].job]}, and does its job on your belt, which holds ${BELT}: next to one, town grab hangs it there. A tool wears with use.`;

export const toolWornText = (tool: string) => `Your ${tool} is nearly worn out.`;
/** `scrap`: what is left of it, at their feet. */
export const toolBrokeText = (tool: string, scrap?: { kind: string; count: number }) =>
  `Your ${tool} is worn out, and broke.${scrap ? ` ${told(scrap)} is left of it, on the ground where you are.` : ''}`;
