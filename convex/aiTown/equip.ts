// Hanging a tool on the belt (town-p59.6), and swapping one that hangs there for it (town-p59.25): `equip`. The tool comes out
// of the arms, or else out of a store of theirs or off the ground within reach. On a full belt two tools change places: the one
// that comes off goes where the other was. Which it is: the one named, or one for the same job; no other is taken off unasked.
//
// The rules work on plain data, as in belt.ts, so the engine and the player API decide in the same way.
import type { Actor } from './actor';
import { BELT, offBelt, setBelt, slowestFor } from './belt';
import { Carrying, Stack, stacksInReach } from './stacks';
import { Stores, allStored, countStored, setAllStored, storeHolds, storedIn } from './stores';
import { addTo, takeFrom } from './tally';
import { TOOLS } from './tools';

/** Where a tool can be taken from: `arms`; the stores within reach that are for them, nearest first; and what lies on the ground. */
export type ToolSources = { arms: boolean; near: string[]; stores: Stores; stacks: Iterable<Stack> };
type Source = { from: 'arms' } | { from: 'store'; store: string } | { from: 'ground'; stack: Stack };

export type EquipPlan =
  // `belt`: what hangs there then; `off`: what came off it, which is where the tool was.
  | { ok: true; tool: Carrying; belt: Carrying[]; off?: Carrying; source: Source }
  // Why not: there is no such tool in the arms or within reach; it is on the belt already; two others hang there, and which comes
  // off was not said; the one to come off is not there; the store has no room for it.
  | { ok: false; reason: 'notHeld'; holding?: Carrying }
  | { ok: false; reason: 'already' }
  | { ok: false; reason: 'beltFull'; belt: Carrying[] }
  | { ok: false; reason: 'notWorn'; off: string }
  | { ok: false; reason: 'storeFull'; off: string };

function find(who: Actor, kind: string, { arms, near, stores, stacks }: ToolSources): { tool: Carrying; source: Source } | undefined {
  if (arms && who.carrying?.kind === kind) return { tool: who.carrying, source: { from: 'arms' } };
  const store = who.human ? near.find((s) => storedIn(stores, s, who.human, kind)) : undefined;
  if (store) return { tool: storedIn(stores, store, who.human, kind)!, source: { from: 'store', store } };
  const stack = stacksInReach(stacks, who).find((s) => s.kind === kind);
  return stack && { tool: { kind, count: 1, ...(stack.wear === undefined ? {} : { wear: stack.wear }) }, source: { from: 'ground', stack } };
}

/** What hanging a tool on their belt would do. `swap`: the kind of the tool there that is to come off for it. */
export function planEquip(who: Actor, kind: string, sources: ToolSources, swap?: string): EquipPlan {
  const { belt = [] } = who;
  const found = find(who, kind, sources);
  // Without a word of a swap, one that hangs there already is not changed for another of its kind in a store.
  if (belt.some((t) => t.kind === kind) && (!found || (swap === undefined && found.source.from !== 'arms'))) return { ok: false, reason: 'already' };
  if (!found) return { ok: false, reason: 'notHeld', ...(who.carrying ? { holding: who.carrying } : {}) };
  const { tool, source } = found;
  if (swap === undefined && belt.length < BELT) return { ok: true, tool, source, belt: [...belt, tool] };
  const comesOff = swap ?? slowestFor(who, TOOLS[kind].job)?.kind;
  if (comesOff === undefined) return { ok: false, reason: 'beltFull', belt };
  const swapped = offBelt(who, comesOff);
  if (!swapped) return { ok: false, reason: 'notWorn', off: comesOff };
  const off = swapped.tool;
  if (source.from === 'store') {
    // The place that the tool leaves there is one for another of its own kind.
    const there = countStored(sources.stores, source.store, who.human, off.kind) - (off.kind === kind ? 1 : 0);
    if (there + 1 > storeHolds(source.store, off.kind)) return { ok: false, reason: 'storeFull', off: off.kind };
  }
  return { ok: true, tool, source, off, belt: [...swapped.belt, tool] };
}

/** Does it: nothing but the belt and the place that the tool came from is changed. */
export function applyEquip(stores: Stores, stacks: Map<string, Stack>, who: Actor, { belt, off, source }: EquipPlan & { ok: true }, kind: string) {
  setBelt(who, belt);
  if (source.from === 'arms') {
    if (off) who.carrying = off;
    else delete who.carrying;
  } else if (source.from === 'store') {
    const { left } = takeFrom(allStored(stores, source.store, who.human), kind, 1);
    setAllStored(stores, source.store, who.human!, off ? addTo(left, off) : left);
  } else {
    const { id, x, y, area } = source.stack;
    if (off) stacks.set(id, { id, x, y, ...(area === undefined ? {} : { area }), ...off });
    else stacks.delete(id);
  }
}

/** The ways to hang a tool there now, each as what follows `town`: by its name alone, or with the tool that comes off for it, or each that could. */
export function waysToEquip(who: Actor, kind: string, sources: ToolSources): string[] {
  const plan = planEquip(who, kind, sources);
  if (plan.ok) return [`equip ${kind}${plan.off ? ` --swap ${plan.off.kind}` : ''}`];
  if (plan.reason !== 'beltFull') return [];
  return [...new Set(plan.belt.map((t) => t.kind))].filter((off) => planEquip(who, kind, sources, off).ok).map((off) => `equip ${kind} --swap ${off}`);
}
