// Builds the town's art from the Tiny Farm RPG pack (a private, licensed pack: never commit its pixels).
//
// Usage:
//   npm run art                        writes data/art/tables.json and public/assets/tiny/*.png
//   npm run art -- --tables            writes only data/art/tables.json
//   npm run art -- --preview <out.png> renders data/town-map.js from the built art (for checking only;
//                                      write it outside the repo, it holds the pack's pixels); with --winter,
//                                      as it is in a hard winter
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
//   - public/assets/tiny/{tileset,<sheet>,ui/<name>}-winter.png: how the town looks in a hard winter (manifest "winter")
//   - public/assets/tiny/ui/<name>.png: the spectator page's pieces (manifest "ui"): the hunger meter's
//     frame, fill and icon, and a portrait per look. The meter's icon is our own art, committed in
//     data/art/own/ and copied as it is.
//   - data/art/tables.json (committed): per edge-set tile, which neighbours it suits (9-region
//     signature found by sampling colours, as the reference renderer did), and which atlas tiles are
//     fully transparent. Positions and flags only, so tools/map/generate.mjs needs no pack.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, createImage, blit, crop, shrink } from './png.mjs';
import { ROOT, TABLES_PATH, loadManifest, manifestHash, pixiSheetJson, sheetLayouts } from './manifest.mjs';
import { findPack, packCandidates } from './pack.mjs';
import { characterFiles, characterLayout, characterTs } from './characters.mjs';

const rootDir = fileURLToPath(ROOT);
const OUT_DIR = path.join(rootDir, 'public', 'assets', 'tiny');
// Our own art (not the pack's): committed, copied into OUT_DIR as it is.
const OWN_DIR = path.join(rootDir, 'data', 'art', 'own');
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
// The winter's have names of their own: what it takes from the pack is no part of the tables' hash.
const { winter } = manifest;
for (const part of ['sources', 'composites']) {
  for (const name of Object.keys(winter[part])) if (manifest.sources[name] || manifest.composites[name]) fail(`manifest: winter.${part}.${name} has the name of another source`);
}
const sources = { ...manifest.sources, ...winter.sources };
const composites = { ...manifest.composites, ...winter.composites };
const cache = new Map();
function source(name) {
  if (cache.has(name)) return cache.get(name);
  let img;
  if (composites[name]) img = composite(composites[name]);
  else {
    const rel = sources[name];
    if (!rel) fail(`manifest: unknown source ${name}`);
    img = packImage(rel);
  }
  cache.set(name, img);
  return img;
}
/** A pack file by its path inside the pack, or, under own/, our own art. */
function packImage(rel) {
  const key = `file:${rel}`;
  if (cache.has(key)) return cache.get(key);
  const file = rel.startsWith('own/') ? path.join(OWN_DIR, rel.slice('own/'.length)) : packFile(rel);
  if (!file) fail(`The pack has no ${rel} (looked in ${pack}).`);
  const img = decodePng(fs.readFileSync(file), rel);
  cache.set(key, img);
  return img;
}
/**
 * A pack file's path, matching names without regard to case when the exact name is missing: the pack
 * is not consistent (Lyria's dead.png beside the others' Dead.png), and Linux file systems care.
 */
