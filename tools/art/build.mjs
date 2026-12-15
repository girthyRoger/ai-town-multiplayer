// Builds the town's art from the Tiny Farm RPG pack (a private, licensed pack: never commit its pixels).
//
// Usage:
//   npm run art                        writes data/art/tables.json and public/assets/tiny/*.png
//   npm run art -- --tables            writes only data/art/tables.json
//   npm run art -- --preview <out.png> renders data/town-map.js from the built art (for checking only;
//                                      write it outside the repo, it holds the pack's pixels)
//
// The pack is read from $TOWN_ART_PACK, or <repo root>/../assets/Farm RPG - Tiny Asset Pack - (All in One)
// (in a git worktree, also next to its main checkout; tools/art/pack.mjs). npm run art:auto (run before
// the frontend starts) calls this when the pack is there and the art is missing or older than its sources.
// What to take from it is data/art/manifest.json (positions only). Outputs:
//   - public/assets/tiny/tileset.png: the atlas, every tile of every manifest group (git-ignored)
//   - public/assets/tiny/<sheet>.png: one image per animated sprite sheet, map sheets and uiSheets
//     (the speech and thought bubbles); data/animations/<uiSheet>.json (committed, frame rects only;
//     the map sheets' JSON is written by npm run map)
//   - public/assets/tiny/<tileAnimation>.png and data/animations/<tileAnimation>.json (committed:
//     atlas index -> column of its frames): tiles that animate in place (the shore's water line)
//   - public/assets/tiny/characters/<look>.png and data/spritesheets/<look>.ts (committed, frame rects
//     only): the 8 player looks, walk and idle in 4 directions, left mirrored from right
//   - data/art/tables.json (committed): per edge-set tile, which neighbours it suits (9-region
//     signature found by sampling colours, as the reference renderer did), and which atlas tiles are
//     fully transparent. Positions and flags only, so tools/map/generate.mjs needs no pack.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, createImage, blit } from './png.mjs';
import { ROOT, TABLES_PATH, loadManifest, manifestHash, pixiSheetJson, sheetLayouts } from './manifest.mjs';
import { findPack, packCandidates } from './pack.mjs';

const rootDir = fileURLToPath(ROOT);
const OUT_DIR = path.join(rootDir, 'public', 'assets', 'tiny');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);

if (flag('--preview')) {
  const out = args[args.indexOf('--preview') + 1];
  if (!out) fail('--preview needs an output path, e.g. npm run art -- --preview C:/tmp/preview.png');
  await preview(path.resolve(out));
  process.exit(0);
}

const { manifest, tiles, groups, atlas, sheets } = loadManifest();
const T = manifest.tileSize;
const pack = findPack();
if (!pack) {
  fail(
    `The Tiny Farm RPG pack was not found at:\n  ${packCandidates().join('\n  ')}\n` +
      'Set TOWN_ART_PACK to the folder that holds the pack\'s "Tileset" and "Objects" folders.\n' +
      '(npm run map does not need the pack; only rebuilding the art does.)',
  );
}

// ---- sources ----
const cache = new Map();
function source(name) {
  if (cache.has(name)) return cache.get(name);
  let img;
  if (manifest.composites[name]) img = composite(manifest.composites[name]);
  else {
    const rel = manifest.sources[name];
    if (!rel) fail(`manifest: unknown source ${name}`);
    img = packImage(rel);
  }
  cache.set(name, img);
  return img;
}
/** A pack file by its path inside the pack. */
function packImage(rel) {
  const key = `file:${rel}`;
  if (cache.has(key)) return cache.get(key);
  const file = path.join(pack, rel);
  if (!fs.existsSync(file)) fail(`The pack has no ${rel} (looked in ${pack}).`);
  const img = decodePng(fs.readFileSync(file), rel);
  cache.set(key, img);
  return img;
}
function composite(c) {
  const img = createImage(c.w, c.h);
  for (const l of c.layers) blit(img, source(l.src), l.x, l.y, l.w, l.h, l.at[0], l.at[1]);
  return img;
}
const px = (img, x, y) => {
  const o = (y * img.width + x) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]];
};

