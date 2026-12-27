// Loads every module that Convex would, each as the first, and says which throw as they load. Convex does so with each one as
// it is pushed, and refuses the push if any throws. It is how an import cycle shows: a module that reads another's table as it
// loads finds nothing there yet, but only if it is reached from the wrong end, which no test need ever do.
//
//   node tools/convex/load-each.mjs [folder]     default: convex
//
// Prints a line for each that throws, and leaves with 1 if there is one. Needs no backend, and starts none.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

// The very bundler that Convex uses.
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('convex/package.json'))('esbuild');

const folder = path.resolve(process.argv[2] ?? 'convex');
/** As Convex picks them: not what it generates, nor the schema, nor a name with two dots (a test). */
const isEntry = (file) => /^[^.#][^.]*\.[jt]sx?$/.test(path.basename(file)) && !/^_generated[\\/]|^schema\.[jt]s$/.test(file);

/** Why a module throws as it loads; undefined: it does not. In a thread of its own, where nothing is loaded yet. */
const whyNot = (file) =>
  new Promise((done) => {
    const code = `import(${JSON.stringify(pathToFileURL(file).href)}).then(() => process.exit(0), (e) => { require('node:worker_threads').parentPort.postMessage(String(e?.stack ?? e).split('\\n').slice(0, 3).join(' ')); });`;
    const worker = new Worker(code, { eval: true });
    worker.once('message', (why) => (done(why), worker.terminate()));
    worker.once('error', (e) => done(String(e)));
    worker.once('exit', () => done(undefined));
  });

const entries = (await readdir(folder, { recursive: true })).filter(isEntry).sort();
const out = await mkdtemp(path.join(tmpdir(), 'load-each-'));
const failures = [];
try {
  // Alone, each module's imports load in the order that it has them. Together, as Convex pushes them, what they share is cut
  // into chunks, which can come in another order.
  for (const [how, splitting] of [['alone', false], ['together', true]]) {
    const outdir = path.join(out, how);
    await esbuild.build({
      entryPoints: entries.map((file) => path.join(folder, file)), outbase: folder, outdir, outExtension: { '.js': '.mjs' }, chunkNames: '_deps/[hash]',
      bundle: true, splitting, platform: 'browser', format: 'esm', target: 'esnext', jsx: 'automatic', conditions: ['convex', 'module'], external: ['node:*'], logLevel: 'error',
    });
    const left = [...entries];
    const next = async () => {
      for (let file = left.shift(); file; file = left.shift()) {
        const why = await whyNot(path.join(outdir, file.replace(/\.[jt]sx?$/, '.mjs')));
        if (why) failures.push(`${file.replaceAll('\\', '/')}, loaded ${how}: ${why}`);
      }
    };
    await Promise.all(Array.from({ length: availableParallelism() }, next));
  }
} finally {
  await rm(out, { recursive: true, force: true });
}
console.log(failures.length ? failures.sort().join('\n') : `All ${entries.length} modules load, each as the first.`);
process.exitCode = failures.length ? 1 : 0;
