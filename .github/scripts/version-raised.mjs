// Fails a pull request that changes server code without raising SERVER_VERSION above main's.
// Two open pull requests that pick the same number then cannot both merge without one of them
// moving on (on 2026-12-15 two both said 0.5.0), and a server change never ships under the
// number of the one before it. Tests and generated code are not server code.
//   Usage: node .github/scripts/version-raised.mjs <base ref>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const base = process.argv[2] ?? 'main';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const versionIn = (source) => /SERVER_VERSION\s*=\s*'(\d+)\.(\d+)\.(\d+)'/.exec(source)?.slice(1).map(Number);
const ours = versionIn(readFileSync('convex/contract.ts', 'utf8'));
const theirs = versionIn(git('show', `origin/${base}:convex/contract.ts`));
const show = (v) => v.join('.');
const raised = ours[0] - theirs[0] || ours[1] - theirs[1] || ours[2] - theirs[2];

const serverCode = git('diff', '--name-only', `origin/${base}`).split('\n')
  .filter((f) => f.startsWith('convex/') && !f.startsWith('convex/_generated/') && !/\.test\.ts$|\.forTests\.ts$/.test(f));

if (serverCode.length === 0) {
  console.log(`No server code changes; SERVER_VERSION ${show(ours)} (main: ${show(theirs)}).`);
} else if (raised > 0) {
  console.log(`Server code changes, and SERVER_VERSION ${show(ours)} is above main's ${show(theirs)}.`);
} else {
  console.log(`::error file=convex/contract.ts::This change touches server code (${serverCode.slice(0, 5).join(', ')}${serverCode.length > 5 ? ', ...' : ''}) but SERVER_VERSION is ${show(ours)}, not above main's ${show(theirs)}. Agree the next number on the pull request and raise it (another pull request may have taken this one).`);
  process.exitCode = 1;
}
