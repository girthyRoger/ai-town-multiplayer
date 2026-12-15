// Picks the CLI releases a server change is tested against (ci.yml, job "Full stack"):
// - the latest CLI release, the one players install today, which must work with this server;
// - the oldest CLI release this server still serves, decided by the server's own rule
//   (verdictFor and SERVED_CONTRACTS in convex/contract.ts) from the contract each release needs.
// Releases are the CLI repository's vX.Y.Z tags; a release's contract is the `contract` in its
// town.mjs (absent in CLIs from before versions, which need UNVERSIONED_CLI_CONTRACT).
//
// Usage: node .github/scripts/cli-versions.mjs [cli-repo-url]
// Prints the choice, and in GitHub Actions writes the step output `matrix`: a JSON list of
// {tag, contract, role}. Fails if the latest release is not served: players would be refused.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SERVED_CONTRACTS, UNVERSIONED_CLI_CONTRACT, verdictFor } from '../../convex/contract.ts';

const repo = process.argv[2] ?? 'https://github.com/girthyRoger/ai-town-multiplayer-cli.git';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

const dir = mkdtempSync(join(tmpdir(), 'cli-versions-'));
try {
  // Commits and trees only; each release's town.mjs is fetched when it is read.
  git('clone', '--quiet', '--bare', '--filter=blob:none', repo, dir);
  const semver = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);
  const releases = git('-C', dir, 'tag', '--list', 'v*')
    .split('\n')
    .filter((tag) => semver(tag))
    .sort((a, b) => {
      const [x, y] = [semver(a), semver(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })
    .map((tag) => {
      const source = git('-C', dir, 'show', `${tag}:town.mjs`);
      const contract = /\bcontract:\s*'([^']+)'/.exec(source)?.[1];
      return { tag, contract: contract ?? UNVERSIONED_CLI_CONTRACT, verdict: verdictFor(contract) };
    });
  if (releases.length === 0)
    throw new Error(`The CLI repository has no vX.Y.Z release tags (${repo}).`);

  console.log(`This server serves contracts ${SERVED_CONTRACTS.join(', ')}. CLI releases:`);
  for (const r of releases) {
    const verdict = r.verdict.compatible ? 'served' : `not served (update the ${r.verdict.update})`;
    console.log(`  ${r.tag}: contract ${r.contract}, ${verdict}`);
  }

  const latest = releases.at(-1);
  if (!latest.verdict.compatible) {
    throw new Error(
      `The latest CLI release, ${latest.tag}, needs contract ${latest.contract}, which this server ` +
        `does not serve (SERVED_CONTRACTS: ${SERVED_CONTRACTS.join(', ')}). Players on it would be ` +
        'refused: keep serving its contract, or release a CLI for the new one first.',
    );
  }
  const oldest = releases.find((r) => r.verdict.compatible);
  const matrix = [{ tag: latest.tag, contract: latest.contract, role: 'latest' }];
  if (oldest.tag !== latest.tag) {
    matrix.push({ tag: oldest.tag, contract: oldest.contract, role: 'oldest supported' });
  }

  console.log(`Testing with: ${matrix.map((m) => `${m.tag} (${m.role})`).join(', ')}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(matrix)}\n`);
  }
} catch (error) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : error.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