// ---- edge tables (ported from the reference renderer's Blob class) ----
// A tile's signature: for 9 regions (NW N NE W C E SW S SE), is the region mostly the set's fill
// colour? The fill is the 6 most common opaque colours in the centres of the block's tiles.
const REG = {
  NW: [0, 0, 3, 3], N: [6, 0, 10, 2], NE: [13, 0, 16, 3],
  W: [0, 6, 2, 10], C: [6, 6, 10, 10], E: [14, 6, 16, 10],
  SW: [0, 13, 3, 16], S: [6, 14, 10, 16], SE: [13, 13, 16, 16],
};
const KEYS = Object.keys(REG);
function sampleBlob(g) {
  const img = source(g.src);
  const block = [];
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) block.push([g.col + c, g.row + r]);
  const counts = new Map(); // insertion order breaks ties, like Python's Counter.most_common
  for (const [c, r] of block) {
    for (let y = 4; y < 12; y++) {
      for (let x = 4; x < 12; x++) {
        const p = px(img, c * T + x, r * T + y);
        if (p[3] > 200) {
          const k = `${p[0]},${p[1]},${p[2]}`;
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }
    }
  }
  const fill = [...counts.entries()]
    .map(([k, n], i) => ({ k, n, i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, 6)
    .map((e) => e.k.split(',').map(Number));
  const near = (p) => p[3] > 200 && Math.min(...fill.map((f) => (p[0] - f[0]) ** 2 + (p[1] - f[1]) ** 2 + (p[2] - f[2]) ** 2)) < 45 ** 2;
  const sigs = [];
  for (const [c, r] of block) {
    let sig = '';
    for (const k of KEYS) {
      const [x0, y0, x1, y1] = REG[k];
      let n = 0;
      let total = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, total++) if (near(px(img, c * T + x, r * T + y))) n++;
      sig += n * 2 >= total ? '1' : '0';
    }
    if (sig.includes('1')) sigs.push([c - g.col, r - g.row, sig]);
  }
  return sigs;
}
function buildTables() {
  const blobs = {};
  const pending = manifest.groups.filter((g) => g.blob);
  for (const g of pending) if (g.blob === 'sample') blobs[g.name] = sampleBlob(g);
  for (const g of pending) {
    if (g.blob === 'sample') continue;
    const like = groups.get(g.blob.like);
    if (!blobs[like.name]) fail(`manifest: blob ${g.name} is like ${g.blob.like}, which is not a sampled set`);
    if (like.w !== g.w || like.h !== g.h) fail(`manifest: blob ${g.name} and ${like.name} differ in size`);
    blobs[g.name] = blobs[like.name].map((s) => [...s]);
  }
  const transparent = [];
  tiles.forEach((t, i) => {
    if (!t.src) return transparent.push(i);
    const img = source(t.src);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (px(img, t.col * T + x, t.row * T + y)[3] !== 0) return;
    transparent.push(i);
  });
  return { manifestHash: manifestHash(manifest), blobs, transparent };
}
function writeTables(tables) {
  const lines = ['{'];
  lines.push('  "_comment": "Generated by npm run art (tools/art/build.mjs) from the pack and data/art/manifest.json. Edge sets: [col, row, signature] per tile, col/row inside the group; signature = NW N NE W C E SW S SE, 1 where the set\'s fill colour covers that region. transparent: atlas indices of fully transparent tiles.",');
  lines.push(`  "manifestHash": ${JSON.stringify(tables.manifestHash)},`);
  lines.push('  "blobs": {');
  const names = Object.keys(tables.blobs);
  names.forEach((n, i) => {
    lines.push(`    ${JSON.stringify(n)}: [`);
    const rows = tables.blobs[n].map((s) => `      ${JSON.stringify(s)}`);
    lines.push(rows.join(',\n'));
    lines.push(`    ]${i < names.length - 1 ? ',' : ''}`);
  });
  lines.push('  },');
  lines.push(`  "transparent": ${JSON.stringify(tables.transparent)}`);
  lines.push('}');
  fs.mkdirSync(path.dirname(fileURLToPath(TABLES_PATH)), { recursive: true });
  fs.writeFileSync(TABLES_PATH, lines.join('\n') + '\n');
}

// ---- images ----
function buildAtlas() {
  const img = createImage(atlas.pxw, atlas.pxh);
  tiles.forEach((t, i) => {
    if (!t.src) return;
    blit(img, source(t.src), t.col * T, t.row * T, T, T, (i % atlas.cols) * T, Math.floor(i / atlas.cols) * T, { replace: true });
  });
  return img;
}
function buildSheet(sheet) {
  const img = createImage(sheet.pxw, sheet.pxh);
  for (const f of sheet.frames) blit(img, source(f.src), f.x, f.y, sheet.w, sheet.h, f.ox, f.oy, { replace: true });
  return img;
}

// ---- tile animations ----
// Each frame is the group's block taken at another place in the same source; only tiles whose pixels
// change between frames are listed. Image: one column per listed tile, one row per frame.
function buildTileAnimation(name, ta) {
  const g = groups.get(ta.group);
  if (!g || g.empty) fail(`manifest: tile animation ${name} needs a group with tiles, not ${ta.group}`);
  const img = source(g.src);
  const differs = (c, r) =>
    ta.frames.some(([fc, fr]) => {
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          const a = px(img, (ta.frames[0][0] + c) * T + x, (ta.frames[0][1] + r) * T + y);
          const b = px(img, (fc + c) * T + x, (fr + r) * T + y);
          if (a.some((v, k) => v !== b[k])) return true;
        }
      }
      return false;
    });
  const listed = [];
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) if (differs(c, r)) listed.push([c, r, g.base + r * g.w + c]);
  const out = createImage(Math.max(1, listed.length) * T, ta.frames.length * T);
  listed.forEach(([c, r], i) => {
    ta.frames.forEach(([fc, fr], f) => blit(out, img, (fc + c) * T, (fr + r) * T, T, T, i * T, f * T, { replace: true }));
  });
  const json = {
    _comment: `Generated by npm run art from data/art/manifest.json (tileAnimations.${name}): atlas tile index -> column in the image; frame f is row f. The image is built from the licensed pack and not committed.`,
    image: `/ai-town/assets/tiny/${name}.png`,
    tileSize: T,
    frames: ta.frames.length,
    tiles: Object.fromEntries(listed.map(([, , index], i) => [String(index), i])),
  };
  return { img, out, json, count: listed.length };
}

