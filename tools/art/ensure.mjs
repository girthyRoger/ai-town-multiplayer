// npm run art:auto: run before the frontend starts (predev:frontend, prebuild). Builds the town's art
// (npm run art) when the Tiny Farm RPG pack is on this machine and public/assets/tiny/ is missing or
// older than what it is built from; otherwise says what to do. Never fails for a missing pack: the
// page then runs without art.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT } from './manifest.mjs';
import { PACK_FOLDER, findOwnArt, findPack, packCandidates } from './pack.mjs';

const rootDir = fileURLToPath(ROOT);
const at = (rel) => path.join(rootDir, rel);
const mtime = (file) => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
};

// What npm run art writes (the first and the last image it writes), and what it reads: the repo's
// files and our own art beside the pack (the meter's icon).
const outputs = ['public/assets/tiny/tileset.png', 'public/assets/tiny/ui/portrait-f8.png'].map(at);
const own = findOwnArt(findPack());
const inputs = [
  ...['data/art/manifest.json', 'tools/art/build.mjs', 'tools/art/manifest.mjs', 'tools/art/png.mjs', 'tools/art/pack.mjs'].map(at),
  ...(own ? fs.readdirSync(own).map((f) => path.join(own, f)) : []),
];
const builtAt = Math.min(...outputs.map((f) => mtime(f) ?? -Infinity));
const sourcesAt = Math.max(...inputs.map((f) => mtime(f) ?? 0));
const missing = builtAt === -Infinity;
const stale = !missing && builtAt < sourcesAt;

if (!missing && !stale) process.exit(0);

const pack = findPack();
if (!pack) {
  const where = packCandidates().join('\n    ');
  if (missing) {
    console.warn(
      '\n[art] The town\'s art is not built, so the map and characters will not show.\n' +
        '  It is built from the licensed Tiny Farm RPG pack, which is not in this repository. Put the pack\'s\n' +
        `  "${PACK_FOLDER}" folder at\n    ${where}\n` +
        '  or set TOWN_ART_PACK to the folder that holds its "Tileset" and "Objects" folders, then run\n' +
        '  npm run art (or restart npm run dev). See README.md, "The town\'s art".\n',
    );
  } else {
    console.warn(`\n[art] public/assets/tiny/ is older than data/art/manifest.json or tools/art/, and the pack was not found at\n    ${where}\n  Using the existing art. Set TOWN_ART_PACK and run npm run art to rebuild it.\n`);
  }
  process.exit(0);
}

console.log(`[art] ${missing ? 'Building' : 'Rebuilding'} the town's art from the pack (npm run art)...`);
const run = spawnSync(process.execPath, [at('tools/art/build.mjs')], { stdio: 'inherit', env: { ...process.env, TOWN_ART_PACK: pack } });
process.exit(run.status ?? 1);
