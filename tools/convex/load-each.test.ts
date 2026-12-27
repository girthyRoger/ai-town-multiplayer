// That Convex can load each of our modules as the first (load-each.mjs): it refuses a push if one throws, and nothing else
// here would tell of it without a backend (town-p59.9).
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// It bundles all of `convex/` twice, and loads each module in a thread of its own.
const LONG = 300_000;
const loadEach = (folder: string) =>
  new Promise<string>((done) => execFile(process.execPath, ['tools/convex/load-each.mjs', folder], (_error, stdout, stderr) => done(`${stdout}${stderr}`)));

test('every module under convex/ loads as the first, alone and as Convex bundles them together', async () => {
  expect(await loadEach('convex')).toMatch(/^All \d{3,} modules load, each as the first\.\n$/);
}, LONG);

test('one that reads a table before it is there is named, though it loads from the other end', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'load-each-cycle-'));
  try {
    writeFileSync(path.join(folder, 'shelf.ts'), "import { TITLES } from './text';\nexport const NAME = 'shelf';\nexport const FIRST = TITLES.first;\n");
    writeFileSync(path.join(folder, 'text.ts'), "import { NAME } from './shelf';\nexport const TITLES = { first: 'one' };\nexport const say = () => NAME;\n");
    writeFileSync(path.join(folder, 'text.test.ts'), "throw new Error('a test is no module of Convex');\n");
    const said = await loadEach(folder);
    expect(said).toMatch(/^text\.ts, loaded alone: TypeError: .*'first'/m);
    expect(said).not.toMatch(/shelf\.ts, loaded alone|test/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, LONG);
