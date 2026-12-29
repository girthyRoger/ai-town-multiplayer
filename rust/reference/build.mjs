// Bundles the reference tools: node rust/reference/build.mjs <folder for the bundles>
// town.ts keeps some of what a player is told to itself, so it is read here with one more export.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const here = dirname(fileURLToPath(import.meta.url));
const MORE = `
export const forRust = {
  effectKinds: ['person', ...new Set([BERRY_BUSH, BED, DOOR, STAIRS, ...Object.keys(SEATING_KINDS), ...Object.keys(STACK_KINDS), SOIL, BARREL, WINDMILL, OVEN, ...Object.keys(BUYERS), ...Object.keys(STORES), ...Object.keys(READABLES), TOWN_MAP, FISHING_SPOT, TREE, FIRE_PIT, STOVE, FIREPLACE, WORKBENCH, STRAW_BED, LEAN_TO, COPPER_ROCK, IRON_ROCK, RUBBLE, FURNACE, ANVIL, MILLSTONE, SAW_BENCH, COUNTER, MERCHANT])],
  effectOf,
};
`;
await build({
  entryPoints: ['record', 'prepare'].map((f) => join(here, `${f}.ts`)),
  bundle: true, platform: 'node', format: 'esm', outdir: process.argv[2], outExtension: { '.js': '.mjs' }, logLevel: 'warning',
  plugins: [{ name: 'more', setup: (b) => b.onLoad({ filter: /convex\/town\.ts$/ }, ({ path }) => ({ contents: readFileSync(path, 'utf8') + MORE, loader: 'ts' })) }],
});
