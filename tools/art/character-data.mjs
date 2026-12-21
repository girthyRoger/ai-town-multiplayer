// npm run art:characters: writes data/spritesheets/<look>.ts (frame rects) from the manifest,
// without the art pack. npm run art writes the same files, and the images with them; this is for
// changing the sheet's layout on a machine that has no pack. The images then need npm run art.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, loadManifest } from './manifest.mjs';
import { characterTs } from './characters.mjs';

const { manifest } = loadManifest();
const dir = path.join(fileURLToPath(ROOT), 'data', 'spritesheets');
const looks = Object.entries(manifest.characters?.looks || {});
for (const [name, look] of looks) fs.writeFileSync(path.join(dir, `${name}.ts`), characterTs(manifest, name, look));
console.log(`characters: ${looks.map(([n]) => n).join(' ')} -> data/spritesheets/*.ts (frame rects only; npm run art builds the images)`);