function packFile(rel) {
  let dir = pack;
  for (const part of rel.split('/')) {
    const exact = path.join(dir, part);
    if (fs.existsSync(exact)) {
      dir = exact;
      continue;
    }
    const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const found = entries.find((e) => e.toLowerCase() === part.toLowerCase());
    if (!found) return null;
    dir = path.join(dir, found);
  }
  return dir;
}
function composite(c) {
  const img = createImage(c.w, c.h);
  for (const l of c.layers) {
    if (l.shrinkTo) {
      const part = shrink(crop(source(l.src), l.x, l.y, l.w, l.h), l.shrinkTo[0], l.shrinkTo[1]);
      blit(img, part, 0, 0, part.width, part.height, l.at[0], l.at[1]);
    } else if (l.swap) {
      const part = crop(source(l.src), l.x, l.y, l.w, l.h);
      recolour(part, l.swap);
      blit(img, part, 0, 0, l.w, l.h, l.at[0], l.at[1]);
    } else blit(img, source(l.src), l.x, l.y, l.w, l.h, l.at[0], l.at[1]);
  }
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
// A pack without one of the winter's files (an older or a partial copy): the town looks in winter as it always does. The page asks
// for the winter's images whatever the pack has, and no build may fail for them.
const notInPack = Object.values(winter.sources).filter((rel) => !packFile(rel));
if (notInPack.length) console.warn(`winter: the pack has no ${notInPack.join(', ')}, so there is no snow in winter`);
const inSnow = notInPack.length === 0;
/** `places`: where a group's tiles are taken from in place of its own, by its name. */
function buildAtlas(places = {}) {
  const img = createImage(atlas.pxw, atlas.pxh);
  tiles.forEach((t, i) => {
    if (!t.src) return;
    const g = groups.get(t.group);
    const { src, col, row } = places[t.group] ?? g;
    blit(img, source(src), (col + t.col - g.col) * T, (row + t.row - g.row) * T, T, T, (i % atlas.cols) * T, Math.floor(i / atlas.cols) * T, { replace: true });
  });
  return img;
}
function buildSheet(sheet) {
  const img = createImage(sheet.pxw, sheet.pxh);
  for (const f of sheet.frames) {
    if (!f.layers) {
      blit(img, source(f.src), f.x, f.y, sheet.w, sheet.h, f.ox, f.oy, { replace: true });
      continue;
    }
    // A frame drawn from layers, in order (see the manifest's comment on uiSheets).
    const frame = createImage(sheet.w, sheet.h);
    for (const l of f.layers) {
      const part = l.panel ? cutPanel(l.panel, l.size[0], l.size[1]) : crop(source(l.src), l.x, l.y, l.w, l.h);
      if (l.recolour) recolour(part, f.recolour || []);
      if (l.swap) recolour(part, l.swap);
      blit(frame, part, 0, 0, part.width, part.height, l.at[0], l.at[1]);
    }
    blit(img, frame, 0, 0, sheet.w, sheet.h, f.ox, f.oy, { replace: true });
  }
  return img;
}
/**
 * A panel cut to w x h without scaling: its four corners, each half the size, joined (so a
 * scalloped edge keeps its scallops and the pixels stay crisp).
 */
function cutPanel(p, w, h) {
  const src = source(p.src);
  const out = createImage(w, h);
  const [lw, th] = [w - Math.floor(w / 2), h - Math.floor(h / 2)];
  for (const [sx, dx, cw] of [[p.x, 0, lw], [p.x + p.w - (w - lw), lw, w - lw]]) {
    for (const [sy, dy, ch] of [[p.y, 0, th], [p.y + p.h - (h - th), th, h - th]]) {
      blit(out, src, sx, sy, cw, ch, dx, dy, { replace: true });
    }
  }
  return out;
}
/** Swaps exact colours: pairs of [from, to] as [r, g, b]. */
function recolour(img, pairs) {
  for (let o = 0; o < img.data.length; o += 4) {
    for (const [from, to] of pairs) {
      if (img.data[o] === from[0] && img.data[o + 1] === from[1] && img.data[o + 2] === from[2]) {
        img.data.set(to.slice(0, 3), o);
        break;
      }
    }
  }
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
// The sheet's layout is in characters.mjs (rows per kind and direction, then one-direction poses).
function buildCharacter(look) {
  const { kinds, frames, pxw, pxh } = characterLayout(manifest);
  const img = createImage(pxw, pxh);
  for (const kind of kinds) {
    for (const file of characterFiles(manifest, look, kind)) {
      let src = packImage(file.rel);
      if (file.swap) {
        src = crop(src, 0, 0, src.width, src.height);
        recolour(src, file.swap);
      }
      for (const f of frames) {
        if (f.kind !== kind || (file.dirs && !file.dirs.includes(f.dir))) continue;
        const [c, r] = file.at(f.dir === 'left' ? 'right' : f.dir, f.i);
        const from = file.size;
        if ((c + 1) * from > src.width || (r + 1) * from > src.height) fail(`${file.rel} has no frame (${c}, ${r})`);
        // The two frames share their middle: the smaller one is all of it, or all that is taken.
        const w = Math.min(from, f.s);
        const [inSrc, inOut] = [(from - w) / 2, (f.s - w) / 2];
        blit(img, src, c * from + inSrc, r * from + inSrc, w, w, f.x + inOut, f.y + inOut, { flipX: f.dir === 'left' });
      }
    }
  }
  return img;
}
// ---- the page's pieces (manifest "ui") ----
function buildPortrait(name) {
  const P = manifest.ui.portraits;
  const S = P.size;
  const out = createImage(S, S);
  const premade = manifest.characters.looks[name]?.premade;
  const layers = premade ? [P.premade.replace('{name}', premade)] : (P.looks[name] || []).map((l) => P.modular.replace('{layer}', l));
  if (layers.length === 0) fail(`manifest: look ${name} has no portrait (ui.portraits.looks)`);
  for (const rel of layers) blit(out, packImage(rel), 0, 0, S, S, 0, 0);
  return out;
}
function writeUi() {
  const U = manifest.ui;
  if (!U) return;
  const dir = path.join(OUT_DIR, 'ui');
  fs.mkdirSync(dir, { recursive: true });
  const pictures = [...Object.entries(U.images || {}), ...Object.entries(winter.ui).map(([name, r]) => [`${name}-winter`, inSnow ? r : U.images[name]])];
  for (const [name, r] of pictures) {
    const img = crop(source(r.src), r.x, r.y, r.w, r.h);
    // `minus`: only the pixels that differ from another rect of the same size (berries off a bush,
    // drawn over the bare bush the map already has, so nothing is drawn twice).
    if (r.minus) {
      const base = crop(source(r.minus.src ?? r.src), r.minus.x, r.minus.y, r.w, r.h);
      for (let i = 0; i < img.data.length; i += 4) {
        if ([0, 1, 2, 3].every((k) => img.data[i + k] === base.data[i + k])) img.data.fill(0, i, i + 4);
      }
    }
    // `from`: nothing above this row. `swap`: colours for others, as [from, to] pairs.
    if (r.from) img.data.fill(0, 0, r.from * r.w * 4);
    if (r.swap) recolour(img, r.swap);
    // `wash`: the picture's greys (the mean of red, green and blue) times these three.
    if (r.wash) {
      for (let i = 0; i < img.data.length; i += 4) {
        const grey = (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
        for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(grey * r.wash[k]);
      }
    }
    fs.writeFileSync(path.join(dir, `${name}.png`), encodePng(img));
  }
  for (const [name, file] of Object.entries(U.own || {})) {
    const from = path.join(OWN_DIR, file);
    if (!fs.existsSync(from)) fail(`manifest: ui.own.${name} is ${file}, but data/art/own/ has no such file`);
    fs.copyFileSync(from, path.join(dir, `${name}.png`));
  }
  for (const name of Object.keys(manifest.characters?.looks || {})) {
    fs.writeFileSync(path.join(dir, `portrait-${name}.png`), encodePng(buildPortrait(name)));
  }
  console.log(`ui: ${[...Object.keys(U.images || {}), ...Object.keys(U.own || {})].join(' ')}, portraits -> public/assets/tiny/ui/`);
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
  // The same atlas and sheets in winter: every tile and frame where it is in the others, so that one map and one JSON serve both.
  fs.writeFileSync(path.join(OUT_DIR, 'tileset-winter.png'), encodePng(buildAtlas(inSnow ? winter.groups : {})));
  for (const [name, frames] of Object.entries(winter.sheets)) {
    const sheet = inSnow ? { ...sheets[name], frames: sheets[name].frames.map((f, i) => ({ ...f, ...frames[i] })) } : sheets[name];
    fs.writeFileSync(path.join(OUT_DIR, `${name}-winter.png`), encodePng(buildSheet(sheet)));
  }
  console.log(`winter: tileset ${Object.keys(winter.sheets).join(' ')} -> public/assets/tiny/*-winter.png`);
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
    writeData(`data/spritesheets/${name}.ts`, characterTs(manifest, name, look));
  }
  console.log(`characters: ${Object.keys(manifest.characters?.looks || {}).join(' ')} -> public/assets/tiny/characters/*.png, data/spritesheets/*.ts`);
  writeUi();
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
  const winterSheets = Object.keys(loadManifest().manifest.winter.sheets);
  const png = (name, inWinter) => `${name}${flag('--winter') && inWinter ? '-winter' : ''}.png`;
  const tileset = load(path.join(rootDir, 'public', png(map.tilesetpath.replace(/^\/ai-town\//, '').replace(/\.png$/, ''), true)));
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
        img: load(path.join(OUT_DIR, png(sheet.replace(/\.json$/, ''), winterSheets.includes(sheet.replace(/\.json$/, ''))))),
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
