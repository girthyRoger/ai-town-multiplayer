// A tree falls, and grows back, in the engine (town-8lk.2). The rules on plain data are in trees.ts and chopping.ts.
import { v } from 'convex/values';
import type { Game } from './game';
import { inputHandler } from './inputHandler';
import { groundOf } from './mapRefresh';
import type { Player } from './player';
import { layDown } from './putBy';
import { WOOD } from './stacks';
import type { ThingDef } from './things';
import { fell, isFelled, isTree } from './trees';
import { nearestCell } from './vision';

/**
 * A tree is down: its ground is open, and the wood lies on it as one stack, on the cell nearest to who cut it (`by`;
 * absent: a host did), so that it is within their reach. For the town's own log, the wood is theirs from there.
 */
export function fellTree(game: Game, tree: ThingDef, count: number, by?: Player) {
  fell(game.world.things, tree.id);
  game.rejoin('opened');
  if (count > 0) {
    const [x, y] = tree.cells[tree.cells.length - 1];
    const from = by ? nearestCell(tree, by.position).cell : { x, y };
    layDown(game.world, { kind: WOOD, count }, from, undefined, groundOf(game.worldMap, undefined), () => [{ ...(by?.human ? { character: by.human } : {}), count }]);
  }
  if (by?.human) game.log({ kind: 'treeFelled', playerId: by.id, character: by.human, tree: tree.id, count });
}

export const forestInputs = {
  // For a host's tests (convex/testing.ts): a tree is felled, or stands again. `wood`: what it leaves.
  setTree: inputHandler({
    args: { thingId: v.string(), felled: v.boolean(), wood: v.optional(v.number()) },
    handler: (game, _now, { thingId, felled, wood = 0 }) => {
      const tree = game.worldMap.things.find((t) => t.id === thingId && isTree(t));
      if (!tree) throw new Error(`No tree ${thingId}`);
      if (isFelled(game.world.things, thingId) === felled) return null;
      if (felled) fellTree(game, tree, wood);
      else if (game.worldMap.heldTrees.has(thingId)) throw new Error(`Something was built in the way of ${thingId}`);
      else {
        game.world.things.delete(thingId);
        game.happened([{ what: 'treesGrown', trees: [thingId] }]);
      }
      return null;
    },
  }),
};
