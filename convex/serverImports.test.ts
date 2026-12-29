// What the server's functions load. Convex evaluates a function's module, with all it imports, afresh on every call, so
// what is imported and never used is paid for on each one (town-v4u.6, town-v4u.12). The page's spritesheets were: 440 KB
// reached through data/characters.ts.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');

/** Every file of ours that a module loads, itself included. */
function loads(entry: string) {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8');
    // `import type` and `export type` load nothing.
    for (const [, from] of text.matchAll(/^(?:import|export)\s+(?!type\s)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      const base = path.resolve(path.dirname(file), from);
      const next = [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (next) visit(next);
    }
  };
  visit(path.join(root, entry));
  return [...seen].map((f) => path.relative(root, f).replaceAll('\\', '/'));
}

test.each(['convex/schema.ts', 'convex/town.ts', 'convex/world.ts', 'convex/aiTown/game.ts', 'convex/aiTown/main.ts', 'convex/auth.ts', 'convex/init.ts'])(
  '%s loads none of the page\'s spritesheets',
  (entry) => {
    const files = loads(entry);
    // It does follow imports: each of these loads the rules.
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => f.startsWith('data/spritesheets/') || f === 'data/characters.ts')).toEqual([]);
  },
);
