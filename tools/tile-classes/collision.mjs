// Collision fixes: map cells whose collision disagrees with their expected walkability: the final walkable
// value of their tile, and not inside the walk footprint of a sprite that blocks walking.
// Shared by collision-fixes.mjs, apply-collision.mjs and build.mjs. The page computes the same thing in the
// browser (template.html, "collision review") from the class tree plus the live per-tile edits.
import fs from 'node:fs';
import { ruleClassifier, classResolver, topTile, placedSprites, inRects, SPRITE_KEY } from './lib.mjs';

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
 * [x][y] -> true where a sprite's walk footprint blocks the cell: the sprite's final walkable value
 * (its "sprite:<sheet>" edit if any, else its class's) is false. Sprites with no classes.json entry block nothing.
 */
export function spriteBlockedGrid(map, cls, ed) {
  const resolve = classResolver(cls);
  const tiles = (ed && ed.tiles) || {};
  const W = map.bgtiles[0].length, H = map.bgtiles[0][0].length;
  const grid = Array.from({ length: W }, () => new Array(H).fill(false));
  for (const s of placedSprites(map, cls)) {
    if (!s.def) continue;
    const e = tiles[SPRITE_KEY + s.sheet];
    const walkable = e && typeof e.walkable === 'boolean' ? e.walkable : resolve(s.def.class, 'walkable');
    if (walkable) continue;
    for (let x = Math.max(0, s.x0); x <= Math.min(W - 1, s.x1); x++)
      for (let y = Math.max(0, s.y0); y <= Math.min(H - 1, s.y1); y++) if (inRects(s.def.walk, x - s.x0, y - s.y0)) grid[x][y] = true;
  }
  return grid;
}

/**
 * Every cell to fix. clear = the cell is expected walkable (tile walkable, no blocking sprite) but the map blocks it (collision will be removed);
 * add = the tile or a sprite blocks but the map lets you walk there (collision will be added).
 * Returns {clear: [{x, y, tile}], add: [...], all: [{x, y, tile, fix}]} in x-then-y order.
 */
export function computeFixes(map, cls, ed) {
  const empty = new Set(cls.empty);
  const walk = walkableOf(cls, ed);
  const blocked = blockedGrid(map);
  const bySprite = spriteBlockedGrid(map, cls, ed);
  const clear = [], add = [], all = [];
  for (let x = 0; x < blocked.length; x++)
    for (let y = 0; y < blocked[x].length; y++) {
      const tile = topTile(map.bgtiles, empty, x, y);
      if (tile < 0) continue;
      let w = walk(tile);
      if (w === null) continue;
      if (bySprite[x][y]) w = false;
      const b = blocked[x][y];
      if (w && b) { clear.push({ x, y, tile }); all.push({ x, y, tile, fix: 'clear' }); }
      else if (!w && !b) { add.push({ x, y, tile }); all.push({ x, y, tile, fix: 'add' }); }
    }
  return { clear, add, all };
}

export const cellId = (x, y) => `${x}_${y}`;
