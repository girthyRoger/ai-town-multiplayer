// Copies the artifact's db collection `places` into places.json: each db doc replaces the entry with its id,
// a doc with removed: true deletes it. Then run npm run places to write data/places.ts.
// Usage: node tools/tile-classes/places-snapshot.mjs <docs.json> [--at <ISO time>]
//   docs.json: a JSON array of {id, data} (as the artifact db tools list them) or an object {id: data}.
import fs from 'node:fs';
import { formatPlacesJson } from './places-lib.mjs';

const [file] = process.argv.slice(2);
if (!file) { console.error('Usage: node tools/tile-classes/places-snapshot.mjs <docs.json> [--at <ISO time>]'); process.exit(1); }
const at = process.argv.includes('--at') ? process.argv[process.argv.indexOf('--at') + 1] : new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const docs = Array.isArray(raw) ? Object.fromEntries(raw.map((d) => [d.id, d.data])) : raw;
const P = new URL('./places.json', import.meta.url);
const j = JSON.parse(fs.readFileSync(P, 'utf8'));
const KEYS = ['name', 'description', 'ignored', 'note', 'height', 'mergeInto', 'cells', 'splitFrom', 'classId'];
let changed = 0, removed = 0;
for (const [id, d] of Object.entries(docs)) {
  if (!d || !/^[\w.-]{1,64}$/.test(id)) continue;
  if (d.removed) { if (id in j.places) { delete j.places[id]; removed++; } continue; }
  const e = {};
  for (const k of KEYS) if (d[k] !== undefined && d[k] !== null && d[k] !== '' && d[k] !== false) e[k] = d[k];
  j.places[id] = e;
  changed++;
}
j.snapshotOf = at;
fs.writeFileSync(P, formatPlacesJson(j));
console.log(`places.json: ${changed} entries from the db, ${removed} removed; snapshot of ${at}. Now run: npm run places`);
