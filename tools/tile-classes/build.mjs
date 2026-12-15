// Builds the "Map tile classes" artifact page from the repo sources:
//   page/template.html  (the page; __DATA__ is replaced by the data below)
//   classes.json        (class tree, sheet rules, empty overlay tiles, sprite classes and footprints)
//   edits.json          (snapshot of the page's db `tiles` edits, tiles and "sprite:<sheet>"; the page loads the live ones
//                        and uses this until then)
//   places.json         (place labels: drafts or the last snapshot of the page's db `places`; the page overlays the live ones)
//   data/gentle.js      (the map) and data/animations/*.json (animated sprite sheets)
// Output: page/dist/ with index.html, data.json (for inspection) and the PNGs the page loads (copied from
// public/assets; build output is gitignored). Publish every file in page/dist/ to the artifact.
// Usage: node tools/tile-classes/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { classes, edits, map, topTile, placedSprites, inRects, SPRITE_KEY } from './lib.mjs';
import { computeFixes, blockedGrid } from './collision.mjs';
import { cellGrid, candidates, placesConfig, resolvePlaces } from './places-lib.mjs';

const here = (p) => new URL(p, import.meta.url);
const OUT = here('./page/dist/');
const REPO = here('../../');
const cls = classes();
const ed = edits();
const empty = new Set(cls.empty);

const W = map.bgtiles[0].length, H = map.bgtiles[0][0].length, T = map.tiledim;
if (map.tilesetpxw / T !== cls.tilesetColumns) throw new Error(`tileset has ${map.tilesetpxw / T} columns, classes.json says ${cls.tilesetColumns}`);

const collision = blockedGrid(map);

// Per visible tile: cells where it is the top tile (n) and how many of those the map blocks (b).
const per = {};
for (let x = 0; x < W; x++)
  for (let y = 0; y < H; y++) {
    const t = topTile(map.bgtiles, empty, x, y);
    if (t < 0) continue;
    const p = (per[t] ??= { n: 0, b: 0 });
    p.n++;
    p.b += collision[x][y];
  }

// Per sprite sheet with a class: cells of its walk footprints on the map (n) and how many the map blocks (b).
for (const p of placedSprites(map, cls)) {
  if (!p.def) continue;
  const q = (per[SPRITE_KEY + p.sheet] ??= { n: 0, b: 0 });
  for (let x = p.x0; x <= p.x1; x++)
    for (let y = p.y0; y <= p.y1; y++)
      if (x < W && y < H && inRects(p.def.walk, x - p.x0, y - p.y0)) { q.n++; q.b += collision[x][y]; }
}

// Every tile id drawn on any background layer (the page drops the empty ones).
const used = [...new Set(map.bgtiles.flat(2).filter((t) => t !== -1))].sort((a, b) => a - b);

// Animated sprites: drawn on the map with their first frame.
const sprites = map.animatedsprites.map(({ x, y, w, h, sheet }) => ({ x, y, w, h, sheet }));
const sheets = {}, first = {}, sizes = {}, images = { [path.basename(map.tilesetpath)]: path.join('public/assets', path.basename(map.tilesetpath)) };
for (const s of map.animatedsprites) {
  if (sheets[s.sheet]) continue;
  const j = JSON.parse(fs.readFileSync(new URL(`data/animations/${s.sheet}`, REPO), 'utf8'));
  const png = path.basename(j.meta.image);
  sheets[s.sheet] = png;
  images[png] = path.join('public/assets', j.meta.image);
  const { x, y, w, h } = j.frames[j.animations[s.animation][0]].frame;
  first[s.sheet] = { x, y, w, h };
  sizes[s.sheet] = j.meta.size;
}

// Places: the candidates (every cell in one), per-cell height and blocks-sight, and the labels from places.json.
const pcfg = placesConfig();
const pgrid = cellGrid(map, cls, ed);
const pcands = candidates(map, cls, pgrid, pcfg);
const places = {
  cands: pcands.map((c) => ({ id: c.id, classId: c.classId, sprite: c.sprite, cells: c.cells.map(([x, y]) => x + y * W) })),
  height: pgrid.height, sight: pgrid.sight,
  entries: pcfg.places || {}, snapshotOf: pcfg.snapshotOf, minArea: pcfg.minArea,
};

const data = {
  W, H, T, COLS: cls.tilesetColumns,
  rules: cls.rules,
  layers: map.bgtiles,
  collision, per, used, sprites, sheets, first, sizes,
  spriteDefs: cls.sprites || {},
  empty: cls.empty,
  tree: cls.tree,
  edits: { snapshotOf: ed.snapshotOf, tiles: ed.tiles },
  places,
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const json = JSON.stringify(data);
fs.writeFileSync(new URL('data.json', OUT), json);
const tpl = fs.readFileSync(here('./page/template.html'), 'utf8');
for (const k of ['__DATA__', '__RESOLVE_PLACES__']) if (!tpl.includes(k)) throw new Error(`template.html has no ${k} placeholder`);
fs.writeFileSync(new URL('index.html', OUT), tpl.replace('__DATA__', () => json.replace(/</g, '\\u003c')).replace('__RESOLVE_PLACES__', () => resolvePlaces.toString()));
for (const [name, src] of Object.entries(images)) fs.copyFileSync(new URL(src.split(path.sep).join('/'), REPO), new URL(name, OUT));

const fx = computeFixes(map, cls, ed);
console.log(`page/dist written: index.html, data.json, ${Object.keys(images).join(', ')}`);
const pres = resolvePlaces(pcands, places.entries, pgrid);
console.log(`places: ${pcands.length} candidates, ${pres.places.filter((p) => !p.ignored).length} named, ${pres.places.filter((p) => p.ignored).length} ignored, ${pres.errors.length} problems`);
console.log(`collision fixes with edits.json (${ed.snapshotOf}): ${fx.clear.length} clear, ${fx.add.length} add (the page recomputes them with the live edits)`);