// ---- characters ----
// Output rows: walk down, up, right, left, then idle down, up, right, left; left = right mirrored.
const DIRS = ['down', 'up', 'right', 'left'];
const KINDS = ['walk', 'idle'];
function characterLayout() {
  const C = manifest.characters;
  const S = C.size;
  const count = { walk: C.walkFrames, idle: C.idleFrames };
  const frames = [];
  KINDS.forEach((kind, k) => {
    DIRS.forEach((dir, d) => {
      for (let i = 0; i < count[kind]; i++) {
        const anim = kind === 'walk' ? dir : `idle_${dir}`;
        frames.push({ kind, dir, i, anim, name: `${anim}${i}`, x: i * S, y: (k * DIRS.length + d) * S });
      }
    });
  });
  return { S, count, frames, pxw: Math.max(C.walkFrames, C.idleFrames) * S, pxh: KINDS.length * DIRS.length * S };
}
function buildCharacter(look) {
  const C = manifest.characters;
  const { S, count, frames, pxw, pxh } = characterLayout();
  const img = createImage(pxw, pxh);
  for (const kind of KINDS) {
    // Where frame i facing dir sits in a pack file: premade files have a row per direction, modular
    // layer files one row with a block of frames per direction.
    const files = look.premade
      ? [{ rel: C.premade[kind].replace('{name}', look.premade), at: (dir, i) => [i, C.premade.rows[dir]] }]
      : look.layers.map((l) => ({ rel: C.modular[kind].replace('{layer}', l), at: (dir, i) => [C.modular.blocks[dir] * count[kind] + i, 0] }));
    for (const file of files) {
      const src = packImage(file.rel);
      for (const f of frames) {
        if (f.kind !== kind) continue;
        const [c, r] = file.at(f.dir === 'left' ? 'right' : f.dir, f.i);
        if ((c + 1) * S > src.width || (r + 1) * S > src.height) fail(`${file.rel} has no frame (${c}, ${r})`);
        blit(img, src, c * S, r * S, S, S, f.x, f.y, { flipX: f.dir === 'left' });
      }
    }
  }
  return img;
}
function characterTs(name, look) {
  const { S, frames } = characterLayout();
  const what = look.premade ? `the pack's premade ${look.premade}` : `modular layers ${look.layers.join(', ')}`;
  const anims = {};
  for (const f of frames) (anims[f.anim] ||= []).push(f.name);
  const lines = [
    '// Generated by npm run art (tools/art/build.mjs) from data/art/manifest.json: frame rects only.',
    `// Look ${name}: ${what}.`,
    `// The image, public/assets/tiny/characters/${name}.png, is built from the licensed pack and not committed.`,
    "import { SpritesheetData } from './types';",
    '',
    'export const data: SpritesheetData = {',
    '  frames: {',
    ...frames.map(
      (f) =>
        `    ${f.name}: { frame: { x: ${f.x}, y: ${f.y}, w: ${S}, h: ${S} }, sourceSize: { w: ${S}, h: ${S} }, spriteSourceSize: { x: 0, y: 0 } },`,
    ),
    '  },',
    "  meta: { scale: '1' },",
    '  animations: {',
    ...Object.entries(anims).map(([a, names]) => `    ${a}: [${names.map((n) => `'${n}'`).join(', ')}],`),
    '  },',
    '};',
    '',
  ];
  return lines.join('\n');
}
const writeData = (rel, text) => {
  const file = path.join(rootDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const tables = buildTables();
writeTables(tables);
console.log(
  `tables: ${Object.entries(tables.blobs).map(([n, s]) => `${n} ${s.length}`).join(', ')}; ` +
    `${tables.transparent.length} transparent tiles -> data/art/tables.json`,
);
if (!flag('--tables')) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'tileset.png'), encodePng(buildAtlas()));
  console.log(`atlas: ${tiles.length} tiles, ${atlas.pxw}x${atlas.pxh} px -> public/assets/tiny/tileset.png`);
  for (const sheet of Object.values(sheets)) {
    fs.writeFileSync(path.join(OUT_DIR, `${sheet.name}.png`), encodePng(buildSheet(sheet)));
    console.log(`sheet: ${sheet.name} ${sheet.frames.length} frames of ${sheet.w}x${sheet.h} -> public/assets/tiny/${sheet.name}.png`);
  }
  for (const sheet of Object.values(sheetLayouts(manifest, 'uiSheets'))) {
    fs.writeFileSync(path.join(OUT_DIR, `${sheet.name}.png`), encodePng(buildSheet(sheet)));
    writeData(`data/animations/${sheet.name}.json`, JSON.stringify(pixiSheetJson(sheet), null, 2) + '\n');
    console.log(`ui sheet: ${sheet.name} ${sheet.frames.length} frames of ${sheet.w}x${sheet.h} -> public/assets/tiny/${sheet.name}.png, data/animations/${sheet.name}.json`);
  }
  for (const [name, ta] of Object.entries(manifest.tileAnimations || {})) {
    const { out, json, count } = buildTileAnimation(name, ta);
    fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), encodePng(out));
    writeData(`data/animations/${name}.json`, JSON.stringify(json, null, 2) + '\n');
    console.log(`tile animation: ${name} ${count} tiles x ${ta.frames.length} frames -> public/assets/tiny/${name}.png, data/animations/${name}.json`);
  }
  fs.mkdirSync(path.join(OUT_DIR, 'characters'), { recursive: true });
  for (const [name, look] of Object.entries(manifest.characters?.looks || {})) {
    fs.writeFileSync(path.join(OUT_DIR, 'characters', `${name}.png`), encodePng(buildCharacter(look)));
    writeData(`data/spritesheets/${name}.ts`, characterTs(name, look));
  }
  console.log(`characters: ${Object.keys(manifest.characters?.looks || {}).join(' ')} -> public/assets/tiny/characters/*.png, data/spritesheets/*.ts`);
}

