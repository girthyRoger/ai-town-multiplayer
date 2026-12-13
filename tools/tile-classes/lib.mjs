// Shared helpers for the tile-class tools (generator, page build, collision fixes).
import fs from 'node:fs';
import * as map from '../../data/gentle.js';

const here = (p) => new URL(p, import.meta.url);

export const readJson = (p) => JSON.parse(fs.readFileSync(here(p), 'utf8'));
export const classes = () => readJson('./classes.json');
export const edits = () => readJson('./edits.json');
export { map };

/** Class id for a tileset tile, from the authoring rules (later rules win), or null. */
export function ruleClassifier(cls) {
  const cols = cls.tilesetColumns;
  return (tile) => {
    const c = tile % cols;
    const r = Math.floor(tile / cols);
    let k = null;
    for (const [c0, c1, r0, r1, id] of cls.rules) if (c >= c0 && c <= c1 && r >= r0 && r <= r1) k = id;
    return k;
  };
}

/** Resolve a class's properties down the tree. */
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

export const PROPS = ['walkable', 'blocksSight', 'height'];

// Sprites. Edits for a sprite sheet are stored next to the tile edits (db collection `tiles`, so also
// edits.json's "tiles") under the key "sprite:<sheet>"; tile edits are keyed by the tile number.
export const SPRITE_KEY = 'sprite:';
export const isTileKey = (k) => /^\d+$/.test(k);

/** A sprite's sheet name as classes.json keys it: "windmill.json" -> "windmill". */
export const sheetKey = (sheet) => sheet.replace(/\.json$/, '');

/** True if (dx, dy) lies in one of the [col0, col1, row0, row1] rectangles. */
export const inRects = (rects, dx, dy) => rects.some(([c0, c1, r0, r1]) => dx >= c0 && dx <= c1 && dy >= r0 && dy <= r1);

/**
 * Every animated sprite on the map with the cells it is drawn over: x0..x1, y0..y1 (inclusive),
 * its sheet key and its classes.json entry (null for sheets with no entry, such as water effects).
 */
export function placedSprites(map, cls) {
  const T = map.tiledim;
  return map.animatedsprites.map((s) => {
    const sheet = sheetKey(s.sheet);
    return {
      sheet,
      def: (cls.sprites || {})[sheet] || null,
      x0: Math.floor(s.x / T), y0: Math.floor(s.y / T),
      x1: Math.ceil((s.x + s.w) / T) - 1, y1: Math.ceil((s.y + s.h) / T) - 1,
    };
  });
}

/** Per-sprite overrides (from edits keyed "sprite:<sheet>") with values that equal the class dropped. */
export function effectiveSpriteOverrides(cls, ed) {
  const resolve = classResolver(cls);
  const out = {};
  for (const [key, o] of Object.entries(ed.tiles)) {
    if (!key.startsWith(SPRITE_KEY)) continue;
    const sheet = key.slice(SPRITE_KEY.length), def = (cls.sprites || {})[sheet];
    if (!def) continue;
    const kept = {};
    for (const p of PROPS) if (p in o && o[p] !== resolve(def.class, p)) kept[p] = o[p];
    if (Object.keys(kept).length) out[sheet] = kept;
  }
  return out;
}

/** Per-tile overrides with values that equal the class dropped. */
export function effectiveOverrides(cls, ed, classOf) {
  const resolve = classResolver(cls);
  const out = {};
  for (const [t, o] of Object.entries(ed.tiles)) {
    if (!isTileKey(t)) continue;
    const k = classOf(Number(t));
    if (!k) continue;
    const kept = {};
    for (const p of PROPS) if (p in o && o[p] !== resolve(k, p)) kept[p] = o[p];
    if (Object.keys(kept).length) out[t] = kept;
  }
  return out;
}
