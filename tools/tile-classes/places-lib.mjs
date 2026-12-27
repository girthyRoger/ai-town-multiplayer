// Places (Vision, town-lx6.1): named areas of the town map, picked out of the map design
// (data/map/design.txt) by the selectors in places.json. Shared by places.mjs (writes data/places.ts).
//
// Cell kinds a selector's "chars" filters on: the design's cell characters, with two refinements so places
// follow what is drawn and blocked (tools/map/generate.mjs):
//   ^  plateau top               |  rock face: a land cell right below a plateau (drawn and blocked as cliff)
//   ~  water                     T  forest cell, or any land cell under a tree's trunk or lower canopy
//   :  dirt path   =  paved road   .  grass   *  flowers   b  bush
// (a cleared wood, t in the design, is grass)
// Faces and trees take precedence over the design character (plateau tops, water and paths never hold trees).
import fs from 'node:fs';
import { atlas, cellGrid, classResolver, classes, map, placedSprites, readRoot } from './lib.mjs';

export const placesConfig = () => JSON.parse(fs.readFileSync(new URL('./places.json', import.meta.url), 'utf8'));

/** The design as cell kinds, [x][y] (see the top of this file). */
export function cellKinds(m = map, cls = classes()) {
  const rows = readRoot('data/map/design.txt').split(/\r?\n/).map((r) => r.trimEnd()).filter((r) => r.length);
  const H = rows.length, W = rows[0].length;
  const kinds = Array.from({ length: W }, (_, x) => Array.from({ length: H }, (_, y) => (rows[y][x] === 't' ? '.' : rows[y][x])));
  for (const s of placedSprites(m, cls)) {
    if (!s.def || s.def.class !== 'vegetation.tree') continue;
    for (let x = Math.max(0, s.x0); x <= Math.min(W - 1, s.x1); x++)
      for (let y = Math.max(0, s.y0); y <= Math.min(H - 1, s.y1); y++)
        if (s.def.walk.some(([c0, c1, r0, r1]) => x - s.x0 >= c0 && x - s.x0 <= c1 && y - s.y0 >= r0 && y - s.y0 <= r1) && !'^~:='.includes(rows[y][x]))
          kinds[x][y] = 'T';
  }
  for (let x = 0; x < W; x++) for (let y = 1; y < H; y++) if (rows[y - 1][x] === '^' && !'^~'.includes(rows[y][x])) kinds[x][y] = '|';
  return { W, H, kinds };
}

/** Cells showing a stamp tile of one of `groups` (atlas groups, e.g. "bushes"), as a Set of "x,y". */
function artCells(m, groups) {
  const { groups: atlasGroups } = atlas();
  const ranges = groups.map((g) => {
    const a = atlasGroups.get(g);
    if (!a) throw new Error(`places.json: no atlas group ${g}`);
    return [a.base, a.base + a.w * a.h];
  });
  const out = new Set();
  const W = m.bgtiles[0].length, H = m.bgtiles[0][0].length;
  for (const layer of m.bgtiles)
    for (let x = 0; x < W; x++)
      for (let y = 0; y < H; y++) if (ranges.some(([lo, hi]) => layer[x][y] >= lo && layer[x][y] < hi)) out.add(`${x},${y}`);
  return out;
}

/**
 * Resolves places.json into places and ignored areas. Entries claim cells in file order (places, then
 * ignored areas); a cell already claimed is skipped, so earlier entries win. Each selector in an entry's
 * "select" is one of:
 *   {rect: [x0, y0, x1, y1], chars?: "T|^", art?: ["bushes"], fill?: [x, y]}
 *     the cells in the rectangle (inclusive) whose kind is in chars and that show art from those atlas
 *     groups (each filter optional); with fill, only those 4-connected to the seed cell through such cells.
 *   {cells: ["x,y", ...]}  the listed cells.
 * Returns {places, ignored, errors, grid}. A place: {id, name, description, classId, height, autoHeight,
 * blocksSight, cells, blocked}. classId: the entry's, else the most common feature class of its cells;
 * height: the entry's, else the tallest height on at least a tenth of its cells; blocksSight: more than
 * half of its cells block sight. Of an entry that is `byPage` the map shows nothing, as the page draws it
 * (the public building, town-b4k.10): both are its class's.
 */