// ---- preview ----
async function preview(out) {
  const mapFile = path.join(rootDir, 'data', 'town-map.js');
  if (!fs.existsSync(mapFile)) fail('data/town-map.js is missing: run npm run map first.');
  const map = await import(new URL('data/town-map.js', ROOT).href);
  const load = (file) => {
    if (!fs.existsSync(file)) fail(`${path.relative(rootDir, file)} is missing: run npm run art first.`);
    return decodePng(fs.readFileSync(file), file);
  };
  const D = map.tiledim;
  const tileset = load(path.join(rootDir, 'public', map.tilesetpath.replace(/^\/ai-town\//, '')));
  const cols = map.tilesetpxw / D;
  const img = createImage(map.mapwidth * D, map.mapheight * D);
  // Same order as src/components/PixiStaticMap.tsx: each cell's bg layers then object layers,
  // then all animated sprites sorted by their bottom edge (then map order), so nearer ones overlap.
  for (const layer of [...map.bgtiles, ...map.objmap]) {
    for (let x = 0; x < map.mapwidth; x++) {
      for (let y = 0; y < map.mapheight; y++) {
        const t = layer[x][y];
        if (t === -1) continue;
        blit(img, tileset, (t % cols) * D, Math.floor(t / cols) * D, D, D, x * D, y * D);
      }
    }
  }
  const sheetCache = new Map();
  const sheetOf = (sheet) => {
    if (!sheetCache.has(sheet)) {
      sheetCache.set(sheet, {
        json: JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'animations', sheet), 'utf8')),
        img: load(path.join(OUT_DIR, sheet.replace(/\.json$/, '.png'))),
      });
    }
    return sheetCache.get(sheet);
  };
  const ordered = map.animatedsprites.map((s, i) => ({ s, i })).sort((a, b) => a.s.y + a.s.h - (b.s.y + b.s.h) || a.i - b.i);
  for (const { s } of ordered) {
    const { json, img: sheetImg } = sheetOf(s.sheet);
    const frame = json.frames[json.animations[s.animation][0]].frame;
    blit(img, sheetImg, frame.x, frame.y, frame.w, frame.h, s.x, s.y);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, encodePng(img));
  console.log(`preview: ${img.width}x${img.height} -> ${out}`);
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
