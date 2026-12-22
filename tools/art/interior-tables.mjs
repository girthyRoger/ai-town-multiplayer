// Updates data/art/tables.json after a change to the rooms (data/map/interiors.json, or a room's
// composite and group in data/art/manifest.json) on a machine without the art pack.
//
// Usage: npm run art:interiors
//
// tables.json records which atlas tiles are fully transparent, which npm run art reads from the
// pack's pixels. For a room that needs no pixels: a cell of the room's image is empty exactly
// when its tile in the layout has no art. So this rewrites only the rooms' part of `transparent`
// and the manifest hash, and leaves every other entry as npm run art wrote it. Use it only when
// nothing but rooms changed; npm run art on a machine with the pack must then write the same
// file (if it does not, a room tile that was taken for art is empty in the pack: fix the layout).
// A new building's outside is the exception (the bakery, town-ryd.7): which of its tiles are empty is
// only in the pack, so until npm run art has run all of them count as art and block walking. After
// that run: npm run map, npm run tile-classes, npm run places, and commit what changed.
import fs from 'node:fs';
import { TABLES_PATH, interiorEmptyCells, loadInteriors, loadManifest, manifestHash } from './manifest.mjs';

const raw = JSON.parse(fs.readFileSync(new URL('../../data/art/manifest.json', import.meta.url), 'utf8'));
const { manifest, groups, index } = loadManifest();
const interiors = loadInteriors();
const text = fs.readFileSync(TABLES_PATH, 'utf8');
const tables = JSON.parse(text);

const transparent = new Set(tables.transparent);
for (const g of groups.values()) {
  const layout = raw.composites?.[g.src]?.interior;
  if (!layout) continue;
  if (g.col !== 0 || g.row !== 0) throw new Error(`group ${g.name}: a room's group must start at its image's top-left`);
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) transparent.delete(index(g.name, c, r));
  for (const [x, y] of interiorEmptyCells(interiors.layouts[layout])) transparent.add(index(g.name, x, y));
}
const list = [...transparent].sort((a, b) => a - b);
const out = text
  .replace(/"manifestHash": "[0-9a-f]+"/, `"manifestHash": "${manifestHash(manifest)}"`)
  .replace(/"transparent": \[[^\]]*\]/, `"transparent": ${JSON.stringify(list)}`);
if (out === text) console.log('data/art/tables.json is up to date');
else {
  fs.writeFileSync(TABLES_PATH, out);
  console.log(`wrote data/art/tables.json (${list.length} transparent tiles)`);
}