export function resolvePlaces(config = placesConfig(), m = map) {
  const cls = classes();
  const propOf = classResolver(cls);
  const grid = cellGrid(m, cls);
  const { W, H, kinds } = cellKinds(m, cls);
  const errors = [];
  const owner = new Map();
  const artCache = new Map();
  const art = (groups) => {
    const k = groups.join(',');
    if (!artCache.has(k)) artCache.set(k, artCells(m, groups));
    return artCache.get(k);
  };
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

  function select(entry, sel) {
    if (sel.cells) {
      return sel.cells.map((s) => {
        const [x, y] = String(s).split(',').map(Number);
        if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(x, y)) errors.push(`${entry.id}: cell ${s} is outside the map`);
        return [x, y];
      });
    }
    const [x0, y0, x1, y1] = sel.rect || [];
    if (![x0, y0, x1, y1].every(Number.isInteger) || !inside(x0, y0) || !inside(x1, y1) || x0 > x1 || y0 > y1) {
      errors.push(`${entry.id}: rect ${JSON.stringify(sel.rect)} must be [x0, y0, x1, y1] inside the map`);
      return [];
    }
    const drawn = sel.art ? art(sel.art) : null;
    const ok = (x, y) =>
      x >= x0 && x <= x1 && y >= y0 && y <= y1 && (!sel.chars || sel.chars.includes(kinds[x][y])) && (!drawn || drawn.has(`${x},${y}`));
    if (!sel.fill) {
      const out = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ok(x, y)) out.push([x, y]);
      return out;
    }
    const [sx, sy] = sel.fill;
    if (!ok(sx, sy)) {
      errors.push(`${entry.id}: fill seed (${sx}, ${sy}) does not match its own filters`);
      return [];
    }
    const seen = new Set([`${sx},${sy}`]);
    const out = [[sx, sy]];
    for (let i = 0; i < out.length; i++) {
      const [x, y] = out[i];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
        if (ok(nx, ny) && !seen.has(`${nx},${ny}`)) {
          seen.add(`${nx},${ny}`);
          out.push([nx, ny]);
        }
    }
    return out;
  }

  function claim(entry) {
    const cells = [];
    if (!Array.isArray(entry.select) || !entry.select.length) errors.push(`${entry.id}: no "select"`);
    for (const sel of entry.select || []) {
      let got = 0;
      for (const [x, y] of select(entry, sel)) {
        if (!inside(x, y) || owner.has(`${x},${y}`)) continue;
        owner.set(`${x},${y}`, entry.id);
        cells.push([x, y]);
        got++;
      }
      if (!got) errors.push(`${entry.id}: selector ${JSON.stringify(sel)} claims no cells`);
    }
    return cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }

  function summarize(entry, cells) {
    const n = cells.length;
    const byH = new Map(), byClass = new Map();
    let sight = 0, blocked = 0;
    for (const [x, y] of cells) {
      byH.set(grid.height[x][y], (byH.get(grid.height[x][y]) || 0) + 1);
      const k = grid.feature[x][y];
      if (k) byClass.set(k, (byClass.get(k) || 0) + 1);
      sight += grid.sight[x][y];
      blocked += grid.blocked[x][y];
    }
    let autoHeight = 0;
    for (const [h, c] of byH) if (c * 10 >= n && h > autoHeight) autoHeight = h;
    const common = [...byClass].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0]?.[0] ?? 'feature';
    return {
      classId: entry.classId || common,
      autoHeight,
      height: entry.byPage ? propOf(entry.classId, 'height') : Number.isInteger(entry.height) && entry.height >= 0 ? entry.height : autoHeight,
      blocksSight: entry.byPage ? propOf(entry.classId, 'blocksSight') : sight * 2 > n,
      blocked,
    };
  }

  const ids = new Set();
  const names = new Map();
  const checkId = (e) => {
    if (typeof e.id !== 'string' || !/^[a-z0-9-]+$/.test(e.id)) errors.push(`entry ${JSON.stringify(e.id)}: id must be lower-case words joined by -`);
    if (ids.has(e.id)) errors.push(`${e.id}: id used twice`);
    ids.add(e.id);
  };
  const places = [];
  for (const e of config.places || []) {
    checkId(e);
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    const description = typeof e.description === 'string' ? e.description.trim() : '';
    if (!name) errors.push(`${e.id}: no name`);
    if (!description) errors.push(`${e.id}: no description`);
    const key = name.toLowerCase().replace(/^the\s+/, '');
    if (names.has(key)) errors.push(`"${name}" names both ${names.get(key)} and ${e.id}`);
    names.set(key, e.id);
    const cells = claim(e);
    places.push({ id: e.id, name, description, cells, ...summarize(e, cells) });
  }
  const ignored = [];
  for (const e of config.ignored || []) {
    checkId(e);
    if (!e.note) errors.push(`${e.id}: an ignored area needs a note saying why`);
    const cells = claim(e);
    ignored.push({ id: e.id, note: e.note || '', cells, ...summarize(e, cells) });
  }

  // Every blocked cell belongs to a place, an ignored area or a thing (a berry bush: things are found by
  // kind, not named, town-3xm), so nothing solid goes unnamed by accident. A tree is a thing too (town-8lk.2), and
  // still stands in a named wood or an ignored area.
  const thingCells = new Set((m.things || []).filter((t) => t.kind !== 'tree').flatMap((t) => t.cells.map(([x, y]) => `${x},${y}`)));
  const orphans = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (grid.blocked[x][y] && !owner.has(`${x},${y}`) && !thingCells.has(`${x},${y}`)) orphans.push(`(${x}, ${y})`);
  if (orphans.length)
    errors.push(`${orphans.length} blocked cells are in no place and no ignored area: ${orphans.slice(0, 16).join(' ')}${orphans.length > 16 ? ' ...' : ''}`);
  return { places, ignored, errors, grid };
}
