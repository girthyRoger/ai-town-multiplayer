// Lists map cells whose collision disagrees with the final walkable value of their tile
// (class rules from classes.json + per-tile edits from edits.json).
// Usage: node tools/tile-classes/collision-fixes.mjs [--map data/gentle.js] [--edits edits.json] [--json out.json]
import fs from 'node:fs';
import path from 'node:path';
import { classes, readJson, map as repoMap } from './lib.mjs';
import { computeFixes, loadMap } from './collision.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const map = arg('--map') ? await loadMap(path.resolve(arg('--map'))) : repoMap;
const ed = arg('--edits') ? JSON.parse(fs.readFileSync(path.resolve(arg('--edits')), 'utf8')) : readJson('./edits.json');
const { clear, add } = computeFixes(map, classes(), ed);

if (arg('--json')) fs.writeFileSync(path.resolve(arg('--json')), JSON.stringify({ clear, add }, null, 1) + '\n');
console.log(`clear (walkable but blocked): ${clear.length} cells; add (blocking but walkable): ${add.length} cells`);
