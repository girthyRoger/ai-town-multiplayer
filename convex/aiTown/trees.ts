// Trees (town-8lk.2). Every tree on the map is a thing (tools/map/generate.mjs): its cells are those that it alone
// blocks, the two rows at its foot. The world keeps a state only for the felled ones (`felledFor`, the game time until
// they are trees again), so it is no larger for those that stand. A felled tree is a stump: it can't be cut, and
// its cells are open ground, where characters walk and goods lie.
//
// What blocks a cell is read everywhere from the map's object layers, so a felled tree is taken out of those
// (`openedTiles`), as the map is put together as it is now (mapNow.ts). The map that is saved has all its trees
// standing.
//
// The rules here work on plain data, as in stacks.ts. What the engine does as a tree falls or grows back is in
// forest.ts.

import { DAY_MS } from './clock';
import { TREE } from './reach';
import type { ThingDef, ThingState } from './things';

export { STUMP, TREE } from './reach';

type States = Map<string, ThingState>;
type Layers = number[][][];

/** Game time until a felled tree is a tree again: 14 town days. */
export const TREE_REGROW_MS = 14 * DAY_MS;

export const isTree = (thing: Pick<ThingDef, 'kind'>) => thing.kind === TREE;
/** The id of the tree that a map sprite draws: the cell at the left of its trunk's row, as the map names it. */
export const treeOf = (sprite: { x: number; y: number; h: number }, tileDim: number) => `${TREE}:${sprite.x / tileDim},${(sprite.y + sprite.h) / tileDim - 1}`;
export const isFelled = (states: States, id: string) => states.get(id)?.felledFor !== undefined;
export const fell = (states: States, id: string) => void states.set(id, { id, felledFor: TREE_REGROW_MS });

/**
 * Game time passes for the felled trees. Returns the ids of those that are trees again, which have no state any more.
 * `held`: those that would be in the way of what was built since (gap.ts): of their time none passes until that is gone,
 * and then it is all of it.
 */
export function tickTrees(states: States, dt: number, held: ReadonlySet<string>): string[] {
  const grown: string[] = [];
  for (const state of states.values()) {
    if (state.felledFor === undefined) continue;
    if (held.has(state.id)) {
      state.felledFor = TREE_REGROW_MS;
      continue;
    }
    state.felledFor -= dt;
    if (state.felledFor > 0) continue;
    states.delete(state.id);
    grown.push(state.id);
  }
  return grown;
}

/** A map's object layers with its felled trees out of them: the same layers if none is felled, and else copies where they differ. */
export function openedTiles(layers: Layers, things: ThingDef[], states: States): Layers {
  if (![...states.values()].some((s) => s.felledFor !== undefined)) return layers;
  const columns = new Map<number, number[]>();
  for (const thing of things) {
    if (isTree(thing) && isFelled(states, thing.id)) for (const [x, y] of thing.cells) columns.set(x, [...(columns.get(x) ?? []), y]);
  }
  if (!columns.size) return layers;
  return layers.map((layer) =>
    layer.map((column, x) => {
      const open = columns.get(x);
      return open ? column.map((tile, y) => (open.includes(y) ? -1 : tile)) : column;
    }),
  );
}

/** How someone is told that they were on its ground when a tree grew back (forest.ts). */
export const TREE_GREW = 'A tree grew back where you were, and you were moved to the nearest free ground.';
