// Applies the reviewed collision fixes to the map's collision layer (objmap in data/gentle.js).
// Every fix (see collision.mjs) is applied unless its cell was rejected in the artifact's collision review:
//   clear -> the cell gets -1 in every objmap layer (walkable)
//   add   -> the cell gets the standard blocking tile (367) in objmap layer 0
// Only the changed numbers in the objmap block are rewritten; the rest of the file is kept byte for byte.
// Rejected cells are written to collision-exceptions.json with their reasons. Running it again changes nothing.
//
// Usage:
//   node tools/tile-classes/apply-collision.mjs --rejected collision.json [--map data/gentle.js] [--out <file>]
//        [--edits tools/tile-classes/edits.json] [--exceptions tools/tile-classes/collision-exceptions.json] [--dry-run]
// collision.json: the review's db docs (collection `collision`), as an array of db_list documents
// ({id, data: {x, y, tile, fix, reason?}}), an array of plain {x, y, ...} objects, {docs: [...]}, or db_list's
// one-document-per-line output. Use an empty array if nothing was rejected.
// edits.json must be the snapshot of the db `tiles` edits the review was done with.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classes } from './lib.mjs';
import { computeFixes, loadMap, cellId } from './collision.mjs';

const BLOCK = 367;
const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const rejectedPath = arg('--rejected');
if (!rejectedPath) { console.error('Missing --rejected <file> (the collision review docs; [] if none were rejected).'); process.exit(2); }
const mapPath = path.resolve(arg('--map', path.join(repo, 'data/gentle.js')));
const outPath = path.resolve(arg('--out', mapPath));
const editsPath = path.resolve(arg('--edits', path.join(repo, 'tools/tile-classes/edits.json')));
const excPath = path.resolve(arg('--exceptions', path.join(repo, 'tools/tile-classes/collision-exceptions.json')));
const dry = argv.includes('--dry-run');

// Rejected cells.
function readRejected(file) {
  const text = fs.readFileSync(file, 'utf8').trim();
  let items;
  try {
    const j = text ? JSON.parse(text) : [];
    items = Array.isArray(j) ? j : Array.isArray(j.docs) ? j.docs : Object.entries(j).map(([id, data]) => ({ id, data }));
  } catch {
    items = text.split(/\r?\n/).filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l));
  }
  const out = new Map();
  for (const it of items) {
    const d = it && typeof it.data === 'object' && it.data ? it.data : it;
    let { x, y } = d;
    if (!(Number.isInteger(x) && Number.isInteger(y)) && typeof it.id === 'string' && /^\d+_\d+$/.test(it.id)) [x, y] = it.id.split('_').map(Number);
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw new Error(`rejected cell without x/y: ${JSON.stringify(it)}`);
    out.set(cellId(x, y), { x, y, reason: typeof d.reason === 'string' && d.reason.trim() ? d.reason.trim() : undefined });
  }
  return out;
}
const rejected = readRejected(path.resolve(rejectedPath));

// Fixes for the given map, with the same classes and edits as the review.
const src = fs.readFileSync(mapPath, 'utf8');
const map = await loadMap(mapPath);
const ed = JSON.parse(fs.readFileSync(editsPath, 'utf8'));
const { all } = computeFixes(map, classes(), ed);
const accepted = all.filter((f) => !rejected.has(cellId(f.x, f.y)));
const exceptions = all.filter((f) => rejected.has(cellId(f.x, f.y))).map((f) => {
  const r = rejected.get(cellId(f.x, f.y));
  return { x: f.x, y: f.y, tile: f.tile, fix: f.fix, ...(r.reason ? { reason: r.reason } : {}) };
});
const stale = [...rejected.values()].filter((r) => !all.some((f) => f.x === r.x && f.y === r.y));

// Locate every number of the objmap block, in [layer][x][y] order.
const start = src.indexOf('export const objmap');
const end = src.indexOf('export const', start + 1);
if (start < 0 || end < 0) throw new Error('objmap block not found');
const body0 = src.indexOf('=', start) + 1;
const tokens = [...src.slice(body0, end).matchAll(/-?\d+/g)];
const L = map.objmap.length, W = map.objmap[0].length, H = map.objmap[0][0].length;
if (tokens.length !== L * W * H) throw new Error(`objmap block has ${tokens.length} numbers, expected ${L * W * H}`);
tokens.forEach((m, i) => {
  const l = Math.floor(i / (W * H)), x = Math.floor((i % (W * H)) / H), y = i % H;
  if (Number(m[0]) !== map.objmap[l][x][y]) throw new Error(`objmap text does not match the module at [${l}][${x}][${y}]`);
});
if (!map.objmap[0].some((col) => col.includes(BLOCK))) throw new Error(`blocking tile ${BLOCK} is not used in objmap layer 0`);

const want = new Map(); // token index -> new value
const idx = (l, x, y) => l * W * H + x * H + y;
for (const f of accepted) {
  if (f.fix === 'clear') for (let l = 0; l < L; l++) { if (map.objmap[l][f.x][f.y] !== -1) want.set(idx(l, f.x, f.y), -1); }
  else want.set(idx(0, f.x, f.y), BLOCK);
}

let out = '', pos = 0;
for (const [i, v] of [...want].sort((a, b) => a[0] - b[0])) {
  const m = tokens[i], at = body0 + m.index;
  out += src.slice(pos, at) + String(v);
  pos = at + m[0].length;
}
out += src.slice(pos);

const nClear = accepted.filter((f) => f.fix === 'clear').length, nAdd = accepted.length - nClear;
console.log(`fixes: ${all.length} (${all.filter((f) => f.fix === 'clear').length} clear, ${all.filter((f) => f.fix === 'add').length} add)`);
console.log(`applying ${accepted.length}: ${nClear} made walkable, ${nAdd} made blocked (tile ${BLOCK}); ${exceptions.length} rejected kept as they are`);
if (stale.length) console.log(`ignored ${stale.length} rejected cell(s) that are no longer fixes: ${stale.map((r) => `(${r.x}, ${r.y})`).join(', ')}`);
if (dry) { console.log('dry run: nothing written'); process.exit(0); }

if (out !== src || outPath !== mapPath) fs.writeFileSync(outPath, out);
const head = {
  '//': 'Cells kept as they are on the map although their tile class and the sprites over them say otherwise: fixes rejected in the Map tile classes collision review. Written by apply-collision.mjs.',
  editsSnapshotOf: ed.snapshotOf,
};
const lines = Object.entries(head).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
lines.push(exceptions.length ? ` "cells": [\n${exceptions.map((c) => '  ' + JSON.stringify(c)).join(',\n')}\n ]` : ' "cells": []');
fs.writeFileSync(excPath, `{\n${lines.join('\n')}\n}\n`);
console.log(`wrote ${path.relative(process.cwd(), outPath) || outPath} (${want.size} numbers changed) and ${path.relative(process.cwd(), excPath)}`);
