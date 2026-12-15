// Shared helpers for the tile-class and places generators: the map, the atlas, tile and sprite classes,
// and per-cell properties (mirrors cellProps in convex/aiTown/tileClasses.ts).
import fs from 'node:fs';
import * as map from '../../data/town-map.js';
import { loadManifest } from '../art/manifest.mjs';

const here = (p) => new URL(p, import.meta.url);

export const ROOT = new URL('../../', import.meta.url);
export const readJson = (p) => JSON.parse(fs.readFileSync(here(p), 'utf8'));
export const readRoot = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
export const classes = () => readJson('./classes.json');
export { map };

export const PROPS = ['walkable', 'blocksSight', 'height'];

/** The atlas: groups (name -> {base, w, h, ...}) and tiles (atlas index -> {group}), from data/art/manifest.json. */
export const atlas = () => loadManifest();

/**
 * Class and per-tile overrides of every atlas tile, from classes.json "groups".
 * Returns {table: {index: classId}, overrides: {index: {walkable: true}}, empty: [index...], errors: [...]}.
 */
export function classifyAtlas(cls, { groups, tiles }) {
  const table = {};
  const overrides = {};
  const errors = [];
  const empty = new Set(cls.empty || []);
  const emptyTiles = [];
  for (const name of Object.keys(cls.groups)) if (!groups.has(name)) errors.push(`classes.json: no atlas group ${name}`);
  for (const name of empty) if (!groups.has(name)) errors.push(`classes.json: no atlas group ${name} (empty)`);
  for (const [name, g] of groups) {
    const rule = cls.groups[name];
    if (empty.has(name)) {
      for (let i = 0; i < g.w * g.h; i++) emptyTiles.push(g.base + i);
      continue;
    }
    if (!rule) {
      errors.push(`atlas group ${name} has no class: add it to classes.json "groups"`);
      continue;
    }
    const { class: classId, walkableRows } = typeof rule === 'string' ? { class: rule } : rule;
    for (let r = 0; r < g.h; r++)
      for (let c = 0; c < g.w; c++) {
        const t = g.base + r * g.w + c;
        table[t] = classId;
        if (walkableRows && r >= walkableRows[0] && r <= walkableRows[1]) overrides[t] = { walkable: true };
      }
  }
  if (Object.keys(table).length + emptyTiles.length !== tiles.length) errors.push('classes.json: not every atlas tile has a class');
  return { table, overrides, empty: emptyTiles, errors };
}

/** Resolve a class's property down the tree. */
export function classResolver(cls) {
  const byId = new Map(cls.tree.map((n) => [n.id, n]));
  return (id, key) => {
    for (let n = byId.get(id); n; n = byId.get(n.parent)) if (key in n.props) return n.props[key];
    return undefined;
  };
}

/** The visible tile at a cell: the top background layer that is not empty. Layers are [x][y]. */
export function topTile(bgtiles, empty, x, y) {
  for (let l = bgtiles.length - 1; l >= 0; l--) {
    const t = bgtiles[l][x][y];
    if (t !== -1 && !empty.has(t)) return t;
  }
  return -1;
}

/** Every tile id that is visible somewhere on the map. */
export function visibleTiles(bgtiles, empty) {
  const used = new Set();
  for (const layer of bgtiles) for (const col of layer) for (const t of col) if (t !== -1 && !empty.has(t)) used.add(t);
  return [...used].sort((a, b) => a - b);
}

/** A sprite's sheet name as classes.json keys it: "tiny-trees.json" -> "tiny-trees". */
export const sheetKey = (sheet) => sheet.replace(/\.json$/, '');

/** True if (dx, dy) lies in one of the [col0, col1, row0, row1] rectangles. */
export const inRects = (rects, dx, dy) => rects.some(([c0, c1, r0, r1]) => dx >= c0 && dx <= c1 && dy >= r0 && dy <= r1);

/**
 * Every animated sprite on the map with the cells it is drawn over: x0..x1, y0..y1 (inclusive),
 * its sheet key and its classes.json entry (null for sheets with no entry).
 */
export function placedSprites(m, cls) {
  const T = m.tiledim;
  return m.animatedsprites.map((s) => {
    const sheet = sheetKey(s.sheet);
    return {
      sheet,
      def: (cls.sprites || {})[sheet] || null,
      x0: Math.floor(s.x / T), y0: Math.floor(s.y / T),
      x1: Math.ceil((s.x + s.w) / T) - 1, y1: Math.ceil((s.y + s.h) / T) - 1,
    };
  });
}

/**
 * Per cell [x][y]: classId of the visible tile, and with the sprites over it stacked: height, blocksSight
 * (0/1), the class of the tallest thing there (feature: a sprite's class inside its sight footprint wins over
 * the tile's), and blocked (the collision layer). Mirrors cellProps in convex/aiTown/tileClasses.ts.
 */
export function cellGrid(m = map, cls = classes()) {
  const { table, overrides, empty } = classifyAtlas(cls, atlas());
  const emptySet = new Set(empty);
  const resolve = classResolver(cls);
  const W = m.bgtiles[0].length, H = m.bgtiles[0][0].length;
  const make = (v) => Array.from({ length: W }, () => new Array(H).fill(v));
  const classId = make(null), feature = make(null), height = make(0), sight = make(0), blocked = make(0);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++) {
      blocked[x][y] = m.objmap.some((l) => l[x][y] !== -1) ? 1 : 0;
      const t = topTile(m.bgtiles, emptySet, x, y);
      const k = t < 0 ? null : table[t];
      if (!k) continue;
      classId[x][y] = feature[x][y] = k;
      const o = overrides[t] || {};
      height[x][y] = o.height ?? resolve(k, 'height');
      sight[x][y] = (o.blocksSight ?? resolve(k, 'blocksSight')) ? 1 : 0;
    }
  for (const s of placedSprites(m, cls)) {
    if (!s.def) continue;
    const h = resolve(s.def.class, 'height'), b = resolve(s.def.class, 'blocksSight');
    for (let x = Math.max(0, s.x0); x <= Math.min(W - 1, s.x1); x++)
      for (let y = Math.max(0, s.y0); y <= Math.min(H - 1, s.y1); y++) {
        if (!inRects(s.def.sight, x - s.x0, y - s.y0)) continue;
        if (h >= height[x][y]) feature[x][y] = s.def.class;
        height[x][y] = Math.max(height[x][y], h);
        if (b) sight[x][y] = 1;
      }
  }
  return { W, H, classId, feature, height, sight, blocked };
}
