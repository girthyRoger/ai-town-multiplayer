// Warns on a pull request that will replace the staging droplet when merged. The droplet's
// user_data is built from files (infra/*/droplet.tf: file() and templatefile() under
// ${path.module}), and any change to user_data replaces the droplet: the town is down while the
// new one starts, and if DigitalOcean does not sell its size in the region then, the plan stops
// (plan-summary.sh) until it does. Nothing fails here; the warning says so before merging.
//   Usage: node .github/scripts/droplet-files.mjs <base ref>
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, appendFileSync } from 'node:fs';
import { join, dirname, normalize, sep } from 'node:path';

const base = process.argv[2] ?? 'main';
const toPosix = (p) => p.split(sep).join('/');
const dropletFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === '.terraform') continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (name === 'droplet.tf') dropletFiles.push(p);
  }
};
walk('infra');

// Every file the droplet's user_data reads, and the droplet.tf files themselves (their locals
// are part of it too).
const inputs = new Set();
for (const tf of dropletFiles) {
  inputs.add(toPosix(tf));
  const source = readFileSync(tf, 'utf8');
  for (const m of source.matchAll(/(?:templatefile|file)\("\$\{path\.module\}\/([^"]+)"/g)) {
    inputs.add(toPosix(normalize(join(dirname(tf), m[1]))));
  }
}

const changed = execFileSync('git', ['diff', '--name-only', `origin/${base}`], { encoding: 'utf8' })
  .split('\n').filter(Boolean);
const hits = changed.filter((f) => inputs.has(f));
console.log(`Files in the droplet's user_data: ${[...inputs].sort().join(', ')}`);
if (hits.length === 0) {
  console.log('This change leaves the droplet as it is.');
} else {
  const message = `Merging this replaces the staging droplet (its user_data changes: ${hits.join(', ')}). ` +
    'The town is down for a few minutes while the new one starts; if DigitalOcean does not sell the ' +
    "droplet's size in the region then, Terraform (staging) stops at plan and retries are needed.";
  console.log(`::warning::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Staging droplet\n\n**${message}**\n`);
}
