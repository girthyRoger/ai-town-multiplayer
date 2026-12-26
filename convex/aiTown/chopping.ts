// Cutting trees (town-8lk.2). A player next to a standing tree can `chop` it: it is an activity as baking is
// (crafting.ts), which ends when the tree is down, or when they walk, stop, talk, faint or fall asleep. Cut short, the
// tree stands as it was, and nothing of the work is kept. One player cuts a tree at a time. No tool is needed,
// and nothing comes into their arms: the wood lies where the tree stood, for anyone.
//
// How much wood there is is chance (chance.ts), of the seed sent with the command.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. The
// command itself is in choppingCommands.ts, and what the engine does as the tree falls in forest.ts.

import type { Actor } from './actor';
import { wholeFrom } from './chance';
import { DAY_MS } from './clock';
import { thingsInReach } from './containers';
import type { Seeded } from './crafting';
import type { ThingDef, ThingState } from './things';
import { TREE, isFelled } from './trees';

type States = Map<string, ThingState>;

/** Game time to cut a tree down, in a neutral mood (workSpeed.ts): 2 town hours. */
export const CHOP_MS = DAY_MS / 12;
/** The wood a tree leaves, each number as likely. Never more than one stack holds. */
export const YIELD = { least: 6, most: 14 };

/** The standing trees a player is next to, nearest first. */
export const treesInReach = (things: ThingDef[], states: States, who: Actor) => thingsInReach(things, who, (kind) => kind === TREE).filter((t) => !isFelled(states, t.id));

export type ChopPlan =
  | { ok: true; thing: ThingDef }
  // Why not: no standing tree in reach; someone else is cutting the only ones there are.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'taken'; by: string };

/** Which tree a player would cut: the nearest in reach that nobody else is cutting. `chopperOf`: who is, at a tree. */
export function planChop(things: ThingDef[], states: States, who: Actor, chopperOf: (thingId: string) => string | undefined): ChopPlan {
  const trees = treesInReach(things, states, who);
  if (!trees.length) return { ok: false, reason: 'none' };
  const thing = trees.find((t) => !chopperOf(t.id));
  return thing ? { ok: true, thing } : { ok: false, reason: 'taken', by: chopperOf(trees[0].id)! };
}

/**
 * Cuts on for `dt` of game time. Returns why it is over, or undefined while it goes on: `done`, the tree is to fall
 * now, and leaves `work.done` wood.
 */
export function workChop(things: ThingDef[], states: States, who: Actor, work: Seeded, dt: number): 'done' | 'gone' | 'moved' | undefined {
  const tree = things.find((t) => t.id === work.thingId && t.kind === TREE);
  if (!tree || isFelled(states, tree.id)) return 'gone';
  // Put somewhere else, by a new map.
  if (!treesInReach([tree], states, who).length) return 'moved';
  work.left -= dt;
  if (work.left > 0) return undefined;
  work.done = wholeFrom(work.seed, YIELD);
  return 'done';
}
