// Collision fixes: map cells whose collision disagrees with the final walkable value of their tile.
// Shared by collision-fixes.mjs, apply-collision.mjs and build.mjs. The page computes the same thing in the
// browser (template.html, "collision review") from the class tree plus the live per-tile edits.
import fs from 'node:fs';
import { ruleClassifier, classResolver, topTile } from './lib.mjs';

/** Load a map module (same shape as data/gentle.js) from any path, e.g. a scratch copy. */
export async function loadMap(path) {
  const src = fs.readFileSync(path, 'utf8');
  return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
}

/** [x][y] -> 1 if any objmap layer has a tile there, else 0. */
export function blockedGrid(map) {
  const W = map.bgtiles[0].length, H = map.bgtiles[0][0].length;
  return Array.from({ length: W }, (_, x) => Array.from({ length: H }, (_, y) => (map.objmap.some((L) => L[x][y] !== -1) ? 1 : 0)));
}

/**
 * Final walkable value of a tile: its per-tile edit if any, else its class's (inherited) value.
 * null for tiles with no class in the tree (unclassified, or system tiles such as the collision markers).
 * ed is edits.json ({tiles: {id: {walkable?, ...}}}).
 */
export function walkableOf(cls, ed) {
  const classOf = ruleClassifier(cls);
  const resolve = classResolver(cls);
  const ids = new Set(cls.tree.map((n) => n.id));
  const tiles = (ed && ed.tiles) || {};
  return (t) => {
    const k = classOf(t);
    if (!k || !ids.has(k)) return null;
    const e = tiles[t];
    if (e && typeof e.walkable === 'boolean') return e.walkable;
    return resolve(k, 'walkable');
  };
}

/**
 * Every cell to fix. clear = the tile is walkable but the map blocks the cell (collision will be removed);
 * add = the tile blocks but the map lets you walk there (collision will be added).
 * Returns {clear: [{x, y, tile}], add: [...], all: [{x, y, tile, fix}]} in x-then-y order.
 */
export function computeFixes(map, cls, ed) {
  const empty = new Set(cls.empty);
  const walk = walkableOf(cls, ed);
  const blocked = blockedGrid(map);
  const clear = [], add = [], all = [];
  for (let x = 0; x < blocked.length; x++)
    for (let y = 0; y < blocked[x].length; y++) {
      const tile = topTile(map.bgtiles, empty, x, y);
      if (tile < 0) continue;
      const w = walk(tile);
      if (w === null) continue;
      const b = blocked[x][y];
      if (w && b) { clear.push({ x, y, tile }); all.push({ x, y, tile, fix: 'clear' }); }
      else if (!w && !b) { add.push({ x, y, tile }); all.push({ x, y, tile, fix: 'add' }); }
    }
  return { clear, add, all };
}

export const cellId = (x, y) => `${x}_${y}`;
