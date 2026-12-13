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

/** Per-tile overrides with values that equal the class dropped. */
export function effectiveOverrides(cls, ed, classOf) {
  const resolve = classResolver(cls);
  const out = {};
  for (const [t, o] of Object.entries(ed.tiles)) {
    const k = classOf(Number(t));
    if (!k) continue;
    const kept = {};
    for (const p of PROPS) if (p in o && o[p] !== resolve(k, p)) kept[p] = o[p];
    if (Object.keys(kept).length) out[t] = kept;
  }
  return out;
}
