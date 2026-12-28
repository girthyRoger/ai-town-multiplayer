// Mining (town-beo.6, town-r1r.5). The map has rocks of copper and of iron, each kind at a place of its own. A player next to
// one that has ore in it, with a pickaxe on the belt that is good enough for it, can `mine` it: an activity as cutting a
// tree is (chopping.ts), one player to a rock. Bare hands mine nothing. The ore lies at the miner's feet, for anyone. Cut
// short, the rock is as it was.
//
// A mined rock is rubble until its ore is back, some town days later. Rubble blocks as the rock did, so no ground opens and
// nobody has to be moved as it comes back. The world keeps a state only for the mined ones (`minedFor`, the game time left).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The command
// is in miningCommands.ts, and what the engine does as ore comes out in quarry.ts.
import type { Actor } from './actor';
import { toolFor } from './belt';
import { DAY_MS } from './clock';
import { thingsInReach } from './containers';
import type { ThingDef, ThingState } from './things';
import { TIERS, TOOLS, Tier } from './tools';
import { RUBBLE } from './toldKinds';

type States = Map<string, ThingState>;

export type Rock = {
  /** The kind of goods that comes out of it, and how many of them. No more than one stack holds. */
  ore: string;
  gives: number;
  /** Game time to mine it, at the speed of bare hands (workSpeed.ts). */
  ms: number;
  /** Game time until it has ore again. */
  backMs: number;
  /** The least that the pickaxe has to be made of. */
  tier: Tier;
};
/** As long as it takes to cut down a tree: 2 town hours. */
const MINE_MS = DAY_MS / 12;
/** By the kind of thing. Iron is the scarcer. Trial numbers. */
export const ROCKS: Record<string, Rock> = {
  'copper rock': { ore: 'copper ore', gives: 4, ms: MINE_MS, backMs: 3 * DAY_MS, tier: 'wooden' },
  'iron rock': { ore: 'iron ore', gives: 3, ms: MINE_MS, backMs: 5 * DAY_MS, tier: 'copper' },
};
/** What a rock with ore in it is told as. */
export const CAN_BE_MINED = 'can be mined';
export const isRock = (kind: string) => Object.hasOwn(ROCKS, kind);
export const isMined = (states: States, id: string) => states.get(id)?.minedFor !== undefined;
/** Its ore is out of it. */
export const mineOut = (states: States, { id, kind }: ThingDef) => void states.set(id, { id, minedFor: ROCKS[kind].backMs });

/** Game time passes for the mined rocks. One whose ore is back has no state any more. */
export function tickRocks(states: States, dt: number) {
  for (const state of states.values()) {
    if (state.minedFor === undefined) continue;
    state.minedFor -= dt;
    if (state.minedFor <= 0) states.delete(state.id);
  }
}

/** The things as players are told of them: a mined rock is rubble. */
export const withRubble = (things: ThingDef[], states: States): ThingDef[] => things.map((t) => (isRock(t.kind) && isMined(states, t.id) ? { ...t, kind: RUBBLE } : t));

/** The rocks a player is next to, mined or not, nearest first. */
export const rocksInReach = (things: ThingDef[], who: Actor) => thingsInReach(things, who, isRock);

export type NoPickaxe = { ok: false; reason: 'noPickaxe' } | { ok: false; reason: 'tooSoft'; kind: string };
/** Why they can't mine a kind of rock with what is on their belt: there is no pickaxe, or it is of too soft a make. */
export function pickaxeProblem(who: Actor, kind: string): NoPickaxe | undefined {
  const pickaxe = toolFor(who, 'mining');
  if (!pickaxe) return { ok: false, reason: 'noPickaxe' };
  const { tier } = TOOLS[pickaxe.kind];
  return TIERS[tier].speed < TIERS[ROCKS[kind].tier].speed ? { ok: false, reason: 'tooSoft', kind } : undefined;
}

export type MinePlan =
  // `count`: how many rocks, of the kind of the first.
  | { ok: true; thing: ThingDef; count: number }
  // Why not: no rock in reach; all of them are rubble; no pickaxe that will do; someone else is at the only ones left.
  | { ok: false; reason: 'none' | 'rubble' }
  | NoPickaxe
  | { ok: false; reason: 'taken'; by: string };

/** Which rock a player would mine: the nearest that has ore, that their pickaxe will do for and nobody else is at. `minerOf`: who is, at a rock; `count`: how many rocks they want to mine, one after another. */
export function planMine(things: ThingDef[], states: States, who: Actor, minerOf: (thingId: string) => string | undefined, count = 1): MinePlan {
  const near = rocksInReach(things, who);
  if (!near.length) return { ok: false, reason: 'none' };
  const rocks = near.filter((t) => !isMined(states, t.id));
  if (!rocks.length) return { ok: false, reason: 'rubble' };
  const can = rocks.filter((t) => !pickaxeProblem(who, t.kind));
  if (!can.length) return pickaxeProblem(who, rocks[0].kind)!;
  const free = can.filter((t) => !minerOf(t.id));
  if (!free.length) return { ok: false, reason: 'taken', by: minerOf(can[0].id)! };
  const [thing] = free;
  return { ok: true, thing, count: Math.min(count, free.filter((t) => t.kind === thing.kind).length) };
}
