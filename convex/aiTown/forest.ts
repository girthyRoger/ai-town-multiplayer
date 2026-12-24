// A tree falls, and grows back, in the engine (town-8lk.2). The rules on plain data are in trees.ts and chopping.ts.
import { v } from 'convex/values';
import type { Game } from './game';
import { inputHandler } from './inputHandler';
import { clearBlocked, groundOf } from './mapRefresh';
import { parseGameId } from './ids';
import type { Player } from './player';
import { lying, noteLaid } from './putBy';
import { WOOD, settle } from './stacks';
import type { ThingDef } from './things';
import { fell, isFelled, isTree } from './trees';
import { nearestCell } from './vision';

/**
 * A tree is down: its ground is open, and the wood lies on it as one stack, on the cell nearest to who cut it (`by`;
 * absent: a host did), so that it is within their reach. For the town's own log, the wood is theirs from there.
 */
export function fellTree(game: Game, tree: ThingDef, count: number, by?: Player) {
  const { things, stacks, putBy } = game.world;
  fell(things, tree.id);
  game.worldMap.setFelled(things);
  if (count > 0) {
    const [x, y] = tree.cells[tree.cells.length - 1];
    const before = lying(stacks.values(), WOOD);
    settle(stacks, { kind: WOOD, count }, by ? nearestCell(tree, by.position).cell : { x, y }, undefined, groundOf(game.worldMap, undefined));
    noteLaid(putBy, before, stacks.values(), WOOD, [{ ...(by?.human ? { character: by.human } : {}), count }]);
  }
  if (by?.human) game.log({ kind: 'treeFelled', playerId: by.id, character: by.human, tree: tree.id, count });
}

/** Trees are trees again: whoever and whatever is on their ground goes to the nearest free cell, as when the map changes. Returns the CLI players moved. */
export function treesStand(game: Game): string[] {
  game.worldMap.setFelled(game.world.things);
  const moved = clearBlocked(game, game.lastTick ?? 0).relocations.map(({ playerId }) => game.world.players.get(parseGameId('players', playerId))!);
  for (const player of moved) {
    // They are not where they ate or worked any more.
    player.stopEating(game, 'moved');
    player.stopWork(game, 'moved');
  }
  return moved.filter((p) => p.human).map((p) => p.id);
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
      else {
        game.world.things.delete(thingId);
        game.happened([{ what: 'treesGrown', trees: [thingId] }]);
      }
      return null;
    },
  }),
};
