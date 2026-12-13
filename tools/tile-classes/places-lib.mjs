// Places (Vision V1, bead town-lx6.1): candidate places derived from the tile classes, and the labels
// (places.json, or the artifact db collection `places`) that turn them into named places.
// Shared by places.mjs (writes data/places.ts) and build.mjs (the artifact page). resolvePlaces is
// self-contained so build.mjs can copy its source into the page, which then resolves live db edits the
// same way the generator does.
import { ruleClassifier, classResolver, topTile, placedSprites, inRects, effectiveOverrides, effectiveSpriteOverrides, readJson } from './lib.mjs';
import { blockedGrid } from './collision.mjs';

export const placesConfig = () => readJson('./places.json');

/** places.json text: top-level keys one per line, one line per place entry (stable diffs when labels change). */
export function formatPlacesJson(j) {
  const top = Object.entries(j).map(([k, v]) => k === 'places'
    ? ` "places": {\n${Object.keys(v).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(v[id])}`).join(',\n')}\n }`
    : ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return `{\n${top.join(',\n')}\n}\n`;
}

/**
 * Per cell [x][y]: classId of the visible tile, height and blocksSight (0/1) stacked with the sprites over
 * it, and blocked (collision mask). Mirrors cellProps in convex/aiTown/tileClasses.ts.
 */
export function cellGrid(map, cls, ed) {
  const classOf = ruleClassifier(cls);
  const resolve = classResolver(cls);
  const empty = new Set(cls.empty);
  const tileOv = effectiveOverrides(cls, ed, classOf);
  const spriteOv = effectiveSpriteOverrides(cls, ed);
  const W = map.bgtiles[0].length, H = map.bgtiles[0][0].length;
  const make = (v) => Array.from({ length: W }, () => new Array(H).fill(v));
  const classId = make(null), height = make(0), sight = make(0);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++) {
      const t = topTile(map.bgtiles, empty, x, y);
      const k = t < 0 ? null : classOf(t);
      if (!k || resolve(k, 'height') === undefined) continue;
      classId[x][y] = k;
      const o = tileOv[t] || {};
      height[x][y] = o.height ?? resolve(k, 'height');
      sight[x][y] = (o.blocksSight ?? resolve(k, 'blocksSight')) ? 1 : 0;
    }
  for (const s of placedSprites(map, cls)) {
    if (!s.def) continue;
    const o = spriteOv[s.sheet] || {};
    const h = o.height ?? resolve(s.def.class, 'height'), b = o.blocksSight ?? resolve(s.def.class, 'blocksSight');
    for (let x = Math.max(0, s.x0); x <= Math.min(W - 1, s.x1); x++)
      for (let y = Math.max(0, s.y0); y <= Math.min(H - 1, s.y1); y++) {
        if (!inRects(s.def.sight, x - s.x0, y - s.y0)) continue;
        height[x][y] = Math.max(height[x][y], h);
        if (b) sight[x][y] = 1;
      }
  }
  return { W, H, classId, height, sight, blocked: blockedGrid(map) };
}

const cmpCell = (a, b) => a[1] - b[1] || a[0] - b[0];

/**
 * Candidate places, every map cell in exactly one: [{id, classId, cells: [[x, y]...], sprite}] sorted by id.
 * 1. Sprite places (config.spritePlaces): a sheet mapped to "each" gives one place per sprite (its walk and
 *    sight footprints); sheets mapped to the same name form one place together (all cells they are drawn on).
 * 2. Every other cell: 4-connected areas of the same group (config.groups lists classes that count as one,
 *    such as forest canopy, edge and fringe; any other class is its own group).
 * 3. Areas under config.minArea cells merge into the neighbouring area they share the longest edge with
 *    (ties: the larger, then the lower id). Sprite places neither merge nor absorb.
 * Ids are "<group>-<x>-<y>" from the area's first cell in reading order (or the sprite's top-left cell), so
 * labels keep their candidate as long as the map does not change there.
 */
export function candidates(map, cls, grid, config) {
  const { W, H } = grid;
  const groupOf = new Map();
  for (const [name, ids] of Object.entries(config.groups || {})) for (const id of ids) groupOf.set(id, { name, classId: ids[0] });
  const keyOf = (k) => groupOf.get(k) || { name: k.split('.').pop(), classId: k };
  const owner = Array.from({ length: W }, () => new Array(H).fill(null));
  const areas = new Map();
  const add = (id, classId, sprite) => { const a = { id, classId, sprite, cells: [] }; areas.set(id, a); return a; };
  const claim = (a, x, y) => { if (x < 0 || y < 0 || x >= W || y >= H || owner[x][y]) return; owner[x][y] = a.id; a.cells.push([x, y]); };

  // 1. sprites
  const sp = config.spritePlaces || {};
  const joint = new Map();
  for (const s of placedSprites(map, cls)) {
    const how = sp[s.sheet];
    if (!how) continue;
    const cells = [];
    for (let x = s.x0; x <= s.x1; x++)
      for (let y = s.y0; y <= s.y1; y++)
        if (!s.def || inRects(s.def.walk, x - s.x0, y - s.y0) || inRects(s.def.sight, x - s.x0, y - s.y0)) cells.push([x, y]);
    if (how === 'each') {
      const a = add(`${s.sheet}-${s.x0}-${s.y0}`, s.def ? s.def.class : null, true);
      for (const [x, y] of cells) claim(a, x, y);
    } else {
      if (!joint.has(how)) joint.set(how, []);
      joint.get(how).push(...cells);
    }
  }
  for (const [name, cells] of joint) {
    cells.sort(cmpCell);
    const [ax, ay] = cells[0];
    const a = add(`${name}-${ax}-${ay}`, null, true);
    for (const [x, y] of cells) claim(a, x, y);
  }
  // sprite places with no class take their most common tile class (the waterfall: open water)
  for (const a of areas.values()) {
    if (a.classId) continue;
    const n = new Map();
    for (const [x, y] of a.cells) { const k = grid.classId[x][y]; if (k) n.set(k, (n.get(k) || 0) + 1); }
    a.classId = [...n].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0]?.[0] ?? 'feature';
  }

  // 2. flood fill
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (owner[x][y] || !grid.classId[x][y]) continue;
      const g = keyOf(grid.classId[x][y]);
      const a = add(`${g.name}-${x}-${y}`, g.classId, false);
      const stack = [[x, y]];
      claim(a, x, y);
      while (stack.length) {
        const [cx, cy] = stack.pop();
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || owner[nx][ny] || !grid.classId[nx][ny]) continue;
          if (keyOf(grid.classId[nx][ny]).name !== g.name) continue;
          claim(a, nx, ny);
          stack.push([nx, ny]);
        }
      }
    }

  // 3. merge small areas
  const min = config.minArea ?? 6;
  for (;;) {
    const small = [...areas.values()].filter((a) => !a.sprite && a.cells.length < min)
      .sort((a, b) => a.cells.length - b.cells.length || (a.id < b.id ? -1 : 1));
    let merged = false;
    for (const a of small) {
      const edges = new Map();
      for (const [x, y] of a.cells)
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const o = owner[nx][ny];
          if (!o || o === a.id || areas.get(o).sprite) continue;
          edges.set(o, (edges.get(o) || 0) + 1);
        }
      if (!edges.size) continue;
      const [to] = [...edges].sort((p, q) => q[1] - p[1] || areas.get(q[0]).cells.length - areas.get(p[0]).cells.length || (p[0] < q[0] ? -1 : 1))[0];
      const b = areas.get(to);
      for (const [x, y] of a.cells) { owner[x][y] = to; b.cells.push([x, y]); }
      areas.delete(a.id);
      merged = true;
      break;
    }
    if (!merged) break;
  }
  const unowned = [];
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (!owner[x][y]) unowned.push([x, y]);
  if (unowned.length) throw new Error(`cells without a class, so in no candidate: ${unowned.slice(0, 10).map((c) => `(${c})`).join(' ')}`);
  return [...areas.values()].map((a) => ({ ...a, cells: a.cells.sort(cmpCell) })).sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * Applies labels to candidates. Self-contained (no imports or outer variables): build.mjs copies its source
 * into the artifact page.
 *   cands:   from candidates()
 *   entries: {id: entry} from places.json "places", overlaid by the artifact db docs. An entry is
 *     {name, description, ignored, note, height, mergeInto, cells, splitFrom, classId, removed}:
 *     - cells (a list of "x,y") makes it a split: a new place taking those cells from whatever holds them.
 *     - mergeInto: its cells join that place (chains allowed); it keeps its name for an unmerge.
 *     - ignored: not a place players are told about (deliberately left out); its cells still count as covered.
 *     - height: overrides the height computed from the cells.
 *     - removed: the entry is ignored (a db tombstone for a deleted split).
 *   grid: {W, H, height[x][y], sight[x][y] (0/1), blocked[x][y] (0/1)}
 * Returns {places, errors}: places (named and ignored, not merged away) sorted by id, each
 * {id, name, description, classId, cells, ignored, note, members, splitFrom, height, blocksSight, autoHeight,
 * blocked}; errors are strings (unlabelled candidates, duplicate names, bad cells, unknown ids, cycles).
 * Height: the tallest height found on at least a tenth of the place's cells (stray cells merged in from small
 * areas do not raise it), unless the entry sets one. blocksSight: more than half of its cells block sight.
 */
export function resolvePlaces(cands, entries, grid) {
  const errors = [];
  const key = (x, y) => x + ',' + y;
  const owner = new Map();
  const base = new Map();
  for (const c of cands) {
    base.set(c.id, { id: c.id, classId: c.classId, cells: [], from: new Set() });
    for (const [x, y] of c.cells) owner.set(key(x, y), c.id);
  }
  const live = {};
  for (const id of Object.keys(entries).sort()) { const e = entries[id]; if (e && !e.removed) live[id] = e; }
  // splits: cells move to the split place
  const splitOf = new Map();
  for (const [id, e] of Object.entries(live)) {
    if (!Array.isArray(e.cells)) continue;
    if (base.has(id)) { errors.push(`${id}: a candidate id cannot list cells`); continue; }
    const counts = new Map();
    for (const s of e.cells) {
      const m = /^(\d+),(\d+)$/.exec(String(s));
      if (!m || +m[1] >= grid.W || +m[2] >= grid.H) { errors.push(`${id}: cell ${s} is outside the map`); continue; }
      if (splitOf.has(s) && splitOf.get(s) !== id) { errors.push(`${id}: cell (${s}) is also in ${splitOf.get(s)}`); continue; }
      splitOf.set(s, id);
      const src = owner.get(s);
      counts.set(src, (counts.get(src) || 0) + 1);
    }
    const top = [...counts].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0];
    const classId = e.classId || (top && base.get(top[0]) ? base.get(top[0]).classId : 'feature');
    base.set(id, { id, classId, cells: [], from: new Set(), split: true });
  }
  for (const [k, id] of owner) {
    const to = splitOf.get(k) || id;
    const [x, y] = k.split(',').map(Number);
    base.get(to).cells.push([x, y]);
  }
  for (const [id, e] of Object.entries(live))
    if (!base.has(id)) errors.push(`${id}: no such candidate (the map changed, or a stale label)`);
  // merges
  const target = (id) => {
    const seen = new Set([id]);
    let cur = id;
    for (;;) {
      const e = live[cur], next = e && e.mergeInto;
      if (!next) return cur;
      if (!base.has(next)) { errors.push(`${cur}: merges into unknown place ${next}`); return cur; }
      if (seen.has(next)) { errors.push(`${id}: merges in a cycle`); return id; }
      seen.add(next);
      cur = next;
    }
  };
  const out = new Map();
  for (const id of [...base.keys()].sort()) {
    const b = base.get(id);
    if (!b.cells.length) continue;
    const t = target(id);
    if (!out.has(t)) out.set(t, { id: t, members: [], cells: [] });
    const o = out.get(t);
    if (t !== id) o.members.push(id);
    o.cells.push(...b.cells);
  }
  const places = [];
  const names = new Map();
  for (const id of [...out.keys()].sort()) {
    const o = out.get(id), b = base.get(id), e = live[id] || {};
    o.cells.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    const n = o.cells.length;
    const byH = new Map();
    let sight = 0, blocked = 0;
    for (const [x, y] of o.cells) { const h = grid.height[x][y]; byH.set(h, (byH.get(h) || 0) + 1); sight += grid.sight[x][y] ? 1 : 0; blocked += grid.blocked[x][y] ? 1 : 0; }
    let auto = 0;
    for (const [h, c] of byH) if (c * 10 >= n && h > auto) auto = h;
    const p = {
      id, classId: b.classId, cells: o.cells, members: o.members, ignored: !!e.ignored,
      name: typeof e.name === 'string' ? e.name.trim() : '', description: typeof e.description === 'string' ? e.description.trim() : '',
      note: typeof e.note === 'string' ? e.note : '', splitFrom: e.splitFrom || null,
      autoHeight: auto, height: Number.isInteger(e.height) && e.height >= 0 ? e.height : auto,
      blocksSight: sight * 2 > n, blocked,
    };
    if (!p.ignored) {
      if (!p.name) errors.push(`${id}: no name (name it or ignore it)`);
      else {
        const k = p.name.toLowerCase().replace(/^the\s+/, '');
        if (names.has(k)) errors.push(`"${p.name}" names both ${names.get(k)} and ${id}`);
        else names.set(k, id);
      }
    }
    places.push(p);
  }
  return { places, errors };
}
