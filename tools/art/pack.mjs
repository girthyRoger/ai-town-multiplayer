// Where the Tiny Farm RPG pack is on this machine (npm run art, and npm run art:auto before the
// frontend starts). The pack is licensed for use only: it stays outside the repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './manifest.mjs';

export const PACK_FOLDER = 'Farm RPG - Tiny Asset Pack - (All in One)';
// Our own art (the meter's casserole, town-f51): private like the pack, kept in this folder beside it.
export const OWN_FOLDER = 'ai-town-extras';
const rootDir = fileURLToPath(ROOT);

/**
 * The folders tried, in order: $TOWN_ART_PACK alone when it is set; otherwise
 * <checkout>/../assets/<PACK_FOLDER>, and for a git worktree the same next to its main checkout.
 */
export function packCandidates() {
  if (process.env.TOWN_ART_PACK) return [path.resolve(process.env.TOWN_ART_PACK)];
  const checkouts = [rootDir];
  const main = mainCheckout();
  if (main && path.resolve(main) !== path.resolve(rootDir)) checkouts.push(main);
  return checkouts.map((dir) => path.resolve(dir, '..', 'assets', PACK_FOLDER));
}

/** The first candidate folder that exists, or null. */
export function findPack() {
  return packCandidates().find(isDir) ?? null;
}

/**
 * The folder of our own art for a pack folder: $TOWN_ART_OWN when set; otherwise 'ai-town-extras'
 * beside the pack, or inside it (a zip with the pack's folders at its top unpacks that way). Null
 * when there is none.
 */
export function findOwnArt(packDir) {
  if (process.env.TOWN_ART_OWN) return isDir(process.env.TOWN_ART_OWN) ? path.resolve(process.env.TOWN_ART_OWN) : null;
  if (!packDir) return null;
  return [path.resolve(packDir, '..', OWN_FOLDER), path.resolve(packDir, OWN_FOLDER)].find(isDir) ?? null;
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

// A worktree's .git is a file: "gitdir: <main checkout>/.git/worktrees/<name>".
function mainCheckout() {
  try {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(path.join(rootDir, '.git'), 'utf8'));
    if (!m) return null;
    const gitdir = path.resolve(rootDir, m[1]).replace(/\\/g, '/');
    const i = gitdir.lastIndexOf('/.git/');
    return i >= 0 ? gitdir.slice(0, i) : null;
  } catch {
    return null; // a normal checkout (.git is a folder) or no git at all
  }
}
